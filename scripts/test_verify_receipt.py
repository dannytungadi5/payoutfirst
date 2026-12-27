#!/usr/bin/env python3
"""Regression tests for scripts/verify_receipt.py.

The verifier reads payoutfirst.receipt.v2: a receipt has to name the asset it paid and the
settlement that closed the payment, because a v1 receipt names neither and so cannot be tied
to the escrow's token or to the transaction that settled it. That is the first thing pinned
here: every v1 receipt in evidence/ must come back INVALID, and the reason must say so by name
rather than fail somewhere further down.

The rest of the file tests the v2 verifier against the canonical v2 receipt,
evidence/receipt-12-v2.json, and the forgeries are built from it in memory. They are not read
from evidence/receipt-9-*.json, which are v1 and would be refused on their format before the
signature and transaction checks ever ran:

 * re-signing the canonical payload with a fresh P-256 key must be refused, because the signer
   is read from the account contract and never from the key carried inside the receipt;
 * changing the net must be refused, by the signature and by the escrow record both;
 * pointing settlement_tx at the lock transaction must be refused, because a successful
   transaction that touches the same payment is not the settlement of it;
 * a leg paid to another address, and legs that do not add up to 10000 bps, must be refused.

The classic-account case is covered too. Payment 6 on the earlier escrow was locked to a
classic G recipient and claimed with that account's own authorisation; no receipt was ever made
for it. The test builds a well-formed v2 receipt for it from the escrow's own record, signed by
a key that is not the account's, and expects the verifier to refuse the signature binding while
still proving the recipient binding and the settlement transaction. Nothing is written to
evidence.

Needs the Stellar testnet (read-only RPC and Horizon). No secret, nothing is sent.
A read that does not answer after its retries is not a wrong receipt: those cases are reported
as a temporary skip naming the endpoint, never as a mismatch.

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

# The lock transaction of payment 8 on the canonical escrow. It is a real transaction on the
# same payment that is not the settlement, which is exactly what a forged receipt would name.
LOCK_TX_8 = "26f2eded37072689a18c18f161a3287e627630aa53ce0b427134b1403b286cec"
CANONICAL_RECEIPT = "receipt-12-v2.json"
OTHER_ADDRESS = "GBWTP26TS3CBF7D7QLQNXAQQUHMVOTDDCLRSLCGESLR57SKG7T7YBBN5"


def evidence(name):
    with open(os.path.join(ROOT, "evidence", name)) as fh:
        return json.load(fh)


def resign(payload):
    """A signature over the payload by a key that is not the recipient's."""
    key = ec.generate_private_key(ec.SECP256R1())
    numbers = key.public_key().public_numbers()
    signer = b"\x04" + numbers.x.to_bytes(32, "big") + numbers.y.to_bytes(32, "big")
    digest = hashlib.sha256(verifier.canonical(payload)).digest()
    der = key.sign(digest, ec.ECDSA(ecutils.Prehashed(hashes.SHA256())))
    r, s = ecutils.decode_dss_signature(der)
    return (r.to_bytes(32, "big") + s.to_bytes(32, "big")).hex(), signer.hex()


def checked(testcase, receipt, label=None):
    """Run the verifier and turn "no verdict" into a temporary skip that names the endpoint.

    A busy RPC endpoint is not a wrong receipt, so it must not show up as one: the run says the
    check could not finish, and it says why.
    """
    ok, reason = verifier.verify(receipt)
    if ok is None:
        raise unittest.SkipTest("temporary: " + reason)
    if label:
        print("%s: %s - %s" % (label, "VALID" if ok else "INVALID", reason))
    return ok, reason

class V1ReceiptTest(unittest.TestCase):
    """A v1 receipt carries neither the asset nor the settlement, so it cannot be proven."""

    def check_refused(self, name):
        ok, reason = checked(self, evidence(name), name)
        self.assertFalse(ok, reason)
        self.assertIn("payoutfirst.receipt.v2", reason)
        self.assertIn("payoutfirst.receipt.v1", reason)
        return reason

    def test_receipt_9_is_refused_and_asked_to_be_v2(self):
        self.check_refused("receipt-9.json")

    def test_receipt_9_tampered_is_refused_and_asked_to_be_v2(self):
        self.check_refused("receipt-9-tampered.json")

    def test_receipt_9_forged_is_refused_and_asked_to_be_v2(self):
        self.check_refused("receipt-9-forged-anytx.json")

    def test_receipt_8_v1_is_refused_and_asked_to_be_v2(self):
        self.check_refused("receipt-8.json")


