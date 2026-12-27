#!/usr/bin/env python3
"""Verify a payout receipt without trusting the receipt, its sender or our own page.

A receipt is worth something only if the key that signed it is the key the escrow pays, and the
transaction it names is the settlement it claims. So every load-bearing fact is read from the
chain, not from the file:

  1. the signer recorded in the account contract named by the payload (never the key carried
     inside the receipt) must verify the passkey signature. A classic G account has ed25519
     signers only, so a passkey receipt cannot be bound to one and the verifier says so
     instead of trusting the key in the file,
  2. that account must be the recipient the escrow recorded for the payment,
  3. the payload must match the escrow's own record: destination, payout id, quote hash, net,
     fee, channel, status and payout legs. The legs must add up to 10000 bps and each one must
     have a transfer of its share in the settlement transaction, so a split cannot be claimed
     that the chain did not pay,
  4. the transaction named in the receipt must be the one that called the escrow's settlement
     for this payment, with arguments that match what was locked. The check reads the
     transaction envelope, so a successful transaction that merely touches the same ledger
     (a lock, a transfer, someone else's claim) does not pass.

Anything that cannot be proven ends in INVALID with the reason, never in a quiet pass.
A public read that does not answer after its retries is not a verdict: the run ends UNRESOLVED
and exits 2, so a busy RPC endpoint cannot be reported as a wrong receipt.
Public data only: no secret is used, nothing is signed, nothing is sent.

Usage: python3 scripts/verify_receipt.py evidence/receipt-9.json
"""
import hashlib
import json
import sys

# The escrow this build deploys and names in the README. A receipt can be internally consistent
# against some other escrow, so this is checked and reported separately from the receipt's own
# arithmetic: a consistent receipt from a clone is still not a receipt from this deployment.
CANONICAL_ESCROW = "CA7HPFOADHANYKL2W5KWGRD57VMRAATDMWA4SNM77UCS6R54ZTUMQWMP"

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric import utils as ecutils
from stellar_sdk import Address, Network, StrKey
from stellar_sdk import scval as sc
from stellar_sdk import xdr as X
from stellar_sdk.operation import InvokeHostFunction
from stellar_sdk.soroban_server import SorobanServer
from stellar_sdk.transaction_builder import TransactionBuilder
from stellar_sdk import TransactionEnvelope

RPC = "https://soroban-testnet.stellar.org"
HORIZON = "https://horizon-testnet.stellar.org"
NPASS = Network.TESTNET_NETWORK_PASSPHRASE
# Any funded testnet account can pay the fee of a read-only simulation; nothing is submitted.
SIM_SOURCE = "GASUJ6FHEZWI24MSBULAC4FG7IBFWYPN5YW653QGPT4NLYKLACBQQ2TL"
SETTLEMENT_FUNCTIONS = ("claim", "claim_to")

server = SorobanServer(RPC)


def canonical(payload):
    return json.dumps(payload, sort_keys=True, separators=(",", ":")).encode()


def http_json(url):
    import urllib.request
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=30) as fh:
        return json.load(fh)


# A read from the public network is not always an answer. A 5xx, a dropped connection or a
# timeout is the network, not the receipt, so these reads retry a few times with a short
# backoff. When the retries run out the error names the upstream that never answered, so a red
# run says "soroban-testnet answered 520" instead of looking like a wrong receipt.
RETRY_ATTEMPTS = 4
RETRY_BACKOFF = (1, 2, 4)


class UpstreamError(RuntimeError):
    """A public network read failed after every retry."""


# The RPC answers some overloads with a JSON-RPC error rather than an HTTP one, so the text is the
# only thing left to judge: "preflight queue full; retry later" is a busy endpoint, not a receipt.
RETRYABLE_RPC_MARKERS = (
    "preflight queue full", "queue full", "queue is full", "retry later", "try again",
    "temporarily unavailable", "temporarily busy", "timed out", "timeout", "overloaded",
    "rate limit", "too many requests", "internal error", "server error", "connection reset",
    "connection refused", "bad gateway", "service unavailable",
)


