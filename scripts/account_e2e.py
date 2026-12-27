#!/usr/bin/env python3
"""Lock one payment to a policy account and settle it, on testnet, end to end.

The account contract this repository deploys authorises nothing but two escrow calls, and it
authorises them with a passkey assertion: `lock`, where the account co-signs the quote as the
recipient, and `claim_to`, the single settlement path. This script drives both against the deployed
escrow, so the whole path can be reproduced by anyone holding the same three things the page's steps
01-03 produce: a deployed account, the passkey that account was built with, and a funded sender.

Usage:

  python3 scripts/account_e2e.py \
      --account C... \
      --passkey-pem ./passkey.pem \
      --credential-id <base64url credential id> \
      --sender-secret-file ./sender.secret \
      --relayer-secret-file ./relayer.secret \
      --dest G... \
      [--net 1000000] [--token C...] [--escrow C...] \
      [--origin https://payoutfirst.pages.dev] [--rp-id payoutfirst.pages.dev]

No key material lives in this file. Every secret is read from a file you point at.

This script does not use the passkey a browser makes in /account.html step 01: a browser passkey
cannot be exported, so its private key is not available to any script. The passkey PEM here is the
private key of the credential the account's `signer` already holds, which means the account has to
have been deployed with that same passkey - the script reads the account's signer first and stops,
before locking anything, if the PEM it was given is not that key.

Requirements: python3 with `stellar-sdk` and `cryptography` installed (the same two the other
scripts in this directory use), and network access to Soroban RPC testnet.

Exit codes: 0 when the lock and the claim both succeeded, 1 when either step failed. Each step
prints one JSON line on stdout, with the transaction hash, the ledger and the contract error when
there is one.
"""
import argparse
import hashlib
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import p3_account as m
from stellar_sdk import Keypair, TransactionBuilder, scval as sc

DEFAULT_ESCROW = "CA7HPFOADHANYKL2W5KWGRD57VMRAATDMWA4SNM77UCS6R54ZTUMQWMP"
DEFAULT_TOKEN = "CBON6ENOEJVAR57UDUDMRWR5VMP6V5CYPXAC2SZ7HBPMTWAXX3ASLK6C"
DEFAULT_ORIGIN = "https://payoutfirst.pages.dev"
DEFAULT_RP_ID = "payoutfirst.pages.dev"


def read_secret(path):
    """A Stellar secret key out of a file, with the file's whitespace trimmed."""
    with open(path) as f:
        return f.read().strip()


def read_account_signer(account):
    """The public key the account verifies assertions against, read with a read-only call."""
    op = m.contract_op(account, "signer", [])
    tx = (TransactionBuilder(m.server.load_account(m.SOURCE["public"]), base_fee=1000,
                             network_passphrase=m.NPASS).append_operation(op).set_timeout(60).build())
    sim = m.server.simulate_transaction(tx)
    if getattr(sim, "error", None):
        return None
    value = m.sim_retval(sim)
    return bytes(sc.to_native(value)).hex() if value is not None else None


def main():
    p = argparse.ArgumentParser(description="Lock and settle one payment through a policy account.")
    p.add_argument("--account", required=True, help="the deployed policy account (C...)")
    p.add_argument("--passkey-pem", required=True, help="PEM private key of the account's passkey")
    p.add_argument("--credential-id", required=True, help="base64url credential id of that passkey")
    p.add_argument("--sender-secret-file", required=True, help="file holding the sender's secret key")
    p.add_argument("--relayer-secret-file", required=True, help="file holding the relayer's secret key")
    p.add_argument("--dest", required=True, help="the address the payment is locked to and paid to")
    p.add_argument("--net", type=int, default=1000000, help="net amount in token stroops (default 0.1 PFT)")
    p.add_argument("--token", default=DEFAULT_TOKEN, help="token contract the escrow moves")
    p.add_argument("--escrow", default=DEFAULT_ESCROW, help="the escrow the account may call")
    p.add_argument("--origin", default=DEFAULT_ORIGIN, help="origin the account was deployed with")
    p.add_argument("--rp-id", default=DEFAULT_RP_ID, help="relying party the account was deployed with")
    args = p.parse_args()

    m.ESCROW = args.escrow
    m.ORIGIN = args.origin
    m.RP_ID = args.rp_id
    sender = Keypair.from_secret(read_secret(args.sender_secret_file))
    relayer = Keypair.from_secret(read_secret(args.relayer_secret_file))
    m.SOURCE["public"] = relayer.public_key

    with open(args.passkey_pem) as f:
        pem = f.read()
    passkey = m.Passkey.from_pem(pem, args.credential_id)
    stored = read_account_signer(args.account)
    if stored and stored.lower() != passkey.public_key_uncompressed().hex():
        print(json.dumps({"step": "preflight", "error": "this passkey is not the account's signer",
                          "account": args.account, "account_signer": stored}), flush=True)
        return 1

    tag = "e2e-%d" % int(time.time())
    quote = hashlib.sha256(tag.encode()).digest()
    payout_id = int.from_bytes(hashlib.sha256((tag + "-pid").encode()).digest()[:8], "big") >> 1
    legs = m.VEC([m.STRUCT({"bps": m.U32(10000), "min_net": m.I128(0), "to": m.A(args.dest)})])
    lock_args = [
        m.A(sender.public_key), m.A(args.account), m.A(args.token), m.I128(args.net), m.SYM("bank"),
        m.BYTES(quote), m.U64(int(time.time()) + 3600), legs, m.muxed_scval(args.dest, 0),
        m.I128(0), m.U64(payout_id or 1),
    ]
    lock = m.send_passkey(m.contract_op(m.ESCROW, "lock", lock_args), sender, passkey, args.account,
                          label="lock " + tag)
    print(json.dumps({"step": "lock", "status": lock.get("status"), "tx": lock.get("tx_hash"),
                      "ledger": lock.get("ledger"), "explorer": lock.get("explorer"),
                      "simulation_error": lock.get("simulation_error"), "error": lock.get("error")}), flush=True)
    if "SUCCESS" not in str(lock.get("status")):
        return 1

    pid = int(sc.to_native(lock["sim_retval"]))
    view = m.payment_view(pid)
    claim_args = [
        m.U64(pid), m.muxed_scval(args.dest, 0), m.BYTES(bytes.fromhex(view["quote_hash"])),
        m.I128(int(view["net_amount"])), m.I128(int(view["fee"])), m.U64(int(view["expiry"])),
        legs, m.A(args.token), m.U64(payout_id or 1),
    ]
    claim = m.send_passkey(m.contract_op(m.ESCROW, "claim_to", claim_args), relayer, passkey,
                           args.account, label="claim " + tag)
    print(json.dumps({"step": "claim", "payment": pid, "status": claim.get("status"),
                      "tx": claim.get("tx_hash"), "ledger": claim.get("ledger"),
                      "explorer": claim.get("explorer"), "simulation_error": claim.get("simulation_error"),
                      "error": claim.get("error")}), flush=True)
    return 0 if "SUCCESS" in str(claim.get("status")) else 1


if __name__ == "__main__":
    sys.exit(main())
