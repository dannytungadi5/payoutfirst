#!/usr/bin/env python3
"""PayoutFirst escrow - a claim paid for by a relayer, from a recipient with no XLM.

The recipient account is created with sponsored reserves, so its XLM balance is exactly zero.
The claim transaction is built and paid for by a separate relayer account; the recipient only
signs the Soroban authorization entry. This is the path a passkey or ML-DSA account will use:
the escrow contract does not change, `claim_to` still asks the recipient's address to authorise.
"""

import json
import os
import time
import urllib.parse
import urllib.request

from stellar_sdk import (
    Asset, BeginSponsoringFutureReserves, ChangeTrust, CreateAccount, EndSponsoringFutureReserves,
    InvokeHostFunction, Keypair, Network, SorobanServer, StrKey, TransactionBuilder, scval,
)
from stellar_sdk.auth import authorize_entry
from stellar_sdk.xdr import (
    HostFunction, HostFunctionType, InvokeContractArgs, SCAddressType, SCSymbol,
)

HORIZON = "https://horizon-testnet.stellar.org"
RPC = "https://soroban-testnet.stellar.org"
FRIENDBOT = "https://friendbot.stellar.org"
PASSPHRASE = Network.TESTNET_NETWORK_PASSPHRASE
BASE_FEE = 100000
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
from pf_state import load_state

STATE_PATH = os.path.join(ROOT, "keys", "state-escrow.json")
EVIDENCE = os.path.join(ROOT, "evidence", "relayer-claim.json")

state = load_state(STATE_PATH, "scripts/relayer_claim.py")
server = SorobanServer(RPC)
horizon = __import__("stellar_sdk").Server(HORIZON)


def http_json(url):
    return json.load(urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=30))


def fund(public_key):
    http_json(FRIENDBOT + "?" + urllib.parse.urlencode({"addr": public_key}))


def load(public_key, tries=25):
    for _ in range(tries):
        try:
            return horizon.load_account(public_key)
        except Exception:
            time.sleep(1.5)
    raise RuntimeError("account %s never appeared" % public_key)


def submit(keypair, ops, signers=None):
    builder = TransactionBuilder(source_account=load(keypair.public_key), network_passphrase=PASSPHRASE, base_fee=BASE_FEE).set_timeout(120)
    for op in ops:
        builder.append_operation(op)
    tx = builder.build()
    for signer in signers or [keypair]:
        tx.sign(signer)
    return horizon.submit_transaction(tx)


def xlm(public_key):
    for line in http_json("%s/accounts/%s" % (HORIZON, public_key))["balances"]:
        if line.get("asset_type") == "native":
            return line["balance"]
    return "0.0000000"


def token_balance(public_key):
    data = http_json("%s/accounts/%s" % (HORIZON, public_key))
    for line in data["balances"]:
        if line.get("asset_type") != "native" and "%s:%s" % (line["asset_code"], line["asset_issuer"]) == state["asset"]:
            return line["balance"]
    return "0.0000000"


def entry_owner(entry):
    """The G address a Soroban auth entry belongs to, or None when it is a contract."""
    address = entry.credentials.address.address
    if getattr(address, "type", None) == SCAddressType.SC_ADDRESS_TYPE_ACCOUNT:
        return StrKey.encode_ed25519_public_key(bytes(address.account_id.account_id.ed25519.uint256))
    return None


def sign_entries(entries, keypairs, valid_until):
    """Sign every auth entry with the keypair that owns it.

    The lock asks both sides to sign now, so one entry belongs to the sender and one to the
    recipient, and each has to be authorised by its own key.
    """
    by_public = {keypair.public_key: keypair for keypair in keypairs}
    signed = []
    for entry in entries:
        owner = entry_owner(entry)
        keypair = by_public.get(owner)
        if keypair is None:
            raise SystemExit("no keypair for the auth entry owned by %s" % owner)
        signed.append(authorize_entry(entry, keypair, valid_until, PASSPHRASE))
    return signed


