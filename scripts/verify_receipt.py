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
     fee, channel and status,
  4. the transaction named in the receipt must be the one that called the escrow's settlement
     for this payment, with arguments that match what was locked. The check reads the
     transaction envelope, so a successful transaction that merely touches the same ledger
     (a lock, a transfer, someone else's claim) does not pass.

Anything that cannot be proven ends in INVALID with the reason, never in a quiet pass.
Public data only: no secret is used, nothing is signed, nothing is sent.

Usage: python3 scripts/verify_receipt.py evidence/receipt-9.json
"""
import hashlib
import json
import sys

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
    account = server.load_account(SIM_SOURCE)
    tx = (TransactionBuilder(account, base_fee=1000, network_passphrase=NPASS)
          .append_operation(op).set_timeout(60).build())
    sim = server.simulate_transaction(tx)
    if getattr(sim, "error", None):
        raise RuntimeError(short(sim.error))
    return sc.to_native(X.SCVal.from_xdr(sim.results[0].xdr))


def payment_view(escrow, payment_id):
    raw = sim_read(escrow, "payment_view",
                   [X.SCVal(X.SCValType.SCV_U64, u64=X.Uint64(int(payment_id)))])
    view = {}
    for key, value in raw.items():
        if hasattr(value, "address"):
            view[key] = value.address
        elif isinstance(value, (bytes, bytearray)):
            view[key] = value.hex()
        else:
            view[key] = value
    return view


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


def claim_args_match(args, payment_id):
    return len(args) == 1 and int(sc.to_native(args[0])) == payment_id


def claim_to_args_match(args, payment_id, view):
    if len(args) != 6:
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
    return True


def claim_tx_check(payload, view):
    """The transaction must be the escrow's own settlement of this payment."""
    tx_hash = payload["claim_tx"]
    payment_id = int(payload["payment_id"])
    try:
        tx = http_json("%s/transactions/%s" % (HORIZON, tx_hash))
    except Exception:
        return False, "there is no transaction %s on testnet" % tx_hash

    problems = []
    if not tx.get("successful"):
        problems.append("transaction %s did not succeed" % tx_hash)
    if int(tx["ledger"]) != int(payload["claim_ledger"]):
        problems.append("the receipt names ledger %s but transaction %s landed in ledger %s" % (
            payload["claim_ledger"], tx_hash, tx["ledger"]))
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
    return True, "settled by %s" % settled


def verify(receipt):
    payload = receipt.get("payload") or {}
    if payload.get("kind") != "payoutfirst.receipt.v1":
        return False, "the payload is not a payoutfirst.receipt.v1 receipt"
    if str(payload.get("network")) != "testnet":
        return False, "this verifier checks testnet receipts and the receipt says %r" % (
            payload.get("network"),)
    for field in ("escrow", "account", "payment_id", "claim_tx", "claim_ledger",
                  "quote_hash", "net", "fee", "channel", "payout_address"):
        if payload.get(field) in (None, ""):
            return False, "the payload carries no %s" % field

    failures = []

    # 1. the signer comes from the account contract, never from the receipt
    signer = None
    kind = None
    try:
        kind = account_kind(payload["account"])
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

    # 2 and 3. the escrow's own record
    view = None
    try:
        view = payment_view(payload["escrow"], int(payload["payment_id"]))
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
            ("payout_id", view.get("dest_muxed_id")),
            ("quote_hash", view.get("quote_hash")),
            ("net", str(view.get("net_amount"))),
            ("fee", str(view.get("fee"))),
            ("channel", str(view.get("route"))),
        ]
        for field, expected in checks:
            if str(payload.get(field)) != str(expected):
                failures.append("receipt %s (%s) does not match the escrow record (%s)" % (
                    field, payload.get(field), expected))
        if str(view.get("status")) != "CLAIMED":
            failures.append("the escrow says this payment is %s, not CLAIMED" % view.get("status"))

    # 4. the transaction named in the receipt
    if view is not None:
        try:
            settled, reason = claim_tx_check(payload, view)
        except Exception as exc:
            settled, reason = False, "cannot check the transaction named in the receipt (%s)" % short(exc)
        if not settled:
            failures.append(reason)

    if failures:
        reason = "; ".join(failures)
        if kind == "classic" and len(failures) == 1:
            reason += ("; the escrow record and the settlement transaction for this payment do "
                       "match the receipt, so the payment itself is proven, only the signature is not")
        return False, reason
    return True, "signature, escrow record and settlement transaction all agree"


def main():
    path = sys.argv[1] if len(sys.argv) > 1 else "evidence/receipt-9.json"
    with open(path) as fh:
        receipt = json.load(fh)
    ok, reason = verify(receipt)
    print(("VALID: " if ok else "INVALID: ") + reason)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
