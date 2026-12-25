#!/usr/bin/env python3
"""Check the deployment this submission relies on, from a clean clone, with no keys.

It reads evidence/testnet-state-manifest.json and asks Stellar testnet about every transaction the
submission names: does it exist, did it succeed, and does a transaction the refusal evidence calls a
refusal actually fail. Nothing here writes, signs or spends anything, so it needs no funded account,
no secret key and no setup.

    python3 scripts/check_deployment.py

Exit code 0 means every transaction was found and behaved as the evidence says. Exit code 1 means at
least one did not, and the table says which.
"""

import json
import os
import sys
import urllib.error
import urllib.request

HORIZON = "https://horizon-testnet.stellar.org"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MANIFEST = os.path.join(ROOT, "evidence", "testnet-state-manifest.json")
REFUSALS = os.path.join(ROOT, "evidence", "refusals.json")


def get(url):
    request = urllib.request.Request(url, headers={"User-Agent": "payoutfirst-check/1.0"})
    with urllib.request.urlopen(request, timeout=30) as handle:
        return json.load(handle)


def main():
    with open(MANIFEST) as handle:
        manifest = json.load(handle)

    expected_fail = set()
    if os.path.exists(REFUSALS):
        with open(REFUSALS) as handle:
            for case in json.load(handle).get("cases", []):
                if str(case.get("status", "")).upper() == "FAILED" and case.get("hash"):
                    expected_fail.add(case["hash"])

    print("network             ", manifest["network"], "·", manifest["network_passphrase"])
    for key in ("escrow_contract", "account_contract", "token_contract"):
        entry = manifest.get(key, {})
        print(key.ljust(20), entry.get("id"), "wasm", str(entry.get("wasm_sha256"))[:16] + "…")
    print("treasury            ", manifest.get("treasury", {}).get("address"))
    print("manifest read at ledger", manifest.get("read_at_ledger"), "·", manifest.get("read_at_utc"))
    print()

    failures = 0
    items = manifest.get("transactions", [])
    width = max([len("what")] + [len(item["what"]) for item in items]) + 2
    print("what".ljust(width), "ledger".ljust(9), "result")
    for item in items:
        tx = item["tx"]
        try:
            record = get(HORIZON + "/transactions/" + tx)
        except urllib.error.HTTPError as error:
            print(item["what"].ljust(width), str(item.get("ledger")).ljust(9), "NOT FOUND (HTTP %s)" % error.code)
            failures += 1
            continue
        except Exception as error:
            print(item["what"].ljust(width), str(item.get("ledger")).ljust(9), "could not be read: %s" % error)
            failures += 1
            continue
        succeeded = bool(record.get("successful"))
        ledger = record.get("ledger")
        if tx in expected_fail:
            ok = not succeeded
            verdict = "FAILED as the evidence says" if ok else "SUCCEEDED but the evidence calls it a refusal"
        else:
            ok = succeeded
            verdict = "SUCCESS" if ok else "FAILED but the evidence does not expect that"
        if item.get("ledger") and ledger and int(item["ledger"]) != int(ledger):
            ok = False
            verdict += " · ledger is %s, the manifest says %s" % (ledger, item["ledger"])
        if not ok:
            failures += 1
        print(item["what"].ljust(width), str(ledger).ljust(9), verdict)

    print()
    if failures:
        print("%d of %d transactions did not behave as the evidence says." % (failures, len(items)))
        return 1
    print("All %d transactions were found on testnet and behaved as the evidence says." % len(items))
    return 0


if __name__ == "__main__":
    sys.exit(main())