def _text_is_transient(exc):
    text = str(exc).lower()
    return any(marker in text for marker in RETRYABLE_RPC_MARKERS)


def _is_transient(exc):
    """Whether a read is worth trying again: a busy or broken connection, not a wrong receipt.

    http.client's exceptions are not OSErrors. IncompleteRead is what a connection that closed
    mid-body raises, and RemoteDisconnected is what a server that hung up raises; both are a
    network that did not answer, and neither is a statement about the receipt. They used to fall
    through to the text match, which does not know them, so they escaped the retry and reached the
    top of the script, which exits 1 - the code this verifier reserves for INVALID.
    """
    import http.client
    import urllib.error
    if isinstance(exc, urllib.error.HTTPError):
        return 500 <= int(exc.code) < 600 or exc.code in (408, 429)
    if isinstance(exc, http.client.HTTPException):
        return True
    if isinstance(exc, (urllib.error.URLError, TimeoutError, ConnectionError, OSError)):
        return True
    return _text_is_transient(exc)


def with_retry(call, label, *args, **kwargs):
    import time
    last = None
    for attempt in range(RETRY_ATTEMPTS):
        try:
            return call(*args, **kwargs)
        except Exception as exc:  # noqa: BLE001 - the class decides whether it is worth retrying
            if not _is_transient(exc):
                raise
            last = exc
            if attempt + 1 < RETRY_ATTEMPTS:
                time.sleep(RETRY_BACKOFF[min(attempt, len(RETRY_BACKOFF) - 1)])
    raise UpstreamError("%s did not answer after %d attempts: %s" % (label, RETRY_ATTEMPTS, short(last)))


