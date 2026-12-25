# PayoutFirst

PayoutFirst is an escrow payout rail on Stellar. A sender locks funds against a quoted payout; the recipient claims them, and the sender can reclaim after the deadline if the payment remains unclaimed.

**Testnet only.** The demo uses a self-issued USDC test token, not real USDC. There is no live anchor integration.

- [Live testnet demo](https://payoutfirst-staging.pages.dev/)
- [Landing page](https://landing.payoutfirst.pages.dev/)
- [Source repository](https://github.com/dannytungadi5/payoutfirst)
- [MIT License](LICENSE)

## Four pillars

- **Fraud less.** At lock, the contract stores a 32-byte hash of the agreed quote in the payment record. Anyone can read it with `payment_view(payment_id)` on the public network and compare it with a hash they compute over the quote. The contract does not verify the quote's contents; the hash is stored in contract state, not in a transaction memo.
- **Fee less.** The contract sets a basis-point fee for each channel and adds it on top of the quoted amount, so the recipient receives the full quote. The test flow uses one fee rule per channel rather than a chain of payout hops.
- **Faster than conventional.** The mechanism is one Stellar lock followed by a claim, rather than a chain of payout hops. This build reports testnet transactions, not a benchmark against a conventional settlement time.
- **Noted on chain.** Each lock, claim, and reclaim is a public testnet transaction with its own hash.

## Protocol

1. The sender and recipient agree on a payout quote. The quote hash is stored with the payment; the contract does not inspect the quote itself.
2. The sender authorizes `lock`. The contract records the amount, channel, deadline, quote hash, destination, and payout legs, and holds the amount plus the fee.
3. The recipient account authorizes a claim before the deadline. The contract settles the agreed payout legs and fee.
4. If the payment is still unclaimed after the deadline, the sender can reclaim it.
5. Anyone can read the payment record on the public network. `payment_view(payment_id)` returns the fields used by the page; `read_payment(payment_id)` returns the full escrow record, including payout legs.

The claim is authorized by the recipient account. The separate passkey-account path is described under [Innovation](#innovation).

## Channel fees

The recipient gets the full quoted amount in every case. The sender pays the quoted amount plus the channel fee. Fees below are calculated on a 200.00 test-token quote; they do not come out of the recipient's 200.00.

| Channel | Contract rate | Fee on 200.00 | Sender pays | Recipient receives |
| --- | ---: | ---: | ---: | ---: |
| Bank | 125 bps | 2.50 | 202.50 | 200.00 |
| E-wallet | 90 bps | 1.80 | 201.80 | 200.00 |
| Cash pickup | 225 bps | 4.50 | 204.50 | 200.00 |
| Keep as USDC | 25 bps | 0.50 | 200.50 | 200.00 |

The contract accepts exactly `bank`, `ewallet`, `cash`, and `usdc`; any other channel symbol is rejected with contract error 16. Cash pickup is accepted by the contract. The demo page blocks it because the sender's fee cap is 3.00, below the 4.50 cash-pickup fee on 200.00.

## Security checks

- A second claim on a settled payment was rejected during simulation with contract error 6. The rejected attempt did not reach the ledger; see the [canonical regression record](evidence/escrow-canonical-regression.json).
- A `claim_to` submitted by an account other than the recorded recipient failed on ledger 6430377: [transaction 97c2ad8](https://stellar.expert/explorer/testnet/tx/97c2ad834ce18b11ec318ca2e2d1308c626b0a498cba84edaaffa7e8e8a96b0e). The test used the other account to authorize the call; the recipient had not authorized it.
- The sender reclaimed after the deadline in [transaction 7a634a1](https://stellar.expert/explorer/testnet/tx/7a634a1e04d7a8d91c634d86f32e6047864029f9fda2e720b2811e5eb34f6661). A second reclaim was rejected during simulation with contract error 6; see the [canonical regression record](evidence/escrow-canonical-regression.json).
- A lock from a wallet without the token was rejected during simulation with contract error 13; it did not reach the ledger. See [`evidence/escrow-channel-fee.json`](evidence/escrow-channel-fee.json).
- The deployed escrow WASM hash is `08c27a59bb55cc53bdaf3bf83f0015070317e533747f995d2cba09ecc02606c8`, 15,039 bytes, matching the rebuild. It is visible in the [live testnet contract explorer](https://lab.stellar.org/r/testnet/contract/CDXKQBSUSJERRAGKD4234O34GEANAFML7JKGUNBBNUB4LIMDVPM746SA) and recorded in [`evidence/escrow-channel-fee.json`](evidence/escrow-channel-fee.json).

## Innovation

The passkey-account path lets a recipient authorize a claim with a passkey rather than handling a seed phrase or installing a separate payout app; see [`evidence/auth-accounts.json`](evidence/auth-accounts.json). The payment record is readable from the public network, so the recipient's quote hash and payout state can be checked without relying on a provider screenshot. The channel fee is enforced by the contract in basis points rather than chosen by an intermediary at settlement.

## Market fit

The World Bank's *Remittance Prices Worldwide, Issue 54* (Q3 2025) reports an average total cost of 5.13% to send USD 200 to Indonesia ([report](https://remittanceprices.worldbank.org/sites/default/files/2026-04/RPW_main_report_and_annex_Q325.pdf)). PayoutFirst's figures above are the contract fee only; they are not a production total-cost quote. The sender pays the fee on top of the amount received. In a production model, a provider or anchor would operate the payout; this build runs on testnet and has no live anchor. No pilot user is named here.

## Comparison

| Alternative | Fee | Settlement time | Who holds the funds | Fraud protection | On-chain proof |
| --- | --- | --- | --- | --- | --- |
| PayoutFirst, testnet | On a 200.00 test-token quote: bank fee 2.50 and sender pays 202.50; e-wallet 1.80 and 201.80; cash pickup 4.50 and 204.50; USDC 0.50 and 200.50. Recipient receives 200.00 in each case. | Lock followed by claim on testnet; no production-time benchmark is claimed. | The escrow contract while locked; the sender can reclaim after the deadline if unclaimed. | Recipient-account authorization, single settlement, and a stored public quote hash. The contract does not verify quote contents. | Public transaction hashes for lock, claim, and reclaim. See the evidence table. |
| Conventional remittance to Indonesia | 5.13% average total cost for a USD 200 send, World Bank RPW Issue 54, Q3 2025. | Not stated by the cited corridor cost figure. | Varies by provider; the cited figure is a corridor average, not one provider. | Not specified by the cited corridor average. | Not specified by the cited corridor cost figure. |

The World Bank figure is a corridor-wide total-cost average, not a single provider's transfer fee. PayoutFirst's row is a testnet contract-fee example, not a production quote, so these figures are not a like-for-like service price.

## Canonical contract evidence

The following fresh regression ran against the canonical escrow contract `CDXKQBSUSJERRAGKD4234O34GEANAFML7JKGUNBBNUB4LIMDVPM746SA`. Each link opens the transaction on Stellar Testnet.

| Case | Evidence |
| --- | --- |
| Lock and claim once | Lock, ledger 6430374: [24ada492](https://stellar.expert/explorer/testnet/tx/24ada49299e33db8e5cc3e2f73f142d82867a44481b8fe52c4fdc46b3e0be39c). Claim, ledger 6430375: [565e0291](https://stellar.expert/explorer/testnet/tx/565e0291bc077857c327172fa48c4e63faaa1974ac6dc2f7423d1dc49ead0f5c). A second claim was rejected in simulation with error 6. |
| Third-party claim attempt | Lock, ledger 6430376: [ba6f388b](https://stellar.expert/explorer/testnet/tx/ba6f388bc2a2920675f107ecacde416fb7908312862ac7a5c2293a89d7c52e16). The unauthorized `claim_to` failed, ledger 6430377: [97c2ad8](https://stellar.expert/explorer/testnet/tx/97c2ad834ce18b11ec318ca2e2d1308c626b0a498cba84edaaffa7e8e8a96b0e). |
| Reclaim after deadline | Lock, ledger 6430378: [9e912ebb](https://stellar.expert/explorer/testnet/tx/9e912ebb81c3a164f391b9e819adbbe6ac21a0840c0666b045edf50cb69fd063). Reclaim, ledger 6430384: [7a634a1e](https://stellar.expert/explorer/testnet/tx/7a634a1e04d7a8d91c634d86f32e6047864029f9fda2e720b2811e5eb34f6661). A second reclaim was rejected in simulation with error 6. |
| 95/5 payout split | Lock, ledger 6430385: [7adf9ee6](https://stellar.expert/explorer/testnet/tx/7adf9ee6f99970a7d5ea1de8959240baa429e5dc4b856d9cb4987447a9be101a). Claim, ledger 6430386: [4f4b4ecd](https://stellar.expert/explorer/testnet/tx/4f4b4ecd046ff34bd5e6dac7e325086d0844257df32ff58ef35001cbd7c23847). The contract record returned legs of 9500 and 500 basis points. |

The full regression data, including setup transaction checks, is in [`evidence/escrow-canonical-regression.json`](evidence/escrow-canonical-regression.json). A separate historical deployment, `CDO3SYXJDIMMDRISA2Z2OET4LMRSITQX6BZUK2LSPLT2Y4ZCUHAGLWMG`, has its own four-case evidence. It is not the canonical contract and none of its cases are attributed to CDXK.
