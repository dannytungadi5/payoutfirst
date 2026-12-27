#!/usr/bin/env python3
"""Jalur B - one settlement through the recipient's policy account, and the receipt it earns.

The escrow pays the recipient's *account contract*, not a bare key: the account holds the P-256
signer, checks the origin and the destination, and its own policy decides what it will accept. This
script locks a payment to that account on B's escrow, settles it with the account's passkey, and
writes the v2 receipt for the settlement it just made.

    PAYOUTFIRST_B_KEYS=... PAYOUTFIRST_B_POLICY_STATE=... python3 scripts/p3_b_claim.py
"""
import hashlib
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import p3_account as m
from stellar_sdk import Keypair

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
KEYS_PATH = os.environ.get("PAYOUTFIRST_B_KEYS", "/downloads/payoutfirst-jalur-b-keys-final.json")
POLICY_PATH = os.environ.get("PAYOUTFIRST_B_POLICY_STATE", "/tmp/payoutfirst-b-policy.json")
ESCROW = os.environ.get("PAYOUTFIRST_B_ESCROW", "CA7HPFOADHANYKL2W5KWGRD57VMRAATDMWA4SNM77UCS6R54ZTUMQWMP")
NET = 20_000_000  # 2.00 PFT


def main():
    exported = json.load(open(KEYS_PATH))
    wallets = {w["name"]: w for w in exported["wallets"]}
    policy = json.load(open(POLICY_PATH))
    escrow = ESCROW
    account_id = policy["account_contract"]
    token = exported["contracts"]["token"]
    dest = wallets["payout-destination"]["public_key"]
    sender = Keypair.from_secret(wallets["sender"]["secret_key"])
    relayer = Keypair.from_secret(wallets["relayer"]["secret_key"])

    m.ESCROW = escrow
    # The account was deployed with B's origin, so the passkey assertion has to be made for it:
    # an assertion built for another origin is exactly what the account is there to refuse.
    m.ORIGIN = policy.get("origin") or "https://payoutfirst-b-staging.pages.dev"
    m.RP_ID = policy.get("rp_id") or "payoutfirst-b-staging.pages.dev"
    m.SOURCE["public"] = relayer.public_key
    passkey = m.Passkey.from_pem(policy["passkey"]["pem"], policy["passkey"]["credential_id"])
    keys = {"sender": sender, "relayer": relayer}

    # 1. lock, with the account co-signing as the recipient
    tag = "p3b-%d" % int(time.time())
    quote = hashlib.sha256(tag.encode()).digest()
    payout_id = int.from_bytes(hashlib.sha256((tag + "-pid").encode()).digest()[:8], "big") >> 1
    deadline = int(time.time()) + 3600
    legs = m.VEC([m.STRUCT({"bps": m.U32(10000), "min_net": m.I128(0), "to": m.A(dest)})])
    lock_args = [m.A(sender.public_key), m.A(account_id), m.A(token), m.I128(NET), m.SYM("bank"),
                 m.BYTES(quote), m.U64(deadline), legs, m.muxed_scval(dest, 0),
                 m.I128(0), m.U64(payout_id)]
    out = m.send_passkey(m.contract_op(escrow, "lock", lock_args), sender, passkey, account_id, label="lock")
    if out.get("status") is None or out.get("simulation_error"):
        print(json.dumps({"step": "lock", "failed": out}, indent=1))
        return 1
    pid = int(m.sc.to_native(out["sim_retval"]))
    print(json.dumps({"payment_id": pid, "lock_tx": out.get("tx_hash")}))

    # 2. claim, signed by the account's passkey
    view = m.payment_view(pid)
    # The legs in a claim must be the legs in the lock, field for field: the same builder builds
    # both, so a missing field cannot quietly turn into a legs mismatch (contract error 17).
    claim_args = [m.U64(pid), m.muxed_scval(dest, 0), m.BYTES(bytes.fromhex(view["quote_hash"])),
                  m.I128(int(view["net_amount"])), m.I128(int(view["fee"])), m.U64(int(view["expiry"])),
                  legs, m.A(token), m.U64(payout_id)]
    claim = m.send_passkey(m.contract_op(escrow, "claim_to", claim_args), relayer, passkey, account_id,
                           label="claim")
    print(json.dumps({"step": "claim", "status": claim.get("status"), "tx": claim.get("tx_hash"),
                      "error": claim.get("simulation_error")}))
    if claim.get("status") is None:
        return 1

    tx = m.http_json("%s/transactions/%s" % (m.HORIZON, claim["tx_hash"]))
    payload = {
        "kind": "payoutfirst.receipt.v2", "network": "testnet", "escrow": escrow,
        "account": account_id, "payment_id": pid, "quote_hash": view["quote_hash"],
        "net": str(view["net_amount"]), "fee": str(view["fee"]),
        "payout_address": dest, "payout_id": str(view.get("payout_id") or payout_id),
        "legs": [{"to": dest, "bps": 10000, "min_net": "0"}],
        "channel": "bank", "asset": exported["contracts"]["asset"], "token": token,
        "settlement_kind": "claim", "settlement_tx": claim["tx_hash"],
        "settlement_ledger": int(tx["ledger"]), "claim_closed_at": tx["created_at"],
        "lock_tx": out["tx_hash"], "lock_ledger": int(m.http_json("%s/transactions/%s" % (m.HORIZON, out["tx_hash"]))["ledger"]),
    }
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode()
    digest = hashlib.sha256(canonical).digest()
    from cryptography.hazmat.primitives import hashes as ch
    from cryptography.hazmat.primitives.asymmetric import ec as ec2, utils as eu
    der = passkey.private_key.sign(digest, ec2.ECDSA(eu.Prehashed(ch.SHA256())))
    r, s = eu.decode_dss_signature(der)
    half = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551 // 2
    if s > half:
        s = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551 - s
    receipt = {"payload": payload, "signature": (r.to_bytes(32, "big") + s.to_bytes(32, "big")).hex(),
               "signer_public_key": passkey.public_key_uncompressed().hex(),
               "signer_kind": "secp256r1-webauthn", "canonicalization": "json-sorted-sha256"}
    path = os.path.join(ROOT, "evidence", "receipt-%d-v2.json" % pid)
    json.dump(receipt, open(path, "w"), indent=2)
    print(json.dumps({"receipt": path, "payment_id": pid, "claim_tx": claim["tx_hash"]}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
