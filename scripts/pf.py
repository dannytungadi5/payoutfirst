#!/usr/bin/env python3
"""PayoutFirst - Stellar testnet proof chain (no real money, no KYC, no anchors).

Stage 1  claimable balance: recipient-only window, sender refund after deadline
Stage 2  refund path: pre-deadline reclaim rejected, late claim rejected, reclaim works
Stage 3  locked quote: recipient-approved price hashed into the funding transaction
Stage 4  split payout: one shipment, two legs, two balances in one atomic transaction
Stage 5  claim with a sponsored fee (fee-bump), recipient pays nothing

Every tx hash, balance id and explorer link is written to evidence.json.
"""

import base64
import hashlib
import json
import os
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

from stellar_sdk import (
    Account,
    Asset,
    ChangeTrust,
    ClaimClaimableBalance,
    ClaimPredicate,
    Claimant,
    CreateAccount,
    CreateClaimableBalance,
    FeeBumpTransaction,
    FeeBumpTransactionEnvelope,
    Keypair,
    ManageData,
    Network,
    Payment,
    Server,
    SetOptions,
    Signer,
    TransactionBuilder,
)
from stellar_sdk.exceptions import BadRequestError, BadResponseError, NotFoundError

HORIZON = "https://horizon-testnet.stellar.org"
FRIENDBOT = "https://friendbot.stellar.org"
NETWORK = Network.TESTNET_NETWORK_PASSPHRASE
BASE_FEE = 100000  # 0.01 XLM
HERE = os.path.dirname(os.path.abspath(__file__))
STATE_PATH = os.path.join(HERE, "state.json")
LOG_PATH = os.path.join(HERE, "evidence.json")

server = Server(HORIZON)


# ------------------------------------------------------------------ helpers


def now():
    return datetime.now(timezone.utc).replace(microsecond=0)


def iso(dt):
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


def load_json(path, default):
    if os.path.exists(path):
        with open(path) as fh:
            return json.load(fh)
    return default


def save_json(path, data):
    with open(path, "w") as fh:
        json.dump(data, fh, indent=2)


def state():
    return load_json(STATE_PATH, {})


def log():
    return load_json(LOG_PATH, {"steps": [], "txs": [], "balances": [], "expected_failures": []})


def record(name, detail):
    lg = log()
    lg["steps"].append({"step": name, "at": iso(now()), "detail": detail})
    save_json(LOG_PATH, lg)
    print("\n=== %s ===\n%s" % (name, json.dumps(detail, indent=2)))


def tx_link(h):
    return {
        "tx_hash": h,
        "explorer": "https://stellar.expert/explorer/testnet/tx/%s" % h,
        "horizon": "%s/transactions/%s" % (HORIZON, h),
    }


def balance_link(bid):
    return {
        "balance_id": bid,
        "explorer": "https://stellar.expert/explorer/testnet/claimable-balance/%s" % bid,
        "horizon": "%s/claimable_balances/%s" % (HORIZON, bid),
    }


def log_tx(label, h):
    lg = log()
    lg["txs"].append({"label": label, **tx_link(h)})
    save_json(LOG_PATH, lg)


def fund(pubkey):
    url = "%s?addr=%s" % (FRIENDBOT, pubkey)
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=30) as resp:
                return json.loads(resp.read().decode())
        except urllib.error.HTTPError as exc:
            body = exc.read().decode()[:300]
            if exc.code == 400 and "already" in body.lower():
                return {"note": "already funded"}
            if attempt == 3:
                raise RuntimeError("friendbot %s: %s" % (exc.code, body))
        except Exception:
            if attempt == 3:
                raise
        time.sleep(3)
    raise RuntimeError("friendbot failed")


def submit(kp, ops, memo_text=None, memo_hash=None, op_sources=None):
    account = server.load_account(kp.public_key)
    builder = TransactionBuilder(
        source_account=account, network_passphrase=NETWORK, base_fee=BASE_FEE
    ).set_timeout(180)
    for op in ops:
        builder.append_operation(op)
    if memo_text:
        builder.add_text_memo(memo_text)
    if memo_hash:
        builder.add_hash_memo(memo_hash)
    tx = builder.build()
    tx.sign(kp)
    return server.submit_transaction(tx)


