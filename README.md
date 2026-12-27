## This build: the recipient's net floor, enforced in the contract

This branch is jalur B. It stands on its own contract (`CBLGK43U5MDSZUX5QU7HQAALEICULLR2GEXPK4MIHRQG5PMHPQXDEWUV`), its own PFT asset contract and its own staging site, side by side with the earlier build. The difference is where the floor lives.

The recipient sets the least they will accept when they sign. That floor is written into the payment at lock time, and the contract enforces it twice: a lock whose net is below the floor is refused before the sender's money moves, and a settlement whose payouts add up to less than the floor is refused too. A split is held to the same rule, leg by leg: every leg carries its own floor, and the payout as a whole has to meet the payment's floor.

The bindings the earlier build dropped are back as well. The settlement names the token and the payout id, and both have to be the ones locked; a payout id can be bound to one payment only; and the recipient authorises the settlement over the quote it carries, so a signature made for one quote cannot settle another.

The seven proofs on testnet are in [`evidence/b-net-floor.json`](evidence/b-net-floor.json): a bank lock, a two-leg split, a cash pickup, a keep-as-PFT lock and their claims, a payment reclaimed after its deadline, a lock refused because its net was below the floor, and a claim refused because the recipient never signed it.

# PayoutFirst

PayoutFirst is an escrow payout rail on Stellar testnet: the recipient, not the sender, picks the payout channel and signs the net, the channel fee and the sender's total before any money moves, and the sender's lock is refused if the contract's terms no longer match that signature.

**Canonical URL: https://payoutfirst-staging.pages.dev/** · testnet only, no real money, no anchor integration.

