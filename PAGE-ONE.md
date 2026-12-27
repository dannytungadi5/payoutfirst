# The page one has to be

Written before the homepage migration, so that nothing on the old pages disappears
without a line here saying why.

> **Scope.** This file is the record of the earlier homepage migration, on the deployment at
> `payoutfirst-staging.pages.dev`. It is not a description of this build. This build's page is
> `staging/index.html`, served at `payoutfirst-b-staging.pages.dev`, and the floor it describes is
> enforced inside the escrow contract. Where this file says a host is canonical or that the floor
> does not exist, it is describing that earlier deployment, not this one.

Three sources, all read on 2026-12-27:

- the market landing page that is live: `https://landing.payoutfirst.pages.dev/`
- the homepage v1.0.24 that is live: `https://payoutfirst-staging.pages.dev/`
- the page kept in this repo's history: `web/index.html` at commit `991ac2e`

## Blocks that must be on the page

| # | Block | Why it has to be there | Where it comes from |
|---|-------|------------------------|---------------------|
| 1 | Hero: one number, one sentence | The first screen decides whether a judge keeps reading, and the number is the reason the product exists | landing `.land-hero`, history `web/index.html` |
| 2 | Six numbers, each with its publisher and a link | A number without a publisher is an opinion; each of the six is a cost or a loss a reader can go and check | landing `#why` |
| 3 | The failure panel: what a normal transfer costs and hides | Without it the product reads as a cheaper remittance app instead of a different settlement | landing `#why` |
| 4 | Innovation block, four lines: the recipient picks the route; a passkey account with an allowlist and a period limit; the quote hash stored inside the payment; the sender pays the fee on top of the value | Each line is something this build does that a transfer does not, and each one is checkable on the chain | landing `#how`, passkey account work |
| 5 | One-line USP | The sentence a reader can repeat to someone else | landing `.beats` |
| 6 | The flow, six steps, sender side and recipient side | Shows the whole path, not the happy half | landing `#how` |
| 7 | Live demo | The only block that shows the page is not a mockup | landing `#demo`, v1.0.24 `#stage` |
| 8 | Proof and tests: transaction hashes, ledger numbers, the escrow contract id, the names of the tests | The receipt a judge can re-run instead of trusting | landing `#proof`, v1.0.24 proof block |
| 9 | Honest FAQ | The questions a judge asks first, answered with what the build actually does | landing `#faq` |
| 10 | What is not built yet | A page that hides its gaps loses the reader who finds one | landing rules and footer, README |

Added to the list above, because the migration would otherwise drop them:

| # | Block | Why it has to be there | Where it comes from |
|---|-------|------------------------|---------------------|
| 11 | The build stamp: the version and the commit the live page was built from | A live page must name the tree it came from, or a claim drifts from the code | v1.0.24 `build.json`, served in the header |
| 12 | An entry to the receipt checker | The widget's receipt link lands on it; without it that link is a dead end | v1.0.24 `.receipt-link` |
| 13 | Source footer: the publisher link behind every number, and the escrow contract id | Lets a reader check the numbers without leaving for a search engine | landing footer |
| 14 | No personal names, no assistant or model names anywhere on the page | The page speaks for the build, not for the people who made it | rule, applied to every block above |

## Status, 27 Dec 02:16 UTC+8

| Block | Status |
|-------|--------|
| 1 Hero with the number | moved: 5.71%, USD 11.41, link to the corridor page |
| 2 Six sourced numbers | moved: six cards, publisher and link on each |
| 3 Failure panel | moved: four documented cases, no invented rate |
| 4 Innovation block | moved as two sections: three quote lines in one row, the passkey account below |
| 5 One-line USP | moved |
| 6 Six-step flow | moved |
| 7 Live demo | was already on the page |
| 8 Proof and tests | moved: contract id, payment 196 lock and claim, payment 8, policy claim, the verifier |
| 9 Honest FAQ | moved: six questions |
| 10 What is not built | moved: four named gaps |
| 11 Build stamp | present, still names v1.0.24 until a v1.0.25 release exists |
| 12 Receipt checker entry | present |
| 13 Source footer | moved |
| 14 No personal names | holds |

## Rules for the migration

- Every block above either moves, or is listed under "Dropped" with the reason. Nothing leaves the page silently.
- The numbers are the current build's numbers: 200 PFT, 1 PFT = 1 USD, the rate the quote screen shows, the escrow contract id the app talks to. A number that cannot be reproduced on the live app does not go on the page.
- The net-floor claim is dropped, not softened. The escrow has no on-chain floor, so a page that promises one is describing a build that does not exist. It comes back only when a guard refuses a signature below the recipient's minimum.
- Dead hosts are removed, not left as decoration: `main.payoutfirst-staging.pages.dev` does not resolve. The canonical host is `payoutfirst-staging.pages.dev`, and every link and QR on the page points there.
- 390 px wide, on a phone: the page has to be read at that width before it counts as done.

## Dropped, with reason

Filled in as the migration lands. One line per block that does not move.

| Block | Reason it does not move |
|-------|-------------------------|
| Net floor from the recipient (landing `#how`, item 04) | The landing page says the app refuses to lock when the rate drops under the recipient's minimum. That guard does not exist in this build, and the escrow has no on-chain floor, so the line stays off the page until a lock is actually refused below a minimum. Tracked as the next build, not as page copy. |
| Passkey policy account block (fourth innovation line) | The account, its allowlist and its period limit are built and proven, but there is no page that shows them yet, so a homepage line would point at nothing. It moves in when the block and `/policy` exist. |
| The dead canonical host on the landing page (`main.payoutfirst-staging.pages.dev`) | Removed, not migrated: the host does not resolve. Every link and QR points at `payoutfirst-staging.pages.dev`. |
| A personal profile link in the landing page footer | Removed: the page speaks for the build, and a person's profile is not part of the proof. |
| The landing page's own navigation and hero copy as a separate page | The market, the failures and the quote lines moved into the homepage; the landing page itself is not copied over, so there is one page to keep, not two. |