def submit_multi(source_kp, signers, ops, memo_text=None):
    account = server.load_account(source_kp.public_key)
    builder = TransactionBuilder(
        source_account=account, network_passphrase=NETWORK, base_fee=BASE_FEE
    ).set_timeout(180)
    for op in ops:
        builder.append_operation(op)
    if memo_text:
        builder.add_text_memo(memo_text)
    tx = builder.build()
    for kp in signers:
        tx.sign(kp)
    return server.submit_transaction(tx)


def err(exc):
    out = {"error_class": type(exc).__name__}
    extras = getattr(exc, "extras", None)
    if isinstance(extras, dict):
        out["result_codes"] = extras.get("result_codes")
    if not out.get("result_codes"):
        out["error_text"] = str(exc)[:300]
    return out


def record_expected_failure(label, detail):
    lg = log()
    lg["expected_failures"].append({"label": label, "at": iso(now()), "detail": detail})
    save_json(LOG_PATH, lg)
    print("\n--- expected failure: %s ---\n%s" % (label, json.dumps(detail, indent=2)))


def asset_balance(pubkey, code):
    acct = server.accounts().account_id(pubkey).call()
    for bal in acct["balances"]:
        if bal.get("asset_code") == code:
            return bal["balance"]
    return None


def xlm_balance(pubkey):
    acct = server.accounts().account_id(pubkey).call()
    for bal in acct["balances"]:
        if bal["asset_type"] == "native":
            return bal["balance"]
    return None


def read_balance(bid):
    try:
        return server.claimable_balances().claimable_balance(bid).call()
    except NotFoundError:
        return {"status": "gone", "meaning": "no such balance on the network: already claimed or reclaimed"}


def known_ids():
    return set(state().get("known_balance_ids", []))


def new_balances(claimant_pub):
    """Balances on this claimant that we have not seen before in this run."""
    page = server.claimable_balances().for_claimant(claimant_pub).limit(50).order(desc=True).call()
    seen = known_ids()
    fresh = [r for r in page["_embedded"]["records"] if r["id"] not in seen]
    st = state()
    st["known_balance_ids"] = sorted(seen | {r["id"] for r in fresh})
    save_json(STATE_PATH, st)
    return fresh


def find_new(claimant_pub, amount):
    for r in new_balances(claimant_pub):
        if r["amount"] == amount:
            return r
    raise RuntimeError("new balance of %s not found for %s" % (amount, claimant_pub))


def escrow_claimants(recipient_pub, sender_pub, deadline):
    """Recipient may claim only before the deadline; sender only from the deadline on.

    Exactly one side is claimable at any moment, so the refund is never blocked.
    """
    epoch = int(deadline.timestamp())
    return [
        Claimant(
            destination=recipient_pub,
            predicate=ClaimPredicate.predicate_before_absolute_time(epoch),
        ),
        Claimant(
            destination=sender_pub,
            predicate=ClaimPredicate.predicate_not(
                ClaimPredicate.predicate_before_absolute_time(epoch)
            ),
        ),
    ]


# ------------------------------------------------------------------ stage 1