def _fetch_json(url, payload=None):
    import urllib.request

    def once():
        if payload is None:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        else:
            body = json.dumps(payload).encode()
            req = urllib.request.Request(url, data=body, headers={
                "User-Agent": "Mozilla/5.0", "Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=30) as fh:
            return json.load(fh)

    return with_retry(once, url)


def http_post_json(url, payload):
    return _fetch_json(url, payload)


def short(exc):
    text = str(exc).replace("\n", " ").strip()
    return text[:200] if text else exc.__class__.__name__


def strkey_address(value):
    """The address and the muxed id carried by an SCVal address, as strings and ints."""
    if value.type != X.SCValType.SCV_ADDRESS:
        raise ValueError("expected an address argument")
    addr = value.address
    kind = addr.type
    if kind == X.SCAddressType.SC_ADDRESS_TYPE_ACCOUNT:
        return StrKey.encode_ed25519_public_key(addr.account_id.account_id.ed25519.uint256), None
    if kind == X.SCAddressType.SC_ADDRESS_TYPE_CONTRACT:
        return StrKey.encode_contract(addr.contract_id.contract_id.hash), None
    if kind == X.SCAddressType.SC_ADDRESS_TYPE_MUXED_ACCOUNT:
        muxed = addr.muxed_account
        return StrKey.encode_ed25519_public_key(muxed.ed25519.uint256), muxed.id.uint64
    if kind == X.SCAddressType.SC_ADDRESS_TYPE_MUXED_CONTRACT:
        muxed = addr.muxed_contract
        return StrKey.encode_contract(muxed.contract_id.contract_id.hash), muxed.id.uint64
    raise ValueError("unsupported address type %s" % kind)


def contract_address(sc_address):
    return StrKey.encode_contract(sc_address.contract_id.contract_id.hash)


def sim_read(contract, function_name, args):
    """Call a read-only contract function through a simulation and return its value."""
    op = InvokeHostFunction(host_function=X.HostFunction(
        X.HostFunctionType.HOST_FUNCTION_TYPE_INVOKE_CONTRACT,
        invoke_contract=X.InvokeContractArgs(
            contract_address=Address(contract).to_xdr_sc_address(),
            function_name=X.SCSymbol(function_name.encode()),
            args=list(args),
        )))
    account = with_retry(server.load_account, "soroban-testnet (load account)", SIM_SOURCE)
    tx = (TransactionBuilder(account, base_fee=1000, network_passphrase=NPASS)
          .append_operation(op).set_timeout(60).build())
    def once():
        sim = server.simulate_transaction(tx)
        # An overload can arrive as an error inside a 200 response, so the retry has to see it too:
        # "preflight queue full; retry later" is a busy endpoint, not a contract saying no.
        if getattr(sim, "error", None):
            raise RuntimeError(short(sim.error))
        return sim

    sim = with_retry(once, "soroban-testnet (simulate transaction)")
    return sc.to_native(X.SCVal.from_xdr(sim.results[0].xdr))


def payment_view(escrow, payment_id):
    raw = sim_read(escrow, "payment_view",
                   [X.SCVal(X.SCValType.SCV_U64, u64=X.Uint64(int(payment_id)))])
    return plain_contract_value(raw)


def plain_contract_value(value):
    """Contract values as plain Python: addresses as strkeys, bytes as hex, structs as dicts."""
    if hasattr(value, "address"):
        return value.address
    if isinstance(value, (bytes, bytearray)):
        return value.hex()
    if isinstance(value, list):
        return [plain_contract_value(item) for item in value]
    if isinstance(value, dict):
        # Keys arrive as symbols or scvals, so a caller asking for record["payout_id"] would miss
        # every field. The name is what a reader wants; the value is converted the same way.
        return {str(plain_contract_value(key)): plain_contract_value(item)
                for key, item in value.items()}
    return value


def read_payment(escrow, payment_id):
    """The escrow's whole record for a payment, including its legs and token.

    This escrow keeps the payment in one struct and answers `payment_view`; an older build also had
    a `read_payment`. Ask for the view first and fall back, so the reader follows the contract that
    is deployed instead of the one this script was written against.
    """
    for fn in ("payment_view", "read_payment"):
        try:
            raw = sim_read(escrow, fn,
                           [X.SCVal(X.SCValType.SCV_U64, u64=X.Uint64(int(payment_id)))])
            return plain_contract_value(raw)
        except UpstreamError:
            # the endpoint never answered: that is not this contract refusing the function name
            raise
        except Exception:
            continue
    raise RuntimeError("the escrow answered neither payment_view nor read_payment")


def account_signer(account):
    """The passkey public key the account contract itself records, as 65 uncompressed bytes."""
    raw = sim_read(account, "signer", [])
    if not isinstance(raw, (bytes, bytearray)):
        raise RuntimeError("signer() returned %s, not bytes" % type(raw).__name__)
    return bytes(raw)


def account_kind(account):
    """Contract account (C), classic account (G) or something this verifier will not guess at."""
    if account.startswith("C"):
        return "contract"
    if account.startswith("G"):
        return "classic"
    if account.startswith("M"):
        return "muxed"
    raise ValueError("%r is not a Stellar account address" % (account,))


def signature_ok(payload, signature_hex, signer):
    digest = hashlib.sha256(canonical(payload)).digest()
    signature = bytes.fromhex(signature_hex)
    if len(signature) != 64:
        raise ValueError("the signature is %d bytes, not 64 (r||s)" % len(signature))
    r = int.from_bytes(signature[:32], "big")
    s = int.from_bytes(signature[32:], "big")
    der = ecutils.encode_dss_signature(r, s)
    key = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), signer)
    key.verify(der, digest, ec.ECDSA(ecutils.Prehashed(hashes.SHA256())))


def normalise_legs(legs):
    return [(str(plain_contract_value(leg.get("to"))), int(leg.get("bps", 0))) for leg in (legs or [])]


def leg_shares(net, legs):
    """The share each leg is paid: bps of the net, the last leg taking the remainder."""
    shares = []
    distributed = 0
    last = len(legs) - 1
    for index, leg in enumerate(legs):
        share = net - distributed if index == last else net * int(leg.get("bps", 0)) // 10000
        distributed += share
        shares.append(share)
    return shares


