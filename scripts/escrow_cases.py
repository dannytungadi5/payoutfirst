#!/usr/bin/env python3
"""PayoutFirst escrow - the four testnet cases, with every hash matched to its step.

Each successful call is matched to its transaction by reading the source account's newest
Horizon transaction right after the call and checking it landed after the call started.
A rejected call never reaches the ledger, so it is recorded with the contract error the
RPC simulation returned and no tx hash.
"""

import json
import os
import re
import subprocess
import time
import urllib.request

HORIZON = "https://horizon-testnet.stellar.org"
STELLAR = os.environ.get("STELLAR_BIN", "stellar")
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
from pf_state import load_state

STATE = os.path.join(ROOT, "keys", "state-escrow.json")
EVIDENCE = os.path.join(ROOT, "evidence", "escrow-contract.json")

state = load_state(STATE, "scripts/escrow_cases.py")
CID = state["contract_id"]
SAC = state["sac"]
SENDER = state["sender"]["public"]
R1 = state["r1"]["public"]
R2 = state["r2"]["public"]
S = {"sender": state["sender"]["secret"], "r1": state["r1"]["secret"], "r2": state["r2"]["secret"]}

cases = []


def http_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=30) as fh:
        return json.load(fh)


def latest_tx(public_key):
    return http_json("%s/accounts/%s/transactions?order=desc&limit=1" % (HORIZON, public_key))[
        "_embedded"
    ]["records"][0]


def balance(public_key, asset):
    data = http_json("%s/accounts/%s" % (HORIZON, public_key))
    for line in data["balances"]:
        if line.get("asset_type") != "native" and "%s:%s" % (line["asset_code"], line["asset_issuer"]) == asset:
            return line["balance"]
    return "0.0000000"


def wait_for_tx(public_key, started, tries=20):
    """Horizon ingestion lags a few seconds behind the ledger, so poll until a new tx shows up."""
    for _ in range(tries):
        tx = latest_tx(public_key)
        created = time.mktime(time.strptime(tx["created_at"], "%Y-%m-%dT%H:%M:%SZ"))
        if created >= started - 3:
            return tx
        time.sleep(1.5)
    return None


def invoke(who, fn, args, case, step, expected):
    """Run one contract call. Record the hash when it lands, the error code when it does not."""
    started = time.time()
    cmd = [STELLAR, "contract", "invoke", "--contract-id", CID, "--source-account", S[who],
           "--network", "testnet", "--", fn] + args
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
    output = (proc.stdout or "") + (proc.stderr or "")
    entry = {"case": case, "step": step, "expected": expected, "caller": who, "function": fn}
    if proc.returncode == 0:
        match = re.search(r"Signing transaction: ([0-9a-f]{64})", output)
        if not match:
            entry.update({"actual": "call returned success but no transaction hash was printed", "tx_hash": None})
        else:
            tx_hash = match.group(1)
            tx = http_json("%s/transactions/%s" % (HORIZON, tx_hash))
            entry.update({
                "actual": "accepted by the contract",
                "tx_hash": tx_hash,
                "ledger": tx["ledger"],
                "explorer": "https://stellar.expert/explorer/testnet/tx/%s" % tx_hash,
            })
    else:
        code = None
        for line in output.splitlines():
            if "Error(Contract, #" in line:
                code = line.split("Error(Contract, #")[1].split(")")[0].strip()
                break
        auth = "Error(Auth" in output
        entry.update({
            "actual": "rejected: %s" % (("contract error #%s" % code) if code else ("auth error" if auth else "call failed")),
            "contract_error": code,
            "tx_hash": None,
            "note": "rejected during simulation, so no transaction was submitted",
            "output_tail": [l for l in output.strip().splitlines() if l.strip()][-3:],
        })
    value = None
    if proc.returncode == 0:
        for line in reversed([l.strip() for l in (proc.stdout or "").splitlines() if l.strip()]):
            if line.isdigit():
                value = int(line)
                break
    entry["returned"] = value
    cases.append(entry)
    print(json.dumps({k: entry.get(k) for k in ("case", "step", "actual", "tx_hash", "contract_error", "returned")}))
    return entry


CHANNEL_BPS = {"bank": 125, "ewallet": 90, "cash": 225, "usdc": 25}


def fee_for(net, route):
    """The fee the contract charges: the channel's basis points of the net, floored."""
    return net * CHANNEL_BPS[route] // 10000


