#!/usr/bin/env python3
"""Send the escrow test token from its issuer to a testnet address.

    python3 scripts/send_test_token.py G... 400

The destination must already hold a trustline for the asset; a payment to an account without one
fails with op_no_trust, and a trustline can only be created by the account's own key.
"""

import json
import os
import sys
import urllib.request

from stellar_sdk import Asset, Keypair, Network, Payment, Server, TransactionBuilder
from stellar_sdk.exceptions import BadRequestError

HORIZON = "https://horizon-testnet.stellar.org"
PASSPHRASE = Network.TESTNET_NETWORK_PASSPHRASE
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
from pf_state import load_state

server = Server(HORIZON)


def main():
    if len(sys.argv) < 3:
        print(__doc__)
        return 1
    destination, amount = sys.argv[1], sys.argv[2]
    state = load_state(os.path.join(ROOT, "keys", "state-escrow.json"), "scripts/send_test_token.py")
    issuer = Keypair.from_secret(state["issuer"]["secret"])
    asset = Asset("USDC", issuer.public_key)
    print("asset %s:%s" % (asset.code, asset.issuer))

    account = json.load(urllib.request.urlopen(urllib.request.Request(
        "%s/accounts/%s" % (HORIZON, destination), headers={"User-Agent": "Mozilla/5.0"}), timeout=30))
    held = ["%s:%s" % (b["asset_code"], b["asset_issuer"]) for b in account["balances"] if b.get("asset_type") != "native"]
    print("destination trustlines: %s" % (held or "none"))
    if "%s:%s" % (asset.code, asset.issuer) not in held:
        print("refusing: %s has no trustline for this asset, so the payment would fail with op_no_trust" % destination)
        return 2

    transaction = (
        TransactionBuilder(source_account=server.load_account(issuer.public_key),
                           network_passphrase=PASSPHRASE, base_fee=100000)
        .set_timeout(120)
        .append_operation(Payment(destination=destination, asset=asset, amount=amount))
        .build()
    )
    transaction.sign(issuer)
    try:
        result = server.submit_transaction(transaction)
    except BadRequestError as error:
        print("failed: %s" % getattr(error, "extras", error))
        return 3
    print("sent %s %s to %s" % (amount, asset.code, destination))
    print("hash %s" % result["hash"])
    print("https://stellar.expert/explorer/testnet/tx/%s" % result["hash"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