def stage1():
    st = state()
    if "sender" in st:
        sender = Keypair.from_secret(st["sender"]["secret"])
        recipient = Keypair.from_secret(st["recipient"]["secret"])
        issuer = Keypair.from_secret(st["issuer"]["secret"])
    else:
        sender, recipient, issuer = Keypair.random(), Keypair.random(), Keypair.random()
        st.update({
            "sender": {"public": sender.public_key, "secret": sender.secret},
            "recipient": {"public": recipient.public_key, "secret": recipient.secret},
            "issuer": {"public": issuer.public_key, "secret": issuer.secret},
            "network": "testnet",
            "started_at": iso(now()),
        })
        save_json(STATE_PATH, st)

    asset = Asset("USDC", issuer.public_key)
    st = state()
    st["asset"] = "USDC:%s" % issuer.public_key
    save_json(STATE_PATH, st)

    if not st.get("funded"):
        for kp in (sender, recipient, issuer):
            fund(kp.public_key)
        for kp, who in ((sender, "sender"), (recipient, "recipient")):
            submit(kp, [ChangeTrust(asset=asset, limit="1000000")], memo_text="pf-trust")
        issued = submit(issuer, [Payment(destination=sender.public_key, asset=asset, amount="1000")],
                        memo_text="pf-issue")
        log_tx("issue 1000 test USDC to the sender", issued["hash"])
        st = state()
        st["funded"] = True
        st["issue_tx"] = issued["hash"]
        save_json(STATE_PATH, st)

    record("testnet accounts", {
        "sender": sender.public_key,
        "recipient": recipient.public_key,
        "asset": "USDC:%s" % issuer.public_key,
        "note": "self-issued testnet asset shaped like a stablecoin. Not real USDC, no anchor or Circle integration.",
        "xlm": {"sender": xlm_balance(sender.public_key), "recipient": xlm_balance(recipient.public_key)},
        "usdc": {"sender": asset_balance(sender.public_key, "USDC")},
    })

    # --- balance A: recipient has a window, then the money can go back
    deadline_a = now() + timedelta(hours=48)
    res_a = submit(sender, [CreateClaimableBalance(
        asset=asset, amount="200.0000000",
        claimants=escrow_claimants(recipient.public_key, sender.public_key, deadline_a),
    )], memo_text="pf-lock-A")
    bal_a = find_new(recipient.public_key, "200.0000000")
    log_tx("lock A: 200 USDC, recipient window 48h", res_a["hash"])
    st = state()
    st["balance_a"] = {"id": bal_a["id"], "deadline": iso(deadline_a), "create_tx": res_a["hash"]}
    save_json(STATE_PATH, st)
    record("balance A created", {
        "amount": "200.0000000 USDC (test asset)",
        "recipient_window_closes_utc": iso(deadline_a),
        **tx_link(res_a["hash"]), **balance_link(bal_a["id"]),
    })

    readback = read_balance(bal_a["id"])
    record("balance A read back from the network", {
        "asset": readback.get("asset"),
        "amount": readback.get("amount"),
        "sponsor": readback.get("sponsor"),
        "last_modified_ledger": readback.get("last_modified_ledger"),
        "claimants": readback.get("claimants"),
        **balance_link(bal_a["id"]),
    })

    before = asset_balance(recipient.public_key, "USDC")
    claim = submit(recipient, [ClaimClaimableBalance(balance_id=bal_a["id"])], memo_text="pf-claim-A")
    log_tx("recipient claims A inside the window", claim["hash"])
    record("recipient claimed balance A inside the window", {
        "recipient_usdc_before": before,
        "recipient_usdc_after": asset_balance(recipient.public_key, "USDC"),
        "balance_after_claim": read_balance(bal_a["id"]),
        **tx_link(claim["hash"]),
    })

    # --- balance B: short window, for the refund proof
    deadline_b = now() + timedelta(seconds=80)
    res_b = submit(sender, [CreateClaimableBalance(
        asset=asset, amount="75.0000000",
        claimants=escrow_claimants(recipient.public_key, sender.public_key, deadline_b),
    )], memo_text="pf-lock-B")
    bal_b = find_new(recipient.public_key, "75.0000000")
    log_tx("lock B: 75 USDC, recipient window 80s", res_b["hash"])
    st = state()
    st["balance_b"] = {"id": bal_b["id"], "deadline": iso(deadline_b), "create_tx": res_b["hash"]}
    save_json(STATE_PATH, st)
    record("balance B created with an 80 second window", {
        "amount": "75.0000000 USDC (test asset)",
        "recipient_window_closes_utc": iso(deadline_b),
        **tx_link(res_b["hash"]), **balance_link(bal_b["id"]),
    })

    try:
        bad = submit(sender, [ClaimClaimableBalance(balance_id=bal_b["id"])], memo_text="pf-early-reclaim")
        record_expected_failure("sender reclaim BEFORE the deadline", {"unexpected_success": bad["hash"]})
    except (BadRequestError, BadResponseError) as exc:
        record_expected_failure("sender reclaim BEFORE the deadline", {
            "expected": "rejected by the ledger",
            **err(exc),
            "balance": bal_b["id"],
        })


# ------------------------------------------------------------------ stage 2