- [The judge path](https://payoutfirst-staging.pages.dev/judge) — eight walkthrough steps and a ninth section of things a judge can try, two browsers, two wallets, one payment, ending in a receipt checked against the chain
- [A receipt that verifies](https://payoutfirst-staging.pages.dev/receipt#r=%7B%22kind%22%3A%22payoutfirst.receipt.chain.v1%22%2C%22network%22%3A%22testnet%22%2C%22escrow%22%3A%22CBLGK43U5MDSZUX5QU7HQAALEICULLR2GEXPK4MIHRQG5PMHPQXDEWUV%22%2C%22payment_id%22%3A60%2C%22quote_hash%22%3A%2255fa69c585f2fda20e28c62a1fdfed423430c879428ff61f576c77720bec4732%22%2C%22sender%22%3A%22GBIJPPZWBPVIHQZUXE2KL6KLRJZMJWXS6NR5V6IJ7KMDFR52TOKAE6NE%22%2C%22recipient%22%3A%22GAWA62TVAXWF7ZJHHRBEM2U6DEFXCL3P3DHJZRPIBLR4TFUDDVGB7WEN%22%2C%22account%22%3A%22GAWA62TVAXWF7ZJHHRBEM2U6DEFXCL3P3DHJZRPIBLR4TFUDDVGB7WEN%22%2C%22net%22%3A%22500000%22%2C%22fee%22%3A%226250%22%2C%22deadline%22%3A%221798212969%22%2C%22payout_address%22%3A%22GAWA62TVAXWF7ZJHHRBEM2U6DEFXCL3P3DHJZRPIBLR4TFUDDVGB7WEN%22%2C%22legs%22%3A%5B%7B%22to%22%3A%22GAWA62TVAXWF7ZJHHRBEM2U6DEFXCL3P3DHJZRPIBLR4TFUDDVGB7WEN%22%2C%22bps%22%3A10000%7D%5D%2C%22channel%22%3A%22bank%22%2C%22asset%22%3A%22PFT%3AGAXV423REMYNXMMT4RAZYRPE3MRBALCPOL24SHBDNXW2POCPXINMR7ZC%22%2C%22token%22%3A%22CBON6ENOEJVAR57UDUDMRWR5VMP6V5CYPXAC2SZ7HBPMTWAXX3ASLK6C%22%2C%22settlement_kind%22%3A%22reclaim%22%2C%22settlement_tx%22%3A%22239995ba596dd02e5a275b10de7f1a476479bf6785fb0b87ae76b902a7e25522%22%2C%22settlement_ledger%22%3A6437870%2C%22claim_closed_at%22%3A%222026-12-25T15%3A36%3A49Z%22%2C%22lock_tx%22%3A%2276ffbf19fdf4b152b36c1970208de2c9399ab281c2047034d7feb270b04af236%22%2C%22lock_ledger%22%3A6437846%7D) · [a receipt that does not](https://payoutfirst-staging.pages.dev/receipt#r=%7B%22kind%22%3A%22payoutfirst.receipt.chain.v1%22%2C%22network%22%3A%22testnet%22%2C%22escrow%22%3A%22CBLGK43U5MDSZUX5QU7HQAALEICULLR2GEXPK4MIHRQG5PMHPQXDEWUV%22%2C%22payment_id%22%3A60%2C%22quote_hash%22%3A%2255fa69c585f2fda20e28c62a1fdfed423430c879428ff61f576c77720bec4732%22%2C%22sender%22%3A%22GBIJPPZWBPVIHQZUXE2KL6KLRJZMJWXS6NR5V6IJ7KMDFR52TOKAE6NE%22%2C%22recipient%22%3A%22GAWA62TVAXWF7ZJHHRBEM2U6DEFXCL3P3DHJZRPIBLR4TFUDDVGB7WEN%22%2C%22account%22%3A%22GAWA62TVAXWF7ZJHHRBEM2U6DEFXCL3P3DHJZRPIBLR4TFUDDVGB7WEN%22%2C%22net%22%3A%22500001%22%2C%22fee%22%3A%226250%22%2C%22deadline%22%3A%221798212969%22%2C%22payout_address%22%3A%22GAWA62TVAXWF7ZJHHRBEM2U6DEFXCL3P3DHJZRPIBLR4TFUDDVGB7WEN%22%2C%22legs%22%3A%5B%7B%22to%22%3A%22GAWA62TVAXWF7ZJHHRBEM2U6DEFXCL3P3DHJZRPIBLR4TFUDDVGB7WEN%22%2C%22bps%22%3A10000%7D%5D%2C%22channel%22%3A%22bank%22%2C%22asset%22%3A%22PFT%3AGAXV423REMYNXMMT4RAZYRPE3MRBALCPOL24SHBDNXW2POCPXINMR7ZC%22%2C%22token%22%3A%22CBON6ENOEJVAR57UDUDMRWR5VMP6V5CYPXAC2SZ7HBPMTWAXX3ASLK6C%22%2C%22settlement_kind%22%3A%22reclaim%22%2C%22settlement_tx%22%3A%22239995ba596dd02e5a275b10de7f1a476479bf6785fb0b87ae76b902a7e25522%22%2C%22settlement_ledger%22%3A6437870%2C%22claim_closed_at%22%3A%222026-12-25T15%3A36%3A49Z%22%2C%22lock_tx%22%3A%2276ffbf19fdf4b152b36c1970208de2c9399ab281c2047034d7feb270b04af236%22%2C%22lock_ledger%22%3A6437846%7D) · [reconciliation](https://payoutfirst-staging.pages.dev/reconcile) · [track a payment](https://payoutfirst-staging.pages.dev/track.html)
- [Pilot design, pricing and proof panel](https://payoutfirst-staging.pages.dev/pilot) · [what is different, and what it costs](https://payoutfirst-staging.pages.dev/pilot/differentiation) · [the policy account](https://payoutfirst-staging.pages.dev/policy) · [the policy account as a reusable primitive](docs/policy-account.md) · [source](https://github.com/dannytungadi5/payoutfirst) · [MIT](LICENSE)

Both receipt links carry the receipt inside the link and re-check it against the contract and two testnet transactions in your browser: the first returns CHAIN-VERIFIED, the second returns INVALID because one number was changed after the fact.

| Criterion | Where the proof is |
| --- | --- |
| It runs end to end, two parties, two wallets | [judge path](https://payoutfirst-staging.pages.dev/judge), [run log, payment 109](evidence/judge-run-109.json) |
| The recipient's terms are the ones locked | fee binding in `staging/send.html` (`termsAgainstLock`, `verifyTerms`), tested in the run log |
| A settlement cannot be redirected | `claim_to` in `contracts/escrow/src/lib.rs`, receipts checked by `scripts/verify_receipt.py` |
| The receipt is checkable without us | [receipt page](https://payoutfirst-staging.pages.dev/receipt), verdicts CHAIN-VERIFIED / INVALID / COULD NOT FINISH |
| Pricing comes from the contract | [pilot page](https://payoutfirst-staging.pages.dev/pilot), `fee_for` and `channel_bps` |
| The account policy is reusable | [docs/policy-account.md](docs/policy-account.md), `scripts/policy_read.py` |

The payment the judge page walks is 109 on testnet: its lock is `a7ea4224b7ac45c9dae150bf9964890874bb32a3422d0ebc4e1344dc2a33f0df` at ledger 6447466 and its claim is `fd13d11fd52d90afcd3c2c7b9c320b9f84fb8c2a2b3bb26508ef9c7c1a6191e7` at ledger 6447471, and [`evidence/judge-run-109.json`](evidence/judge-run-109.json) is that run. [`evidence/judge-run.json`](evidence/judge-run.json) is the earlier run, on payment 99, kept as the record of that deployment.

`staging/` is the app: the live deployment serves exactly that folder. `web/` is an archived earlier front end, not the app: it is kept for reference and is not what is deployed or submitted. Which evidence files are canonical for this build, and which are a record of earlier deployments, is listed in [`evidence/README.md`](evidence/README.md).

## What the contract enforces

- **One way out.** `claim_to` is the only function that moves a locked payment. It checks the destination, the payout id, the quote hash, the net, the fee and the expiry against what `lock` stored, and refuses anything that differs. An earlier design had a second path, `claim()`, which paid the payout legs without checking the destination or the quote. It is gone.
- **Both sides sign the lock.** `lock` requires the sender and the recipient. A payment cannot be created to a destination the recipient never agreed to.
- **The split is the agreed split.** Payout legs are written at lock time. Each leg is paid at its basis-point share, and the last leg takes the remainder so the payout is exact to the stroop. The settlement event carries the destination, the payout id and every leg, so a receipt can prove the split from the ledger alone.
- **The fee does not come out of the recipient.** The sender pays the net plus the channel fee, the recipient receives the net in full, and the fee goes to the treasury after the legs are paid.
- **Settled before the money moves.** A payment is marked settled before the first transfer, so a second call in the same ledger cannot pass the guard.

**Where each refusal lives.** The contract enforces the payment: `lock` writes the quote hash, the net, the fee, the destination and its muxed id, the legs and the deadline into state, and `claim_to` refuses a settlement that differs in any of them, refuses a second settlement, refuses a caller that is not the recipient, and refuses a claim after the deadline. The fee comparison is not a contract rule and this README does not claim it is: the contract charges the fee it recorded at lock time, so a fee that moved after the recipient signed is caught in the page. `staging/send.html` reads the channel's fee from the contract when the answer is read and again when the lock is signed, and refuses to send the lock if either number differs from the fee the recipient signed. That is the boundary: the chain guarantees the terms that were locked, and the client guarantees that the terms locked are the terms the recipient agreed to. Both sides are tested, the contract refusals in `contracts/escrow/src/test.rs` and the client's fee check in the run log.

## How a payment works

1. Sender and recipient agree a quote. Its 32-byte hash, the net, the fee, the deadline, the destination and the payout legs are written when the payment is locked.
2. `lock` takes the sender's signature and the recipient's.
3. Before the deadline, the recipient calls `claim_to` with the same quote: destination, payout id, quote hash, net, fee, expiry and legs. Anything that does not match the stored record is refused.
4. After the deadline, the sender calls `reclaim` and gets the net plus the fee back.
5. The escrow's TTL arithmetic assumes a deadline measured in days, not years: it stores an entry's time-to-live as `(deadline - now + grace) / 5` in a `u32`, so a deadline absurdly far out can wrap that value and leave the escrow entry expiring before its own deadline. The contract is not changed for this build; `staging/send.html` refuses a deadline under five minutes or over thirty days, and that page-level limit is the guard.
6. Anyone can read the payment. `read_payment(id)` returns the whole record, and `payment_view(id)` returns the status, quote hash, net, fee, expiry, destination, payout id and legs. `payment_view(id)` is the only status the contract guarantees: `status(id)` returns `LOCKED`, `CLAIMED` or `RECLAIMED` and never reports `EXPIRED`, so read `payment_view` whenever the deadline matters. Nothing in this build reads `status()`: every page takes the status from `payment_view`, and an outside consumer should not treat `status()` as a status source, because a payment past its deadline reads `LOCKED` there while `payment_view` reports `EXPIRED`.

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
| Escrow | `CBLGK43U5MDSZUX5QU7HQAALEICULLR2GEXPK4MIHRQG5PMHPQXDEWUV` | [4b35552e95324d5ebe135106ef7031eac1d16dc58822bace03a8c43e2c0e2da4](https://stellar.expert/explorer/testnet/tx/4b35552e95324d5ebe135106ef7031eac1d16dc58822bace03a8c43e2c0e2da4) | 6431701 | wasm `4bf4126398edb4cc7c9a20e51414c64fa636fbaa4b4b2b792cd222399f35ab67`, 15,123 bytes |
| Recipient account | `CBSZKQLFEAZKY3TNZTHH5ZIAGOV4Z7CJ2HF3NGWJSBXTXX7FOKB3DNMN` | [31752b714363c4e09ba37c44e01ef9795ac4e28b8bc92b9d856552a7699751ee](https://stellar.expert/explorer/testnet/tx/31752b714363c4e09ba37c44e01ef9795ac4e28b8bc92b9d856552a7699751ee) | 6431705 | wasm `834e8c403758813b54a09d2d4099788de37e45e4bf4535459f16b127a8cde2c9`, 14,780 bytes |
| Treasury | `GCTVOHYHKIMZPFFS3R7MGWB5ZEBXSJTV7RFQUOLB3INPA347TMIKLX77` | separate account, holds the fee token on its own trustline | | |
| Test asset | `CBON6ENOEJVAR57UDUDMRWR5VMP6V5CYPXAC2SZ7HBPMTWAXX3ASLK6C` | issued on testnet for this regression | | |

Both wasm hashes above were read back from testnet: the code entry was fetched from each contract and hashed, so these are the bytes the network is running, not a build log.

## Faucet limits

`functions/api/faucet.js` pays 0.15 PFT once per address and at most 5 times per IP per hour. When the D1 binding `DB` is present, the slot is claimed with `INSERT … ON CONFLICT DO NOTHING`, so two simultaneous requests cannot both win it, and the per-IP counter is a conditional update in the same store; the response names the store that answered (`limits`). Without the binding the limits live in Workers KV, which can only read and then write, and the response says so instead of implying the same guarantee. The schema for the atomic path is `migrations/0001_faucet_limits.sql`.

Moving to D1 reset the per-address allowance once: the new table started empty on 2026-12-26T10:53Z, so an address that received its drip before that point can receive one more. The old KV keys were not copied into D1, because KV can only be listed through the API and those keys were not exported here; the reset is harmless on testnet, and this paragraph is the record of it rather than a gap a reader has to discover.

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

[`evidence/receipt-8.json`](evidence/receipt-8.json) is the receipt for the passkey settlement of payment 8 on the canonical escrow. It carries the escrow, the account, the payment id, the net, the fee, the payout address and the legs, signed with the account's P-256 passkey over the canonical payload. A verifier checks three things: the signature against the account's signer, that the claim transaction is a settlement of that payment on that escrow, and that every leg in the receipt was paid in that transaction. That receipt is v1: `scripts/verify_receipt.py` reads the v2 format, so it refuses this file and says why. [`evidence/receipt-8-v2.json`](evidence/receipt-8-v2.json) is the v2 receipt for the same settlement, with the asset and the settlement kind bound in, and that is the file the verifier accepts.

`evidence/receipt-9.json` and `evidence/receipt-9-tampered.json` belong to the earlier deployment described below. They are not receipts for the canonical contract.

## Deployment history

These contracts are superseded. Evidence files that still name them belong to them, not to the canonical deployment.

- `CDXKQBSUSJERRAGKD4234O34GEANAFML7JKGUNBBNUB4LIMDVPM746SA`, with recipient account `CARRH7OCHBWIIUPGPHMV462ZM4SCCGLMQGJBGIWPSQDF6RWQ7DI37667` and treasury `GBF2NC6V4E64LTQPRA6LXIMIJWH7NSCAYJJKWRMEDHK2N3TCXSWRTBZR`. The earlier design, with two settlement paths.
- `CBQDFRLHL65CD3NVO3HE7SJEXNGEKMJC7Q2ZCVFOFFS2EWJ64W7DMWXL`, a deploy of this code against a treasury that could not hold the fee token. Kept as a record only.
- `CDO3SYXJDIMMDRISA2Z2OET4LMRSITQX6BZUK2LSPLT2Y4ZCUHAGLWMG`, the first testnet deployment, with its own four-case evidence.

## Market fit

Six figures, one argument: the flow into Indonesia is large, most of it starts in countries that do not settle in dollars, and the last leg is where a dollar-denominated settlement layer helps.

83% of Indonesia's 2025 remittance inflow came from Malaysia, Saudi Arabia, Taiwan and Hong Kong, and none of those four settles in dollars, so every one of those corridors carries an FX conversion before the money lands as rupiah. PayoutFirst is built for that last leg, and what this build settles is the escrow step: the money is locked on Stellar against terms the recipient signs, and the contract releases it to the payout address the recipient named, with a receipt anyone can check against the chain. It settles a self-issued test token on Stellar testnet. The FX conversion into rupiah and the payout rail that would put rupiah into a bank account or an e-wallet are not in this build: they are the next step, and the four volume corridors are the roadmap.

| Figure | What it measures | Source |
| --- | --- | --- |
| USD 17.26 billion | Sent home by Indonesia's migrant workers in 2025. | Bank Indonesia, SEKI table V.31, 2025 column, provisional. [Table V.31 (PDF)](https://www.bi.go.id/seki/tabel/TABEL5_31.pdf) |
| 83% | Share of that inflow from four countries: Malaysia USD 4.77bn, Saudi Arabia USD 3.99bn, Taiwan USD 2.97bn, Hong Kong USD 2.63bn. | Bank Indonesia, SEKI table V.31, 2025 column. [Table V.31 (PDF)](https://www.bi.go.id/seki/tabel/TABEL5_31.pdf) |
| USD 13.89 billion | The same flow in the first nine months of 2026: Q1 4.539, Q2 4.627, Q3 4.719. | Bank Indonesia, SEKI table V.31, 2026 quarters. [Table V.31 (PDF)](https://www.bi.go.id/seki/tabel/TABEL5_31.pdf) |
| 5.71% | Average cost of sending USD 200 from the United States to Indonesia, or about USD 11.41. USD 500 costs 3.80%. | World Bank, Remittance Prices Worldwide, US to Indonesia corridor, data collected 13 to 20 August 2025. [Corridor page](https://remittanceprices.worldbank.org/corridor/United-States/Indonesia) |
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

- Read the code the network is running. `stellar contract fetch` does not return a contract's wasm in CLI 30.1.0, so the read is two RPC calls against `https://soroban-testnet.stellar.org`: `getLedgerEntries` for the contract's instance entry, whose executable names the wasm hash, then `getLedgerEntries` for the `contractCode` entry carrying that hash, and `sha256` over the bytes it returns. The escrow answers `4bf4126398edb4cc7c9a20e51414c64fa636fbaa4b4b2b792cd222399f35ab67` over 15,123 bytes, and the account contract `834e8c403758813b54a09d2d4099788de37e45e4bf4535459f16b127a8cde2c9` over 14,780 bytes. What that proves is that the network is running those bytes; it does not prove they were built from this tree, because CI runs `cargo test` and not a hashed build.
- Read any payment with `payment_view(id)` on the escrow. The quote hash, net, fee, expiry, destination, payout id and legs are contract state, not a screenshot.
- Open any transaction hash above on a testnet explorer. A refusal is listed as a refusal, without a hash, because it never reached the ledger.

## Run it yourself

Everything below was run on a clean clone of this branch before it was written down. Only the testnet scripts at the end need a secret, and they cannot run without one.

Prerequisites, in the versions this was run with:

- Rust 1.101.0 with cargo, plus the wasm target: `rustup target add wasm32v1-none`
- Stellar CLI 30.1.0. A plain `cargo build --target wasm32v1-none --release` stops with "soroban-sdk requires stellar-cli v30.0.0+ to build a contract", so build with `stellar contract build`.
- Python 3.10 with `python3 -m pip install -r requirements.txt` (stellar-sdk 17.1.0). The verifier also imports `cryptography` (51.0.1 here) for the P-256 check.

Clone the repository and check out the frozen tag. `main` and the tag point at the same commit:

```
git clone https://github.com/dannytungadi5/payoutfirst
cd payoutfirst
git checkout v1.0.25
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

Expected: `test result: ok. 18 passed; 0 failed` for the escrow (18 declared tests in `contracts/escrow/src/test.rs`) and `test result: ok. 20 passed; 0 failed` for the account (20 declared tests in `contracts/account/src/test.rs`, the number CI reported green on v1.0.16). The first run spends about a minute and a half compiling soroban-sdk; the tests themselves run in well under a second. No network is used.

Check the receipts, including the forged one:

```
python3 scripts/test_verify_receipt.py
```

Expected: `Ran 14 tests` then `OK`. The suite builds its tamper cases from the real payment 8 receipt and prints a line for each one. The good case reads `case: VALID - signature, escrow record and settlement transaction all agree, and the settlement binds this payment`. Each tampered case reads `case: INVALID - signature does not verify against the signer recorded in account contract ...` and then names the disagreement: a changed net, a leg paid to another address, legs that add up to 9000 bps instead of 10000, a settlement transaction that is not this payment's claim. The v1 receipts in `evidence/` are refused earlier, because the verifier reads v2. These tests read testnet RPC and Horizon. They sign nothing and send nothing.

One receipt at a time:

```
python3 scripts/verify_receipt.py evidence/receipt-8-v2.json
python3 scripts/verify_receipt.py evidence/receipt-8.json
```

Expected output: `VALID: signature, escrow record and settlement transaction all agree, and the settlement binds this payment` for the first. For the second, `INVALID: this verifier reads payoutfirst.receipt.v2 ... this receipt says 'payoutfirst.receipt.v1'`: it predates the v2 format, so the verifier cannot tie it to the escrow's token or to the settlement, and says that instead of guessing.

Check the deployment this submission names, with no keys and no setup:

```
python3 scripts/check_deployment.py
```

Expected: the contract ids with the first bytes of their wasm hashes, then a table of the twelve transactions in `evidence/testnet-state-manifest.json`, each one marked `SUCCESS` or `FAILED as the evidence says`, then `All 12 transactions were found on testnet and behaved as the evidence says`, exit code 0. It reads Stellar testnet and Horizon, and it checks each transaction against `evidence/refusals.json`. It signs nothing, sends nothing and spends nothing.

The testnet regression scripts (`scripts/escrow_cases.py`, `escrow_demo_round.py`, `p3_run.py`, `p3_account.py`, `relayer_claim.py`, `make_receipt.py`) do not run from a clean clone. They read `keys/state-*.json`, which holds funded testnet secret keys and is not in the repository, so `python3 scripts/escrow_cases.py` stops before it does anything and prints what is missing, where it looked, and the two ways forward: `python3 scripts/check_deployment.py` to check what is already on testnet without keys, or `python3 scripts/escrow_testnet.py` to make a fresh deployment. Re-running them means funding new testnet accounts, writing that state file and issuing a fresh test token first. It is a setup job, not a single command. The transactions and receipts they produced are the ones recorded above.

## Security: what is covered, what is open, what is not claimed

Every function named below exists in `contracts/escrow/src/lib.rs` in this commit; the check is `grep "pub fn <name>" contracts/escrow/src/lib.rs`.

**Covered by design.**

- **Destination, quote, net, fee, expiry and legs are pinned.** `claim_to` compares all of them against the record `lock` wrote and refuses any difference, so a settlement cannot be redirected after the fact.
- **The split is pinned.** The legs written at `lock` are the legs paid, each at its basis-point share, with the last leg taking the remainder so the payout is exact to the stroop.
- **Double settlement is refused.** The payment is marked settled before the first transfer, so a second call in the same ledger cannot pass the guard.
- **Both parties sign the lock.** `lock` requires the sender and the recipient, so a payment cannot be created to a destination the recipient never agreed to.
- **The fee is pinned at lock and cannot be moved quietly.** `fee_for` and `total_for` derive the fee from `channel_bps`; `set_channel_bps` requires the treasury's authorisation and refuses anything above 250 bps, and a change cannot alter a payment that is already locked. In the app, the recipient signs the fee and the sender's total, and the lock is refused if the contract's numbers no longer match that signature.
- **The account enforces its own policy.** The recipient account's `__check_auth` verifies a WebAuthn P-256 assertion and then applies the allowlist and the per-period limit to the same call; it allows only `lock` and `claim_to` on the escrow, and refuses a `lock` in which the account would be the sender, so the limit cannot be bypassed.
- **No admin and no pause in the escrow.** There is no owner, no upgrade entry and no pause switch in `contracts/escrow`; the only privileged function is `set_channel_bps`, and it is bounded and treasury-authorised.
- **The faucet is rate-limited.** It pays once per address and applies an IP limit.

**Open, and stated rather than hidden.**

- **No external audit and no fuzzing.** The testing in this repository is unit tests plus recorded testnet transactions. This is the largest gap between this build and a live rail.
- **The paid-quote endpoint does not sell anything in this build.** `/api/quote` answers 404 to a GET and 405 to a POST on the deployment, so no quote is issued and nothing is signed for sale; the code that kept used transactions in Workers KV had no compare-and-set, so two simultaneous requests carrying the same payment could both pass a replay check, which is one reason it is gone rather than disabled.
- **The demo wallet is a demo wallet.** The session wallet keeps its secret in the browser's localStorage. It is not a custody product and does not claim to be.
- **Reconciliation reads a public RPC endpoint** and says on the page when it could not finish a ledger.
- **The account policy binds only the destination address, the legs and a per-period limit.** It does not bind the muxed id, the token, the deadline or the route. The escrow binds those four; the account does not, so an account-level limit counts a call without regard to which asset moved.
- **The account policy ignores the muxed id.** At `lock` the recipient account checks the recipient, the net and the legs, and at `claim_to` it checks the destination address and nothing else: `to.id()` is never read in `contracts/account/src/lib.rs`. So a lock whose destination sits outside the allowlist is still co-signed, because the parts the policy reads pass, and then every claim on that payment is refused until the sender reclaims it. The escrow itself does compare the id at `claim_to` (`to.id() != escrow.dest_muxed_id`), so the muxed id is enforced by the escrow and ignored by the policy.
- **The destination need not appear in the legs.** `lock` does not require the destination to be one of the legs, so a payment can name destination A while the legs pay 100% to B. It settles, A receives nothing, and the claim event still carries A and its muxed id, because the event reports the recorded destination rather than the addresses the legs paid.
- **The token is not bound.** `lock` takes whatever token address it is given, stores it on the payment, and later transfers from that token. The escrow holds one balance per token with no separation between payers, so what one payment locked and what another claims come out of the same pool, and the recipient account's per-period limit counts the call without regard to which asset moved.
- **The policy account does not check the WebAuthn flags or the signer counter.** `__check_auth` verifies the assertion against the stored public key, but it does not require the user-presence or user-verification flags and does not track `signCount`, so a cloned authenticator would not be caught by this contract. Fixing that means changing the account contract, which this round does not do.
- **The receipt checker's verdict list does not show a VALID outcome for the signed v1 and v2 receipts as a row.** Both are exercised by the page's own sample buttons and the verifier script prints VALID for the v2 receipt, but the list of verdicts a reader sees is written for the chain receipt; the signed cases are shown by trying them, not as a line in that list.
- **The reconciliation page's historical totals are written into the page rather than read from a source it links.** The rows for past windows come from a recorded run, and the page does not link to that run, so a reader cannot re-derive the totals from the page alone. The live scan it runs itself is read from the chain and labelled as partial when it is.
- **The example payments on the page carry no map.** The corridor and the payout destinations are named in text only; there is no geographic view, and nothing on the page claims one.
- **Storage time-to-live is extended for the payment entry only.** `lock` calls `extend_ttl` on the payment key; the contract's instance storage is never bumped, so a deployment left idle long enough loses the instance entry that holds its configuration. The deadline a lock carries has no upper bound either: it must be in the future, and nothing stops one a century out.

**Not claimed.** No real funds, no anchor integration, no partner, no users, no volume. The asset is a self-issued test token on testnet, and the payout channels are fee schedules in the contract rather than integrations with a bank or an e-wallet.

## Glossary

- **muxed id** — an optional 64-bit sub-address carried alongside a Stellar account address, so one account can stand for many recipients. A receipt names it as `payout_id`; the escrow refuses a claim whose muxed id differs from the one locked.
- **legs** — the payout split. Each leg is an address and a share in basis points, and the legs must add up to exactly 10000.
- **bps** — basis points, one hundredth of a percent. A channel rate of 125 bps is 1.25%, and every fee in this build is set that way.
- **payment_view** — the escrow's read-only view of a payment: status, quote hash, net, fee, expiry, destination, payout id and legs. It is the only status the contract guarantees, because `status` does not report EXPIRED.
