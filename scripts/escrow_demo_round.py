#!/usr/bin/env python3
"""PayoutFirst escrow - one end-to-end round on the deployed testnet contract.

    PF_STATE=... PF_SIGNER=sender python3 scripts/escrow_demo_round.py

Three things happen: a claim round (lock an amount, the recipient claims it to the payout
destination), a reclaim round (lock, let the deadline pass, the sender takes it back), and one
claim that the contract must refuse because the wrong account tries to authorise it.

Configuration comes from the environment:
    PF_STATE     path to a JSON file with the contract, the asset and the accounts to use
    PF_SIGNER    which account in that file signs the sender side
    PF_EVIDENCE  optional, where the result JSON is written (default ./escrow-demo-round.json)
"""

import json
import os
import re
import subprocess
import sys
import time
import urllib.request

from stellar_sdk import Address, InvokeHostFunction, Keypair, Network, SorobanServer, TransactionBuilder, scval
from stellar_sdk.auth import authorize_entry
from stellar_sdk.xdr import HostFunction, HostFunctionType, InvokeContractArgs, SCSymbol

HORIZON = "https://horizon-testnet.stellar.org"
RPC = "https://soroban-testnet.stellar.org"
PASSPHRASE = Network.TESTNET_NETWORK_PASSPHRASE
BASE_FEE = 100000
USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
STELLAR = os.environ.get("STELLAR_BIN", "stellar")

STATE_PATH = os.environ.get("PF_STATE")
SIGNER = os.environ.get("PF_SIGNER")
if not STATE_PATH or not SIGNER:
    sys.exit("set PF_STATE and PF_SIGNER")

with open(STATE_PATH) as handle:
    CONFIG = json.load(handle)
ACCOUNTS = CONFIG["accounts"]
CONTRACT = CONFIG["contract_id"]
ASSET_CONTRACT = CONFIG["asset_contract"]
ASSET = CONFIG["asset"]
EVIDENCE = os.environ.get("PF_EVIDENCE", "escrow-demo-round.json")

server = SorobanServer(RPC)
horizon = __import__("stellar_sdk").Server(HORIZON)
cases = []


def http_json(url):
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.load(response)


def balance(role):
    public_key = ACCOUNTS[role]["public"]
    data = http_json("%s/accounts/%s" % (HORIZON, public_key))
    for line in data["balances"]:
        if line.get("asset_type") != "native" and "%s:%s" % (line["asset_code"], line["asset_issuer"]) == ASSET:
            return line["balance"]
    return "0.0000000"


def invoke(role, function, args, case, step, expected):
    process = subprocess.run(
        [STELLAR, "contract", "invoke", "--contract-id", CONTRACT,
         "--source-account", ACCOUNTS[role]["signer"], "--network", "testnet", "--", function] + args,
        capture_output=True, text=True, timeout=180)
    output = (process.stdout or "") + (process.stderr or "")
    entry = {"case": case, "step": step, "expected": expected, "caller": role, "function": function}
    if process.returncode == 0:
        match = re.search(r"Signing transaction: ([0-9a-f]{64})", output)
        if match:
            transaction = http_json("%s/transactions/%s" % (HORIZON, match.group(1)))
            entry.update({"actual": "accepted", "tx_hash": match.group(1), "ledger": transaction["ledger"],
                          "explorer": "https://stellar.expert/explorer/testnet/tx/%s" % match.group(1)})
        else:
            entry.update({"actual": "view call", "tx_hash": None})
    else:
        code = None
        for line in output.splitlines():
            if "Error(Contract, #" in line:
                code = line.split("Error(Contract, #")[1].split(")")[0].strip()
                break
        entry.update({"actual": "rejected: contract error #%s" % code if code else "rejected",
                      "contract_error": code, "tx_hash": None})
    returned = None
    for line in reversed([l.strip() for l in (process.stdout or "").splitlines() if l.strip()]):
        if line.isdigit():
            returned = int(line)
            break
    entry["returned"] = returned
    cases.append(entry)
    print("  %-56s %s" % (step, entry["tx_hash"] or entry["actual"]))
    return entry


def snapshots(*roles):
    return {role: balance(role) for role in roles}


