#!/usr/bin/env python3
"""Jalur B - the recipient's policy account, deployed against B's own escrow.

The account is the recipient's side of the floor: it holds the P-256 signer, it checks the origin
the signature was made for, and it refuses a settlement to a destination it was not told about.
This script deploys that account for B and nothing else. It never touches jalur A's escrow,
accounts or keys: the escrow id, the origin and the wallets all come from B's own key export.

    PAYOUTFIRST_B_KEYS=/path/to/payoutfirst-jalur-b-keys.json \
    PAYOUTFIRST_B_POLICY_STATE=/tmp/payoutfirst-b-policy.json \
    python3 scripts/p3_b_account.py
"""

import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import p3_account as base
from stellar_sdk import Keypair

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
KEYS_PATH = os.environ.get("PAYOUTFIRST_B_KEYS", "/downloads/payoutfirst-jalur-b-keys-final.json")
STATE_PATH = os.environ.get("PAYOUTFIRST_B_POLICY_STATE", "/tmp/payoutfirst-b-policy.json")
ESCROW = os.environ.get("PAYOUTFIRST_B_ESCROW", "")

# The account's own policy: what it may pay, and how much per period. These are the numbers the
# contract enforces on chain, not a display value.
LIMIT = 2_000_000_000  # 200.00 PFT per period
PERIOD_LEN = 86_400


def load_keys():
    exported = json.load(open(KEYS_PATH))
    wallets = {w["name"]: w for w in exported["wallets"]}
    signer = exported["passkey_signer"]
    escrow = ESCROW or exported["contracts"]["escrow"]
    return exported, wallets, signer, escrow


def main():
    exported, wallets, signer, escrow = load_keys()
    if not escrow.startswith("C"):
        raise SystemExit("no escrow to bind this account to")

    base.ESCROW = escrow
    base.ORIGIN = signer["origin"]
    base.RP_ID = signer["rp_id"]
    base.LIMIT = LIMIT
    base.PERIOD_LEN = PERIOD_LEN
    base.WASM = os.path.join(ROOT, "contracts", "account", "target", "wasm32v1-none", "release",
                             "payoutfirst_account.wasm")
    base.KEYS_PATH = STATE_PATH

    state = {
        "passkey": {"pem": signer["private_key_pem"], "credential_id": signer["credential_id"]},
        "escrow": escrow,
        "origin": base.ORIGIN,
        "rp_id": base.RP_ID,
    }
    keys = {
        "relayer": Keypair.from_secret(wallets["relayer"]["secret_key"]),
        "dest_allowed": Keypair.from_secret(wallets["payout-destination"]["secret_key"]),
    }
    account_id = base.deploy_account(keys, state)

    state["account_contract"] = account_id
    state["allowlist"] = [wallets["payout-destination"]["public_key"]]
    state["limit"] = LIMIT
    state["period_seconds"] = PERIOD_LEN
    with open(STATE_PATH, "w") as fh:
        json.dump(state, fh, indent=2)
    print(json.dumps({"account_contract": account_id, "escrow": escrow, "origin": base.ORIGIN,
                      "wasm_hash": state.get("wasm_hash")}, indent=2))


if __name__ == "__main__":
    main()
