#!/usr/bin/env python3
"""PayoutFirst escrow contract - testnet run.

Sets up the accounts the contract cases need, deploys the contract from
contracts/escrow, and drives the cases through the contract on Stellar testnet.

Nothing here is real money: the token is a self-issued test asset shaped like USDC,
the rates in the quote are simulated, and every address is a throwaway testnet key.

Keys land in keys/ (gitignored) and are never written to evidence or to the repo.
"""

import json
import os
import subprocess
import sys
import time
import urllib.parse
import urllib.request

from stellar_sdk import (
    Asset,
    BeginSponsoringFutureReserves,
    ChangeTrust,
    CreateAccount,
    EndSponsoringFutureReserves,
    Keypair,
    Network,
    Payment,
    Server,
    TransactionBuilder,
)

HORIZON = "https://horizon-testnet.stellar.org"
FRIENDBOT = "https://friendbot.stellar.org"
RPC = "https://soroban-testnet.stellar.org"
PASSPHRASE = Network.TESTNET_NETWORK_PASSPHRASE
BASE_FEE = 100000
BROWSER_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
KEYS = os.path.join(ROOT, "keys")
STATE_PATH = os.path.join(KEYS, "state-escrow.json")
WASM = os.path.join(ROOT, "contracts", "escrow", "target", "wasm32-unknown-unknown", "release", "payoutfirst_escrow.wasm")
STELLAR = os.environ.get("STELLAR_BIN", "stellar")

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


def state():
    return load(STATE_PATH, {})


def fund(public_key, tries=3):
    url = FRIENDBOT + "?" + urllib.parse.urlencode({"addr": public_key})
    for attempt in range(tries):
        try:
            request = urllib.request.Request(url, headers={"User-Agent": BROWSER_UA})
            with urllib.request.urlopen(request, timeout=30) as response:
                return json.load(response)
        except Exception as exc:  # already funded, or a transient friendbot error
            if attempt == tries - 1:
                print("friendbot: %s (%s)" % (public_key, exc))
                return None
            time.sleep(2)


def load_account(public_key, tries=20, delay=1.5):
    last = None
    for _ in range(tries):
        try:
            return server.load_account(public_key)
        except Exception as exc:
            last = exc
            time.sleep(delay)
    raise last


def submit(kp, ops, signers=None):
    account = load_account(kp.public_key)
    builder = TransactionBuilder(
        source_account=account, network_passphrase=PASSPHRASE, base_fee=BASE_FEE
    ).set_timeout(120)
    for op in ops:
        builder.append_operation(op)
    tx = builder.build()
    for signer in (signers or [kp]):
        tx.sign(signer)
    return server.submit_transaction(tx)


def cli(args, check=True, stdin=None):
    cmd = [STELLAR] + args + ["--network", "testnet"]
    proc = subprocess.run(
        cmd, capture_output=True, text=True, input=stdin, timeout=300
    )
    if check and proc.returncode != 0:
        raise RuntimeError("%s failed: %s %s" % (" ".join(cmd), proc.stdout[-800:], proc.stderr[-2000:]))
    return proc


def new_keypair():
    return Keypair.random()


def setup():
    st = state()
    if st.get("ready"):
        print("accounts already set up")
        return st

    st = {"created_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
    for name in ("issuer", "sender", "r1", "r2", "sponsor"):
        kp = new_keypair()
        fund(kp.public_key)
        st[name] = {"public": kp.public_key, "secret": kp.secret}
        save(STATE_PATH, st)
        print("funded", name, kp.public_key)
    # r3 is never funded: its account and its trustline are paid for by the sponsor,
    # so its XLM balance stays at zero and the claim still has to work.
    r3 = new_keypair()
    st["r3"] = {"public": r3.public_key, "secret": r3.secret}
    print("created r3 (unfunded)", r3.public_key)

    issuer = Keypair.from_secret(st["issuer"]["secret"])
    asset = Asset("USDC", issuer.public_key)
    st["asset"] = "USDC:%s" % issuer.public_key

    # r3: account + trustline, both sponsored by the sponsor, starting balance zero.
    sponsor = Keypair.from_secret(st["sponsor"]["secret"])
    ops = [
        BeginSponsoringFutureReserves(sponsored_id=r3.public_key),
        CreateAccount(destination=r3.public_key, starting_balance="0"),
        EndSponsoringFutureReserves(source=r3.public_key),
    ]
    res = submit(sponsor, ops, signers=[sponsor, r3])
    st["r3_create_tx"] = res["hash"]
    print("sponsored r3 account", res["hash"])

    ops = [
        BeginSponsoringFutureReserves(sponsored_id=r3.public_key),
        ChangeTrust(asset=asset, limit="1000000", source=r3.public_key),
        EndSponsoringFutureReserves(source=r3.public_key),
    ]
    res = submit(sponsor, ops, signers=[sponsor, r3])
    st["r3_trust_tx"] = res["hash"]
    print("sponsored r3 trustline", res["hash"])

    for name in ("sender", "r1", "r2"):
        kp = Keypair.from_secret(st[name]["secret"])
        res = submit(kp, [ChangeTrust(asset=asset, limit="1000000")])
        st["%s_trust_tx" % name] = res["hash"]
        print("trustline", name, res["hash"])

    # The issuer funds the sender with 2,000 test USDC. r1, r2 and r3 start empty so
    # every balance change in the evidence comes from the contract.
    sender = Keypair.from_secret(st["sender"]["secret"])
    res = submit(issuer, [Payment(destination=sender.public_key, asset=asset, amount="2000")])
    st["issue_tx"] = res["hash"]
    print("issued 2000 test USDC to the sender", res["hash"])

    sac = cli(
        ["contract", "id", "asset", "--asset", st["asset"]]
    ).stdout.strip().splitlines()[-1]
    st["sac"] = sac
    print("asset contract", sac)
    st["ready"] = True
    save(STATE_PATH, st)
    return st


def deploy(st):
    if st.get("contract_id"):
        print("contract already deployed", st["contract_id"])
        return st
    out = cli(
        [
            "contract", "deploy", "--wasm", WASM,
            "--source-account", st["sender"]["secret"],
            "--alias", "payoutfirst-escrow",
        ]
    )
    contract_id = out.stdout.strip().splitlines()[-1]
    st["contract_id"] = contract_id
    st["deploy_stdout"] = out.stdout.strip()
    st["deploy_stderr"] = out.stderr.strip()[-2000:]
    save(STATE_PATH, st)
    print("contract deployed", contract_id)
    return st


def main():
    os.makedirs(KEYS, exist_ok=True)
    command = sys.argv[1] if len(sys.argv) > 1 else "all"
    st = state()
    if command in ("setup", "all"):
        st = setup()
    if command in ("deploy", "all"):
        st = deploy(st)
    save(STATE_PATH, st)
    print(json.dumps({k: v for k, v in st.items() if k not in ("issuer", "sender", "r1", "r2", "r3", "sponsor")}, indent=2))


if __name__ == "__main__":
    main()