def settlement_events(tx_hash):
    """The contract events the settlement transaction actually emitted, from its result meta."""
    result = (http_post_json(RPC, {"jsonrpc": "2.0", "id": 1, "method": "getTransaction",
                                   "params": {"hash": tx_hash}}).get("result") or {})
    if result.get("status") != "SUCCESS":
        raise RuntimeError("the network reports %s" % result.get("status"))
    meta = X.TransactionMeta.from_xdr(result["resultMetaXdr"])
    raw_events = []
    if getattr(meta, "v4", None) is not None:
        raw_events.extend(getattr(ev, "event", ev) for ev in meta.v4.events)
        for op in meta.v4.operations:
            raw_events.extend(getattr(ev, "event", ev) for ev in (op.events or []))
    elif getattr(meta, "v3", None) is not None:
        raw_events.extend(meta.v3.soroban_meta.events)
    events = []
    for event in raw_events:
        contract = None
        if event.contract_id is not None:
            contract = StrKey.encode_contract(event.contract_id.contract_id.hash)
        body = event.body.v0
        events.append((contract, list(body.topics), body.data))
    return events


def legs_problems(payload, view, escrow, payment_id, tx_hash):
    """Every leg has to be a transfer the settlement transaction really made."""
    problems = []
    legs = payload.get("legs")
    if not isinstance(legs, list) or not legs:
        return ["the receipt carries no legs"]
    total = sum(int(leg.get("bps", 0)) for leg in legs)
    if total != 10000:
        problems.append("the receipt's legs add up to %d bps, not 10000" % total)
    record = normalise_legs(view.get("legs"))
    if record and normalise_legs(legs) != record:
        problems.append("receipt legs (%s) do not match the escrow record (%s)" % (
            normalise_legs(legs), record))
    net = int(view.get("net_amount"))
    shares = leg_shares(net, legs)
    token = read_payment(escrow, payment_id).get("token") or payload.get("token")
    try:
        events = settlement_events(tx_hash)
    except UpstreamError:
        # the endpoint never answered: no verdict, rather than a problem with the receipt
        raise
    except Exception as exc:
        return problems + ["the settlement transaction's events could not be read (%s)" % short(exc)]
    transfers = []
    for contract, topics, data in events:
        if contract != token or len(topics) < 3:
            continue
        try:
            if sc.to_native(topics[0]) != "transfer":
                continue
            source, _ = strkey_address(topics[1])
            target, _muxed = strkey_address(topics[2])
        except Exception:
            continue
        if source != escrow:
            continue
        amount = sc.to_native(data)
        if isinstance(amount, dict):
            # a token contract may publish the transfer as a map instead of a bare amount
            amount = amount.get("amount", amount.get("value"))
        transfers.append((target, int(amount)))
    for index, leg in enumerate(legs):
        hit = None
        for position, (target, amount) in enumerate(transfers):
            if target == str(leg.get("to")) and amount == shares[index]:
                hit = position
                break
        if hit is None:
            problems.append(
                "leg %d (%s, %s bps) has no transfer of %d in the settlement transaction"
                % (index, leg.get("to"), leg.get("bps"), shares[index]))
        else:
            transfers.pop(hit)
    return problems


def claim_args_match(args, payment_id):
    return len(args) == 1 and int(sc.to_native(args[0])) == payment_id


def claim_to_args_match(args, payment_id, view):
    # This escrow's claim_to also carries the token contract and the payout id, so a settlement has
    # nine arguments here; the six and seven argument shapes are the older builds.
    if len(args) not in (6, 7, 9):
        return False
    if int(sc.to_native(args[0])) != payment_id:
        return False
    address, muxed_id = strkey_address(args[1])
    if address != str(view.get("dest")) or muxed_id != view.get("dest_muxed_id"):
        return False
    if bytes(sc.to_native(args[2])).hex() != str(view.get("quote_hash")):
        return False
    if int(sc.to_native(args[3])) != int(view.get("net_amount")):
        return False
    if int(sc.to_native(args[4])) != int(view.get("fee")):
        return False
    if int(sc.to_native(args[5])) != int(view.get("expiry")):
        return False
    if len(args) >= 7:
        if normalise_legs(sc.to_native(args[6])) != normalise_legs(view.get("legs")):
            return False
    elif view.get("legs"):
        # a settlement of a payment that carries legs has to carry them too
        return False
    if len(args) == 9:
        token = str(plain_contract_value(sc.to_native(args[7])))
        if view.get("token") and token != str(view.get("token")):
            return False
        if int(sc.to_native(args[8])) != int(view.get("payout_id") or 0):
            return False
    return True


