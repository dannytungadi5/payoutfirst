# PayoutFirst

PayoutFirst is an escrow payout rail on Stellar. The recipient picks the payout channel and sees the net amount before the sender locks anything. The sender locks funds against that quote. The recipient settles it before the deadline, and the sender can take the funds back afterwards if it was never settled. Every step is a public testnet transaction.

**Testnet only.** The amounts below are test tokens issued on testnet. Nothing here is real money, and there is no anchor integration.

- [Live testnet demo](https://main.payoutfirst-staging.pages.dev/)
- [Landing page](https://landing.payoutfirst.pages.dev/)
- [Source repository](https://github.com/dannytungadi5/payoutfirst)
- [MIT License](LICENSE)

The live demo above serves the settlement v2 build in this repository's `staging/` folder, the same build the transactions in this file were made with. The transactions are the source of truth for what the contract does.

## What the contract enforces

- **One way out.** `claim_to` is the only function that moves a locked payment. It checks the destination, the payout id, the quote hash, the net, the fee and the expiry against what `lock` stored, and refuses anything that differs. An earlier design had a second path, `claim()`, which paid the payout legs without checking the destination or the quote. It is gone.
- **Both sides sign the lock.** `lock` requires the sender and the recipient. A payment cannot be created to a destination the recipient never agreed to.
- **The split is the agreed split.** Payout legs are written at lock time. Each leg is paid at its basis-point share, and the last leg takes the remainder so the payout is exact to the stroop. The settlement event carries the destination, the payout id and every leg, so a receipt can prove the split from the ledger alone.
- **The fee does not come out of the recipient.** The sender pays the net plus the channel fee, the recipient receives the net in full, and the fee goes to the treasury after the legs are paid.
- **Settled before the money moves.** A payment is marked settled before the first transfer, so a second call in the same ledger cannot pass the guard.

## How a payment works

1. Sender and recipient agree a quote. Its 32-byte hash, the net, the fee, the deadline, the destination and the payout legs are written when the payment is locked.
2. `lock` takes the sender's signature and the recipient's.
3. Before the deadline, the recipient calls `claim_to` with the same quote: destination, payout id, quote hash, net, fee, expiry and legs. Anything that does not match the stored record is refused.
4. After the deadline, the sender calls `reclaim` and gets the net plus the fee back.
5. Anyone can read the payment. `read_payment(id)` returns the whole record, and `payment_view(id)` returns the status, quote hash, net, fee, expiry, destination, payout id and legs. `payment_view(id)` is the only status the contract guarantees: `status(id)` returns `LOCKED`, `CLAIMED` or `RECLAIMED` and does not report `EXPIRED`, so read `payment_view` whenever the deadline matters.

## The recipient account

`contracts/account` is a custom account. Its `__check_auth` verifies a WebAuthn P-256 assertion and applies a payout policy to the same call. The policy allows two calls on the escrow and nothing else: `lock`, where the account is the recipient co-signing the quote, and `claim_to`, where the destination and every payout leg must be on the account's allowlist and the net must fit the period limit. A lock where the account would be the sender is refused, so the period limit cannot be bypassed by locking from the account. It is refused because the token transfer it would trigger needs the account's authorisation on a contract the policy does not allow.

The account is set up by its constructor inside the deploy transaction: signer, relying-party hash, origin, escrow, allowlist, limit and period length are written with the code. There is no window in which the account is live without its signer. `last_auth_error()` is not a record of why a call was refused: a refused auth check is rolled back with the rest of its transaction, so the value stays 0. A policy refusal does surface in the simulation's diagnostic events; a passkey signature that fails verification does not, because it panics inside the crypto check.

## Channel fees

The recipient receives the full quoted amount in every case. The sender pays the quoted amount plus the channel fee. The figures below are calculated on a 200.00 test-token quote.

| Channel | Contract rate | Fee on 200.00 | Sender pays | Recipient receives |
| --- | ---: | ---: | ---: | ---: |
| Bank | 125 bps | 2.50 | 202.50 | 200.00 |
| E-wallet | 90 bps | 1.80 | 201.80 | 200.00 |
| Cash pickup | 225 bps | 4.50 | 204.50 | 200.00 |
| Keep as PFT (test token) | 25 bps | 0.50 | 200.50 | 200.00 |

The contract accepts exactly `bank`, `ewallet`, `cash` and `usdc`. Any other channel symbol is refused with contract error 16.

## Canonical deployment

| What | Address | Deploy transaction | Ledger | Code |
| --- | --- | --- | --- | --- |
| Escrow | `CDVNBGKX4VVTTS7YUVQ2DW5NEBKY352X2JB5AXDPLMSZ62WOKODHVEQ3` | [4b35552e95324d5ebe135106ef7031eac1d16dc58822bace03a8c43e2c0e2da4](https://stellar.expert/explorer/testnet/tx/4b35552e95324d5ebe135106ef7031eac1d16dc58822bace03a8c43e2c0e2da4) | 6431701 | wasm `4bf4126398edb4cc7c9a20e51414c64fa636fbaa4b4b2b792cd222399f35ab67`, 15,123 bytes |
| Recipient account | `CBSZKQLFEAZKY3TNZTHH5ZIAGOV4Z7CJ2HF3NGWJSBXTXX7FOKB3DNMN` | [31752b714363c4e09ba37c44e01ef9795ac4e28b8bc92b9d856552a7699751ee](https://stellar.expert/explorer/testnet/tx/31752b714363c4e09ba37c44e01ef9795ac4e28b8bc92b9d856552a7699751ee) | 6431705 | wasm `834e8c403758813b54a09d2d4099788de37e45e4bf4535459f16b127a8cde2c9`, 14,780 bytes |
| Treasury | `GCTVOHYHKIMZPFFS3R7MGWB5ZEBXSJTV7RFQUOLB3INPA347TMIKLX77` | separate account, holds the fee token on its own trustline | | |
| Test asset | `CCBT565O7Y2CBPCE7W6AWOMR2KNMM3LY2KTDEHGEGXDFCWZSPSCLRHMN` | issued on testnet for this regression | | |

Both wasm hashes above were read back from testnet: the code entry was fetched from each contract and hashed, so these are the bytes the network is running, not a build log.

## Regression evidence

Seven cases ran against the canonical contracts. Three of them are refusals: the host rejects them during simulation, so no transaction exists and none is claimed.

| Case | Transactions | Ledger | Result |
| --- | --- | --- | --- |
| Lock and settle once | lock [bfd663d2b589755ce4c89d2a9496067942cef7e1b1f6cc0f01fb982201c1d2b7](https://stellar.expert/explorer/testnet/tx/bfd663d2b589755ce4c89d2a9496067942cef7e1b1f6cc0f01fb982201c1d2b7), settle [8ad762202292ae7f64a8c88e228cdf77b9d4906065355f909cde9cfc4f8b80ca](https://stellar.expert/explorer/testnet/tx/8ad762202292ae7f64a8c88e228cdf77b9d4906065355f909cde9cfc4f8b80ca) | 6431712, 6431713 | both accepted |
| Second settlement on the same payment | none | | refused in simulation with contract error 6 (AlreadySettled) |
| Settlement authorized by an account that is not the recipient | lock [38bdf9b269f8e5b7de11a59c31e05e6868fdc14e9a2c6eface54d4b117f9c147](https://stellar.expert/explorer/testnet/tx/38bdf9b269f8e5b7de11a59c31e05e6868fdc14e9a2c6eface54d4b117f9c147) | 6431714 | lock accepted, settlement refused in simulation with an authorization error |
| Reclaim after the deadline | lock [efb31ac413cf8901ffc3fd25d1f8fdbdac0e87714d2b556b2d5000dfda26e0f7](https://stellar.expert/explorer/testnet/tx/efb31ac413cf8901ffc3fd25d1f8fdbdac0e87714d2b556b2d5000dfda26e0f7), reclaim [55062a3637315baaa361e561b13a752970df64f5ae42f8c1d66a87b1bbe19ad7](https://stellar.expert/explorer/testnet/tx/55062a3637315baaa361e561b13a752970df64f5ae42f8c1d66a87b1bbe19ad7) | 6431718, 6431723 | both accepted |
| 95/5 split paid as two legs | lock [34f6dfd7c7164f48f7aaf1badd3e3ad16090d7af5c661292c47469e84439cd3b](https://stellar.expert/explorer/testnet/tx/34f6dfd7c7164f48f7aaf1badd3e3ad16090d7af5c661292c47469e84439cd3b), settle [f733096cfcc9ddd6decac182e482ca2c5e99640e9afdaff8dc724f7029473398](https://stellar.expert/explorer/testnet/tx/f733096cfcc9ddd6decac182e482ca2c5e99640e9afdaff8dc724f7029473398) | 6431724, 6431725 | both accepted, 95/5 on a 20.00 net: first leg +19.00, second leg +1.00, fee 0.18 |
| Settlement authorized by the recipient account's passkey | lock [26f2eded37072689a18c18f161a3287e627630aa53ce0b427134b1403b286cec](https://stellar.expert/explorer/testnet/tx/26f2eded37072689a18c18f161a3287e627630aa53ce0b427134b1403b286cec), settle [4e3d8b5950a627bbfdeb28b13fc401b83204688abce4b6258fd5f846567da43a](https://stellar.expert/explorer/testnet/tx/4e3d8b5950a627bbfdeb28b13fc401b83204688abce4b6258fd5f846567da43a) | 6431726, 6431727 | both accepted |
| Lock without the recipient's signature | none | | refused in simulation with an authorization error |

The full record, including the legs, the balances before and after, and the result XDR of each accepted transaction, is in [`evidence/escrow-canonical-regression.json`](evidence/escrow-canonical-regression.json).

## Receipt

[`evidence/receipt-8.json`](evidence/receipt-8.json) is the receipt for the passkey settlement of payment 8 on the canonical escrow. It carries the escrow, the account, the payment id, the net, the fee, the payout address and the legs, signed with the account's P-256 passkey over the canonical payload. A verifier checks three things: the signature against the account's signer, that the claim transaction is a settlement of that payment on that escrow, and that every leg in the receipt was paid in that transaction.

`evidence/receipt-9.json` and `evidence/receipt-9-tampered.json` belong to the earlier deployment described below. They are not receipts for the canonical contract.

## Deployment history

These contracts are superseded. Evidence files that still name them belong to them, not to the canonical deployment.

- `CDXKQBSUSJERRAGKD4234O34GEANAFML7JKGUNBBNUB4LIMDVPM746SA`, with recipient account `CARRH7OCHBWIIUPGPHMV462ZM4SCCGLMQGJBGIWPSQDF6RWQ7DI37667` and treasury `GBF2NC6V4E64LTQPRA6LXIMIJWH7NSCAYJJKWRMEDHK2N3TCXSWRTBZR`. The earlier design, with two settlement paths.
- `CBQDFRLHL65CD3NVO3HE7SJEXNGEKMJC7Q2ZCVFOFFS2EWJ64W7DMWXL`, a deploy of this code against a treasury that could not hold the fee token. Kept as a record only.
- `CDO3SYXJDIMMDRISA2Z2OET4LMRSITQX6BZUK2LSPLT2Y4ZCUHAGLWMG`, the first testnet deployment, with its own four-case evidence.

## Market fit

Six figures, one argument: the flow into Indonesia is large, most of it starts in countries that do not settle in dollars, and the last leg is where a dollar-denominated settlement layer helps.

83% of Indonesia's 2025 remittance inflow came from Malaysia, Saudi Arabia, Taiwan and Hong Kong, and none of those four settles in dollars, so every one of those corridors carries an FX conversion before the money lands as rupiah. PayoutFirst settles the last leg: a dollar asset locked on Stellar and paid out as rupiah to a named recipient, in one step, with a receipt anyone can check. The four volume corridors are the roadmap.

| Figure | What it measures | Source |
| --- | --- | --- |
| USD 17.26 billion | Sent home by Indonesia's migrant workers in 2025. | Bank Indonesia, SEKI table V.31, 2025 column, provisional. [Table V.31 (PDF)](https://www.bi.go.id/seki/tabel/TABEL5_31.pdf) |
| 83% | Share of that inflow from four countries: Malaysia USD 4.77bn, Saudi Arabia USD 3.99bn, Taiwan USD 2.97bn, Hong Kong USD 2.63bn. | Bank Indonesia, SEKI table V.31, 2025 column. [Table V.31 (PDF)](https://www.bi.go.id/seki/tabel/TABEL5_31.pdf) |
| USD 13.89 billion | The same flow in the first nine months of 2026: Q1 4.539, Q2 4.627, Q3 4.719. | Bank Indonesia, SEKI table V.31, 2026 quarters. [Table V.31 (PDF)](https://www.bi.go.id/seki/tabel/TABEL5_31.pdf) |
| 5.71% | Average cost of sending USD 200 from the United States to Indonesia, or USD 11.41. USD 500 costs 3.80%. | World Bank, Remittance Prices Worldwide, US to Indonesia corridor, data collected 13 to 20 August 2025. [Corridor page](https://remittanceprices.worldbank.org/corridor/United-States/Indonesia) |
| 5.13% | Average across all corridors into Indonesia for a USD 200 send, against a global average of 6.36% and the G20 target of 3%. | World Bank, Remittance Prices Worldwide, Q3 2025 edition. [Q3 2025 report (PDF)](https://remittanceprices.worldbank.org/sites/default/files/2026-04/RPW_main_report_and_annex_Q325.pdf) |
| 2.18% | Measured average cost of a USD 200 stablecoin transfer across 270 corridors, median 1.99%, with blockchain transfer fees accounting for 0.48 points of that. | IMF Working Paper WP/26/230, October 2026. [Working paper](https://www.elibrary.imf.org/view/journals/001/2026/230/001.2026.issue-230-en.xml) |

### How to read these numbers

**The two World Bank figures measure different things.** 5.71% is the United States to Indonesia corridor for a USD 200 send, the corridor a dollar-funded sender would use. 5.13% is the average across every corridor into Indonesia. They are not interchangeable and neither one is a price for this service.

**The IMF figure is a benchmark for the rail, not a production cost.** It is what measured stablecoin transfers cost end to end across 270 corridors when the cheapest on and off ramps are used. It is not PayoutFirst's cost and it is not a claim that this service is cheaper than a named provider.

**The contract fee is not a total cost of production.** The escrow contract charges a fee per route. That fee carries no FX conversion and no anchor payout, so it is not comparable to a remittance price and is never set beside one.

**The World Bank collects twice a year.** The Q3 2025 edition reports prices collected 13 to 20 August 2025, so any comparison against it should say which collection it uses.

**Bank Indonesia figures are provisional.** The 2025 column and the 2026 quarters are marked provisional in the source table and are revised.

### Sources

1. Bank Indonesia, Statistik Ekonomi dan Keuangan Indonesia (SEKI), table V.31, remittances of Indonesian migrant workers by host country. https://www.bi.go.id/seki/tabel/TABEL5_31.pdf (this file is the current edition; it carries the 2025 column and the 2026 quarters used above)
2. World Bank, Remittance Prices Worldwide, United States to Indonesia corridor. https://remittanceprices.worldbank.org/corridor/United-States/Indonesia
3. World Bank, Remittance Prices Worldwide, Q3 2025 edition, main report and annex. https://remittanceprices.worldbank.org/sites/default/files/2026-04/RPW_main_report_and_annex_Q325.pdf
4. International Monetary Fund, Working Paper WP/26/230, Deconstructing the Stablecoin Sandwich: The Cost of Cross-Border Stablecoin Transfers, October 2026. https://www.elibrary.imf.org/view/journals/001/2026/230/001.2026.issue-230-en.xml

## Verify it yourself

- Read the code the network is running: `stellar contract fetch --id CDVNBGKX4VVTTS7YUVQ2DW5NEBKY352X2JB5AXDPLMSZ62WOKODHVEQ3 --network testnet` and hash the bytes. The result is `4bf4126398edb4cc7c9a20e51414c64fa636fbaa4b4b2b792cd222399f35ab67`, 15,123 bytes. The account answers to `834e8c403758813b54a09d2d4099788de37e45e4bf4535459f16b127a8cde2c9`, 14,780 bytes.
- Read any payment with `payment_view(id)` on the escrow. The quote hash, net, fee, expiry, destination, payout id and legs are contract state, not a screenshot.
- Open any transaction hash above on a testnet explorer. A refusal is listed as a refusal, without a hash, because it never reached the ledger.

## Run it yourself

Everything below was run on a clean clone of this branch before it was written down. Only the testnet scripts at the end need a secret, and they cannot run without one.

Prerequisites, in the versions this was run with:

- Rust 1.101.0 with cargo, plus the wasm target: `rustup target add wasm32v1-none`
- Stellar CLI 30.1.0. A plain `cargo build --target wasm32v1-none --release` stops with "soroban-sdk requires stellar-cli v30.0.0+ to build a contract", so build with `stellar contract build`.
- Python 3.10 with `python3 -m pip install -r requirements.txt` (stellar-sdk 17.1.0). The verifier also imports `cryptography` (51.0.1 here) for the P-256 check.

Clone the branch that carries the contracts, not the default branch:

```
git clone --branch feat/settlement-v2 https://github.com/dannytungadi5/payoutfirst
cd payoutfirst
```

Build both contracts:

```
cd contracts/escrow && stellar contract build
cd ../account && stellar contract build
```

That writes `contracts/escrow/target/wasm32v1-none/release/payoutfirst_escrow.wasm`, 15,123 bytes, sha256 `4bf4126398edb4cc7c9a20e51414c64fa636fbaa4b4b2b792cd222399f35ab67`, and `contracts/account/target/wasm32v1-none/release/payoutfirst_account.wasm`, 14,780 bytes, sha256 `834e8c403758813b54a09d2d4099788de37e45e4bf4535459f16b127a8cde2c9`. With this toolchain the bytes are identical to the code deployed on testnet, so `sha256sum` on your own build is a second way to check the deployed wasm.

Run the unit tests:

```
cargo test --manifest-path contracts/escrow/Cargo.toml
cargo test --manifest-path contracts/account/Cargo.toml
```

Expected: `test result: ok. 16 passed; 0 failed` for the escrow and `test result: ok. 13 passed; 0 failed` for the account. The first run spends about a minute and a half compiling soroban-sdk; the tests themselves run in well under a second. No network is used.

Check the receipts, including the forged one:

```
python3 scripts/test_verify_receipt.py
```

Expected: `Ran 9 tests` then `OK`, with printed lines that include `receipt-8.json: VALID - signature, escrow record and settlement transaction all agree` and `receipt-9-forged-anytx.json: INVALID - signature does not verify against the signer recorded in account contract ...`. These tests read testnet RPC and Horizon. They sign nothing and send nothing.

One receipt at a time:

```
python3 scripts/verify_receipt.py evidence/receipt-8.json
python3 scripts/verify_receipt.py evidence/receipt-9-forged-anytx.json
```

Expected output: `VALID: signature, escrow record and settlement transaction all agree` for the first, `INVALID: signature does not verify against the signer recorded in account contract ...` for the second.

The testnet regression scripts (`scripts/escrow_cases.py`, `escrow_demo_round.py`, `p3_run.py`, `p3_account.py`, `relayer_claim.py`, `make_receipt.py`) do not run from a clean clone. They read `keys/state-*.json`, which holds funded testnet secret keys and is not in the repository, so `python3 scripts/escrow_cases.py` stops immediately with `FileNotFoundError: keys/state-escrow.json`. Re-running them means funding new testnet accounts, writing that state file and issuing a fresh test token first. It is a setup job, not a single command. The transactions and receipts they produced are the ones recorded above.

## Security: what is covered, what is open, what is not claimed

**Covered by design.** Funds only move through the escrow contract, and every settlement is bound to the quote that was locked: `claim_to` refuses a destination, net, fee, expiry or leg set that differs from the record, so a settlement cannot be redirected after the fact. The recipient account is a contract account whose `__check_auth` verifies a WebAuthn P-256 assertion and then applies its payout policy to the same call, so the allowlist and the period limit are enforced by the account, not by the page. Receipts are checked against the chain, never against themselves: the signer is read from the account contract, the payment from `payment_view`, and the settlement transaction from the ledger, and a receipt that cannot be proven reads INVALID.

**Open, and stated rather than hidden.** The paid-quote endpoint keeps used transactions in Workers KV, which has no compare-and-set, so two requests carrying the same payment at the same instant can both pass the replay check; sequential reuse is refused. The demo's session wallet holds its secret in the browser's localStorage, which is what makes it a demo wallet and not a custody product. The reconciliation page reads a public RPC endpoint and says on the page when it could not finish a ledger.

The paid-quote endpoint is not enabled in this deployment: the page that described it is not served, and the key that signs a quote is not set, so nothing here offers it.

**Not claimed.** There has been no external security audit and no fuzzing of these contracts. The testing in this repository is unit tests plus recorded testnet transactions. Nothing here is a promise of safety for real funds, and no real funds are involved: the asset is a self-issued test token on testnet.
