#!/usr/bin/env python3
"""Regression tests for scripts/verify_receipt.py.

The point of these tests is the two forgeries that used to pass:

  * evidence/receipt-9-forged-anytx.json carries a brand new P-256 key and a re-signed
    payload, and names a lock transaction instead of the claim. It must be INVALID.
  * evidence/receipt-9.json is the real receipt for payment 9. It must stay VALID.

The settlement-v2 receipt carries legs. Payment 8 on the current escrow pays one leg at
10000 bps; the tests also move that leg to another address and drop the bps to 9000, and
expect the verifier to refuse both, so a split cannot be claimed that the chain did not pay.

The transaction binding is also checked on its own, by pointing the real payload at the
lock transaction and expecting the settlement check to refuse it.

The classic-account case is covered too. Payment 6 was locked to a classic G recipient
(GBWTP26T...) and claimed with that account's own authorisation; no receipt was ever made
for it. The test builds a well-formed receipt for it in memory, signed by a key that is
not the account's, and expects the verifier to refuse the signature binding while still
proving the escrow record and the settlement transaction. Nothing is written to evidence.

Needs the Stellar testnet (read-only RPC and Horizon). No secret, nothing is sent.

Run: python3 scripts/test_verify_receipt.py
"""
import hashlib
import json
import os
import sys
import unittest

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric import utils as ecutils

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)

import verify_receipt as verifier  # noqa: E402

LOCK_TX = "24ada49299e33db8e5cc3e2f73f142d82867a44481b8fe52c4fdc46b3e0be39c"


def evidence(name):
    with open(os.path.join(ROOT, "evidence", name)) as fh:
        return json.load(fh)


class VerifyReceiptTest(unittest.TestCase):
    def check(self, name, want_valid):
        ok, reason = verifier.verify(evidence(name))
        print("%s: %s - %s" % (name, "VALID" if ok else "INVALID", reason))
        self.assertEqual(ok, want_valid, reason)
        return reason

    def test_original_receipt_stays_valid(self):
        self.check("receipt-9.json", True)

    def test_forged_key_and_lock_tx_is_invalid(self):
        reason = self.check("receipt-9-forged-anytx.json", False)
        self.assertIn("does not verify against the signer recorded in account contract", reason)
        self.assertIn("is not this payment's settlement", reason)

    def test_tampered_amount_is_invalid(self):
        self.check("receipt-9-tampered.json", False)

    def test_settlement_v2_receipt_with_legs_is_valid(self):
        self.check("receipt-8.json", True)

    def test_leg_without_a_transfer_is_invalid(self):
        receipt = evidence("receipt-8.json")
        payload = dict(receipt["payload"])
        payload["legs"] = [{"to": "GBWTP26TS3CBF7D7QLQNXAQQUHMVOTDDCLRSLCGESLR57SKG7T7YBBN5",
                            "bps": 10000}]
        ok, reason = verifier.verify(dict(receipt, payload=payload))
        print("leg paid to another address: %s - %s" % ("VALID" if ok else "INVALID", reason))
        self.assertFalse(ok, reason)
        self.assertIn("has no transfer", reason)

    def test_legs_must_add_up_to_10000(self):
        receipt = evidence("receipt-8.json")
        payload = dict(receipt["payload"])
        payload["legs"] = [{"to": payload["payout_address"], "bps": 9000}]
        ok, reason = verifier.verify(dict(receipt, payload=payload))
        print("legs at 9000 bps: %s - %s" % ("VALID" if ok else "INVALID", reason))
        self.assertFalse(ok, reason)
        self.assertIn("add up to 9000 bps, not 10000", reason)

    def test_settlement_transaction_must_be_the_claim(self):
        payload = dict(evidence("receipt-9.json")["payload"])
        view = verifier.payment_view(payload["escrow"], int(payload["payment_id"]))

        ok, reason = verifier.claim_tx_check(payload, view)
        print("real claim tx: %s - %s" % ("settled" if ok else "refused", reason))
        self.assertTrue(ok, reason)

        forged = dict(payload, claim_tx=LOCK_TX)
        ok, reason = verifier.claim_tx_check(forged, view)
        print("lock tx as claim_tx: %s - %s" % ("settled" if ok else "refused", reason))
        self.assertFalse(ok, reason)
        self.assertIn("is not this payment's settlement", reason)


class ClassicAccountTest(unittest.TestCase):
    ESCROW = "CDXKQBSUSJERRAGKD4234O34GEANAFML7JKGUNBBNUB4LIMDVPM746SA"
    PAYMENT = 6
    CLAIM_TX = "b4bb8bb4fd45b5a5c7ce21310dac657653852a85c94ed3c25a42b2ee000fc3db"

    def receipt_for_payment_6(self):
        view = verifier.payment_view(self.ESCROW, self.PAYMENT)
        tx = verifier.http_json("%s/transactions/%s" % (verifier.HORIZON, self.CLAIM_TX))
        payload = {
            "kind": "payoutfirst.receipt.v1",
            "network": "testnet",
            "escrow": self.ESCROW,
            "account": str(view["recipient"]),
            "payment_id": self.PAYMENT,
            "quote_hash": str(view["quote_hash"]),
            "net": str(view["net_amount"]),
            "fee": str(view["fee"]),
            "payout_address": str(view["dest"]),
            "payout_id": view["dest_muxed_id"],
            "channel": str(view["route"]),
            "claim_tx": self.CLAIM_TX,
            "claim_ledger": int(tx["ledger"]),
            "claim_closed_at": tx["created_at"],
        }
        # a passkey key that is not the recipient's, exactly the shape the old verifier accepted
        key = ec.generate_private_key(ec.SECP256R1())
        numbers = key.public_key().public_numbers()
        signer = b"\x04" + numbers.x.to_bytes(32, "big") + numbers.y.to_bytes(32, "big")
        digest = hashlib.sha256(verifier.canonical(payload)).digest()
        der = key.sign(digest, ec.ECDSA(ecutils.Prehashed(hashes.SHA256())))
        r, s = ecutils.decode_dss_signature(der)
        return {
            "payload": payload,
            "signature": (r.to_bytes(32, "big") + s.to_bytes(32, "big")).hex(),
            "signer_public_key": signer.hex(),
            "signer_kind": "passkey P-256 (secp256r1), ECDSA over sha256 of the canonical payload",
            "canonicalization": "json.dumps(payload, sort_keys=True, separators=(',', ':'))",
        }

    def test_classic_recipient_is_named_not_trusted(self):
        receipt = self.receipt_for_payment_6()
        account = receipt["payload"]["account"]
        self.assertTrue(account.startswith("G"), account)

        ok, reason = verifier.verify(receipt)
        print("classic recipient %s: %s - %s" % (account, "VALID" if ok else "INVALID", reason))
        self.assertFalse(ok, reason)
        self.assertIn("is a classic Stellar account", reason)
        # the recipient binding and the settlement transaction still hold for a classic account
        self.assertNotIn("is not the recipient the escrow recorded", reason)
        self.assertNotIn("is not this payment's settlement", reason)

    def test_classic_settlement_transaction_is_recognised(self):
        receipt = self.receipt_for_payment_6()
        view = verifier.payment_view(self.ESCROW, self.PAYMENT)
        ok, reason = verifier.claim_tx_check(receipt["payload"], view)
        print("classic claim_to for payment %d: %s - %s" % (self.PAYMENT,
                                                            "settled" if ok else "refused", reason))
        self.assertTrue(ok, reason)
        self.assertIn("claim_to()", reason)


if __name__ == "__main__":
    unittest.main(verbosity=2)
