"""Build a contract call with the CLI, sign every authorization entry it needs, submit it.

The CLI can only sign for one account, and a PayoutFirst lock is signed by both parties, so this
takes the transaction the CLI builds (`--build-only`), signs the auth entries that belong to the
second party, signs the envelope, and submits it. Testnet only.
"""

import base64
import json
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request

from stellar_sdk import Keypair, Network, TransactionEnvelope
from stellar_sdk.auth import authorize_entry
from stellar_sdk.xdr import SorobanCredentialsType

STELLAR = "/tmp/stellar"
HORIZON = "https://horizon-testnet.stellar.org"
PASSPHRASE = Network.TESTNET_NETWORK_PASSPHRASE


def post(url, body):
    request = urllib.request.Request(url, data=urllib.parse.urlencode(body).encode(),
                                     headers={"Content-Type": "application/x-www-form-urlencoded",
                                              "User-Agent": "payoutfirst-b/1.0"})
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            return json.load(response)
    except urllib.error.HTTPError as exc:
        raise RuntimeError("submit failed: %s %s" % (exc.code, exc.read().decode()[:500]))


def get(url):
    request = urllib.request.Request(url, headers={"User-Agent": "payoutfirst-b/1.0"})
    with urllib.request.urlopen(request, timeout=60) as response:
        return json.load(response)


def latest_ledger():
    return get(HORIZON + "/ledgers?order=desc&limit=1")["_embedded"]["records"][0]["sequence"]


def build(source_secret, contract, fn, params):
    args = [STELLAR, "contract", "invoke", "--id", contract, "--source-account", source_secret,
            "--network", "testnet", "--build-only", "--", fn]
    for name, value in params:
        args += ["--" + name, value]
    proc = subprocess.run(args, capture_output=True, text=True, timeout=180)
    if proc.returncode != 0:
        return None, (proc.stdout or "") + (proc.stderr or "")
    for line in reversed(proc.stdout.strip().splitlines()):
        if line.startswith("AAAA"):
            return line.strip(), ""
    return None, proc.stdout


def sign_and_submit(xdr, signers):
    """signers: {public_key: Keypair}, used for every auth entry and for the source account."""
    from stellar_sdk import Address

    envelope = TransactionEnvelope.from_xdr(xdr, PASSPHRASE)
    tx = envelope.transaction
    valid_until = latest_ledger() + 120
    if tx.soroban_data and tx.soroban_data.auth:
        signed = []
        for entry in tx.soroban_data.auth:
            creds = entry.credentials
            if creds.type == SorobanCredentialsType.SOROBAN_CREDENTIALS_ADDRESS:
                public = Address.from_xdr_sc_address(creds.address.address.sc_address).address
                if public in signers:
                    entry = authorize_entry(entry, signers[public], valid_until, PASSPHRASE)
            signed.append(entry)
        tx.soroban_data.auth = signed
    source = tx.source
    source_account = getattr(source, "account_id", source)
    if not isinstance(source_account, str):
        source_account = source_account.ed25519
    if source_account in signers:
        envelope.sign(signers[source_account])
    return post(HORIZON + "/transactions", {"tx": envelope.to_xdr()})


def wait_success(hash_value, tries=30):
    for _ in range(tries):
        record = get(HORIZON + "/transactions/%s" % hash_value)
        return record
    return None
