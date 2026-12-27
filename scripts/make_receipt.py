#!/usr/bin/env python3
"""Build a signed payout receipt for a claim or a reclaim that already settled.

The recipient's passkey signs a canonical payload. Everything the receipt claims can be checked
by anyone against the escrow's own state and the ledger, with scripts/verify_receipt.py.
"""
import hashlib
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import p3_account as m
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric import utils as ecutils
from stellar_sdk import Address, Keypair, StrKey

ESCROW = os.environ.get("PF_ESCROW", "CA7HPFOADHANYKL2W5KWGRD57VMRAATDMWA4SNM77UCS6R54ZTUMQWMP")

# No default payment and no default transaction: a receipt built from a remembered payment is how
# the old escrow and payment 9 ended up baked into this script. Ask for both.
if len(sys.argv) < 2:
    print("usage: python3 scripts/make_receipt.py <payment id> <claim or reclaim tx hash> [claim|reclaim]")
    print("       PF_ESCROW overrides the escrow contract; the default is the canonical v2 escrow.")
    raise SystemExit(2)
PAYMENT_ID = int(sys.argv[1])
CLAIM_TX = sys.argv[2] if len(sys.argv) > 2 else None
if CLAIM_TX is None:
    print("a settlement transaction hash is required: use the one Track shows for that payment,")
    print("python3 scripts/make_receipt.py %d <claim or reclaim tx hash> [claim|reclaim]" % PAYMENT_ID)
    raise SystemExit(2)

# Which way the payment settled. The escrow has two: claim, before the deadline, and reclaim, after
# it. The receipt has to say which one happened, or it names the wrong transaction.
KIND = (sys.argv[3] if len(sys.argv) > 3 else "claim").strip().lower()
if KIND not in ("claim", "reclaim"):
    print("the settlement kind is claim or reclaim, not %r" % KIND)
    raise SystemExit(2)


def strkey(value):
    """The address as a string. sc.to_native can hand back an Address object, and str() on that
    is not the strkey a verifier expects."""
    if isinstance(value, str):
        return value
    if isinstance(value, (bytes, bytearray)):
        return StrKey.encode_contract(bytes(value))
    inner = getattr(value, "address", None)          # stellar_sdk.Address keeps the strkey here
    if isinstance(inner, str):
        return inner
    try:
        return Address(value).address
    except Exception:
        return str(value)


def read_escrow(pid):
    """The escrow's own record of the payment, which is where the token contract lives."""
    account = m.server.load_account(m.SOURCE["public"])
    op = m.contract_op(ESCROW, "read_payment", [m.U64(pid)])
    tx = (m.TransactionBuilder(account, base_fee=1000, network_passphrase=m.NPASS)
          .append_operation(op).set_timeout(60).build())
    sim = m.server.simulate_transaction(tx)
    if getattr(sim, "error", None):
        raise SystemExit("read_payment failed: %s" % str(sim.error)[:300])
    return m.sc.to_native(m.sim_retval(sim))


def canonical(payload):
    return json.dumps(payload, sort_keys=True, separators=(",", ":")).encode()


def main():
    m.ESCROW = ESCROW
    state = m.load_json(m.KEYS_PATH, {})
    keys = {n: Keypair.from_secret(state[n]["secret"]) for n in ("relayer",)}
    m.SOURCE["public"] = keys["relayer"].public_key
    passkey = m.Passkey.from_pem(state["passkey"]["pem"], state["passkey"]["credential_id"])

    view = m.payment_view(PAYMENT_ID)
    tx = m.http_json("%s/transactions/%s" % (m.HORIZON, CLAIM_TX))
    record = read_escrow(PAYMENT_ID)
    asset_code = os.environ.get("PF_ASSET_CODE", "PFT")
    asset_issuer = os.environ.get("PF_ASSET_ISSUER", "")
    payload = {
        "kind": "payoutfirst.receipt.v2",
        "network": "testnet",
        "escrow": ESCROW,
        "account": state["account_contract"],
        "payment_id": PAYMENT_ID,
        "quote_hash": view["quote_hash"] if isinstance(view["quote_hash"], str) else view["quote_hash"].hex(),
        "net": str(view["net_amount"]),
        "fee": str(view["fee"]),
        "payout_address": view["dest"] if isinstance(view["dest"], str) else str(view["dest"]),
        # The escrow records the payout id the lock was bound to; the muxed id on the destination is a
        # different number and is usually zero. A receipt that carried the muxed id named 0 for a
        # payment whose escrow record says 1336471718852391197, and verify_receipt refused it.
        "payout_id": str(record.get("payout_id") or view.get("dest_muxed_id") or "") if (record.get("payout_id") or view.get("dest_muxed_id")) else "",
        "legs": [
            {"to": leg["to"] if isinstance(leg["to"], str) else str(leg["to"]),
             "bps": int(leg["bps"])}
            for leg in (view.get("legs") or [])
        ],
        "channel": view["route"],
        # v2: the asset is named in full and the token contract is the chain's own record of it
        "asset": asset_code + (":" + asset_issuer if asset_issuer else ""),
        "token": strkey(record["token"]),
        "settlement_kind": KIND,
        "settlement_tx": CLAIM_TX,
        "settlement_ledger": int(tx["ledger"]),
        "ledger_time": int(tx["created_at"].replace("-", "").replace(":", "").replace("T", "").replace("Z", "")[:14])
        if False else 0,

        "settlement_closed_at": tx["created_at"],
    }
    # claim_closed_at is the key the receipt page reads today; a reclaim is not a claim, so it
    # carries only settlement_closed_at and its kind says which way the money moved.
    if KIND == "claim":
        payload["claim_closed_at"] = tx["created_at"]
    payload.pop("ledger_time")
    digest = hashlib.sha256(canonical(payload)).digest()
    der = passkey.private_key.sign(digest, ec.ECDSA(ecutils.Prehashed(hashes.SHA256())))
    r, s = ecutils.decode_dss_signature(der)
    half = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551 // 2
    if s > half:
        s = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551 - s
    receipt = {
        "payload": payload,
        "signature": (r.to_bytes(32, "big") + s.to_bytes(32, "big")).hex(),
        "signer_public_key": passkey.public_key_uncompressed().hex(),
        "signer_kind": "passkey P-256 (secp256r1), ECDSA over sha256 of the canonical payload",
        "canonicalization": "json.dumps(payload, sort_keys=True, separators=(',', ':'))",
    }
    path = os.path.join(m.ROOT, "evidence", "receipt-%d-v2.json" % PAYMENT_ID)
    m.save_json(path, receipt)
    print(json.dumps(payload, indent=2))
    print("wrote", path)


if __name__ == "__main__":
    main()
