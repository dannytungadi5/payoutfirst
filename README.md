**Judging this build? Start here.** Three links, all on the live site, in this order:

1. **[The judge path](https://payoutfirst.pages.dev/judge)** — one payment, two browsers, two wallets, ending in a receipt this site re-checks against the chain in your own browser. Every step says what you should see before you move on.
2. **[The floor, refusing a payment](https://payoutfirst.pages.dev/judge#floor)** — the one thing this build adds over the earlier one: the recipient's own floor, enforced inside the escrow contract. Three presses, and the escrow answers `Error(Contract, #18) BelowFloor` before any money moves.
3. **[The receipt page](https://payoutfirst.pages.dev/receipt)** — its first button loads a real receipt and checks it against the escrow contract and the two testnet transactions it names. The other three load a v1 receipt, a tampered one and a chain receipt, so each verdict, including the refusals, is one press away.

If you read nothing else: the two testnet transactions linked at step 2 of the judge path are the payment this build made, and the floor section is the feature the rest of this file is about. Everything on the site is a rendering of those facts, and each page says which part it is reading from the chain.

## This build: the recipient's net floor, enforced in the contract

This branch is jalur B. It stands on its own contract (`CA7HPFOADHANYKL2W5KWGRD57VMRAATDMWA4SNM77UCS6R54ZTUMQWMP`), its own PFT asset contract and its own site, side by side with the earlier build. The difference is where the floor lives.

The recipient sets the least they will accept when they sign. That floor is written into the payment at lock time, and the contract enforces it twice: a lock whose net is below the floor is refused before the sender's money moves, and a settlement whose payouts add up to less than the floor is refused too. A split is held to the same rule, leg by leg: every leg carries its own floor, and the payout as a whole has to meet the payment's floor.

The bindings the earlier build dropped are back as well. The settlement names the token and the payout id, and both have to be the ones locked; a payout id can be bound to one payment only; and the recipient authorises the settlement over the quote it carries, so a signature made for one quote cannot settle another.

The seven proofs on testnet are in [`evidence/b-net-floor.json`](evidence/b-net-floor.json): a bank lock, a two-leg split, a cash pickup, a keep-as-PFT lock and their claims, a payment reclaimed after its deadline, a lock refused because its net was below the floor, and a claim refused because the recipient never signed it.

# PayoutFirst

PayoutFirst is an escrow payout rail on Stellar testnet: the recipient, not the sender, picks the payout channel and signs the net, the channel fee and the sender's total before any money moves, and the sender's lock is refused if the contract's terms no longer match that signature.

**Canonical URL: https://payoutfirst.pages.dev/** · testnet only, no real money, no anchor integration.

- [The judge path](https://payoutfirst.pages.dev/judge) — eight walkthrough steps, a floor section that makes the contract refuse a payment, and a section of things a judge can try: two browsers, two wallets, one payment, ending in a receipt checked against the chain
- [A receipt that verifies](https://payoutfirst.pages.dev/receipt#r=%7B%22kind%22%3A%22payoutfirst.receipt.chain.v1%22%2C%22network%22%3A%22testnet%22%2C%22escrow%22%3A%22CA7HPFOADHANYKL2W5KWGRD57VMRAATDMWA4SNM77UCS6R54ZTUMQWMP%22%2C%22payment_id%22%3A9%2C%22quote_hash%22%3A%22fb584b25f42235b8f4191589b72a1828d792b45753f274553168641581f6daf6%22%2C%22sender%22%3A%22GA5NK63CNWWKTJVFHQ4GXYCG24SXJPAFSJKTTQCNVH3IUSMPOOUVQ67R%22%2C%22recipient%22%3A%22GBZUWEKVKWQ5WBLIZT3ZNUJ4JQZ7QKDBF2ZQMOYT7S3BDTTGL3LSF35P%22%2C%22account%22%3A%22GBZUWEKVKWQ5WBLIZT3ZNUJ4JQZ7QKDBF2ZQMOYT7S3BDTTGL3LSF35P%22%2C%22net%22%3A%2250000%22%2C%22fee%22%3A%22625%22%2C%22deadline%22%3A%221798348760%22%2C%22payout_address%22%3A%22GBZUWEKVKWQ5WBLIZT3ZNUJ4JQZ7QKDBF2ZQMOYT7S3BDTTGL3LSF35P%22%2C%22legs%22%3A%5B%7B%22to%22%3A%22GBZUWEKVKWQ5WBLIZT3ZNUJ4JQZ7QKDBF2ZQMOYT7S3BDTTGL3LSF35P%22%2C%22bps%22%3A10000%7D%5D%2C%22channel%22%3A%22bank%22%2C%22asset%22%3A%22PFT%3AGAXV423REMYNXMMT4RAZYRPE3MRBALCPOL24SHBDNXW2POCPXINMR7ZC%22%2C%22token%22%3A%22CBON6ENOEJVAR57UDUDMRWR5VMP6V5CYPXAC2SZ7HBPMTWAXX3ASLK6C%22%2C%22settlement_kind%22%3A%22claim%22%2C%22settlement_tx%22%3A%2222dd90aad04e8e03cc6df418cd9aeb2670d8da27ac3a596a7c4918b6e5bb24bf%22%2C%22settlement_ledger%22%3A6464673%2C%22claim_closed_at%22%3A%222026-12-27T04%3A50%3A25Z%22%2C%22lock_tx%22%3A%22028a5eb23d9b486db780edc667e2aea3f32f6d06c9dc4574196aedaa07150d95%22%2C%22lock_ledger%22%3A6464667%7D) · [a receipt that does not](https://payoutfirst.pages.dev/receipt#r=%7B%22kind%22%3A%22payoutfirst.receipt.chain.v1%22%2C%22network%22%3A%22testnet%22%2C%22escrow%22%3A%22CA7HPFOADHANYKL2W5KWGRD57VMRAATDMWA4SNM77UCS6R54ZTUMQWMP%22%2C%22payment_id%22%3A9%2C%22quote_hash%22%3A%22fb584b25f42235b8f4191589b72a1828d792b45753f274553168641581f6daf6%22%2C%22sender%22%3A%22GA5NK63CNWWKTJVFHQ4GXYCG24SXJPAFSJKTTQCNVH3IUSMPOOUVQ67R%22%2C%22recipient%22%3A%22GBZUWEKVKWQ5WBLIZT3ZNUJ4JQZ7QKDBF2ZQMOYT7S3BDTTGL3LSF35P%22%2C%22account%22%3A%22GBZUWEKVKWQ5WBLIZT3ZNUJ4JQZ7QKDBF2ZQMOYT7S3BDTTGL3LSF35P%22%2C%22net%22%3A%2250000%22%2C%22fee%22%3A%22625%22%2C%22deadline%22%3A%221798348760%22%2C%22payout_address%22%3A%22GBZUWEKVKWQ5WBLIZT3ZNUJ4JQZ7QKDBF2ZQMOYT7S3BDTTGL3LSF35P%22%2C%22legs%22%3A%5B%7B%22to%22%3A%22GBZUWEKVKWQ5WBLIZT3ZNUJ4JQZ7QKDBF2ZQMOYT7S3BDTTGL3LSF35P%22%2C%22bps%22%3A10000%7D%5D%2C%22channel%22%3A%22bank%22%2C%22asset%22%3A%22PFT%3AGAXV423REMYNXMMT4RAZYRPE3MRBALCPOL24SHBDNXW2POCPXINMR7ZC%22%2C%22token%22%3A%22CBON6ENOEJVAR57UDUDMRWR5VMP6V5CYPXAC2SZ7HBPMTWAXX3ASLK6C%22%2C%22settlement_kind%22%3A%22claim%22%2C%22settlement_tx%22%3A%2222dd90aad04e8e03cc6df418cd9aeb2670d8da27ac3a596a7c4918b6e5bb24bf%22%2C%22settlement_ledger%22%3A6464673%2C%22claim_closed_at%22%3A%222026-12-27T04%3A50%3A25Z%22%2C%22lock_tx%22%3A%22028a5eb23d9b486db780edc667e2aea3f32f6d06c9dc4574196aedaa07150d95%22%2C%22lock_ledger%22%3A6464667%7D) · [reconciliation](https://payoutfirst.pages.dev/reconcile) · [track a payment](https://payoutfirst.pages.dev/track.html)
- [Pilot design, pricing and proof panel](https://payoutfirst.pages.dev/pilot) · [what is different, and what it costs](https://payoutfirst.pages.dev/pilot/differentiation) · [the policy account](https://payoutfirst.pages.dev/policy) · [the policy account as a reusable primitive](docs/policy-account.md) · [what `status()` answers](docs/escrow-status.md) · [source](https://github.com/dannytungadi5/payoutfirst) · [MIT](LICENSE)

Both receipt links carry the receipt inside the link and re-check it against the contract and two testnet transactions in your browser: the first returns CHAIN-VERIFIED, the second returns INVALID because one number was changed after the fact. The receipt is payment 9 of this escrow.

| Criterion | Where the proof is |
| --- | --- |
| It runs end to end, two parties, two wallets | [judge path](https://payoutfirst.pages.dev/judge), [the evidence file](evidence/b-net-floor.json) |
| The recipient's terms are the ones locked | fee binding in `staging/send.html` (`termsAgainstLock`, `verifyTerms`), tested in the run log |
| A settlement cannot be redirected | `claim_to` in `contracts/escrow/src/lib.rs`, receipts checked by `scripts/verify_receipt.py` |
| The recipient's floor is enforced by the contract, not by a page | [judge path, floor section](https://payoutfirst.pages.dev/judge#floor), `checked_payout` in `contracts/escrow/src/lib.rs`, `flows.floor_refusal` in [`evidence/b-net-floor.json`](evidence/b-net-floor.json) |
| The receipt is checkable without us | [receipt page](https://payoutfirst.pages.dev/receipt), verdicts CHAIN-VERIFIED / INVALID / COULD NOT FINISH |
| Pricing comes from the contract | [pilot page](https://payoutfirst.pages.dev/pilot), `fee_for` and `channel_bps` |
| The account policy is reusable | [docs/policy-account.md](docs/policy-account.md), `scripts/policy_read.py` |
| A payment's expiry is read from the call that has it | [docs/escrow-status.md](docs/escrow-status.md), `payment_view` in `scripts/verify_receipt.py` |

The payment the judge page walks is 9 on testnet, locked and claimed through the page itself: its lock is `028a5eb23d9b486db780edc667e2aea3f32f6d06c9dc4574196aedaa07150d95` at ledger 6464667 and its claim is `22dd90aad04e8e03cc6df418cd9aeb2670d8da27ac3a596a7c4918b6e5bb24bf` at ledger 6464673. Payment 8, which the earlier walk used, is lock `984c0b2ce9da5fd22033f9b07f1fc3a503bc9b35eeb7b6335a267782f860d6d8` at ledger 6464546 and claim `bcda4a676f8150770f0cf2eaf28bb03702849172ac0f64a7ca3e007ab0106988` at ledger 6464556. [`evidence/b-net-floor.json`](evidence/b-net-floor.json) is the record of every flow on this escrow.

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

The account is set up by its constructor inside the deploy transaction: signer, relying-party hash, origin, escrow, allowlist, limit and period length are written with the code. There is no window in which the account is live without its signer. What the account's auth check reads, and what it deliberately does not, is stated in [`docs/policy-account.md`](docs/policy-account.md#what-it-does-not-do) and on `/policy`. `last_auth_error()` is not a record of why a call was refused: a refused auth check is rolled back with the rest of its transaction, so the value stays 0. A policy refusal does surface in the simulation's diagnostic events; a passkey signature that fails verification does not, because it panics inside the crypto check.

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

| What | Address | Notes |
| --- | --- | --- |
| Escrow | `CA7HPFOADHANYKL2W5KWGRD57VMRAATDMWA4SNM77UCS6R54ZTUMQWMP` | wasm `423486bd72593a8d8bf393e3b44461465249433ae60630fe22b5e416ec30cedc`, 19,150 bytes, read from the chain. That is the artifact the network runs; whether it can be rebuilt byte for byte from this tree is **not proven** — see [PROVENANCE.md](PROVENANCE.md) and [docs/contract-provenance.md](docs/contract-provenance.md) |
| Recipient policy account | `CDIOWU4LNFWTV7GT5VNUKADH47NKQYOLZEPORPDZKGX6IAQ2ZWVIJS3M` | wasm `7de489dc9b3408c1dcb21c1ac75c4d020c4faa4031baf1f881c91e8f185813a6`; deployed with the origin `https://payoutfirst.pages.dev`; its P-256 signer is backed up outside the repository |
| Treasury | `GBF2NC6V4E64LTQPRA6LXIMIJWH7NSCAYJJKWRMEDHK2N3TCXSWRTBZR` | holds the fee token on its own trustline |
| Test asset | `CBON6ENOEJVAR57UDUDMRWR5VMP6V5CYPXAC2SZ7HBPMTWAXX3ASLK6C` | `PFT:GAXV423REMYNXMMT4RAZYRPE3MRBALCPOL24SHBDNXW2POCPXINMR7ZC`, issued on testnet for this build |
| Faucet account | `GDG6VC3VFKK47JZKEK5RSU5FTIP2VVKJ7XCOQ4QUETAKJCXW56RURHMB` | pays 0.5 PFT once per address through `/api/faucet`, which covers about four 0.1 PFT payments |

The escrow's seven proofs, with the transaction hash and ledger of each, are in [`evidence/b-net-floor.json`](evidence/b-net-floor.json). The earlier build's addresses are not used by this one.

## Keeping the contract live

Two contracts keep their counters in instance storage: the escrow, and the recipient policy account.
Nothing in an ordinary payment extends that storage's time to live: a lock, a claim and a reclaim all
leave it where it was, and a fresh deployment starts at the network's default of about a week. Only an
`ExtendFootprintTTLOp` moves it, so the same script bumps both contracts. Left alone, the instance is evicted when its TTL runs out and every
call to the contract fails until someone restores it, so a reader who opens this build weeks after
the submission would find a dead contract.

Judging can run for weeks after a submission, and nothing in the product extends this storage on
its own, so the bump is maintenance rather than a one-off: run it before a demo or a submission, and
again every three weeks for as long as anyone may open the build. Running it more often than that is
harmless - when the instance already sits above the target the contract answers "no changes
detected", the transaction changes nothing and costs only the network fee, so a monthly or weekly
schedule needs no guard of its own. It is a script on purpose: there is no action in this repository
that commits, pushes or writes anything on a timer.

Run it like this:

```
scripts/bump_instance_ttl.sh <stellar-key-alias> [network]
```

It reads the ceiling from the network itself (`state_archival.max_entry_ttl`, 3,110,400 ledgers on
testnet, which is 180 days at the network's 5 second close time), extends the instance to just under
it, and prints the ledger it now lives until. It needs the `stellar` CLI and `jq` on PATH and a funded
account, which pays the rent. Nothing secret is stored in this repository.

## Faucet limits

`functions/api/faucet.js` pays 0.5 PFT once per address and at most 20 times per IP per hour, and a refusal says when the IP's hour window resets. The drip is sized so one address runs the demo several times: at 0.15 PFT a single 0.1 PFT payment left 0.04875 behind and the same wallet could not lock again, so a second run needed a new address and two more requests against the IP limit. When the D1 binding `DB` is present, the slot is claimed with `INSERT … ON CONFLICT DO NOTHING`, so two simultaneous requests cannot both win it, and the per-IP counter is a conditional update in the same store; the response names the store that answered (`limits`). Without the binding the limits live in Workers KV, which can only read and then write, and the response says so instead of implying the same guarantee. The schema for the atomic path is `migrations/0001_faucet_limits.sql`.

Moving to D1 reset the per-address allowance once: the new table started empty on 2026-12-26T10:53Z, so an address that received its drip before that point can receive one more. The old KV keys were not copied into D1, because KV can only be listed through the API and those keys were not exported here; the reset is harmless on testnet, and this paragraph is the record of it rather than a gap a reader has to discover.

## Regression evidence

Seven cases ran against the escrow this build deploys (`CA7HPFOADHANYKL2W5KWGRD57VMRAATDMWA4SNM77UCS6R54ZTUMQWMP`). Five of them moved money and are listed with the two transactions each; the two refusals never produced a transaction, which is the point of them.

| Case | Transactions | Ledger | Result |
| --- | --- | --- | --- |
| Lock and claim, bank channel | lock [2062f2941235d3826df532fc9f3b79f021cf95ba10b225e24988360b34a0a9e5](https://stellar.expert/explorer/testnet/tx/2062f2941235d3826df532fc9f3b79f021cf95ba10b225e24988360b34a0a9e5), settle [c5c7d9eae6728b8b8fa6ac4b068f2162ff5c78d6a0a0d1bd8a33d204619a60c5](https://stellar.expert/explorer/testnet/tx/c5c7d9eae6728b8b8fa6ac4b068f2162ff5c78d6a0a0d1bd8a33d204619a60c5) | 6464488, 6464489 | both accepted |
| Lock and claim, 95/5 split | lock [07339f5df5b334e8ee2abc27b6978bb26e735fac722fdf64747e509fb1152afd](https://stellar.expert/explorer/testnet/tx/07339f5df5b334e8ee2abc27b6978bb26e735fac722fdf64747e509fb1152afd), settle [d0535da4d1ae291da2acd49679866d1a2c6bebb9973a7259c3b84da76fcfd73c](https://stellar.expert/explorer/testnet/tx/d0535da4d1ae291da2acd49679866d1a2c6bebb9973a7259c3b84da76fcfd73c) | 6464490, 6464491 | both accepted |
| Lock and claim, cash pickup | lock [7bbd2239f74ae2da3c6ed6a0060e782701a5bb94c16cf2db26c36c316401cb96](https://stellar.expert/explorer/testnet/tx/7bbd2239f74ae2da3c6ed6a0060e782701a5bb94c16cf2db26c36c316401cb96), settle [ba7d3d97d9277f3768fa18c783f3236cd08e16c5471c380770d9a69af73ed4ac](https://stellar.expert/explorer/testnet/tx/ba7d3d97d9277f3768fa18c783f3236cd08e16c5471c380770d9a69af73ed4ac) | 6464492, 6464493 | both accepted |
| Lock and claim, keep as PFT | lock [c9c3242af9e84aa5796c9c63d0047364f1c660f2a4feadf85034a706440a76aa](https://stellar.expert/explorer/testnet/tx/c9c3242af9e84aa5796c9c63d0047364f1c660f2a4feadf85034a706440a76aa), settle [cfe93fb29316c9d9959fc3583de226ff646f908dafbf22723370ef6468be1da4](https://stellar.expert/explorer/testnet/tx/cfe93fb29316c9d9959fc3583de226ff646f908dafbf22723370ef6468be1da4) | 6464494, 6464495 | both accepted |
| Lock, then reclaim after the deadline | lock [fb1aef5dcec4500c6d50fc03f3541fd23ae1abe513a1ef25413976d9b43f6ff5](https://stellar.expert/explorer/testnet/tx/fb1aef5dcec4500c6d50fc03f3541fd23ae1abe513a1ef25413976d9b43f6ff5), reclaim [cfd4191092f08bad5efaa03fbfa29a0576ae6b1673f2341c0adf669dfa49a8d4](https://stellar.expert/explorer/testnet/tx/cfd4191092f08bad5efaa03fbfa29a0576ae6b1673f2341c0adf669dfa49a8d4) | 6464496, 6464954 | both accepted |
| Lock below the recipient's floor | none | | refused by the contract with error 18 (BelowFloor), and nothing moved |
| Settlement without the recipient's signature | none | | refused before the contract runs, by the host's authorization check |

The full record, including the quote hash, the floor, the legs, and the payout id of each payment, is in [`evidence/b-net-floor.json`](evidence/b-net-floor.json).

## Receipt

[`evidence/receipt-113-v2.json`](evidence/receipt-113-v2.json) is the receipt for the passkey settlement of payment 113, the last settlement of the policy account this build ships, and it is the one `staging/policy.json` records. The two settlements before it have receipts in the same form: `evidence/receipt-110-v2.json` for payment 110 and `evidence/receipt-112-v2.json` for payment 112. `evidence/receipt-12-v2.json` is the same kind of receipt for payment 12, which settled through the account this build replaced (`CCPMCXKHUK2ZEO34S4RVVJDPLAVRHWLEI7CTF6ZR2ZCUY74VEI7VALSU`) and is not a settlement of the current account. It carries the escrow, the account, the payment id, the net, the fee, the payout address and the legs, signed with the account's P-256 passkey over the canonical payload. A verifier checks three things: the signature against the account's signer, that the claim transaction is a settlement of that payment on that escrow, and that every leg in the receipt was paid in that transaction. It is a v2 receipt: the asset and the settlement kind are bound into the payload, and `scripts/verify_receipt.py` reads it as VALID.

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

- Read the code the network is running. `stellar contract fetch --id <contract> --network testnet -o escrow.wasm` writes the deployed wasm with Stellar CLI 30.1.0; `sha256sum` on that file is the hash the network records (the escrow answers `423486bd72593a8d8bf393e3b44461465249433ae60630fe22b5e416ec30cedc` over 19,150 bytes, the policy account `7de489dc9b3408c1dcb21c1ac75c4d020c4faa4031baf1f881c91e8f185813a6` over 15,159 bytes). The same bytes can be read without the CLI, in two RPC calls against `https://soroban-testnet.stellar.org`: `getLedgerEntries` for the contract's instance entry, whose executable names the wasm hash, then `getLedgerEntries` for the `contractCode` entry carrying that hash. Either way, what that proves is that the network is running those bytes; it does not prove they were built from this tree, because CI runs `cargo test` and not a hashed build.
- Read any payment with `payment_view(id)` on the escrow. The quote hash, net, fee, expiry, destination, payout id and legs are contract state, not a screenshot.
- Open any transaction hash above on a testnet explorer. A refusal is listed as a refusal, without a hash, because it never reached the ledger.

## Run it yourself

Everything below was run on a clean clone of this branch before it was written down. Only the testnet scripts at the end need a secret, and they cannot run without one.

Prerequisites, in the versions this was run with:

- Rust 1.101.0 with cargo, plus the wasm target: `rustup target add wasm32v1-none`
- Stellar CLI 30.1.0. A plain `cargo build --target wasm32v1-none --release` stops with "soroban-sdk requires stellar-cli v30.0.0+ to build a contract", so build with `stellar contract build`.
- Python 3.10 with `python3 -m pip install -r requirements.txt` (stellar-sdk 17.1.0). The verifier also imports `cryptography` (51.0.1 here) for the P-256 check.

Clone the repository and check out the release by its annotated tag, `v1.0.80`. The tag, and the
commit it points at, are the only release reference: the commit the tag names is the source of truth
for what was released, and this README does not repeat that commit's hash because a commit cannot
name itself.

The branch `feat/net-floor-contract-v1.0.28` is not a release reference: its tip is still
`4696794834ef2bf18b2f783ccae7e40619057da7`, which is v1.0.55, so a checkout of that branch gives you
an older pin rather than the release.

```
git clone https://github.com/dannytungadi5/payoutfirst
cd payoutfirst
git checkout v1.0.80
```

Build both contracts:

```
cd contracts/escrow && stellar contract build
cd ../account && stellar contract build
```

That writes `contracts/escrow/target/wasm32v1-none/release/payoutfirst_escrow.wasm` and `contracts/account/target/wasm32v1-none/release/payoutfirst_account.wasm`. Two different facts are worth keeping apart here:

- **What the network runs.** The deployed escrow is `423486bd72593a8d8bf393e3b44461465249433ae60630fe22b5e416ec30cedc` over 19,150 bytes, and the deployed policy account is `7de489dc9b3408c1dcb21c1ac75c4d020c4faa4031baf1f881c91e8f185813a6` over 15,159 bytes. Those are read from the chain, not from a build log.
- **Whether this tree builds them.** It does not, as far as anyone has shown. The sanctioned build from this tree, with Stellar CLI 30.1.0, produces 19,178 bytes with sha256 `9af8283aa66bd186799a709321d48ac8a1cc2c3940f0c2dbb1af6ddbad97d48c`. The two artifacts differ in one `FeeTooHigh` doc string and the interface hash that follows from it: the deployed artifact carries an older sentence, so it was built from a working tree that was never committed. `sha256sum` on your own build is therefore not a check of the deployed wasm.

The details, including the section-by-section comparison and the rules the artifact is shown to enforce, are in [PROVENANCE.md](PROVENANCE.md) and [docs/contract-provenance.md](docs/contract-provenance.md).

Run the unit tests:

```
cargo test --manifest-path contracts/escrow/Cargo.toml
cargo test --manifest-path contracts/account/Cargo.toml
```

Expected: `test result: ok. 28 passed; 0 failed` for the escrow (28 declared tests in `contracts/escrow/src/test.rs`) and `test result: ok. 20 passed; 0 failed` for the account (20 declared tests in `contracts/account/src/test.rs`, the number CI reported green on v1.0.16). The first run spends about a minute and a half compiling soroban-sdk; the tests themselves run in well under a second. No network is used.

Check the receipts, including the forged one:

```
python3 scripts/test_verify_receipt.py
```

Expected: `Ran 17 tests` then `OK`. The suite builds its tamper cases from the real payment 9 receipt and prints a line for each one. The good case reads `case: VALID - signature, escrow record and settlement transaction all agree, and the settlement binds this payment`. Each tampered case reads `case: INVALID - signature does not verify against the signer recorded in account contract ...` and then names the disagreement: a changed net, a leg paid to another address, legs that add up to 9000 bps instead of 10000, a settlement transaction that is not this payment's claim. The v1 receipts in `evidence/` are refused earlier, because the verifier reads v2. These tests read testnet RPC and Horizon. They sign nothing and send nothing.

One receipt at a time:

```
python3 scripts/verify_receipt.py evidence/receipt-12-v2.json
python3 scripts/verify_receipt.py evidence/receipt-8.json
```

Expected output: `VALID: signature, escrow record and settlement transaction all agree, and the settlement binds this payment` for the first. For the second, `INVALID: this verifier reads payoutfirst.receipt.v2 ... this receipt says 'payoutfirst.receipt.v1'`: it predates the v2 format, so the verifier cannot tie it to the escrow's token or to the settlement, and says that instead of guessing.

The exit code is the verdict: 0 VALID, 1 INVALID, 2 no verdict. A file that cannot be read, an argument that makes no sense, a network that never answered and a failure inside the verifier itself all end as `UNRESOLVED` with exit code 2, so a code of 1 always means the verifier checked the receipt and found it wrong.

The page's own receipt samples are checked offline, without a browser:

```
node scripts/samples_checks.mjs
```

Expected: `samples checks: all passed`. It reads `staging/receipt.js`, takes the canonicalization and the signature check the page uses, and holds each planted sample to what its button promises: the valid v2 sample verifies, the tampered one fails on the one field that was changed and keeps the original signature, the v1 sample is refused for its version rather than its signature, and both chain samples name this build's escrow. No network is used.

Check the deployment this submission names, with no keys and no setup:

```
python3 scripts/check_deployment.py
```

It checks production, `https://payoutfirst.pages.dev`, and prints the host it is checking on its second line. `PF_SITE=https://… python3 scripts/check_deployment.py` or `--site=https://…` points it at another host, which is what a staging deploy needs; the default is production because the question this check answers is whether what people are reading is this tree.

Expected: the host, the contract ids with the first bytes of their wasm hashes, then a table of the twelve transactions in `evidence/testnet-state-manifest.json`, each one marked `SUCCESS` or `FAILED as the evidence says`, with the amount its entry carries rendered from the token units that entry stores, and each one's contract compared with the manifest's escrow, then `All 12 transactions were found on testnet, behaved as the evidence says, and invoked the contract this manifest records`, exit code 0. The contract column is read back from each transaction's own operation, so a hash from an earlier deployment fails this check instead of passing it; `evidence/refusals.json` is held to the same rule. It reads Stellar testnet and Horizon, and it checks each transaction against `evidence/refusals.json`. It signs nothing, sends nothing and spends nothing. It also recomputes every byte count and sha256 in `evidence/manifest.json` against the files in `evidence/`, and checks that every PFT figure the site prints beside a settlement is the amount that settlement carries, rendered the way the page renders it; `python3 scripts/check_evidence.py` runs those two checks alone, with no network and no arguments, which is the copy CI runs on every push.

A tree that is not deployed yet cannot be compared with the site, so that comparison is the one part of this check that needs the deploy. Run it with `--pre-deploy` before a deploy and the script skips exactly those two comparisons, prints them as not checked and why, and keeps its exit code honest for every other check:

```
python3 scripts/check_deployment.py --pre-deploy
```

`scripts/refusals.mjs` needs two funded testnet keys in `PF_SENDER_SECRET` and `PF_RECIPIENT_SECRET`, and it is not part of the clean-clone verification for that reason: without them it stops and says so rather than running. It also submits real transactions, so running it rewrites `evidence/refusals.json`. Everything else in this section runs from a clean clone with no keys.

The account page, and the script behind its last two steps:

`/account.html` walks a reader through the recipient side in five steps. Steps 01 to 03 run in the browser: it makes a passkey, funds a wallet, and deploys the policy account with that passkey as its only signer, then shows the account's address and the deploy transaction. Steps 04 and 05 are not buttons on the page yet; the page describes them and links the two transactions that prove the path, and they run from this script:

```
python3 scripts/account_e2e.py \
    --account C... \
    --passkey-pem ./passkey.pem \
    --credential-id <base64url credential id> \
    --sender-secret-file ./sender.secret \
    --relayer-secret-file ./relayer.secret \
    --dest G...
```

Expected: two JSON lines on stdout, one with `"step": "lock"` and one with `"step": "claim"`, each carrying `"status": "GetTransactionStatus.SUCCESS"`, a transaction hash, the ledger it landed in and an explorer link. Run against the deployed account `CDIOWU4LNFWTV7GT5VNUKADH47NKQYOLZEPORPDZKGX6IAQ2ZWVIJS3M` it printed lock `1e863659f0b7f44a0bd49575d28a4b2381aec9265d6b2c5740a963f4522eee3b` in ledger 6476631 (payment 112) and claim `5e88b56034fe204106f4ac6d584458a8155cb89e841ef352136297e57cc89a7e` in ledger 6476632, both `SUCCESS`. No key material is in the script: every secret is read from a file you point at, and if the passkey does not match the account's `signer` it stops before locking anything and says so. It needs `stellar-sdk` and `cryptography`, the same two the other scripts here use, and testnet access.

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
