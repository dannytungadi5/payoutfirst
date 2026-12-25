#!/usr/bin/env python3
"""P3 against the current escrow: deploy the account, lock four payments, run the cases.

Prints one line per case and writes evidence/auth-accounts.json.
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import p3_account as m
from stellar_sdk import Keypair, TransactionBuilder

ESCROW = "CDXKQBSUSJERRAGKD4234O34GEANAFML7JKGUNBBNUB4LIMDVPM746SA"
m.ESCROW = ESCROW


def simulate_error(pid, to_addr, ref, passkey, account_id):
    """What the call returns in simulation: the contract error code, without submitting."""
    view = m.payment_view(pid)
    args = [m.U64(pid), m.muxed_scval(to_addr, ref), m.BYTES(bytes.fromhex(view["quote_hash"])),
            m.I128(int(view["net_amount"])), m.I128(int(view["fee"])), m.U64(int(view["expiry"])),
            m.legs_scval(view.get("legs") or [])]
    op = m.contract_op(ESCROW, "claim_to", args)
    acct = m.server.load_account(m.SOURCE["public"])
    tx = (m.TransactionBuilder(acct, base_fee=1000, network_passphrase=m.NPASS)
          .append_operation(op).set_timeout(60).build())
    sim = m.server.simulate_transaction(tx)
    entries = []
    for result in sim.results or []:
        entries.extend(getattr(result, "auth", None) or [])
    op.auth = m.sign_account_entries(entries, passkey, account_id)
    tx = (m.TransactionBuilder(m.server.load_account(m.SOURCE["public"]), base_fee=1000,
                               network_passphrase=m.NPASS).append_operation(op).set_timeout(60).build())
    sim = m.server.simulate_transaction(tx)
    return {"simulation_error": str(sim.error)[:200] if getattr(sim, "error", None) else None,
            **m.contract_error_from_events(getattr(sim, "events", None))}


def main():
    state = m.load_json(m.KEYS_PATH, {})
    keys = {n: Keypair.from_secret(state[n]["secret"])
            for n in ("relayer", "sender", "issuer", "dest_allowed", "dest_blocked")}
    m.SOURCE["public"] = keys["relayer"].public_key
    state["escrow"] = ESCROW
    m.save_json(m.KEYS_PATH, state)

    account_id = m.deploy_account(keys, state)
    print("ACCOUNT", account_id)
    state = m.load_json(m.KEYS_PATH, {})
    passkey = m.Passkey.from_pem(state["passkey"]["pem"], state["passkey"]["credential_id"])

    locks = {}
    for name, net, ref, dest in (
        ("passkey_claim", 10_0000000, 2001, keys["dest_allowed"].public_key),
        ("not_allowlisted", 2_0000000, 2002, keys["dest_blocked"].public_key),
        ("period_limit", 15_0000000, 2003, keys["dest_allowed"].public_key),
        ("zero_xlm", 3_0000000, 2004, keys["dest_allowed"].public_key),
    ):
        pid, out = m.lock_payment(keys, state, state["token"], net, name, dest, ref)
        locks[name] = {"payment_id": pid, "tx": out.get("tx_hash"),
                       "destination": dest, "payout_id": ref, "net": net,
                       "error": out.get("simulation_error")}
        print("LOCK", name, pid, out.get("tx_hash"), out.get("simulation_error"))

    evidence = {
        "network": "testnet", "recorded_at": m.now_iso(),
        "escrow_contract": ESCROW, "token_contract": m.TOKEN,
        "origin": m.ORIGIN, "rp_id": m.RP_ID,
        "account_contract": account_id,
        "deploy_tx": state.get("deploy_tx"),
        "setup": "the account's constructor runs inside the deploy transaction, so there is no separate init call",
        "passkey": {"credential_id": passkey.credential_id,
                    "public_key_uncompressed": passkey.public_key_uncompressed().hex(),
                    "curve": "secp256r1 (P-256)",
                    "verified_by": "__check_auth: WebAuthn assertion, challenge = base64url(payload hash)"},
        "policy": {"allowlist": [keys["dest_allowed"].public_key], "limit": m.LIMIT,
                   "period_seconds": m.PERIOD_LEN, "reset_clock": "env.ledger().timestamp()"},
        "accounts": {n: kp.public_key for n, kp in keys.items()},
        "locks": locks, "cases": [],
    }
    cases = evidence["cases"]

    def add(name, out, extra=None):
        entry = {"case": name, "at": m.now_iso(), "tx_hash": out.get("tx_hash"),
                 "explorer": ("https://stellar.expert/explorer/testnet/tx/%s" % out["tx_hash"])
                 if out.get("tx_hash") else None,
                 "ledger": out.get("ledger"), "status": out.get("status")}
        for key in ("simulation_error", "contract_error", "contract_error_name"):
            if out.get(key):
                entry[key] = out[key]
        if extra:
            entry.update(extra)
        cases.append(entry)
        m.save_json(m.EVIDENCE_PATH, evidence)
        print("CASE", json.dumps(entry))
        return out

    ok = m.claim(keys, state, passkey, locks["passkey_claim"]["payment_id"],
                 keys["dest_allowed"].public_key, 2001, "claim with passkey")
    add("claim accepted with a passkey signature", ok,
        {"payment_id": locks["passkey_claim"]["payment_id"],
         "destination": keys["dest_allowed"].public_key, "payout_id": 2001})
    reuse = ok.get("prepared")

    denied = m.claim(keys, state, passkey, locks["not_allowlisted"]["payment_id"],
                     keys["dest_blocked"].public_key, 2002, "claim to a destination not on the allowlist",
                     reuse=reuse)
    why = simulate_error(locks["not_allowlisted"]["payment_id"], keys["dest_blocked"].public_key,
                         2002, passkey, account_id)
    add("claim refused by the account, destination not on the allowlist", denied,
        {"payment_id": locks["not_allowlisted"]["payment_id"],
         "destination": keys["dest_blocked"].public_key,
         "note": "the escrow accepted this destination because it is the one locked for the payment; "
                 "the account refused it", **why})

    over = m.claim(keys, state, passkey, locks["period_limit"]["payment_id"],
                   keys["dest_allowed"].public_key, 2003, "claim over the period limit", reuse=reuse)
    why_limit = simulate_error(locks["period_limit"]["payment_id"], keys["dest_allowed"].public_key,
                               2003, passkey, account_id)
    add("claim refused over the period limit", over,
        {"payment_id": locks["period_limit"]["payment_id"], "spent_so_far": 10_0000000,
         "note": "the on-chain transaction is the hash; the contract error code comes from simulation, "
                 "because failed Soroban transactions do not carry diagnostic events", **why_limit})

    relayer_before = m.xlm_balance(keys["relayer"].public_key)
    account_before = m.xlm_balance(account_id)
    zero = m.claim(keys, state, passkey, locks["zero_xlm"]["payment_id"],
                   keys["dest_allowed"].public_key, 2004, "claim from a zero-XLM account")
    add("claim from an account with no XLM, fee paid by the relayer", zero,
        {"payment_id": locks["zero_xlm"]["payment_id"],
         "account_xlm_before": account_before, "account_xlm_after": m.xlm_balance(account_id),
         "relayer_xlm_before": relayer_before,
         "relayer_xlm_after": m.xlm_balance(keys["relayer"].public_key)})

    m.save_json(m.EVIDENCE_PATH, evidence)
    print("wrote", m.EVIDENCE_PATH)


if __name__ == "__main__":
    main()
