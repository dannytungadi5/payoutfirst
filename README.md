# PayoutFirst

**The recipient chooses. Then the sender pays.**

Cross-border money is decided by the sender: they pick the payout channel, and the recipient finds out later what actually landed after the rate was shaved in the middle. PayoutFirst reverses that. The sender sets a fee cap and puts the money behind a link. The recipient opens it, picks how they want the money, sees the exact net amount, and only then does the sender lock the funds on Stellar.

---

## Judge path, 60 seconds

1. **Open the page.** Pick a channel (bank transfer, e-wallet, cash pickup, keep as USDC). The net amount changes with the channel.
   Cash pickup is blocked on purpose: its fee breaks the sender's cap, so the app refuses to lock it.
2. **Agree to the quote.** The page shows the quote hash and the balance id.
3. **Claim.** The recipient claims inside the window.
4. **Open Proof.** The page hashes the quote it shows you in your own browser and compares that hash with the hash inside the transaction that locked the money. They match.
5. **Open any transaction below in the explorer.** Nothing here asks you to trust the screen.

Live page: **https://payoutfirst.pages.dev**

The page is a read-only replay of the recorded testnet run: it signs nothing and holds no keys. The transactions in the table below were produced by the scripts in `scripts/`, and every hash opens in the explorer.

---

## What is actually on chain

Everything ran on Stellar testnet. No real money, no KYC, no card. The asset is a self-issued test token shaped like USDC, **not real USDC**, and the rates are simulated. No anchor integration and no licence claim is made anywhere.

| Claim | Status | Where to check |
| --- | --- | --- |
| Recipient picks the channel and sees the net amount before the sender pays | **Real**, UI + quote hash | Proof screen; quote hash inside the lock transaction |
| The agreed price cannot move afterwards | **Real** | `sha256` of the canonical quote equals the memo hash of the lock tx: `a8f8d4980ccaa5641236e236b27817ef16438b984bcf6c3880f2d37288ceb61e` |
| Sender fee cap and recipient net floor | **Real**, enforced before locking | Cash pickup card is blocked with the gap shown; no balance is ever created for a refused quote |
| Funds locked with a recipient-only window | **Real** | Balance `00000000a8cf0f6da4b94e096bee1e5ab1346ed6773c5b6a6ad5178cc6a186cc1c346814`, claimants carry opposite time predicates |
| Recipient claims inside the window | **Real** | tx `4993c92519b23bbfc3479f276e02ef9a9c58ea694d78d8c7762b65d3ee6ff75e` |
| Sender reclaims after the deadline, and cannot before it | **Real** | tx `dc7d5fdfcb9c02f00d92412cdd3e2d22b705895d1dc0270953efc85a0f99af30`; the early attempt was rejected with `op_cannot_claim` |
| One shipment split into two legs | **Real** | two balances created in one tx `d1c3f7465c0fd1383e88231edd1b684836a26d79eeee10f28d6a79cf2b8502c2`, claimed in one tx |
| Claim fee paid by someone else | **Real**, fee-bump | tx `ba7f21b8d107743b859bee91132edac5d54afd88b5b1f7906fd095eceb826823`, sponsor pays, recipient's XLM unchanged |
| Claim with a passkey, no wallet | **Not built** | open risk: a classic claim is authorised by a G-account signature; whether a contract account can do it is untested |
| USDC, rates, bank and cash payout | **Mock / sandbox** | labelled in the UI and inside the quote JSON |
| Anchor integration, BI licence | **Not claimed** | — |

Full record of every step, tx hash and rejection: `evidence/testnet-evidence.md`.

---

## Run it

```bash
python3 -m http.server 8000 --directory web
# open http://localhost:8000
```

The page is static: no build step, no framework, no network calls. It also opens straight from the file system.

## Reproduce the chain proof

```bash
pip install -r requirements.txt
python3 scripts/pf.py stage1   # lock, read back, recipient claims, short-window balance
python3 scripts/pf.py stage2   # wait out the deadline, reject a late claim, reclaim
python3 scripts/pf.py stage3   # quote with limits, hash locked into the funding tx
python3 scripts/pf.py stage4   # split payout, two legs, one transaction
python3 scripts/pf.py stage5   # claim with a sponsored fee
```

Each stage writes `evidence.json` and prints explorer links. Keys are generated locally and are never committed.

---

## Time, boundary and rounding

- **Authoritative clock:** the Stellar ledger close time, never the browser clock. The claimants carry absolute
  unix-second predicates, so the deadline is enforced by the network.
- **What T means:** before T the recipient may claim and the sender may not reclaim. From T on (ledger close time
  `>= T`) the recipient may no longer claim and the sender may reclaim. Exactly one side is valid at any moment.
- **Rounding:** asset amounts carry 7 decimals and are exact; the fiat figure in the quote is computed once, frozen
  in the quote hash, and never recomputed at claim time.

## Acceptance tests on testnet

`evidence/acceptance-tests.json` holds the machine record of each case: one claim per payment (second claim rejected
with `op_does_not_exist`), only the designated recipient may claim (`op_cannot_claim`), reclaim rules around the
deadline, a deadline that moves nothing on its own, and a 95 + 5 split that pays exactly 100 across two legs in one
transaction. A mismatched-amount claim is **not** listed as a ledger rejection: a classic claim operation carries no
amount field, so the price binding is the quote hash in the funding transaction, not a rejected claim.

## How the escrow works

```
sender            Stellar testnet            recipient
  |                                            |
  |-- lock 197.50 USDC, memo = quote hash ---->|
  |   claimants: recipient before expiry,      |
  |              sender from expiry on         |
  |                                            |-- claim inside the window
  |-- reclaim after expiry (only then) --------|
```

Exactly one side can claim at any moment: the recipient before the deadline, the sender after it. A refund is never blocked, and the money never sits with a middleman.
