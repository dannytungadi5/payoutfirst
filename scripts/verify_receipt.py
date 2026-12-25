#!/usr/bin/env python3
"""Verify a payout receipt without trusting the sender or our own page.

Checks, in order:
  1. the passkey signature over the canonical payload,
  2. the payload against the escrow's own record (payment_view): destination, payout id, quote
     hash, net, fee and status,
  3. the claim transaction on the ledger: it exists, it succeeded, and its ledger matches.

Usage: python3 scripts/verify_receipt.py evidence/receipt-9.json
Prints VALID or INVALID plus the reason. Needs no secret: only public data.
"""
import hashlib
import json
import sys

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric import utils as ecutils
from stellar_sdk import Network
from stellar_sdk.soroban_server import SorobanServer

RPC = "https://soroban-testnet.stellar.org"
HORIZON = "https://horizon-testnet.stellar.org"
NPASS = Network.TESTNET_NETWORK_PASSPHRASE
server = SorobanServer(RPC)


def canonical(payload):
    return json.dumps(payload, sort_keys=True, separators=(",", ":")).encode()


def http_json(url):
    import urllib.request
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=30) as fh:
        return json.load(fh)


def payment_view(escrow, payment_id):
    from stellar_sdk import Address
    from stellar_sdk import scval as sc
    from stellar_sdk import xdr as X
    from stellar_sdk.operation import InvokeHostFunction
    from stellar_sdk.transaction_builder import TransactionBuilder

    op = InvokeHostFunction(host_function=X.HostFunction(
        X.HostFunctionType.HOST_FUNCTION_TYPE_INVOKE_CONTRACT,
        invoke_contract=X.InvokeContractArgs(
            contract_address=Address(escrow).to_xdr_sc_address(),
            function_name=X.SCSymbol(b"payment_view"),
            args=[X.SCVal(X.SCValType.SCV_U64, u64=X.Uint64(payment_id))],
        )))
    account = server.load_account("GASUJ6FHEZWI24MSBULAC4FG7IBFWYPN5YW653QGPT4NLYKLACBQQ2TL")
    tx = (TransactionBuilder(account, base_fee=1000, network_passphrase=NPASS)
          .append_operation(op).set_timeout(60).build())
    sim = server.simulate_transaction(tx)
    if getattr(sim, "error", None):
        raise RuntimeError(str(sim.error)[:200])
    view = sc.to_native(X.SCVal.from_xdr(sim.results[0].xdr))
    return {k: (v.hex() if isinstance(v, (bytes, bytearray)) else
                (v.address if hasattr(v, "address") else v)) for k, v in view.items()}


def verify(receipt):
    payload = receipt["payload"]
    signature = bytes.fromhex(receipt["signature"])
    public_key = bytes.fromhex(receipt["signer_public_key"])

    # 1. the signature
    digest = hashlib.sha256(canonical(payload)).digest()
    r = int.from_bytes(signature[:32], "big")
    s = int.from_bytes(signature[32:], "big")
    der = ecutils.encode_dss_signature(r, s)
    key = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), public_key)
    try:
        key.verify(der, digest, ec.ECDSA(ecutils.Prehashed(hashes.SHA256())))
    except InvalidSignature:
        return False, "signature does not verify against the passkey public key in the receipt"

    # 2. the escrow's own record
    view = payment_view(payload["escrow"], int(payload["payment_id"]))
    checks = [
        ("payout_address", str(view.get("dest"))),
        ("payout_id", view.get("dest_muxed_id")),
        ("quote_hash", view.get("quote_hash")),
        ("net", str(view.get("net_amount"))),
        ("fee", str(view.get("fee"))),
        ("channel", str(view.get("route"))),
    ]
    for field, expected in checks:
        if str(payload.get(field)) != str(expected):
            return False, "receipt %s (%s) does not match the escrow record (%s)" % (
                field, payload.get(field), expected)
    if str(view.get("status")) != "CLAIMED":
        return False, "the escrow says this payment is %s, not CLAIMED" % view.get("status")

    # 3. the claim transaction
    tx = http_json("%s/transactions/%s" % (HORIZON, payload["claim_tx"]))
    if not tx.get("successful"):
        return False, "the claim transaction did not succeed"
    if int(tx["ledger"]) != int(payload["claim_ledger"]):
        return False, "the receipt names ledger %s but the claim landed in %s" % (
            payload["claim_ledger"], tx["ledger"])

    return True, "signature, escrow record and ledger all agree"


def main():
    path = sys.argv[1] if len(sys.argv) > 1 else "evidence/receipt-9.json"
    receipt = json.load(open(path))
    ok, reason = verify(receipt)
    print(("VALID: " if ok else "INVALID: ") + reason)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