class CanonicalReceiptTest(unittest.TestCase):
    """The v2 verifier against the canonical v2 receipt and against forgeries of it."""

    def setUp(self):
        self.receipt = evidence(CANONICAL_RECEIPT)
        self.payload = dict(self.receipt["payload"])
        self.view = verifier.payment_view(self.payload["escrow"], int(self.payload["payment_id"]))

    def check(self, receipt, want_valid):
        ok, reason = checked(self, receipt, "case")
        self.assertEqual(ok, want_valid, reason)
        return reason

    def test_canonical_v2_receipt_is_valid(self):
        reason = self.check(self.receipt, True)
        self.assertIn("signature, escrow record and settlement transaction all agree", reason)

    def test_a_busy_endpoint_is_not_a_wrong_receipt(self):
        """The RPC's own overload error must end in no verdict, not in INVALID.

        This is the failure the second audit hit: "preflight queue full; retry later" came back
        from the endpoint and the run called the receipt INVALID. The read is replaced here, so
        the case is tested without waiting for the network to be busy.
        """
        real = verifier.sim_read

        def busy(*args, **kwargs):
            raise verifier.UpstreamError(
                "soroban-testnet (simulate transaction) did not answer after 4 attempts: "
                "preflight queue full; retry later")

        verifier.sim_read = busy
        try:
            ok, reason = verifier.verify(self.receipt)
        finally:
            verifier.sim_read = real
        print("busy endpoint: %s - %s" % ("no verdict" if ok is None else ("VALID" if ok else "INVALID"), reason))
        self.assertIsNone(ok, reason)
        self.assertIn("no verdict", reason)
        self.assertIn("preflight queue full", reason)

    def test_a_busy_endpoint_in_the_settlement_events_is_not_a_wrong_receipt(self):
        """The legs check reads the settlement's events; a dead endpoint there is no verdict.

        This is the second leak the audit found: the events read sat inside a try that turned any
        failure into a problem, and a problem is an INVALID.
        """
        real = verifier.settlement_events

        def busy(*args, **kwargs):
            raise verifier.UpstreamError(
                "soroban-testnet (getTransaction) did not answer after 4 attempts: "
                "preflight queue full; retry later")

        verifier.settlement_events = busy
        try:
            ok, reason = verifier.verify(self.receipt)
        finally:
            verifier.settlement_events = real
        print("busy settlement events: %s - %s"
              % ("no verdict" if ok is None else ("VALID" if ok else "INVALID"), reason))
        self.assertIsNone(ok, reason)
        self.assertIn("no verdict", reason)

    def test_a_busy_horizon_is_not_a_missing_transaction(self):
        """A Horizon read that never answers must not be reported as "there is no transaction"."""
        import urllib.error
        real_json = verifier.http_json
        real_backoff = verifier.RETRY_BACKOFF

        def dead(*args, **kwargs):
            raise urllib.error.URLError("connection reset by peer")

        verifier.http_json = dead
        verifier.RETRY_BACKOFF = (0, 0, 0)  # the retry still happens; the test just does not wait
        try:
            ok, reason = verifier.verify(self.receipt)
        finally:
            verifier.http_json = real_json
            verifier.RETRY_BACKOFF = real_backoff
        print("busy horizon: %s - %s"
              % ("no verdict" if ok is None else ("VALID" if ok else "INVALID"), reason))
        self.assertIsNone(ok, reason)
        self.assertNotIn("there is no transaction", reason)

    def test_resigned_payload_is_refused(self):
        signature, signer = resign(self.payload)
        forged = dict(self.receipt, signature=signature, signer_public_key=signer)
        reason = self.check(forged, False)
        self.assertIn("does not verify against the signer recorded in account contract", reason)

    def test_changed_net_is_refused_by_the_record_as_well_as_the_signature(self):
        payload = dict(self.payload, net=str(int(self.payload["net"]) + 1))
        reason = self.check(dict(self.receipt, payload=payload), False)
        self.assertIn("does not verify against the signer recorded in account contract", reason)
        self.assertIn("does not match the escrow record", reason)

    def test_lock_transaction_as_settlement_is_refused(self):
        payload = dict(self.payload, settlement_tx=LOCK_TX_8)
        reason = self.check(dict(self.receipt, payload=payload), False)
        self.assertIn("is not this payment's settlement", reason)

    def test_leg_paid_to_another_address_is_refused(self):
        payload = dict(self.payload, legs=[{"to": OTHER_ADDRESS, "bps": 10000}])
        reason = self.check(dict(self.receipt, payload=payload), False)
        self.assertIn("has no transfer", reason)

    def test_legs_must_add_up_to_10000(self):
        payload = dict(self.payload, legs=[{"to": self.payload["payout_address"], "bps": 9000}])
        reason = self.check(dict(self.receipt, payload=payload), False)
        self.assertIn("add up to 9000 bps, not 10000", reason)

    def test_real_settlement_is_recognised(self):
        ok, reason = verifier.claim_tx_check(self.payload, self.view)
        print("real settlement: %s - %s" % ("settled" if ok else "refused", reason))
        self.assertTrue(ok, reason)
        self.assertIn("settlement binds this payment", reason)

    def test_lock_transaction_is_not_a_settlement(self):
        forged = dict(self.payload, settlement_tx=LOCK_TX_8)
        ok, reason = verifier.claim_tx_check(forged, self.view)
        print("lock tx as settlement: %s - %s" % ("settled" if ok else "refused", reason))
        self.assertFalse(ok, reason)
        self.assertIn("is not this payment's settlement", reason)