def stage2():
    st = state()
    sender = Keypair.from_secret(st["sender"]["secret"])
    recipient = Keypair.from_secret(st["recipient"]["secret"])
    bid = st["balance_b"]["id"]
    deadline = datetime.strptime(st["balance_b"]["deadline"], "%Y-%m-%dT%H:%M:%SZ").replace(
        tzinfo=timezone.utc)
    wait_until = deadline + timedelta(seconds=12)
    while now() < wait_until:
        time.sleep(min(10, max(1, (wait_until - now()).total_seconds())))

    still = read_balance(bid)
    record("balance B after its deadline, still unclaimed on chain", {
        "amount": still.get("amount"),
        "claimants": still.get("claimants"),
        **balance_link(bid),
    })

    try:
        res = submit(recipient, [ClaimClaimableBalance(balance_id=bid)], memo_text="pf-late-claim")
        record_expected_failure("recipient claim AFTER the deadline", {"unexpected_success": res["hash"]})
    except (BadRequestError, BadResponseError) as exc:
        record_expected_failure("recipient claim AFTER the deadline", {
            "expected": "rejected by the ledger", **err(exc), "balance": bid,
        })

    sender_before = asset_balance(sender.public_key, "USDC")
    recipient_before = asset_balance(recipient.public_key, "USDC")
    reclaim = submit(sender, [ClaimClaimableBalance(balance_id=bid)], memo_text="pf-reclaim")
    log_tx("sender reclaims B after the deadline", reclaim["hash"])
    record("sender reclaimed balance B after the deadline", {
        "sender_usdc_before": sender_before,
        "sender_usdc_after": asset_balance(sender.public_key, "USDC"),
        "recipient_usdc_before": recipient_before,
        "recipient_usdc_after": asset_balance(recipient.public_key, "USDC"),
        "balance_after_reclaim": read_balance(bid),
        **tx_link(reclaim["hash"]),
    })


# ------------------------------------------------------------------ stage 3

QUOTE = {
    "channel": "bank_transfer",
    "channel_label": "Bank transfer, 1-2 business days",
    "gross_usdc": "200.00",
    "fee_usdc": "2.50",
    "fee_percent": "1.25",
    "net_usdc": "197.50",
    "rate_idr_per_usdc": "16120.50",
    "net_idr": "3183798.75",
    "sender_max_fee_usdc": "3.00",
    "recipient_min_net_idr": "3000000.00",
    "quote_ttl_hours": 6,
    "label": "sandbox quote: rate and fee are simulated, not an anchor integration",
}


def canonical_quote(q):
    return json.dumps(q, sort_keys=True, separators=(",", ":"))


def quote_hash(q):
    return hashlib.sha256(canonical_quote(q).encode()).hexdigest()


def limits_check(q, rate=None, fee=None):
    """Sender caps the fee, recipient sets the floor on what lands. Both must pass."""
    fee_usdc = float(fee if fee is not None else q["fee_usdc"])
    rate_val = float(rate if rate is not None else q["rate_idr_per_usdc"])
    net_usdc = float(q["gross_usdc"]) - fee_usdc
    net_idr = net_usdc * rate_val
    checks = {
        "sender_max_fee_usdc": float(q["sender_max_fee_usdc"]),
        "fee_ok": fee_usdc <= float(q["sender_max_fee_usdc"]),
        "recipient_min_net_idr": float(q["recipient_min_net_idr"]),
        "net_idr": round(net_idr, 2),
        "net_ok": net_idr >= float(q["recipient_min_net_idr"]),
    }
    checks["allowed"] = checks["fee_ok"] and checks["net_ok"]
    if not checks["fee_ok"]:
        checks["gap"] = "fee is %.2f USDC over the sender cap" % (fee_usdc - checks["sender_max_fee_usdc"])
    elif not checks["net_ok"]:
        checks["gap"] = "recipient is %.2f IDR short of the floor" % (
            checks["recipient_min_net_idr"] - net_idr)
    return checks


