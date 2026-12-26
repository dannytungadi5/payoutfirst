# Architecture

PayoutFirst is an escrow payout rail on Stellar testnet. A recipient picks how the money arrives and sees the exact net amount; a sender locks that quote; the recipient settles it before a deadline, and the sender takes the funds back if it was never settled. Everything that decides who gets paid lives in two Soroban contracts. The web app reads those contracts, and the receipt verifier reads the chain rather than the receipt.

## Components

**Escrow contract, `contracts/escrow`.** The money side. `lock` takes the sender's authorisation and the recipient's, and writes the quote hash, net, fee, expiry, destination, payout id and payout legs into the payment record. `claim_to` is the only function that moves a locked payment: it checks the destination, payout id, quote hash, net, fee, expiry and legs against that record, marks the payment settled before the first transfer, pays each leg its basis-point share with the last leg taking the remainder, and sends the channel fee to the treasury. `reclaim` returns net plus fee to the sender after the expiry. `read_payment` returns the whole record, `payment_view` returns the status with the quote terms, `fee_for` and `total_for` price a quote, and `channel_bps` with `set_channel_bps` hold the four channel rates (`bank`, `ewallet`, `cash`, `usdc`). Any other channel symbol is refused.

**Recipient account contract, `contracts/account`.** A custom account. `__check_auth` verifies a WebAuthn P-256 assertion and applies a payout policy to the same call. The policy permits two calls on the escrow and nothing else: `lock`, where the account is the recipient co-signing a quote, and `claim_to`, where the destination and every payout leg must be on the account's allowlist and the net must fit the period limit. A lock in which the account would be the sender is refused, so the limit cannot be side-stepped. Signer, relying-party hash, origin, escrow address, allowlist, limit and period length are written by the constructor inside the deploy transaction, so there is no window where the account is live without its signer.

**Web app, `staging/`.** Static pages, no build step. `index.html` is the two-screen flow (recipient chooses the channel and sees the net, sender locks), driven by `payoutfirst-embed.js`, which owns the chain calls and the state, and `pf-view.js`, which only renders the state it is given. `plumbing.js` held a second, unused copy of the testnet wallet and the friendbot drip, and was removed in v1.0.19: no page loaded it, and its `contractAdapter` still built the nine-argument lock from before the destination was added. `track.html` follows a payment's events, `receipt.html` shows a receipt check, `reconcile.html` scans lock, claim, reclaim and token transfer events and checks a split against the transfers the settlement made, and `paid-quote/index.html` is a placeholder for a service that is not enabled here. The standalone widget that used to sit in `embed/` was removed in v1.0.17: nothing linked to it, it documented an `init(container, options)` entry point nothing called, and its defaults still named the first testnet escrow and native XLM.

**Two-browser flow, `staging/receive.html`, `staging/send.html`, `staging/pf-peer.js`.** The recipient and the sender can each run the flow in their own browser, with their own wallet and no shared storage. The recipient page makes a wallet in the page, reads the payment request it was sent (who is paying, the amount, the deadline, the quote hash), chooses the channel and the split, including an optional second address for the other leg, signs the lock, and later claims the payment to its own wallet. The sender page creates the request and the link to hand over, reads the recipient's answer back and shows what the signature actually covers, locks and pays, then checks the ledger, offers the reclaim after the deadline, and builds the receipt. The only thing that travels between the two browsers is the request link and a signed Soroban authorization entry for the lock, which carries the terms and no key: a signature authorises one invocation and is not a secret that can be reused. The escrow contract is the only thing both pages trust. `pf-peer.js` holds the shared machinery: the wallet in browser storage, the contract calls and their submission, the request and answer encoding, and the reads both pages render from.

**Edge functions, `functions/api`.** `faucet.js` sends a fixed amount of the test token to a session wallet, one send per address with a per-IP hourly cap kept in KV. `pubkey.js` serves the quote signing public key. `quote.js` is the code for a paid-quote service: it answers 402 with payment requirements, reads the payment transaction from Horizon itself, checks asset, amount, payee and nonce, refuses a transaction it has already accepted, and returns a signed quote. That service is not enabled in this deployment, and no page calls it: `paid-quote/index.html` is a placeholder, and every number on the site comes from the escrow contract instead.

