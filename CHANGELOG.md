# Changelog

## v1.0-full-orbit — 2026-12-26

The build frozen for Stellar Hacks: Full Orbit. Everything below is on Stellar testnet.

**What the freeze contains.** Two Soroban contracts (the escrow and a policy account), the page set under `staging/`, the Python verifier and the transaction scripts under `scripts/`, and the evidence under `evidence/`. The contract sources are unchanged from the earlier rounds; this round changed the pages, the evidence and the tests, not the escrow.

**Contracts.**

| Contract | Address | wasm sha256 |
| --- | --- | --- |
| Escrow | `CDVNBGKX4VVTTS7YUVQ2DW5NEBKY352X2JB5AXDPLMSZ62WOKODHVEQ3` | `4bf4126398edb4cc7c9a20e51414c64fa636fbaa4b4b2b792cd222399f35ab67` |
| Policy account (passkey) | `CBSZKQLFEAZKY3TNZTHH5ZIAGOV4Z7CJ2HF3NGWJSBXTXX7FOKB3DNMN` | `834e8c403758813b54a09d2d4099788de37e45e4bf4535459f16b127a8cde2c9` |
| Policy account (software key, demo) | `CCL2NG555WC76OIIGR2H6AQ6TPEB3A4AFJ4543X3MAVITDDJ3DNAQNYA` | same account wasm as above |
| Token | `CCBT565O7Y2CBPCE7W6AWOMR2KNMM3LY2KTDEHGEGXDFCWZSPSCLRHMN` | built-in Stellar Asset Contract |

Both wasm hashes were reproduced from a clean clone with `stellar contract build` (stellar-cli 30.1.0) on 2026-12-26 and matched the deployed bytes.

**Payments the evidence rests on.**

| Payment | What it shows | Where |
| --- | --- | --- |
| 99 | The judge path end to end: lock `35f6e133…` in ledger 6444280, claim `4f137629…` in ledger 6444287, receipt CHAIN-VERIFIED | `evidence/judge-run.json` |
| 8 | The passkey account authorised a settlement; the v2 receipt checks against the chain | `evidence/receipt-8-v2.json`, `/policy` |
| 97 | The policy account's own accepted claim, 0.003 PFT on the bank channel | `evidence/policy-account.json`, `/policy` |
| 13, 6, 8 (escrow refusals) | Destination mismatch, already settled, before the deadline, each paired with the allowed call | `evidence/refusals.json`, `/judge` |
| 59, 60, 94 | A claim, a reclaim after the deadline, and a two-address split | `evidence/`, `/pilot` |

**Pages added in this round.**

- `/policy` — the account policy, its live values read from the contract, the one settlement the passkey account authorised, and a second account whose three transactions show the policy accepting one call and refusing two.
- `/pilot/differentiation` — the four ways a payout can run with the function, event or verifier check behind each claim, who pays for what, why not a spreadsheet and a bank transfer, the fee at three amounts computed from the contract's bps, and what blocks mainnet.

**Changed in this round.** The landing page lost the account-policy block and gained links to the walkthrough and the pilot; the receive page opens on the claim for a claim link; the receipt page names the authoritative field for each value and translates the contract's error codes; the judge walkthrough gained the refusal ledger and now states which refusals carry diagnostic events; the README and the evidence index say which evidence is canonical and which is a record of earlier deployments; the scripts stop with a sentence instead of a traceback when the keys file is missing, and `scripts/check_deployment.py` checks all twelve transactions with no keys.

**Tests.** 16 escrow unit tests and 2 property tests (a fee-rate invariant over 250 generated cases, and a claim paying out exactly what was locked over 40 generated cases), plus 14 receipt-verifier tests. The property tests were shown to fail when the fee arithmetic was deliberately changed to round up.