class ClassicAccountTest(unittest.TestCase):
    """A classic G account holds ed25519 signers only, so a passkey signature cannot bind to it."""

    ESCROW = "CDXKQBSUSJERRAGKD4234O34GEANAFML7JKGUNBBNUB4LIMDVPM746SA"
    PAYMENT = 6
    CLAIM_TX = "b4bb8bb4fd45b5a5c7ce21310dac657653852a85c94ed3c25a42b2ee000fc3db"

    def receipt_for_payment_6(self):
        view = verifier.payment_view(self.ESCROW, self.PAYMENT)
        record = verifier.read_payment(self.ESCROW, self.PAYMENT)
        tx = verifier.http_json("%s/transactions/%s" % (verifier.HORIZON, self.CLAIM_TX))
        # This escrow answers payment_view, which does not carry the token: the token is the one the
        # settlement moved, and the settlement check reads it from the transaction itself.
        token = str(record.get("token") or "")
        if not token:
            # The view carries no token, so read it from the settlement itself: the token contract is
            # the contract that emitted the transfers in that transaction.
            for contract, topics, data in verifier.settlement_events(self.CLAIM_TX):
                if contract and contract != self.ESCROW:
                    token = contract
                    break
        try:
            asset = str(verifier.sim_read(token, "name", [])) if token else ""
        except Exception:
            asset = ""
        record_legs = view.get("legs")
        legs = ([{"to": str(leg.get("to")), "bps": int(leg.get("bps", 0))} for leg in record_legs]
                if record_legs else None)
        payload = {
            "kind": "payoutfirst.receipt.v2",
            "network": "testnet",
            "escrow": self.ESCROW,
            "account": str(view["recipient"]),
            "payment_id": self.PAYMENT,
            "quote_hash": str(view["quote_hash"]),
            "net": str(view["net_amount"]),
            "fee": str(view["fee"]),
            "payout_address": str(view["dest"]),
            "payout_id": view["dest_muxed_id"],
            "legs": legs,
            "channel": str(view["route"]),
            "asset": asset,
            "token": token,
            "settlement_kind": "claim",
            "settlement_tx": self.CLAIM_TX,
            "settlement_ledger": int(tx["ledger"]),
            "claim_closed_at": tx["created_at"],
        }
        signature, signer = resign(payload)
        return {
            "payload": payload,
            "signature": signature,
            "signer_public_key": signer,
            "signer_kind": "passkey P-256 (secp256r1), ECDSA over sha256 of the canonical payload",
            "canonicalization": "json.dumps(payload, sort_keys=True, separators=(',', ':'))",
        }

    def test_classic_recipient_is_named_not_trusted(self):
        receipt = self.receipt_for_payment_6()
        account = receipt["payload"]["account"]
        self.assertTrue(account.startswith("G"), account)

        ok, reason = checked(self, receipt, "classic recipient %s" % account)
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


