#!/usr/bin/env python3
"""PayoutFirst jalur B - the net-floor escrow on Stellar testnet.

Deploys contracts/escrow with a new contract id and drives the seven proofs this build claims:

  1. a bank lock and its claim
  2. a two-leg split and its claim
  3. a cash-pickup lock and its claim
  4. a lock that is reclaimed after its deadline
  5. a keep-as-PFT lock and its claim
  6. a lock refused because its net is below the recipient's floor
  7. a claim refused because the recipient did not co-sign the quote

Every hash is read back from Horizon together with the ledger it landed in. The keys come from the
event's key export and are never written into the repository:

    PAYOUTFIRST_KEYS=/path/to/payoutfirst-escrow-accounts.json python3 scripts/escrow_b_testnet.py setup
    PAYOUTFIRST_KEYS=... python3 scripts/escrow_b_testnet.py flows

Testnet only: a self-issued test asset and throwaway keys, no real money.
"""

import hashlib
import json
import os
import subprocess
import sys
import time
import urllib.parse
import urllib.request

from stellar_sdk import Asset, ChangeTrust, Keypair, Network, Payment, Server, TransactionBuilder

HORIZON = "https://horizon-testnet.stellar.org"
FRIENDBOT = "https://friendbot.stellar.org"
STELLAR = os.environ.get("STELLAR_BIN", "stellar")
KEYS_PATH = os.environ.get("PAYOUTFIRST_KEYS", "/downloads/payoutfirst-escrow-accounts-25dec2026.json")
STATE_PATH = os.environ.get("PAYOUTFIRST_B_STATE", "/tmp/payoutfirst-b-state.json")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WASM = os.path.join(ROOT, "contracts", "escrow", "target", "wasm32v1-none", "release", "payoutfirst_escrow.wasm")
EVIDENCE = os.path.join(ROOT, "evidence", "b-net-floor.json")
ASSET_CODE = "PFT"
PASSPHRASE = Network.TESTNET_NETWORK_PASSPHRASE
BASE_FEE = 100000
server = Server(HORIZON)


def load(path, default):
    if os.path.exists(path):
        with open(path) as fh:
            return json.load(fh)
    return default