**Receipt verifier, `scripts/verify_receipt.py`.** Reads the escrow record and the settlement transaction from testnet and decides whether a receipt is true. `scripts/make_receipt.py` builds the receipt, with the recipient's passkey signing a canonical payload. The other scripts in `scripts/` are the testnet drivers that produced `evidence/`: the escrow case runs, the account deployment, the relayer-paid claim, the test token send, and an earlier claimable-balance proof chain.

**Evidence, `evidence/`.** The regression record, the acceptance cases, the account authorisations and the receipts. It is data about what happened, not part of the running system.

## Data flow

1. The recipient chooses a channel. The quote is net plus the contract's channel fee, and its 32-byte hash names the terms.
2. `lock` writes the payment: quote hash, net, fee, expiry, destination, payout id, legs. Both the sender and the recipient authorise it.
3. Before the expiry the recipient calls `claim_to` with the same terms. The recipient account contract authorises the call through its passkey and its policy; a relayer may pay the transaction fee, which does not change the authorisation.
4. After the expiry, `reclaim` returns net plus fee to the sender.
5. Off chain, the recipient's passkey signs a receipt over the canonical payload. The receipt is a claim about a settlement, not the settlement.
6. Anyone can check that receipt with the verifier, which reads the escrow record and the named transaction from the chain and compares them to the payload.

## Trust boundaries

**The browser is untrusted.** The pages read the chain and render what they read. A screen state, a screenshot or a hosted page proves nothing about a payment; the chain does.

**A receipt is untrusted data.** The verifier never uses the key carried inside the receipt. It reads the signer recorded in the account contract the payload names, and it reports a classic `G` account as unable to bind a passkey signature at all, so that case ends in INVALID rather than a quiet pass. It then requires the payload to match the escrow's own record (destination, payout id, quote hash, net, fee, channel, status, legs), and requires the named transaction to be the call that settled this payment on this escrow, with arguments that match what was locked. A successful transaction that merely touches the same ledger does not pass, and a leg the settlement did not pay does not pass.

**The contracts are the authority.** The escrow record and the settlement transaction decide what was paid. The account contract decides who could authorise it, and limits the damage a stolen passkey could do to a lock as recipient or a claim inside the allowlist and the period limit.

**Server keys stay outside the repository.** The faucet key and the quote signing key live in the deployment's environment. A quote signature shows the quote came from that service; it says nothing about a settlement. The faucet only moves test tokens.

## What is testnet only

- The network passphrase, the RPC endpoint, Horizon and friendbot are testnet values, written into the pages and the scripts.
- The asset is issued on testnet for this regression, the treasury is a testnet account, and the faucet drips test tokens. Amounts in the README are test tokens.
- There is no anchor, no FX conversion and no off-ramp. A channel is a fee schedule on the contract, not a bank, e-wallet or cash payout.
- There is no identity check, no sanctions screening and no fiat settlement, and nothing persists beyond the chain and the browser's own storage.
- Channel basis points are contract configuration set by the admin. They are not the price of a real transfer.

## What CI checks

`.github/workflows/ci.yml` runs on every push to `main` and every pull request against it, and it needs network access because the verifier reads testnet.

- `cargo test` in `contracts/escrow` and in `contracts/account`, on the host target with the SDK's test utilities.
- The verifier against the repository's evidence: the canonical receipt must come back VALID, every other receipt must produce a definite verdict rather than a traceback, and the tampered and forged receipts must stay refused.
- Ruff on `scripts/` and `functions/` with only the error rules enabled, a byte-compile pass over every Python file, and a parse of every JSON file in `evidence/`.

## Known limits

`web/` is the earlier build. It points at superseded contracts and is not deployed; it is kept for reference. `staging/reconcile.html` and `staging/track.html` load the same vendored copy of the Stellar SDK, `staging/sdk-17.5.0.min.js`, from this origin; no page loads it from a CDN, so `script-src 'self'` holds on every page that reads the chain. The paid-quote service is disabled in this deployment. `status()` reports `LOCKED`, `CLAIMED` or `RECLAIMED` and never `EXPIRED`, so read `payment_view` whenever the deadline matters.