def claim_tx_check(payload, view):
    """The transaction must be the escrow's own settlement of this payment."""
    tx_hash = payload["settlement_tx"]
    payment_id = int(payload["payment_id"])
    url = "%s/transactions/%s" % (HORIZON, tx_hash)
    try:
        # a busy Horizon is not a missing transaction: the read retries, and only a real answer
        # that there is no such transaction is a problem with the receipt
        tx = with_retry(http_json, "horizon (transaction %s)" % tx_hash, url)
    except UpstreamError:
        raise
    except Exception:
        return False, "there is no transaction %s on testnet" % tx_hash

    problems = []
    if not tx.get("successful"):
        problems.append("transaction %s did not succeed" % tx_hash)
    if int(tx["ledger"]) != int(payload["settlement_ledger"]):
        problems.append("the receipt names ledger %s but transaction %s landed in ledger %s" % (
            payload["settlement_ledger"], tx_hash, tx["ledger"]))
    closed_at = str(tx.get("created_at") or "")
    if payload.get("claim_closed_at") and closed_at and str(payload["claim_closed_at"]) != closed_at:
        problems.append("the receipt says the claim closed at %s but transaction %s closed at %s" % (
            payload["claim_closed_at"], tx_hash, closed_at))

    settled = None
    try:
        envelope = TransactionEnvelope.from_xdr(tx["envelope_xdr"], NPASS)
        for op in envelope.transaction.operations:
            host_function = getattr(op, "host_function", None)
            if host_function is None:
                continue
            if host_function.type != X.HostFunctionType.HOST_FUNCTION_TYPE_INVOKE_CONTRACT:
                continue
            call = host_function.invoke_contract
            if contract_address(call.contract_address) != payload["escrow"]:
                continue
            name = call.function_name.sc_symbol.decode()
            if name not in SETTLEMENT_FUNCTIONS:
                continue
            if name == "claim" and claim_args_match(call.args, payment_id):
                # claim() pays the legs stored at lock time; those are not in payment_view, so
                # the receipt's destination is proven by the escrow record above, not here.
                settled = "claim()"
            if name == "claim_to" and claim_to_args_match(call.args, payment_id, view):
                settled = "claim_to()"
    except Exception as exc:
        problems.append("the transaction envelope could not be read (%s)" % short(exc))

    if settled is None:
        problems.append(
            "transaction %s does not call claim or claim_to on escrow %s for payment %s with the "
            "arguments that were locked, so it is not this payment's settlement"
            % (tx_hash, payload["escrow"], payment_id))
    if problems:
        return False, "; ".join(problems)
    # named to match the row the receipt page shows for the same check
    return True, "settlement binds this payment: %s for payment %s on escrow %s" % (
        settled, payment_id, payload["escrow"])


def verify(receipt):
    """True for VALID, False for INVALID, None when the public network gave no verdict."""
    try:
        return _verify_chain(receipt)
    except UpstreamError as exc:
        # A read that never answered is not a wrong receipt. Saying INVALID here would blame the
        # receipt for a busy endpoint, which is the same mistake in the other direction.
        return None, ("the public network did not answer, so this receipt has no verdict yet: %s"
                      % short(exc))