def stage3():
    st = state()
    sender = Keypair.from_secret(st["sender"]["secret"])
    recipient = Keypair.from_secret(st["recipient"]["secret"])
    issuer = Keypair.from_secret(st["issuer"]["secret"])
    asset = Asset("USDC", issuer.public_key)

    # --- the limit rules, on the approved quote and on a quote that breaks them
    approved = limits_check(QUOTE)
    rejected = limits_check(QUOTE, rate="15000.00")
    record("limit rules: sender caps the fee, recipient sets the floor on net", {
        "approved_quote": approved,
        "counter_example_rate_15000": rejected,
        "note": "when either limit fails the app shows the gap and refuses to lock; nothing is created on chain",
    })
    if not approved["allowed"]:
        raise RuntimeError("approved quote failed its own limit check")

    # --- the quote the recipient approved, hashed
    expires_at = now() + timedelta(hours=QUOTE["quote_ttl_hours"])
    quote = dict(QUOTE)
    quote["expires_at"] = iso(expires_at)
    quote["sender"] = sender.public_key
    quote["recipient"] = recipient.public_key
    quote["asset"] = "USDC:%s" % issuer.public_key
    digest = quote_hash(quote)
    record("quote approved by the recipient", {
        "quote": quote,
        "canonical_form": canonical_quote(quote),
        "sha256": digest,
    })

    # --- lock the funds with the quote hash inside the same transaction
    lock = submit(sender, [CreateClaimableBalance(
        asset=asset, amount=quote["net_usdc"],
        claimants=escrow_claimants(recipient.public_key, sender.public_key, expires_at),
    )], memo_hash=bytes.fromhex(digest))
    bal = find_new(recipient.public_key, "%.7f" % float(quote["net_usdc"]))
    log_tx("lock with the quote hash in the tx memo", lock["hash"])
    st = state()
    st["quote"] = {
        "quote": quote, "sha256": digest, "balance_id": bal["id"],
        "lock_tx": lock["hash"], "expires_at": iso(expires_at),
    }
    save_json(STATE_PATH, st)

    # --- verify: read the balance, read the tx that created it, recompute the hash
    tx = server.transactions().transaction(lock["hash"]).call()
    memo_hash_on_chain = tx.get("memo")
    if tx.get("memo_type") == "hash":
        memo_hash_on_chain = base64.b64decode(memo_hash_on_chain).hex()
    recomputed = quote_hash(json.loads(canonical_quote(quote)))
    record("quote is locked in the same transaction that locked the money", {
        "balance": {"amount": bal["amount"], "asset": bal["asset"],
                    "claimants": bal["claimants"], **balance_link(bal["id"])},
        "memo_type_on_chain": tx.get("memo_type"),
        "memo_hash_on_chain": memo_hash_on_chain,
        "sha256_of_published_quote": recomputed,
        "match": memo_hash_on_chain == recomputed,
        **tx_link(lock["hash"]),
    })


# ------------------------------------------------------------------ stage 4


def stage4():
    st = state()
    sender = Keypair.from_secret(st["sender"]["secret"])
    recipient = Keypair.from_secret(st["recipient"]["secret"])
    issuer = Keypair.from_secret(st["issuer"]["secret"])
    asset = Asset("USDC", issuer.public_key)

    net = float(st["quote"]["quote"]["net_usdc"])
    cash_leg = round(net * 0.6, 2)
    stable_leg = round(net - cash_leg, 2)
    plan = {
        "shipment_net_usdc": "%.2f" % net,
        "legs": [
            {"leg": 1, "channel": "cash_pickup", "amount_usdc": "%.7f" % cash_leg,
             "percent": 60},
            {"leg": 2, "channel": "keep_usdc", "amount_usdc": "%.7f" % stable_leg,
             "percent": 40},
        ],
        "note": "recipient chose the split; both legs are created in one atomic transaction",
    }
    digest = hashlib.sha256(canonical_quote(plan).encode()).hexdigest()

    deadline = datetime.strptime(st["quote"]["expires_at"], "%Y-%m-%dT%H:%M:%SZ").replace(
        tzinfo=timezone.utc)
    ops = [
        CreateClaimableBalance(
            asset=asset, amount=leg["amount_usdc"],
            claimants=escrow_claimants(recipient.public_key, sender.public_key, deadline),
        )
        for leg in plan["legs"]
    ]
    split = submit(sender, ops, memo_hash=bytes.fromhex(digest))
    log_tx("split payout: two legs in one transaction", split["hash"])
    fresh = [r for r in new_balances(recipient.public_key) if r["amount"] in
             (leg["amount_usdc"] for leg in plan["legs"])]
    legs = {r["amount"]: r["id"] for r in fresh}
    st = state()
    st["split"] = {"plan": plan, "sha256": digest, "tx": split["hash"], "legs": legs}
    save_json(STATE_PATH, st)
    record("split payout created: two legs, one transaction", {
        "plan": plan,
        "plan_sha256": digest,
        "legs_found_on_chain": legs,
        **tx_link(split["hash"]),
    })

    # --- claim both legs in one transaction
    before = asset_balance(recipient.public_key, "USDC")
    claim_ops = [ClaimClaimableBalance(balance_id=bid) for bid in legs.values()]
    claim = submit(recipient, claim_ops, memo_text="pf-claim-split")
    log_tx("recipient claims both legs in one transaction", claim["hash"])
    record("recipient claimed both legs at once", {
        "recipient_usdc_before": before,
        "recipient_usdc_after": asset_balance(recipient.public_key, "USDC"),
        "legs": {bid: read_balance(bid) for bid in legs.values()},
        **tx_link(claim["hash"]),
    })