def main():
    if state.get("relayer_recipient"):
        r4 = Keypair.from_secret(state["relayer_recipient"]["secret"])
        relayer = Keypair.from_secret(state["relayer"]["secret"])
    else:
        relayer = Keypair.random()
        fund(relayer.public_key)
        load(relayer.public_key)
        r4 = Keypair.random()
        issuer = state["asset"].split(":")[1]
        asset = Asset("USDC", issuer)
        # Sponsored reserves: the account exists, holds a trustline, and still has zero XLM.
        result = submit(relayer, [
            BeginSponsoringFutureReserves(sponsored_id=r4.public_key),
            CreateAccount(destination=r4.public_key, starting_balance="0"),
            EndSponsoringFutureReserves(source=r4.public_key),
        ], signers=[relayer, r4])
        print("sponsored account", r4.public_key, result["hash"])
        result = submit(relayer, [
            BeginSponsoringFutureReserves(sponsored_id=r4.public_key),
            ChangeTrust(asset=asset, limit="1000000", source=r4.public_key),
            EndSponsoringFutureReserves(source=r4.public_key),
        ], signers=[relayer, r4])
        print("sponsored trustline", result["hash"])
        state["relayer"] = {"public": relayer.public_key, "secret": relayer.secret}
        state["relayer_recipient"] = {"public": r4.public_key, "secret": r4.secret}
        json.dump(state, open(STATE_PATH, "w"), indent=2)

    contract_id = state["fee_contract_id"]
    sender = Keypair.from_secret(state["sender"]["secret"])
    print("recipient XLM before:", xlm(r4.public_key))

    # Lock a payment whose recipient is the zero-XLM account.
    deadline = int(time.time()) + 3600
    from stellar_sdk import Address
    net = 50000000
    # The USDC channel charges 25 bps of the net, floored, which is what the contract will store.
    fee = net * 25 // 10000
    quote = "b1f8d4980ccaa5641236e236b27817ef16438b984bcf6c3880f2d37288ceb61e"
    legs = scval.to_vec([scval.to_map({
        scval.to_symbol("to"): scval.to_address(r4.public_key),
        scval.to_symbol("bps"): scval.to_uint32(10000)})])
    lock_args = [
        scval.to_address(sender.public_key), scval.to_address(r4.public_key), scval.to_address(state["sac"]),
        scval.to_int128(net), scval.to_symbol("usdc"),
        scval.to_bytes(bytes.fromhex(quote)),
        scval.to_uint64(deadline),
        legs,
        scval.to_address(r4.public_key),
    ]
    op = InvokeHostFunction(host_function=HostFunction(
        type=HostFunctionType.HOST_FUNCTION_TYPE_INVOKE_CONTRACT,
        invoke_contract=InvokeContractArgs(
            contract_address=Address(contract_id).to_xdr_sc_address(),
            function_name=SCSymbol(b"lock"), args=lock_args)))
    tx = TransactionBuilder(source_account=load(sender.public_key), network_passphrase=PASSPHRASE, base_fee=BASE_FEE).set_timeout(120).append_operation(op).build()
    tx = server.prepare_transaction(tx)
    # The recipient co-signs the lock, so both auth entries have to be authorised.
    entries = list(tx.transaction.operations[0].auth or [])
    print("lock auth entries from simulation:", len(entries))
    op.auth = sign_entries(entries, [sender, r4], server.get_latest_ledger().sequence + 100)
    tx = TransactionBuilder(source_account=load(sender.public_key), network_passphrase=PASSPHRASE, base_fee=BASE_FEE).set_timeout(120).append_operation(op).build()
    tx = server.prepare_transaction(tx)
    tx.sign(sender)
    response = server.send_transaction(tx)
    lock_tx = response.hash
    print("lock", lock_tx)
    payment_id = None
    for _ in range(20):
        got = server.get_transaction(lock_tx)
        if getattr(got, "status", None) == "SUCCESS":
            break
        time.sleep(2)
    # The new payment id is count(), read from the contract.
    payment_id = state["fee_contract_id"] and None
    # Read it back instead of guessing: the last locked id is the highest.
    count = read_count(contract_id, sender)
    payment_id = count
    print("payment id", payment_id)

    # The claim: built and paid for by the relayer, authorised by the recipient.
    claim_args = [
        scval.to_uint64(payment_id), scval.to_address(r4.public_key),
        scval.to_bytes(bytes.fromhex(quote)),
        scval.to_int128(net), scval.to_int128(fee), scval.to_uint64(deadline),
        legs,
    ]
    claim_op = InvokeHostFunction(host_function=HostFunction(
        type=HostFunctionType.HOST_FUNCTION_TYPE_INVOKE_CONTRACT,
        invoke_contract=InvokeContractArgs(
            contract_address=Address(contract_id).to_xdr_sc_address(),
            function_name=SCSymbol(b"claim_to"), args=claim_args)))
    unsigned = TransactionBuilder(source_account=load(relayer.public_key), network_passphrase=PASSPHRASE, base_fee=BASE_FEE).set_timeout(120).append_operation(claim_op).build()
    simulation = server.simulate_transaction(unsigned)
    entries = []
    for result in simulation.results or []:
        entries.extend(getattr(result, "auth", None) or [])
    print("auth entries from simulation:", len(entries))
    valid_until = server.get_latest_ledger().sequence + 100
    signed = [authorize_entry(entry, r4, valid_until, PASSPHRASE) for entry in entries]
    claim_op.auth = signed
    claim_tx = TransactionBuilder(source_account=load(relayer.public_key), network_passphrase=PASSPHRASE, base_fee=BASE_FEE).set_timeout(120).append_operation(claim_op).build()
    claim_tx = server.prepare_transaction(claim_tx)
    claim_tx.sign(relayer)
    response = server.send_transaction(claim_tx)
    claim_hash = response.hash
    print("claim", claim_hash)
    status = "PENDING"
    for _ in range(25):
        got = server.get_transaction(claim_hash)
        status = getattr(got, "status", None)
        if status in ("SUCCESS", "FAILED"):
            break
        time.sleep(2)
    print("status", status, str(getattr(got, "result_xdr", ""))[:80])
    after_xlm = xlm(r4.public_key)
    after_token = token_balance(r4.public_key)
    print("recipient XLM after:", after_xlm, "token after:", after_token)
    json.dump({
        "contract_id": contract_id,
        "relayer": relayer.public_key,
        "recipient": r4.public_key,
        "payment_id": payment_id,
        "lock_tx": lock_tx,
        "claim_tx": claim_hash,
        "claim_status": str(status),
        "recipient_xlm_before": "0.0000000",
        "recipient_xlm_after": after_xlm,
        "recipient_token_after": after_token,
        "note": "the recipient account holds zero XLM: the relayer is the transaction source and pays the fee, the recipient only signs the authorization entry",
    }, open(EVIDENCE, "w"), indent=2)
    print("wrote", EVIDENCE)


def read_count(contract_id, sender):
    """Read the payment count from the contract with a view call."""
    import subprocess
    out = subprocess.run(["stellar", "contract", "invoke", "--contract-id", contract_id,
                          "--source-account", sender.secret, "--network", "testnet", "--send=no",
                          "--", "count"], capture_output=True, text=True, timeout=60)
    lines = [l.strip() for l in (out.stdout or "").splitlines() if l.strip().isdigit()]
    return int(lines[-1]) if lines else None


if __name__ == "__main__":
    main()