def main():
    now = int(time.time())
    quote = "d6f8d4980ccaa5641236e236b27817ef16438b984bcf6c3880f2d37288ceb61e"
    print("contract", CONTRACT)

    # Claim round.
    before = snapshots("sender", "destination", "treasury")
    lock = invoke(SIGNER, "lock", [
        "--sender", ACCOUNTS["sender"]["public"], "--recipient", ACCOUNTS["recipient"]["public"],
        "--token", ASSET_CONTRACT, "--net_amount", "2000000000", "--route", "ewallet",
        "--quote_hash", quote, "--deadline", str(now + 3600),
        "--legs", json.dumps([{"to": ACCOUNTS["destination"]["public"], "bps": 10000}]),
        "--dest", ACCOUNTS["destination"]["public"],
    ], "claim", "lock 200.00 on the e-wallet channel", "accepted, 201.80 leaves the sender")
    after_lock = snapshots("sender", "destination", "treasury")
    claim = invoke("recipient", "claim_to", [
        "--id", str(lock["returned"]), "--to", ACCOUNTS["destination"]["public"], "--quote_hash", quote,
        "--net", "2000000000", "--fee", "18000000", "--expiry", str(now + 3600),
        "--legs", json.dumps([{"to": ACCOUNTS["destination"]["public"], "bps": 10000}]),
    ], "claim", "recipient settles to the payout destination", "accepted, the leg paid and the fee to the treasury")
    claim["balances"] = {"before": before, "after_lock": after_lock,
                         "after_claim": snapshots("sender", "destination", "treasury")}

    # Reclaim round.
    short = invoke(SIGNER, "lock", [
        "--sender", ACCOUNTS["sender"]["public"], "--recipient", ACCOUNTS["recipient"]["public"],
        "--token", ASSET_CONTRACT, "--net_amount", "200000000", "--route", "usdc",
        "--quote_hash", "d7f8d4980ccaa5641236e236b27817ef16438b984bcf6c3880f2d37288ceb61e",
        "--deadline", str(now + 25),
        "--legs", json.dumps([{"to": ACCOUNTS["destination"]["public"], "bps": 10000}]),
        "--dest", ACCOUNTS["destination"]["public"],
    ], "reclaim", "lock 20.00 with a short deadline", "accepted")
    reclaim_before = snapshots("sender", "treasury")
    while int(time.time()) < now + 30:
        time.sleep(3)
    reclaim = invoke(SIGNER, "reclaim", ["--id", str(short["returned"])], "reclaim",
                     "sender reclaims after the deadline", "accepted, amount plus fee back")
    reclaim["balances"] = {"before": reclaim_before,
                           "after": snapshots("sender", "treasury", "destination")}

    # A claim authorised by the wrong account: submitted for real, so it lands and fails.
    third = invoke(SIGNER, "lock", [
        "--sender", ACCOUNTS["sender"]["public"], "--recipient", ACCOUNTS["recipient"]["public"],
        "--token", ASSET_CONTRACT, "--net_amount", "50000000", "--route", "bank",
        "--quote_hash", "d8f8d4980ccaa5641236e236b27817ef16438b984bcf6c3880f2d37288ceb61e",
        "--deadline", str(now + 3600),
        "--legs", json.dumps([{"to": ACCOUNTS["destination"]["public"], "bps": 10000}]),
        "--dest", ACCOUNTS["destination"]["public"],
    ], "wrong-caller", "lock 5.00 for the wrong-caller case", "accepted")

    view = invoke(SIGNER, "payment_view", ["--id", str(third["returned"])], "wrong-caller",
                  "read the payment back", "the locked quote")
    impostor = Keypair.from_secret(ACCOUNTS["impostor"]["signer"])
    args = [scval.to_uint64(third["returned"]),
            scval.to_address(ACCOUNTS["destination"]["public"]),
            scval.to_bytes(bytes.fromhex(quote_for(third))),
            scval.to_int128(50000000), scval.to_int128(625000), scval.to_uint64(now + 3600),
            scval.to_vec([scval.to_map({
                scval.to_symbol("to"): scval.to_address(ACCOUNTS["destination"]["public"]),
                scval.to_symbol("bps"): scval.to_uint32(10000)})])]
    op = InvokeHostFunction(host_function=HostFunction(
        type=HostFunctionType.HOST_FUNCTION_TYPE_INVOKE_CONTRACT,
        invoke_contract=InvokeContractArgs(contract_address=Address(CONTRACT).to_xdr_sc_address(),
                                           function_name=SCSymbol(b"claim_to"), args=args)))
    unsigned = TransactionBuilder(source_account=server.load_account(impostor.public_key),
                                  network_passphrase=PASSPHRASE, base_fee=BASE_FEE).set_timeout(120).append_operation(op).build()
    simulation = server.simulate_transaction(unsigned)
    entries = []
    for result in simulation.results or []:
        entries.extend(getattr(result, "auth", None) or [])
    valid_until = server.get_latest_ledger().sequence + 100
    op.auth = [authorize_entry(entry, impostor, valid_until, PASSPHRASE) for entry in entries]
    signed = TransactionBuilder(source_account=server.load_account(impostor.public_key),
                                network_passphrase=PASSPHRASE, base_fee=BASE_FEE).set_timeout(120).append_operation(op).build()
    signed = server.prepare_transaction(signed, simulation)
    signed.sign(impostor)
    sent = server.send_transaction(signed)
    status = None
    detail = None
    for _ in range(25):
        got = server.get_transaction(sent.hash)
        status = str(getattr(got, "status", None))
        if "SUCCESS" in status or "FAILED" in status:
            detail = str(getattr(got, "result_xdr", ""))
            break
        time.sleep(2)
    cases.append({"case": "wrong-caller", "step": "an account that is not the recipient authorises the settlement",
                  "expected": "the transaction lands on the ledger and fails", "actual": status,
                  "tx_hash": sent.hash, "result_xdr": detail,
                  "explorer": "https://stellar.expert/explorer/testnet/tx/%s" % sent.hash,
                  "note": "signed by an account the payment does not belong to, so the host rejects it"})
    print("  %-56s %s %s" % ("an account that is not the recipient authorises the settlement", status, sent.hash))

    json.dump({
        "contract_id": CONTRACT,
        "network": "testnet",
        "asset": ASSET,
        "asset_contract": ASSET_CONTRACT,
        "recorded_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "cases": cases,
    }, open(EVIDENCE, "w"), indent=2)
    print("\nwrote", EVIDENCE)


def quote_for(entry):
    return "d8f8d4980ccaa5641236e236b27817ef16438b984bcf6c3880f2d37288ceb61e"


if __name__ == "__main__":
    main()