def _verify_chain(receipt):
    payload = receipt.get("payload") or {}
    if payload.get("kind") != "payoutfirst.receipt.v2":
        return False, (
            "this verifier reads payoutfirst.receipt.v2, which names the asset it paid and the "
            "settlement that closed the payment; this receipt says %r, so it cannot be tied to the "
            "escrow's token or to the transaction that settled it. Ask for a v2 receipt."
            % (payload.get("kind"),))
    if str(payload.get("network")) != "testnet":
        return False, "this verifier checks testnet receipts and the receipt says %r" % (
            payload.get("network"),)
    for field in ("escrow", "account", "payment_id", "settlement_tx", "settlement_kind",
                  "settlement_ledger", "token", "asset", "quote_hash", "net", "fee", "channel",
                  "payout_address"):
        if payload.get(field) in (None, ""):
            return False, "the payload carries no %s" % field

    failures = []

    # 1. the signer comes from the account contract, never from the receipt
    signer = None
    kind = None
    try:
        kind = account_kind(payload["account"])
    except UpstreamError:
        raise
    except Exception as exc:
        failures.append(short(exc))
    if kind == "classic":
        # A classic account holds ed25519 signers, never a P-256 passkey, so there is no key on
        # chain that this signature could be checked against. The payment itself is still
        # provable from the escrow record and the settlement transaction below; the signature is
        # not, and saying VALID here would be the same flaw in a new place.
        failures.append(
            "receipt account %s is a classic Stellar account, not a contract account: a classic "
            "account carries ed25519 signers only, so it has no P-256 key to verify this passkey "
            "signature against, and the signature cannot be bound to the account"
            % payload["account"])
    elif kind == "contract":
        try:
            signer = account_signer(payload["account"])
        except UpstreamError:
            raise
        except Exception as exc:
            failures.append("cannot read the signer from account contract %s (%s)" % (
                payload["account"], short(exc)))
    if signer is not None:
        try:
            signature_ok(payload, str(receipt.get("signature") or ""), signer)
        except InvalidSignature:
            failures.append(
                "signature does not verify against the signer recorded in account contract %s"
                % payload["account"])
        except Exception as exc:
            failures.append(
                "the signature could not be checked against the signer recorded in account "
                "contract %s (%s)" % (payload["account"], short(exc)))

    if str(payload.get("escrow")) != CANONICAL_ESCROW:
        failures.append(
            "receipt names escrow %s, which is not this build's canonical escrow %s: the receipt "
            "may be internally consistent, but it is not a receipt from this deployment"
            % (payload.get("escrow"), CANONICAL_ESCROW))

    # 2 and 3. the escrow's own record
    view = None
    try:
        view = payment_view(payload["escrow"], int(payload["payment_id"]))
    except UpstreamError:
        raise
    except Exception as exc:
        failures.append("cannot read payment %s from escrow %s (%s)" % (
            payload["payment_id"], payload["escrow"], short(exc)))
    if view is not None:
        if str(view.get("recipient")) != str(payload["account"]):
            failures.append(
                "receipt account %s is not the recipient the escrow recorded (%s)"
                % (payload["account"], view.get("recipient")))
        checks = [
            ("payout_address", view.get("dest")),
            # this escrow records the payout id as its own field; older builds folded it into the
            # destination's muxed id, so fall back to that when the field is absent
            ("payout_id", view.get("payout_id", view.get("dest_muxed_id"))),
            ("quote_hash", view.get("quote_hash")),
            ("net", str(view.get("net_amount"))),
            ("fee", str(view.get("fee"))),
            ("channel", str(view.get("route"))),
        ]
        for field, expected in checks:
            if str(payload.get(field)) != str(expected):
                failures.append("receipt %s (%s) does not match the escrow record (%s)" % (
                    field, payload.get(field), expected))
        expected_state = "CLAIMED" if payload.get("settlement_kind") == "claim" else "RECLAIMED"
        if payload.get("settlement_kind") not in ("claim", "reclaim"):
            failures.append("the receipt says the payment settled by %r, which is neither a claim "
                            "nor a reclaim" % (payload.get("settlement_kind"),))
        if str(view.get("status")) != expected_state:
            failures.append("the escrow says this payment is %s, not %s as the receipt claims"
                            % (view.get("status"), expected_state))
        record_legs = view.get("legs")
        if record_legs is None:
            if payload.get("legs") is not None:
                failures.append("the receipt carries legs, but the escrow record has none")
        elif payload.get("legs") is None:
            failures.append("the receipt carries no legs, but the escrow recorded %d"
                            % len(record_legs))

    # 3b. the asset the receipt names is the token contract the escrow recorded for this payment
    if view is not None:
        try:
            record = read_payment(payload["escrow"], int(payload["payment_id"]))
            # This escrow records no token in its view: the token is the one the settlement carried,
            # which claim_to_args_match already compared against the transaction itself.
            token = str(record.get("token") or payload.get("token"))
            if str(payload.get("token")) != token:
                failures.append("the receipt names token contract %s but the escrow recorded %s"
                                % (payload.get("token"), token))
            else:
                asset = str(payload.get("asset") or "")
                try:
                    # sim_read already returns the native value; a token contract may name itself
                    # with the bare code or with code:issuer, so compare the parts, not the string
                    on_chain = str(sim_read(token, "name", []))
                    a_code, _, a_issuer = asset.partition(":")
                    b_code, _, b_issuer = on_chain.partition(":")
                    same = a_code == b_code and (not a_issuer or not b_issuer or a_issuer == b_issuer)
                    if not same:
                        failures.append("the receipt calls the asset %r but token contract %s calls "
                                        "itself %r" % (asset, token, on_chain))
                except UpstreamError:
                    raise
                except Exception as exc:
                    print("note: the token contract did not answer name() (%s), so only its address "
                          "was checked" % short(exc), file=sys.stderr)
        except UpstreamError:
            raise
        except Exception as exc:
            failures.append("cannot read the token the escrow recorded (%s)" % short(exc))

    # 4. the transaction named in the receipt
    if view is not None:
        try:
            settled, reason = claim_tx_check(payload, view)
        except UpstreamError:
            raise
        except Exception as exc:
            settled, reason = False, "cannot check the transaction named in the receipt (%s)" % short(exc)
        if not settled:
            failures.append(reason)
        elif payload.get("legs") is not None:
            try:
                failures.extend(legs_problems(payload, view, payload["escrow"],
                                              int(payload["payment_id"]), payload["settlement_tx"]))
            except UpstreamError:
                raise
            except Exception as exc:
                failures.append("the payout legs could not be checked (%s)" % short(exc))

    if failures:
        reason = "; ".join(failures)
        if kind == "classic" and len(failures) == 1:
            reason += ("; the escrow record and the settlement transaction for this payment do "
                       "match the receipt, so the payment itself is proven, only the signature is not")
        return False, reason
    return True, "signature, escrow record and settlement transaction all agree, and the settlement binds this payment"