class ExitCodeTest(unittest.TestCase):
    """Only a concluded INVALID may leave this verifier as exit code 1.

    The second audit hit the opposite: http.client.IncompleteRead is not an OSError, its text
    matches none of the retryable markers, so it escaped the retry and reached the top of the
    script, which exited 1 - the code the site tells a reader means INVALID. A connection that
    closed mid-body would have called a valid receipt wrong.
    """

    def test_incomplete_read_is_transient_and_ends_without_a_verdict(self):
        import http.client
        self.assertTrue(verifier._is_transient(http.client.IncompleteRead(b"x" * 10, 50)))
        self.assertTrue(verifier._is_transient(http.client.RemoteDisconnected("closed")))
        self.assertTrue(verifier._is_transient(http.client.BadStatusLine("garbage")))
        real = verifier.RETRY_BACKOFF
        verifier.RETRY_BACKOFF = (0,)
        try:
            with self.assertRaises(verifier.UpstreamError) as caught:
                verifier.with_retry(
                    lambda: (_ for _ in ()).throw(http.client.IncompleteRead(b"x" * 10, 50)),
                    "a read that closed mid-body")
        finally:
            verifier.RETRY_BACKOFF = real
        self.assertIn("IncompleteRead", str(caught.exception))
        self.assertIn("did not answer", str(caught.exception))

    def test_an_incomplete_read_inside_verify_is_no_verdict(self):
        import http.client
        real = verifier.sim_read
        verifier.sim_read = lambda *a, **k: (_ for _ in ()).throw(
            verifier.UpstreamError("the endpoint closed mid-body: IncompleteRead(10 bytes read)"))
        try:
            ok, reason = verifier.verify(evidence(CANONICAL_RECEIPT))
        finally:
            verifier.sim_read = real
        self.assertIsNone(ok, reason)
        self.assertIn("no verdict", reason)

    def run_main(self, argv):
        import io
        import contextlib
        real = sys.argv
        sys.argv = argv
        out = io.StringIO()
        try:
            with contextlib.redirect_stdout(out):
                code = verifier.main()
        finally:
            sys.argv = real
        return code, out.getvalue()

    def test_an_unexpected_failure_exits_two_not_one(self):
        real = verifier.verify
        verifier.verify = lambda receipt: (_ for _ in ()).throw(RuntimeError("a bug in the verifier"))
        try:
            code, out = self.run_main(["verify_receipt.py", os.path.join(ROOT, "evidence", CANONICAL_RECEIPT)])
        finally:
            verifier.verify = real
        print("unexpected failure: exit %d - %s" % (code, out.strip()))
        self.assertEqual(code, 2, out)
        self.assertIn("UNRESOLVED", out)
        self.assertIn("did not reach a verdict", out)

    def test_a_missing_file_exits_two_not_one(self):
        code, out = self.run_main(["verify_receipt.py", os.path.join(ROOT, "evidence", "no-such-receipt.json")])
        print("missing file: exit %d - %s" % (code, out.strip()))
        self.assertEqual(code, 2, out)
        self.assertIn("UNRESOLVED", out)

    def test_a_broken_json_file_exits_two_not_one(self):
        import tempfile
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as handle:
            handle.write("{ this is not json")
            path = handle.name
        try:
            code, out = self.run_main(["verify_receipt.py", path])
        finally:
            os.unlink(path)
        print("broken json: exit %d - %s" % (code, out.strip()))
        self.assertEqual(code, 2, out)
        self.assertIn("not JSON", out)

    def test_two_arguments_exit_two_not_one(self):
        code, out = self.run_main(["verify_receipt.py", "one.json", "two.json"])
        print("two arguments: exit %d - %s" % (code, out.strip()))
        self.assertEqual(code, 2, out)
        self.assertIn("one receipt at a time", out)


if __name__ == "__main__":
    unittest.main(verbosity=2)