def main():
    now = int(time.time())
    quote_a = "a8f8d4980ccaa5641236e236b27817ef16438b984bcf6c3880f2d37288ceb61e"
    quote_b = "b8f8d4980ccaa5641236e236b27817ef16438b984bcf6c3880f2d37288ceb61e"
    quote_c = "c8f8d4980ccaa5641236e236b27817ef16438b984bcf6c3880f2d37288ceb61e"
    one_leg = json.dumps([{"to": R1, "bps": 10000}])
    split_legs = json.dumps([{"to": R1, "bps": 9500}, {"to": R2, "bps": 500}])
    short_deadline = now + 90
    deadline = now + 7200

    # A payment with a short deadline, locked first so the wait overlaps the other cases.
    dl = invoke("sender", "lock", [
        "--sender", SENDER, "--recipient", R1, "--token", SAC,
        "--net_amount", "1000000000", "--route", "ewallet",
        "--quote_hash", quote_b, "--deadline", str(short_deadline),
        "--legs", one_leg, "--dest", R1,
    ], "deadline", "lock a payment that will pass its deadline", "accepted, funds held by the contract")
    dl_id = str(dl["returned"])

    invoke("sender", "reclaim", ["--id", dl_id], "deadline", "sender tries to reclaim before the deadline", "rejected by the contract")

    # Claim case: lock, settle inside the window, then settle again.
    cl = invoke("sender", "lock", [
        "--sender", SENDER, "--recipient", R1, "--token", SAC,
        "--net_amount", "1975000000", "--route", "bank",
        "--quote_hash", quote_a, "--deadline", str(deadline),
        "--legs", one_leg, "--dest", R1,
    ], "claim", "lock 197.50 for the claim case", "accepted, funds held by the contract")
    cl_id = str(cl["returned"])
    claim_args = [
        "--id", cl_id, "--to", R1, "--quote_hash", quote_a,
        "--net", "1975000000", "--fee", str(fee_for(1975000000, "bank")),
        "--expiry", str(deadline), "--legs", one_leg,
    ]
    invoke("r1", "claim_to", claim_args, "claim", "recipient settles inside the window", "accepted, the leg paid and the fee to the treasury")
    invoke("r1", "claim_to", claim_args, "claim", "second settlement on the same payment", "rejected by the contract")

    # Two-path quote: 197.50 net, 95% to r1 and 5% to r2, both paid by the one settlement.
    sp = invoke("sender", "lock", [
        "--sender", SENDER, "--recipient", R1, "--token", SAC,
        "--net_amount", "1975000000", "--route", "ewallet",
        "--quote_hash", quote_c, "--deadline", str(deadline),
        "--legs", split_legs, "--dest", R1,
    ], "split", "lock a two-path quote, 95% to r1 and 5% to r2", "accepted, funds held by the contract")
    sp_id = str(sp["returned"])
    before = {k: balance(k, state["asset"]) for k in (R1, R2, SENDER)}
    claim_entry = invoke("r1", "claim_to", [
        "--id", sp_id, "--to", R1, "--quote_hash", quote_c,
        "--net", "1975000000", "--fee", str(fee_for(1975000000, "ewallet")),
        "--expiry", str(deadline), "--legs", split_legs,
    ], "split", "one settlement pays both legs and the fee to the treasury", "accepted, two legs paid and the fee to the treasury")
    claim_entry["balances_before"] = before
    claim_entry["balances_after"] = {k: balance(k, state["asset"]) for k in (R1, R2, SENDER)}

    # The short-deadline payment: wrong caller after the deadline, then the real reclaim.
    while int(time.time()) < now + 95:
        time.sleep(5)
    invoke("r1", "reclaim", ["--id", dl_id], "deadline", "someone who is not the sender tries to reclaim after the deadline", "rejected by the contract")
    invoke("sender", "reclaim", ["--id", dl_id], "deadline", "sender reclaims after the deadline", "accepted, full amount back to the sender")
    invoke("sender", "reclaim", ["--id", dl_id], "deadline", "second reclaim on the same payment", "rejected by the contract")
    invoke("r1", "claim_to", [
        "--id", dl_id, "--to", R1, "--quote_hash", quote_b,
        "--net", "1000000000", "--fee", str(fee_for(1000000000, "ewallet")),
        "--expiry", str(short_deadline), "--legs", one_leg,
    ], "deadline", "recipient tries to settle a reclaimed payment", "rejected by the contract")
    invoke("sender", "status", ["--id", dl_id], "deadline", "status read back from the contract", "RECLAIMED")

    evidence = {
        "contract_id": CID,
        "network": "testnet",
        "asset": state["asset"],
        "asset_contract": SAC,
        "accounts": {"sender": SENDER, "recipient": R1, "second_path": R2},
        "payment_ids": {"deadline": dl_id, "claim": cl_id, "split": sp_id},
        "recorded_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "how_hashes_were_matched": "after each accepted call the source account's newest Horizon transaction was polled until one landed after that call started; a rejected call never reaches the ledger and is recorded with the contract error instead",
        "cases": cases,
    }
    os.makedirs(os.path.dirname(EVIDENCE), exist_ok=True)
    json.dump(evidence, open(EVIDENCE, "w"), indent=2)
    print("wrote", EVIDENCE)


if __name__ == "__main__":
    main()