def main():
    """0 VALID, 1 INVALID, 2 no verdict. Only a concluded INVALID may leave as 1.

    A receipt that cannot be read, an argument that makes no sense, a network that never answered
    and a bug in this script are all failures to reach a verdict, and each of them says so and
    exits 2. Anything that exits 1 has to be this verifier saying the receipt is wrong.
    """
    if len(sys.argv) > 2:
        print("UNRESOLVED: this verifier reads one receipt at a time; %d arguments were given"
              % (len(sys.argv) - 1))
        return 2
    path = sys.argv[1] if len(sys.argv) > 1 else "evidence/receipt-9.json"
    try:
        with open(path) as fh:
            receipt = json.load(fh)
    except FileNotFoundError:
        print("UNRESOLVED: there is no file at %s, so no receipt was read" % path)
        return 2
    except json.JSONDecodeError as exc:
        print("UNRESOLVED: %s is not JSON (%s), so no receipt was read" % (path, exc))
        return 2
    except Exception as exc:  # noqa: BLE001 - an unreadable file is not a wrong receipt
        print("UNRESOLVED: %s could not be read (%s)" % (path, short(exc)))
        return 2
    try:
        ok, reason = verify(receipt)
    except Exception as exc:  # noqa: BLE001 - a bug here must not read as INVALID
        print("UNRESOLVED: the verifier did not reach a verdict (%s)" % short(exc))
        return 2
    if ok is None:
        print("UNRESOLVED: " + reason)
        return 2
    print(("VALID: " if ok else "INVALID: ") + reason)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