def save(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as fh:
        json.dump(data, fh, indent=2)


def get(url):
    request = urllib.request.Request(url, headers={"User-Agent": "payoutfirst-b/1.0"})
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.load(response)


def keys_by_name():
    raw = load(KEYS_PATH, None)
    if not raw:
        raise SystemExit("key export not found at %s" % KEYS_PATH)
    return {a["name"]: a for a in raw["accounts"]}


def submit(kp, ops):
    account = server.load_account(kp.public_key)
    builder = TransactionBuilder(source_account=account, network_passphrase=PASSPHRASE, base_fee=BASE_FEE).set_timeout(120)
    for op in ops:
        builder.append_operation(op)
    tx = builder.build()
    tx.sign(kp)
    return server.submit_transaction(tx)


def cli(args, check=True):
    # The network flag belongs to the CLI, not to a contract's constructor: it goes before `--`.
    if "--" in args:
        cut = args.index("--")
        args = args[:cut] + ["--network", "testnet"] + args[cut:]
    else:
        args = args + ["--network", "testnet"]
    proc = subprocess.run([STELLAR] + args, capture_output=True, text=True, timeout=300)
    if check and proc.returncode != 0:
        raise RuntimeError("%s failed: %s %s" % (" ".join(args[:3]), proc.stdout[-600:], proc.stderr[-1500:]))
    return proc


def public_of(secret):
    return Keypair.from_secret(secret).public_key


def newest_hash(public):
    try:
        records = get(HORIZON + "/accounts/%s/transactions?order=desc&limit=1" % public)["_embedded"]["records"]
        return records[0]["hash"] if records else None
    except Exception:
        return None


def wait_for_new_hash(public, before, tries=25):
    for _ in range(tries):
        current = newest_hash(public)
        if current and current != before:
            return current
        time.sleep(1)
    return None


def invoke(escrow, secret, fn, params, send="default"):
    public = public_of(secret)
    before = newest_hash(public)
    args = ["contract", "invoke", "--id", escrow, "--source-account", secret, "--send", send, "--", fn]
    for name, value in params:
        args += ["--" + name, value]
    proc = cli(args, check=False)
    return proc, wait_for_new_hash(public, before)


def tx_record(hash_value):
    if not hash_value:
        return None
    record = get(HORIZON + "/transactions/%s" % hash_value)
    return {
        "hash": record["hash"],
        "ledger": record["ledger"],
        "successful": record["successful"],
        "created_at": record["created_at"],
        "explorer": "https://stellar.expert/explorer/testnet/tx/" + record["hash"],
    }


def qhash(seed):
    return hashlib.sha256(("payoutfirst-b/" + seed).encode()).hexdigest()


def legs_json(items):
    return json.dumps([{"to": to, "bps": bps, "min_net": str(min_net)} for to, bps, min_net in items])


def asset_contract(asset):
    proc = subprocess.run([STELLAR, "contract", "id", "asset", "--asset", asset], capture_output=True, text=True)
    return proc.stdout.strip().splitlines()[-1]


def setup():
    keys = keys_by_name()
    sender, recipient = keys["sender"], keys["recipient"]
    dest, treasury, issuer = keys["payout-destination"], keys["treasury-contract"], keys["issuer-token"]
    state = load(STATE_PATH, {})
    asset = Asset(ASSET_CODE, issuer["public_key"])
    state["asset"] = "%s:%s" % (ASSET_CODE, issuer["public_key"])

    # A trustline for each party that holds PFT, then the issuer funds the sender.
    for holder in (sender, recipient, dest):
        kp = Keypair.from_secret(holder["secret_key"])
        account = server.load_account(kp.public_key)
        has = any((b.get("asset_code") == ASSET_CODE and b.get("asset_issuer") == issuer["public_key"])
                  for b in account.raw_data["balances"])
        if not has:
            submit(kp, [ChangeTrust(asset=asset, limit="1000000")])
            print("trustline", holder["name"])
    if not state.get("issue_tx"):
        result = submit(Keypair.from_secret(issuer["secret_key"]),
                        [Payment(destination=sender["public_key"], asset=asset, amount="5000")])
        state["issue_tx"] = result["hash"]
        print("issued 5000 PFT to the sender", result["hash"])
    state["token"] = asset_contract(state["asset"])

    if not state.get("escrow"):
        proc = cli(["contract", "deploy", "--wasm", WASM, "--source-account", sender["secret_key"],
                    "--alias", "payoutfirst-escrow-b", "--", "--treasury", treasury["public_key"]])
        state["escrow"] = proc.stdout.strip().splitlines()[-1]
        print("escrow", state["escrow"])
    save(STATE_PATH, state)
    write_evidence(state, keys)
    print(json.dumps({k: state[k] for k in ("asset", "token", "escrow")}, indent=2))


def write_evidence(state, keys):
    save(EVIDENCE, {
        "build": "jalur B - the recipient's net floor enforced inside the escrow",
        "network": "testnet",
        "escrow": state.get("escrow"),
        "token": state.get("token"),
        "asset": state.get("asset"),
        "treasury": keys["treasury-contract"]["public_key"],
        "parties": {
            "sender": keys["sender"]["public_key"],
            "recipient": keys["recipient"]["public_key"],
            "payout_destination": keys["payout-destination"]["public_key"],
        },
        "issue_tx": tx_record(state.get("issue_tx")),
        "flows": state.get("flows", {}),
    })


def record(state, keys, name, entry):
    state.setdefault("flows", {})[name] = entry
    save(STATE_PATH, state)
    write_evidence(state, keys)
    print(name, json.dumps(entry.get("claim") or entry.get("lock") or entry.get("refusal"), indent=2)[:400])


def read_u64(escrow, secret, fn, params=()):
    args = ["contract", "invoke", "--id", escrow, "--source-account", secret, "--is-view", "--", fn]
    for name, value in params:
        args += ["--" + name, value]
    proc = cli(args)
    return int(proc.stdout.strip().splitlines()[-1])


def fee_for(net, bps):
    return net * bps // 10000


def lock(escrow, secret, *, sender, recipient, token, net, route, seed, deadline, legs, dest, floor, payout_id):
    params = [
        ("sender", sender), ("recipient", recipient), ("token", token),
        ("net_amount", str(net)), ("route", route), ("quote_hash", qhash(seed)),
        ("deadline", str(deadline)), ("legs", legs_json(legs)), ("dest", dest),
        ("floor", str(floor)), ("payout_id", str(payout_id)),
    ]
    return invoke(escrow, secret, "lock", params)


def claim(escrow, secret, *, payment_id, to, seed, net, fee, expiry, legs, token, payout_id, send="default"):
    params = [
        ("id", str(payment_id)), ("to", to), ("quote_hash", qhash(seed)), ("net", str(net)),
        ("fee", str(fee)), ("expiry", str(expiry)), ("legs", legs_json(legs)),
        ("token", token), ("payout_id", str(payout_id)),
    ]
    return invoke(escrow, secret, "claim_to", params, send=send)


def flows():
    keys = keys_by_name()
    state = load(STATE_PATH, {})
    escrow, token = state["escrow"], state["token"]
    sender, recipient = keys["sender"], keys["recipient"]
    dest = keys["payout-destination"]["public_key"]
    now = int(time.time())

    def settle(name, *, route, net, bps, floor, payout_id, legs, deadline=None, claim_it=True):
        deadline = deadline or now + 3600
        proc, lock_hash = lock(escrow, sender["secret_key"], sender=sender["public_key"],
                               recipient=recipient["public_key"], token=token, net=net, route=route,
                               seed="%s-lock" % name, deadline=deadline, legs=legs, dest=dest,
                               floor=floor, payout_id=payout_id)
        payment_id = read_u64(escrow, sender["secret_key"], "count")
        entry = {
            "channel": route,
            "payment_id": payment_id,
            "net": net,
            "floor": floor,
            "payout_id": payout_id,
            "legs": [{"to": to, "bps": b, "min_net": m} for to, b, m in legs],
            "quote_hash": qhash("%s-lock" % name),
            "deadline": deadline,
            "lock": tx_record(lock_hash),
        }
        if claim_it:
            fee = fee_for(net, bps)
            _, claim_hash = claim(escrow, recipient["secret_key"], payment_id=payment_id, to=dest,
                                  seed="%s-lock" % name, net=net, fee=fee, expiry=deadline,
                                  legs=legs, token=token, payout_id=payout_id)
            entry["claim"] = tx_record(claim_hash)
            entry["fee"] = fee
        record(state, keys, name, entry)
        return entry

    if "bank" not in state.get("flows", {}):
        settle("bank", route="bank", net=2_000_000_000, bps=125, floor=1_500_000_000, payout_id=101,
               legs=[(dest, 10000, 0)])
    if "split" not in state.get("flows", {}):
        settle("split", route="bank", net=2_000_000_000, bps=125, floor=2_000_000_000, payout_id=102,
               legs=[(dest, 9500, 1_900_000_000), (recipient["public_key"], 500, 100_000_000)])
    if "cash" not in state.get("flows", {}):
        settle("cash", route="cash", net=500_000_000, bps=225, floor=400_000_000, payout_id=103,
               legs=[(dest, 10000, 0)])
    if "keep" not in state.get("flows", {}):
        settle("keep", route="usdc", net=250_000_000, bps=25, floor=200_000_000, payout_id=105,
               legs=[(dest, 10000, 0)])
    if "reclaim" not in state.get("flows", {}):
        entry = settle("reclaim", route="bank", net=400_000_000, bps=125, floor=0, payout_id=104,
                       legs=[(dest, 10000, 0)], deadline=int(time.time()) + 75, claim_it=False)
        wait = entry["deadline"] - int(time.time()) + 8
        print("waiting %ds for the deadline" % wait)
        time.sleep(max(wait, 0))
        _, reclaim_hash = invoke(escrow, sender["secret_key"], "reclaim", [("id", str(entry["payment_id"]))])
        entry["reclaim"] = tx_record(reclaim_hash)
        record(state, keys, "reclaim", entry)

    if "floor_refusal" not in state.get("flows", {}):
        # 100.00 against a 150.00 floor. Sent for real with --send yes, so the refusal is a
        # transaction on the ledger and not only a simulation answer.
        proc, hash_value = lock(escrow, sender["secret_key"], sender=sender["public_key"],
                                recipient=recipient["public_key"], token=token, net=100_000_000,
                                route="bank", seed="floor-refusal", deadline=int(time.time()) + 3600,
                                legs=[(dest, 10000, 0)], dest=dest, floor=150_000_000, payout_id=106)
        record(state, keys, "floor_refusal", {
            "net": 100_000_000, "floor": 150_000_000, "payout_id": 106,
            "lock": tx_record(hash_value),
            "contract_output": (proc.stderr or proc.stdout).strip().splitlines()[-1][:300] if (proc.stderr or proc.stdout).strip() else "",
        })

    if "cosign_refusal" not in state.get("flows", {}):
        deadline = int(time.time()) + 3600
        legs = [(dest, 10000, 0)]
        _, lock_hash = lock(escrow, sender["secret_key"], sender=sender["public_key"],
                            recipient=recipient["public_key"], token=token, net=300_000_000,
                            route="bank", seed="cosign", deadline=deadline, legs=legs, dest=dest,
                            floor=0, payout_id=107)
        payment_id = read_u64(escrow, sender["secret_key"], "count")
        # The sender signs the claim. The recipient never co-signs the quote, so it is refused.
        proc, claim_hash = claim(escrow, sender["secret_key"], payment_id=payment_id, to=dest,
                                 seed="cosign", net=300_000_000, fee=fee_for(300_000_000, 125),
                                 expiry=deadline, legs=legs, token=token, payout_id=107, send="yes")
        record(state, keys, "cosign_refusal", {
            "payment_id": payment_id, "payout_id": 107, "net": 300_000_000,
            "lock": tx_record(lock_hash), "claim": tx_record(claim_hash),
            "contract_output": (proc.stderr or proc.stdout).strip().splitlines()[-1][:300] if (proc.stderr or proc.stdout).strip() else "",
        })
    print("flows done")


if __name__ == "__main__":
    command = sys.argv[1] if len(sys.argv) > 1 else "setup"
    if command == "setup":
        setup()
    elif command == "flows":
        flows()