# ------------------------------------------------------------------ stage 5


def stage5():
    st = state()
    sender = Keypair.from_secret(st["sender"]["secret"])
    recipient = Keypair.from_secret(st["recipient"]["secret"])
    issuer = Keypair.from_secret(st["issuer"]["secret"])
    if "sponsor" in st:
        sponsor = Keypair.from_secret(st["sponsor"]["secret"])
    else:
        sponsor = Keypair.random()
        fund(sponsor.public_key)
        st = state()
        st["sponsor"] = {"public": sponsor.public_key, "secret": sponsor.secret}
        save_json(STATE_PATH, st)
    asset = Asset("USDC", issuer.public_key)

    # a fresh balance for the sponsored claim
    deadline = now() + timedelta(hours=2)
    res = submit(sender, [CreateClaimableBalance(
        asset=asset, amount="12.0000000",
        claimants=escrow_claimants(recipient.public_key, sender.public_key, deadline),
    )], memo_text="pf-lock-sponsor")
    bal = find_new(recipient.public_key, "12.0000000")
    log_tx("lock 12 USDC for the sponsored claim test", res["hash"])

    # inner tx: signed by the recipient only, base fee paid by the sponsor via fee bump
    account = server.load_account(recipient.public_key)
    inner = TransactionBuilder(
        source_account=account, network_passphrase=NETWORK, base_fee=BASE_FEE
    ).set_timeout(180).append_operation(
        ClaimClaimableBalance(balance_id=bal["id"])
    ).add_text_memo("pf-sponsored-claim").build()
    inner.sign(recipient)

    fee_bump = FeeBumpTransaction(
        fee_source=sponsor.public_key,
        fee=BASE_FEE * 2,
        inner_transaction_envelope=inner,
    )
    envelope = FeeBumpTransactionEnvelope(transaction=fee_bump, network_passphrase=NETWORK)
    envelope.sign(sponsor)
    fee_bump = envelope

    sponsor_before = xlm_balance(sponsor.public_key)
    recipient_before = (xlm_balance(recipient.public_key), asset_balance(recipient.public_key, "USDC"))
    res_bump = server.submit_transaction(fee_bump)
    log_tx("sponsored claim: fee-bump paid by a third account", res_bump["hash"])
    record("claim with the fee paid by someone else", {
        "inner_tx_signed_by": "recipient only",
        "fee_source": sponsor.public_key,
        "sponsor_xlm_before": sponsor_before,
        "sponsor_xlm_after": xlm_balance(sponsor.public_key),
        "recipient_before": {"xlm": recipient_before[0], "usdc": recipient_before[1]},
        "recipient_after": {"xlm": xlm_balance(recipient.public_key),
                            "usdc": asset_balance(recipient.public_key, "USDC")},
        "balance_after_claim": read_balance(bal["id"]),
        **tx_link(res_bump["hash"]),
    })


if __name__ == "__main__":
    cmd = sys.argv[1]
    try:
        globals()[cmd]()
    except Exception:
        import traceback

        lg = log()
        lg.setdefault("crashed", []).append({"stage": cmd, "at": iso(now()),
                                            "traceback": traceback.format_exc()})
        save_json(LOG_PATH, lg)
        raise
