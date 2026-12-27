# Changelog

## v1.0.81 - 2026-12-28

- Wrapping only a ledger's digits left the word itself free to break inside the monospace cell:
  "ledg / er 6464970" in the pilot's evidence table. The `nowrap` span now carries "ledger" and the
  number together, on `/policy` and in the pilot's table, so the pair moves to the next line whole; the
  hash beside it still breaks. `check_deployment.py` still reads the ledger a page prints - with a
  deliberately wrong number it reports which page and which ledger disagree.

## v1.0.80 - 2026-12-28

- `scripts/verify_receipt.py` exited 1 for `http.client.IncompleteRead`. It is not an `OSError`, its
  text matches none of the retryable markers, so it escaped `with_retry()` and reached the top of the
  script, and 1 is the code the site tells a reader means INVALID: a connection that closed mid-body
  would have called a valid receipt wrong. `HTTPException` (`IncompleteRead`, `RemoteDisconnected`,
  `BadStatusLine`) is transient now, so it retries and ends as `UNRESOLVED`.
- `main()` no longer lets any other failure leave as 1: a missing file, a file that is not JSON, extra
  arguments and a failure inside the verifier itself each print `UNRESOLVED` and exit 2. The README
  states the codes and that sentence is true of the new behaviour.
- Six tests pin it in `scripts/test_verify_receipt.py`: the `IncompleteRead` reproduction at the retry
  level and inside `verify()`, an unexpected exception in `verify()`, a missing file, a broken JSON
  file, and two arguments.
- `/policy` said the ledger was printed above the table while `policy.js` prints it under the table,
  and the "origin, explained" prose row was rendered in monospace with `break-all`. Both fixed: the
  sentence points at the ledger below, and the prose row is not monospace.
- The pilot's evidence table printed ledger numbers without a `nowrap` span, so a number could break
  mid-digit. Each ledger there is wrapped like the policy page's.
- `/account` and `/pilot/differentiation` had no version footer, and the page in the subdirectory asked
  for `./stamp.js`, which resolves to `/pilot/stamp.js` and 404s. `stamp.js` now resolves `build.json`
  from its own URL, the subdirectory page loads `../stamp.js`, and `check_stamp_footer()` fails when a
  page has no footer or points it at a path that is not in this tree.

## v1.0.79 - 2026-12-28

- In the pilot's prose, an identifier split across lines: "read from cha / nnel_bps". `<code>` is set to
  `break-all` for the hash-like strings the pages print, so a `<code>` in a sentence broke its word too.
  Inside a paragraph or a list item a `<code>` now keeps its words whole and still breaks something
  longer than the column; the hash cells keep `break-all`. Found in the live page after v1.0.78 was
  deployed, and fixed in its own release rather than left in the pin.

## v1.0.78 - 2026-12-28

- On a 390px screen the pilot's price table broke ordinary labels inside words: "Bank transfer
  (simulated)" read "Bank transf er (simul ated)". The base rule lets every cell break anywhere, which
  is what a transaction hash needs and what a label does not. In the narrow-screen block of
  `staging/pilot.html` and `staging/pilot/differentiation.html`, cells that are not `.mono` keep their
  words whole; hash cells still break, and the table's width and its scroll wrapper are unchanged. The
  muted prose under the table uses `break-word` instead of `anywhere`, so "channel_bps" moves to the
  next line instead of splitting.

## v1.0.77 - 2026-12-28

- `/account` was served with no Content-Security-Policy while every page that signs had one, and three
  pages carried inline module scripts, so the comment in `_headers` saying no page allows inline script
  was not true. The inline scripts are files now: `staging/policy.js`, `staging/pilot-fees.js`,
  `staging/pilot-live.js` and `staging/pilot/roi.js`, loaded from the same place in each page.
- `/account`, `/policy`, `/pilot`, `/pilot/differentiation` and the `/differentiation` stub each get a
  route in `staging/_headers` with `script-src 'self'` and no `'unsafe-inline'` or `'unsafe-eval'`, and
  the `connect-src` that page actually uses: Horizon, the testnet RPC and the friendbot for `/account`,
  the RPC alone for `/pilot`, this origin alone for `/policy` and `/pilot/differentiation`. The comment
  in that file now names the files that were inline, and the not-found page is the one exception,
  because Pages serves it for any path and a `_headers` rule matches a path.
- `check_page_csp()` fails when a page in `staging/` has no route, when its `script-src` is not `'self'`
  or allows inline script or eval, when a page carries an inline `<script>` the policy would block, and,
  after a deploy, when the live response carries no CSP header. It prints why 404.html is not counted
  instead of keeping that in a silent list.
- The policy page's lede promised a second account with three transactions showing one call accepted and
  two refused, while that block had been removed and the page carries this account's three settlements.
  The lede now says what is below it, and points at the judge walkthrough for the refusal.
  `check_promised_blocks()` fails when a page names a second account.
- `docs/contract-provenance.md` covers the account artifact: 15,159 bytes, sha256 `7de489dc…`, read from
  chain, with no rebuild from this tree compared against it. The reason is measured, not asserted: the
  `last_auth_error` comment at `contracts/account/src/lib.rs:207-210` was written after the artifact was
  built, and none of its sentences are in the deployed bytes.
- `docs/escrow-status.md` records that `status()` reports the settlement state only and never `EXPIRED`,
  that the site reads `payment_view()` because it carries the deadline, and why `status()` keeps its
  behaviour: the escrow wasm on chain was not rebuilt from this tree. On testnet, `status(111)` answers
  `LOCKED` while `payment_view(111)` answers `EXPIRED`.

## v1.0.76 - 2026-12-28

- A ledger printed in a policy table cell broke across lines at 390px ("ledger 64747 / 34"), which reads
  as two numbers on the page that asks a judge to match a ledger. Every "ledger N" in `policy.html` and
  `index.html` is now wrapped in a span with `white-space: nowrap` (`staging/app.css`), the transaction
  hash beside it still wraps, and nothing else in the cell is held on one line.
- `check_deployment.py` strips tags before it reads the ledger a page prints, so the new span left a space
  where the number used to follow "ledger" directly; its pattern now accepts that space. With a
  deliberately wrong ledger in the page it still reports which page and which ledger disagree.

## v1.0.75 - 2026-12-28

- `/policy` showed the SDK's own printing of an address where an address belongs: `staging/policy.json`
  carried `<Address [type=CONTRACT, address=CA7HPFOA…]>` for the escrow and the same form for the
  allowlist, because `scripts/policy_read.py` printed `str()` of the value. The script now converts both
  through `plain_contract_value()`, so it prints strkeys, and `policy.json` is taken from that read
  again: escrow `CA7HPFOADHANYKL2W5KWGRD57VMRAATDMWA4SNM77UCS6R54ZTUMQWMP`, allowlist the one payout
  address, everything else unchanged at ledger 6477827.
- On a 390px screen the two label/value tables on that page squeezed the label column until a monospace
  uppercase label broke one letter per line. Below 600px each row stacks, label above value.
- `check_policy_values()` rejects a string value in `policy.json` that carries the debug form and any
  file in `staging/` that prints one; `check_policy_read_output()` runs `scripts/policy_read.py` and fails
  if its output carries the debug form or disagrees with `policy.json` on the escrow, the allowlist or the
  limit. The offline half runs in `scripts/check_evidence.py`, so CI runs it on every push.
- `/pilot` and `/pilot/differentiation` keep their wide tables scrolling sideways inside their own boxes,
  with the hint they already print; those tables are comparisons, not label/value pairs, so stacking them
  would lose the comparison.

## v1.0.74 - 2026-12-28

- The front page's "Two functions" card linked payment 12's claim, made through the account this build
  replaced, while the paragraph under it says payment 12 is not a settlement of the account on this
  page. It now links payment 110's claim, `96a820411052…` in ledger 6474736, with the visible text to
  match; the policy-claim card keeps `5ec96c15…`, payment 113, the account's last settlement.

## v1.0.73 - 2026-12-28

- Four amounts in `evidence/testnet-state-manifest.json` were written by hand a hundred times too
  small: payment 1 as "net 2 PFT against a 1.5 PFT floor" where the escrow records 2000000000 and
  1500000000 units, payment 3 as "0.5 / 0.4" for 500000000 and 400000000, payment 4 as "2.5 / 2" for
  250000000 and 200000000, and payment 6 as "3 PFT" for 300000000. `check_deployment.py` printed one of
  them, so the same payment read as 2 PFT in its table and 200 PFT on the front page.
- Those entries now carry `net_units` and `floor_units` and print no amount: `check_deployment.py`
  renders the amount with `money_units()`, the same rendering the pages use, so the file cannot
  disagree with the number printed from it. The four figures come from the escrow's own
  `payment_view` for payments 1, 3, 4 and 6, not from an earlier note.
- `check_manifest_amounts()` fails if any PFT figure in that file is not an amount an entry's units
  render, if an entry that names a payment carries no `net_units`, or if the units differ from
  `evidence/b-net-floor.json`; `scripts/check_evidence.py` runs it with the other two checks, in CI and
  from a clean clone.
- `evidence/manifest.json` carries the new byte count and hash for the file. The manifest check failed
  on the changed bytes before the fix was committed, which is that check working.

## v1.0.72 - 2026-12-28

- PFT has seven decimals, and the figures written by hand in v1.0.71 were read off the token units as if
  it had none: `/policy` said the account had spent 22 PFT and that payment 110 was 20 PFT, while the
  block above it, rendered from `policy.json` through `money()`, said 2.2. The three settlements are
  2 PFT, 0.1 PFT and 0.1 PFT, which is the 2.2 PFT the account reports, and payment 111 was locked for
  0.1 PFT. The front page's payment 1 card said 2 PFT for a payment that paid out 200 PFT. Every figure
  is now the amount the receipt or the escrow record carries, rendered the way the page renders it.
- `evidence/manifest.json` recorded `testnet-state-manifest.json` as 7505 bytes and `dadd52d5…` while the
  file has been 7617 bytes and `ef9d0d51…` since v1.0.65: the manifest said it had read a file it had not
  re-read since. The entry is recomputed from the file in this tree; nothing is dropped from the manifest.
- Two checks, so neither can go quiet again. `scripts/check_deployment.py` now recomputes every byte
  count, sha256 and `names_canonical_escrow` claim in `evidence/manifest.json` from the files in
  `evidence/`, and fails on a file in that folder the manifest does not list; and it checks that every
  PFT figure the site prints in the policy page's settlement table and in the front page's payment 1
  card is the amount the receipt, `policy.json` or `evidence/b-net-floor.json` carries, and that the
  three receipts add up to the period spend `policy.json` records. `scripts/check_evidence.py` runs
  those two sections alone, with no network, and CI runs it on every push; the README says how.
- The v1.0.71 entry below carries the figures as this commit corrects them. Tag v1.0.71 still has them
  written the old way, and it is not moved: the correction is this release, on top.

## v1.0.71 - 2026-12-28

- The policy page said payment 12 was the settlement the passkey account authorised, and the front
  page, the judge page, the pilot page and the receipt samples each carried part of that claim. The
  chain says the account this build ships settled three payments: 110 for 2 PFT (`96a82041…`, ledger
  6474736), 112 for 0.1 PFT (`5e88b560…`, ledger 6476632) and 113 for 0.1 PFT (`5ec96c15…`, ledger
  6476704), 2.2 PFT in all, which is the period spend the account reports. Payment 111 was locked for
  0.1 PFT and expired without a settlement. Payment 12 settled through the account this build replaced
  (`CCPMCXKHUK2ZEO34S4RVVJDPLAVRHWLEI7CTF6ZR2ZCUY74VEI7VALSU`).
- `/policy` lists all three settlements with their lock and claim ledgers and links the receipt for
  each, and says payment 111 was never settled. `evidence/receipt-112-v2.json` joins the other two,
  and `scripts/verify_receipt.py` prints VALID for all three.
- `/judge` names 113 as the last settlement, `/pilot` says which payments have transactions on this
  escrow instead of leaving its two examples to look like the only ones, `/receipt` says its built-in
  samples belong to the replaced account, and the front page's policy card links 113 and prints the
  ledger it landed in.
- `evidence/manifest.json` now lists the three receipts with their sha256; it had been left with only
  `receipt-12-v2.json` while the two v2 receipts added in v1.0.69 sat unlisted.

## v1.0.70 - 2026-12-28

- The countdown beside a deadline was measured on the escrow's clock, but when that clock could not be
  read the skew was zero and the arithmetic quietly became the reader's own clock, printed as if it were
  certain. `staging/send.js:116` and `staging/receive.js:59` now return "time not verified" and print no
  remaining number in that case.
- The account's receipt is a persistent entry of its own, so extending the account's instance left it to
  archive after about seven days while the account stayed live. `scripts/bump_instance_ttl.sh` now
  extends that entry too, by its own key (`DataKey::Receipt`), and `/policy` states what that means. On
  testnet the entry was extended from ledger 6595695 to 9581956
  (`87a4b908e65910d105280fc14167322cea17976529951ed2db82592c1e8dc6bf` and the script run after it).
- `/account` and `scripts/account_e2e.py` now say plainly that the script does not use the passkey from
  step 01: a browser passkey cannot be exported, so the script takes its own passkey key file and stops
  if that passkey is not the account's signer.
- `/policy`, `docs/policy-account.md` and the README state the account's flag policy: the auth check reads
  the relying-party hash, the origin, the challenge and the signature, and does not read the
  user-presence or user-verification bits, because the signature covers the whole of `authenticatorData`
  and presence and verification are the authenticator's client-side decision.
- The `last_auth_error` comment now matches the documentation: a refused auth check is rolled back with
  its transaction, so the reason is read from the simulation's diagnostic events.

## v1.0.69 - 2026-12-28

- `scripts/check_deployment.py` defaulted to the staging host, so a clean clone of a release reported
  "the live site is not the tree this clone is" while production matched. It now checks
  `https://payoutfirst.pages.dev`, prints the host it is checking, and takes `PF_SITE` or `--site=` for
  another host. The README describes that.
- The policy account's last settlement is payment 113: lock
  `b872644be78edce221f2f4e9ca144898698b05b5583c59400d57e20e87b36341`, claim
  `5ec96c15b033e0beb1178e76a6128f8dfd3f7b0201bcaf452161759126b6dba4` in ledger 6476704, receipt
  `evidence/receipt-113-v2.json`, and `staging/policy.json`, `/policy` and `/index` now say the same
  thing. Payment 12 is labelled as a settlement of the account this build replaced
  (`CCPMCXKHUK2ZEO34S4RVVJDPLAVRHWLEI7CTF6ZR2ZCUY74VEI7VALSU`, ledger 6464971) and is no longer
  described as the settlement `policy.json` records.
- `scripts/make_receipt.py` wrote the destination's muxed id into the receipt's `payout_id` field, which
  is zero for an unmuxed destination, so a receipt for a payment whose escrow payout id is not zero
  verified as INVALID. It now writes the escrow's own payout id. Both receipts in `evidence/` verify:
  `VALID: signature, escrow record and settlement transaction all agree, and the settlement binds this
  payment`.

## v1.0.68 - 2026-12-28

- `/policy` and `/judge` described `/account` as settling a payment in the browser. It does not: steps
  01 to 03 run there and steps 04 and 05 run from `scripts/account_e2e.py`, with the page linking the
  two transactions that already settled payment 110. Both sentences now say that, and nothing else
  changed in this release.

## v1.0.67 - 2026-12-28

- `/account.html` is new: the recipient side in five steps. Steps 01 to 03 run in the browser - a
  passkey, a funded wallet, and the policy account deployed with that passkey as its only signer - and
  the page shows the account's address and the deploy transaction it came from. Steps 04 and 05 are not
  buttons on the page: it says so in place, links the lock and the claim that already settled payment
  110 on testnet, and points at the script below. `/policy.html` and `/judge.html` link the page.
- `scripts/account_e2e.py` is new: it locks one payment to a deployed policy account and settles it,
  taking the account, the passkey PEM, the credential id and both secret keys from arguments and files,
  and stopping before it locks anything when the passkey is not the account's `signer`. Run against
  `CDIOWU4LNFWTV7GT5VNUKADH47NKQYOLZEPORPDZKGX6IAQ2ZWVIJS3M` it produced lock
  `b872644be78edce221f2f4e9ca144898698b05b5583c59400d57e20e87b36341` in ledger 6476703 (payment 113)
  and claim `5ec96c15b033e0beb1178e76a6128f8dfd3f7b0201bcaf452161759126b6dba4` in ledger 6476704, both
  `SUCCESS`.
- `scripts/bump_instance_ttl.sh` extends the instance counter of both contracts that keep one, the
  escrow and the recipient policy account, and the README says which two they are. Run at head
  6474839: the escrow was already at 9583735 and its own extension was a no-op
  (`49819ef10d77f849a08441fd67f2d8dea92541845b9a30479adf63db4ba3f9b2`), the account went from 6595689
  (6.99 days) to 9579239 (179.65 days)
  (`aea29e9eb3dbdcded73beaa2c1242cb0c4e24508da515716838eb3759620cc61`).
- `staging/pf-peer.js` waits for the balance the faucet announced instead of reading it once three
  seconds later: the old read returned zero, and the next step then tried to spend money the wallet did
  not have and blamed the contract for refusing.

## v1.0.66 - 2026-12-28

- `staging/policy.json` names payment 110 as the last settlement the new policy account authorised, and
  the receipt file it names was not in the tree, so `check_deployment` stopped with
  "evidence/receipt-110-v2.json could not be fetched after 4 tries" and the release was not verified.
  The receipt is here now: the canonical v2 payload for payment 110 with the settlement and lock
  transactions and their ledgers read from Horizon, signed by the account's signer key
  (`evidence/receipt-110-v2.json`).

## v1.0.65 - 2026-12-28

- The policy account the pages described was deployed for the staging host. Its constructor stored that
  origin and the contract compares it in clientDataJSON, so a passkey assertion made on
  https://payoutfirst.pages.dev could never have been accepted. A new account contract,
  `CDIOWU4LNFWTV7GT5VNUKADH47NKQYOLZEPORPDZKGX6IAQ2ZWVIJS3M`, is deployed against the same escrow with
  origin https://payoutfirst.pages.dev, the same allowlist, limit and period, and the signer of a
  passkey created in Chrome for rpId payoutfirst.pages.dev. The earlier account stays on chain and
  nothing in this build refers to it any more (`README.md`, `docs/policy-account.md`,
  `docs/contract-provenance.md`, `evidence/README.md`, `evidence/testnet-state-manifest.json`).
- `staging/policy.json` is a snapshot of the new account read from the chain, with the last settlement
  it authorised (`staging/policy.json`).
- The pages that name the account point at the new one (`staging/policy.html`, `staging/pf-peer.js`,
  `staging/payoutfirst-embed.js`).

## v1.0.64 - 2026-12-28

- `/send` fell back to the browser's clock in three places when the contract clock could not be
  read: the reclaim window, the line that says an earlier request is still open, and the request
  ticker. It reads the escrow's clock twice and, if both reads fail, says so and offers neither a
  reclaim nor an "open" request instead of deciding on a guess (`staging/send.js`).
- The sign button on `/receive` said "Sign this lock" while the page had just failed to read the
  clock that decides whether signing is worth anything; the label says why it is not offered
  (`staging/receive.js`).
- The floor refusal ended without a full stop, so the sentence a caller puts after it ran on from the
  closing bracket. The wording ends its sentence now, in both copies (`staging/pf-errors.js`,
  `staging/payoutfirst-embed.js`).
- The answer card's "signed by" row did not say what that address had signed; it says the address
  signs the lock and the fee terms above, which is what the page verifies (`staging/send.html`).
- A send the ledger answered with FAILED kept the Lock button saying "A lock of yours has no answer
  yet". A landed attempt the ledger says failed releases the flag; one it says succeeded still holds
  it (`staging/pf-attempts.js`).
- The Lock button is labelled for its situation: a payment this browser already locked is not
  offered again, and with no request in this browser the label says there is nothing here to compare
  the answer against (`staging/send.js`).
- A payment written by another tab was not read by this one, so the card could show a payment that
  was already on the chain; the storage listener refreshes it (`staging/send.js`).
- Clearing the wallet asked nothing and left the attempt records behind, which kept the next round's
  Lock button off. It asks first and clears the records with the wallet, the request and the payment
  (`staging/send.js`).
- `scripts/lock_race.mjs` defaulted to the staging host and a fixed `/tmp` checkout path; it points
  at the production host and reads the staging files from its own checkout (`scripts/lock_race.mjs`).
- `receipt_checks`, `attempt_checks` and `samples_checks` passed offline but never ran in CI; they
  run there now (`.github/workflows/ci.yml`).
- `scripts/error_checks.mjs` and `scripts/attempt_checks.mjs` hold the new rules: the floor
  sentence's full stop in both copies, the two-try clock on `/send`, the sign label, the
  already-locked guard, the confirm-and-clear, and the landed-failed branch of the flag.

## v1.0.63 - 2026-12-28

- `/track` decided whether to read the contract again when the deadline passes by comparing the
  deadline with the browser's clock. It reads the escrow's own `now` now, and sets no timer if that
  read fails rather than keeping a page open on a window it could not measure (`staging/track.js`).
- The countdowns on `/receive` and `/send` counted down to the escrow's deadline on the browser's
  clock, so the text disagreed with the decision beside it; both add the skew the page already
  measured against the contract (`staging/receive.js`, `staging/send.js`).
- `/receive` replaced a failed clock read with the browser's clock and carried on as if that were the
  answer. It reads the escrow's clock twice now, and if both fail it says so: the request is neither
  signed nor called expired on a guess, the claim button stays off, and the line beside the request
  says the read failed and a reload will try again. The three claim-flow comparisons and the request
  gate use that one read (`staging/receive.js`).
- The README says the instance bump is maintenance rather than a one-off: run it before a demo and
  again every three weeks while anyone may open the build, running it more often is harmless because
  the contract answers "no changes detected", and no action in this repository commits or writes on a
  timer (`README.md`, `scripts/bump_instance_ttl.sh`).
- `scripts/error_checks.mjs` holds the three clock changes: both countdowns, the retry, the unknown
  state gating the signing button, and the track page's own clock read.

## v1.0.62 - 2026-12-28

- `/pilot` cut the last column off its tables on a 390px screen. The rule under 720px gave the table
  `display: block; overflow-x: auto`, which drops the table layout and lets the rows overflow a box
  that is already as wide as the page, while the page's own overflow is hidden: the column was not
  behind a scroll, it was gone. Each table now sits in a `.tablewrap` that scrolls, the table keeps
  its layout inside it at a 560px minimum, and one line above the first table says a narrow screen
  scrolls sideways inside the box (`staging/pilot.html`). The pages that already wrap their tables
  (`staging/reconcile.html`, `staging/pilot/differentiation.html`) and the one whose tables fit at
  390px (`staging/policy.html`, 302px) are unchanged.
- `/receive` decided whether it could offer a claim by comparing the payment's expiry with the
  browser's clock. The window belongs to the escrow, and `/send` already reads the contract's clock
  for the same reason: a browser a minute fast refused a claim the contract would still take, and one
  a minute slow offered a button the contract refuses. It reads `PF.contractNow()` now and falls back
  to the browser clock only if that read fails. The two other comparisons in the same claim flow, the
  card's "deadline passed" line and the reading that decides whether a refused claim was late, use
  that same clock, and the sender page checks the answer's deadline against the skew it already
  measured against the contract (`staging/receive.js`, `staging/send.js`).
- The lock path read every simulation refusal through the escrow's map, but `lock` moves the token
  inside that call and the token refuses there when the wallet cannot cover the amount. The
  simulation text is only `HostError: Error(Contract, #10)` with no address in it, so a balance
  failure was reported as "the caller is not the sender recorded at lock time", a check the escrow
  never makes: it authenticates the sender with `require_auth` and raises neither 9 nor 10 anywhere
  in `contracts/escrow/src/lib.rs`. The lock path chooses the map by the number now, in both the peer
  pages and the drop-in embed, and `scripts/error_checks.mjs` holds that wiring
  (`staging/pf-peer.js`, `staging/payoutfirst-embed.js`, `staging/pf-errors.js`,
  `scripts/error_checks.mjs`).
- The escrow keeps its counters in instance storage, and no lock, claim or reclaim extends that
  storage's time to live: only an `ExtendFootprintTTLOp` does. `scripts/bump_instance_ttl.sh` reads
  the ceiling from the network's own `state_archival.max_entry_ttl`, extends the instance to just
  under it, and prints the ledger it now lives until. The README says when to run it
  (`scripts/bump_instance_ttl.sh`, `README.md`).

## v1.0.61 - 2026-12-28

- The front page's proof block carried the same comment twice, one copy directly above the other. It
  carries it once (`staging/index.html`).
- The v1.0.60 entry below said this block's comment had been doubled and fixed. What that release
  removed was a different comment, the one that only repeated what the block is for. The entry says
  what it removed, and this one records where the duplicate went (`CHANGELOG.md`).
- `PAGE-ONE.md` said this build's page is served at the staging host. It names
  https://payoutfirst.pages.dev (`PAGE-ONE.md`).

## v1.0.60 - 2026-12-28

- `/receive` kept the receipt link when the card moved to another payment. A payment the escrow still
  held could therefore sit under "The receipt for this payment" while the link opened a different,
  already settled payment's receipt, which read CHAIN-VERIFIED: a reader could only conclude the
  payment in front of them had settled. Whether a receipt may be offered is one rule now, in
  `staging/pf-view.js`: this payment settled, and the receipt was built for this payment's own id.
  Anything else hides the link instead of relabelling it, and a receipt built for another payment is
  dropped the moment the card moves to a new id (`staging/receive.js`).
- The floor's refusal names itself, "with BelowFloor" and "with LegBelowFloor", which is the name the
  judge page promises a reader will see in the message (`staging/pf-errors.js`,
  `staging/payoutfirst-embed.js`).
- The README sent a judge to the staging host for the judge path, the floor section, the receipt, the
  pilot and the policy pages, and called that host the canonical URL. All of them, and the canonical
  URL itself, point at https://payoutfirst.pages.dev (`README.md`).
- The judge page's track example named payment 1 while every other example on the page is payment 9
  (`staging/judge.html`), and the front page's proof block dropped a comment that only repeated what
  the block is for (`staging/index.html`). That block still carried its underline comment twice; the
  duplicate is removed in v1.0.61.
- `scripts/receipt_checks.mjs` drives the new rule over every state and checks that the page drops a
  receipt built for another payment; `scripts/error_checks.mjs` checks both floor names.

## v1.0.59 - 2026-12-27

- A lock refused by the floor said nothing about the floor: the number came back from a simulation
  whose text did not name the contract, so it was read as an unknown origin and the page sent the
  reader to check a balance that was fine. The lock's own refusals now carry the escrow as their
  origin, on both the page and the drop-in (`staging/pf-peer.js`, `staging/payoutfirst-embed.js`).
- The judge page's receipt link pointed at one host by name, so the evidence opened somewhere other
  than the host being read. It is relative now, and opens the receipt on whichever host served the
  page (`staging/judge.html`).
- `/reconcile` offered a way back to "staging" on the production host; it says production
  (`staging/reconcile.html`).
- The wallet's "ready: N PFT to lock with" line was written once, when the wallet was funded, and
  kept offering that number after a lock had spent part of it. It is rewritten with the balance the
  page reads, and says there is nothing left to lock with when the wallet is empty (`staging/send.js`).
- `/send` printed the claim link for every payment, including one already claimed or reclaimed,
  where a claim link can only be refused. The row is the link while there is something to claim and
  a sentence about the payment's state once there is not (`staging/send.js`).
- The receipt's numbers carried no units: net and fee are stroops and each leg is basis points, and
  a bare 10000 next to a bare 50000 invites a misreading. Each row prints its unit
  (`staging/receipt.js`).
- `/receive` promised "The receipt for this payment" before there was a settlement to receipt. The
  link and its words are now set together per state, so a receipt is offered only once one exists
  (`staging/receive.js`).
- The control that clears this browser is labelled with what it clears, and says that a transaction
  the page is still unsure about stays written down on purpose so it can be read back
  (`staging/send.html`).
- The three proof links on the front page wrapped one link onto a line of its own; they sit on one
  row of three, and stack one per line when there is no room (`staging/index.html`).
- The walkthrough named a fixed PFT balance as something a reader should expect; the figure depends
  on the wallet, so it no longer states one (`staging/judge.html`). A stray full stop in the middle
  of a sentence on the policy page is a comma (`staging/policy.html`).
- The faucet checks signed with a key that was committed to the repository; they make one per run
  (`scripts/faucet_checks.mjs`).

## v1.0.58 - 2026-12-27

- `/receipt`'s verdict said the escrow "paid X to <payout address>" for every settlement, and it still
  told the reader a payment could be claimed after the check. For a reclaim both are wrong: the net
  and the fee go back to the sender, and nothing is left to claim. The sentence is built in one place
  now and says where the money actually went, names the sender for a reclaim, and says a settled
  payment has nothing left to claim or reclaim (`staging/receipt.js`).
- `scripts/receipt_checks.mjs` drives that sentence with a claim and a reclaim, and fails if a reclaim
  is ever described as paying the recipient.

## v1.0.56 - 2026-12-27

- On `/send`, a send whose answer never came raised a flag that held the lock button, and nothing
  ever released it: when that same attempt was later proved not to have landed, the sentence said so
  while the button stayed off. The flag now names the attempt it was raised for, and only that
  attempt's verdict can clear it: "did not land" releases it, while unknown, a verdict about another
  attempt, or a landed attempt keeps it holding (`staging/send.js`, `staging/pf-attempts.js`).

## v1.0.55 - 2026-12-27

- The watch on an unanswered attempt started only on a load that already found one, so a send that
  went unanswered later in the same session had nothing reading it back until the reader reloaded.
  Every page that can send starts that watch when the attempt appears (`staging/send.js`,
  `staging/receive.js`, `staging/payoutfirst-embed.js`).
- The sentence for an attempt whose transaction carries no readable time limit offered a control this
  page does not have. It now names only what exists: the read-only track page, and a fresh wallet if
  the reader needs to send again. An attempt that is still open is never trimmed out of storage
  (`staging/pf-attempts.js`).
- The two unknown-send sentences no longer end with the network's own error text, which says nothing
  a reader can act on; they say that nothing here can tell whether it left the browser
  (`staging/send.js`).
- `check_deployment.py` returns a failing exit code for a header mismatch and for a function route
  that did not answer, instead of printing the failure and reporting success.
- `scripts/error_checks.mjs` checks the watch, the untrimmed record and both fail-closed returns.

## v1.0.54 - 2026-12-27

- The rule that decides "it did not land" could reach that conclusion without proof of coverage: a
  history that did not say how far back it reaches skipped the coverage test, and skipping every test
  ended in "absent". Coverage is now something the answer has to state, not something the code
  assumes: the newest ledger's closing time, the time the attempt was written down, the oldest ledger
  the history holds and that ledger's own closing time must all be present and readable, and the
  history must reach back past the attempt. Anything missing is unknown, which keeps the control off
  (`staging/pf-attempts.js`).
- `scripts/attempt_checks.mjs` drives each of those missing-field cases and requires unknown from
  every one of them.

## v1.0.53 - 2026-12-27

- The embed's claim and reclaim gates were pasted on the wrong buttons: an unanswered claim or
  reclaim blocked the lock button, while the claim button and the reclaim button stayed pressable
  with a sentence that said otherwise. The lock is held off by an unanswered lock alone; the claim
  button by an unanswered claim; and the reclaim button, through the view state, by an unanswered
  reclaim (`staging/payoutfirst-embed.js`, `staging/pf-view.js`).
- `scripts/attempt_checks.mjs` reads those three expressions and the view state that carries them, so
  a gate that is pasted onto the wrong control fails a check instead of passing a grep.

## v1.0.52 - 2026-12-27

- The attempt written down before a signature stored its hash as "32,84,116,...": the SDK answers
  tx.hash() with a Uint8Array, whose toString ignores the argument it is given. Horizon answers a
  request for that string with 400, which this module read as "not answered yet", so every send whose
  answer never came would have held its button off for ever, with a sentence promising the ledger
  would answer. The hash is now built byte by byte and refused unless it is 64 hex characters
  (`staging/pf-attempts.js`).
- The embed still carried its own submit() for its claim and reclaim: it wrote no attempt down, it
  had no unknown state for a send whose answer never came, and forty seconds of NOT_FOUND was
  reported as "landed and failed". Both go through the module that owns that rule now, and the
  embed's claim and reclaim buttons are held off by an unanswered attempt like every other surface
  (`staging/payoutfirst-embed.js`).
- `/reconcile` says so when the newest ledger's closing time could not be read, instead of quietly
  calling every payment LOCKED again (`staging/reconcile.js`). The receive page's claim sentences use
  the status label instead of the raw enum (`staging/receive.js`).
- `scripts/attempt_checks.mjs` builds the fake transaction hash the way the SDK really returns it, and
  drives resolveAttempts against a fake Horizon to check the URL carries 64 hex.

## v1.0.51 - 2026-12-27

- A lock, claim or reclaim whose send never answered was held off by a flag in memory, and any
  successful read of something else cleared it. A successful read of the payment does not prove the
  send did not land, and a reload forgot the press entirely. Every send now writes the attempt down
  before the signature: the transaction's own hash, the network and contract, the payment or quote it
  was for, and the transaction's own maxTime from its timebounds. The controls stay off while that
  record is unanswered, across reloads, and only the ledger settles it: a hash found in the history
  means it landed (a failed transaction landed and failed, which is not the same as not landing), and
  "it did not land" needs both a confirmed ledger closed after that maxTime and a history that reaches
  back past the attempt. Anything else stays unknown, including a transaction with no readable time
  limit, and the page says so instead of guessing (`staging/pf-attempts.js`, `staging/pf-peer.js`,
  `staging/send.js`, `staging/receive.js`, `staging/payoutfirst-embed.js`).
- `/reconcile` read only the lock and claim events, so every payment past its deadline and not yet
  reclaimed was called LOCKED and counted under "still locked, not due yet": on the page a juror opens
  to check correctness, seven payments the contract answers EXPIRED were reported as not due. The page
  now reads the closing time of the newest ledger and separates EXPIRED from LOCKED, with its own
  total line (`staging/reconcile.js`).
- The reclaim button stayed on screen, greyed, after a payment had been reclaimed: it was hidden on
  ownership alone. It is hidden unless the money is still held (`staging/send.js`).
- `scripts/attempt_checks.mjs` drives the rule branch by branch without a network, and
  `scripts/error_checks.mjs` checks the controls each surface leaves off, not only the sentences.

## v1.0.50 - 2026-12-27

- A lock whose send never answered said the status was unknown and then left the lock button lit. The
  sentence told the reader to read the payment's status before pressing anything, and the button beside
  it invited exactly the press that could make a second payment. Both pages now carry the flag through
  to the controls: on `/send` the lock and the retry are both disabled and the label reads "Waiting for
  the payment's status", and in the embed the lock button is off and says the same. The read that
  answers the question is what reopens them; a read that fails leaves them off and the page's own poll
  tries again (`staging/send.js`, `staging/payoutfirst-embed.js`, `staging/pf-view.js`).
- The judge walkthrough told a juror to look for "status LOCKED" and "status CLAIMED", which the pages
  stopped printing when the statuses became sentences. Steps 5 and 6 now say "held by the escrow" and
  "paid to the recipient", which is what is on the screen (`staging/judge.html`).
- Three raw statuses were left: the embed's claim line, the receive page's status cell and the
  "CLAIMED (this click)" it paints the moment a claim is sent. All three go through the same two
  exported sentences (`staging/payoutfirst-embed.js`, `staging/receive.js`).
- `scripts/error_checks.mjs` checks the controls, not only the words: the unknown branch sets the flag
  before it repaints, both lock controls are disabled while it is set, the label says what it waits for,
  and the status read is what clears it, on both pages. A sentence that forbids a press beside a lit
  button is the defect this round is about, and a check that only matched sentences could not see it.

## v1.0.49 - 2026-12-27

- A send whose answer never came was marked as unknown and nothing read the mark, so three places went
  on to say "nothing was sent" about a send that may already have been on its way. The lock failure,
  the reclaim failure and the embed's lock now each have that case of their own: the status is unknown,
  the payment's status is read before anything else, and a second press waits for it. For a reclaim the
  sentence says what a landed one would mean, and both buttons are left off until the read answers
  (`staging/send.js`, `staging/payoutfirst-embed.js`, `staging/receive.js`).
- The embed built its own copy of the recipient's authorization entry. It now asks the module that owns
  it, `PF.signLockEntry`, which is the entry the receive page hands the sender; one lock in the embed is
  two simulations instead of three, and there is one place to keep right
  (`staging/payoutfirst-embed.js`).
- The payment status reached the reader as an enum on `/send` ("LOCKED"). The status sentences moved to
  module scope in `staging/pf-view.js` and are exported, the two pages paint them, and they cover the
  payment's own states as well as the ledger's: a cell says "held by the escrow" and the line says
  "payment #80 is held by the escrow, waiting for the recipient" (`staging/pf-view.js`,
  `staging/send.js`). The embed's race sentence now names the button that is on the screen, and the
  sentence for a payment line no longer glues "is" onto a label ("payment #80 is failed on the ledger"
  is gone).
- One reader decides what a decimal separator is: `normalizeDecimal` in `staging/pf-units.js`, used by
  every parse, so "0,1" is one tenth on both pages and "1.234,5" is refused rather than guessed at.
  `staging/send.js` carried its own rewrite of the comma, and `stroopsFromDecimal` refused it while
  `stroopsFromAmount` accepted it (`staging/pf-units.js`, `staging/send.js`).
- `scripts/check_deployment.py` compares the tree with the site, which a tree that has not been deployed
  yet cannot pass. `--pre-deploy` skips exactly those comparisons, prints them as not checked with the
  reason, and keeps the exit code honest for everything else; a run of the whole check without the flag
  still fails on a tree the site is not serving. The script also flushes each line as it is written, so
  a run waiting on a dead network reports progress instead of printing nothing for a hundred seconds
  (`scripts/check_deployment.py`, `README.md`).
- `README.md` says which checks need secrets: `scripts/refusals.mjs` needs two funded testnet keys and
  rewrites `evidence/refusals.json`, so it is not part of the clean-clone verification. Everything else
  in that section runs from a clean clone with no keys.
- `scripts/error_checks.mjs` holds the unknown-send sentences to their readers: the marker has a reader
  on every surface that can receive it, each branch says the status is unknown and points at the payment,
  the lock branch comes before the sentence that claims nothing was sent, and the buttons are left off.

## v1.0.48 - 2026-12-27

- The embed page had its own lock path, so every fix the sender page gained stopped at its door. It
  now calls the same two entry points (`PF.submitLock` and `PF.signLockAgain`), and a lost race there
  behaves like the sender page: one control, hidden while the race is pending, labelled "Simulate and
  sign again" when the next press is a second attempt, and a sentence that says another payment landed
  first and that this page sent nothing twice (`staging/payoutfirst-embed.js`, `staging/pf-view.js`).
- The embed's amount gate is the shared one: `makeRequest` parses the amount with `stroopsFromAmount`
  and carries its own reason for a refusal, instead of the float multiply and the generic sentence it
  had (`staging/payoutfirst-embed.js`, `staging/send.js`).
- A claim whose send never answered used to show the network's own words - "Request failed with status
  code 503" - which tells a reader nothing they can act on. It now says the claim may or may not have
  been sent, that the page is reading the payment again before they decide anything, and that they
  should not press Claim again until that read answers. The raw transport text is not printed for this
  case, and if the read fails too the page says so and points at the track page rather than at a second
  press (`staging/receive.js`).
- A host failure is classified from the diagnostic's structure, not from its text: a race only when the
  error is SCE_STORAGE and the key is this escrow's own payment key, and any other refused storage write
  is reported as a write the page will not explain rather than guessed at (`staging/pf-peer.js`).
- Horizon errors, the trustline submit, and the hash a link is built from are each handled on their own:
  a submit that throws no longer leaves the page claiming a state it never saw, a hash is checked before
  any explorer link is written, and the faucet is not called when the trustline's state is unknown
  (`staging/pf-peer.js`).
- A status read now reaches the reader as a sentence in all three places it is painted: "not seen on the
  ledger yet", "on the ledger", "failed on the ledger". The payment line had been appending "on the
  ledger" to a label that already carried it, which a render of the three states caught
  (`staging/pf-view.js`).
- `scripts/check_deployment.py` exits non-zero when anything could not be checked, and its final line
  names how many checks were not run. A deployment that verified 19 of 39 files used to print a green
  verdict and exit 0 (`scripts/check_deployment.py`).
- `scripts/lock_race.mjs` no longer depends on an account file outside the repository: it makes and
  funds its own wallets and copies the modules it imports into a temporary directory
  (`scripts/lock_race.mjs`). `scripts/amount_checks.mjs` and `scripts/guard_checks.mjs` assert the
  embed's single lock path, the shared amount parser, and that the destination guard runs before the
  lock is submitted.

## v1.0.47 - 2026-12-27

- v1.0.46 answered a lost lock race by simulating again and sending a second transaction on its own.
  That second transaction is a signature and a send nobody pressed: v1.0.47 removes it. A lock that
  loses the race now stops there, says that another payment landed first and moved the escrow's
  payment number, shows the transaction that failed, and offers a "Simulate and sign again" button;
  nothing is simulated, signed or sent again until the reader presses it, and then it runs once
  (`staging/pf-peer.js`, `staging/send.js`, `staging/send.html`).
- `scripts/lock_race.mjs` proves it: two locks prepared together and sent in order leave the second
  one stopped with that sentence and no second transaction, and it lands only after the button is
  pressed.

## v1.0.46 - 2026-12-27

- A lock could lose a race it could not see, and the page reported it as a plain failure. The escrow
  numbers a payment from a counter in its own instance storage, so `lock` writes `Escrow(counter + 1)`
  as the counter stands when the transaction executes; the footprint was built from a simulation taken
  earlier, and when another lock landed in between, the host refused the write ("trying to access
  contract data key outside of the footprint", escalated to a trap). The footprint now comes from a
  simulation of the envelope that will be signed, run after the auth entries are placed and immediately
  before the signature, and a lock that still lost the race was simulated again once, automatically,
  and told to the reader. Nothing pads the footprint with payment keys it hopes to write
  (`staging/pf-peer.js`, `staging/send.js`, `scripts/lock_race.mjs`).
- The request button offered a request while the payment it was carrying was still being read from the
  chain. It now has three states - not known yet, allowed, not allowed - and starts off until the
  status is in, with a sentence that says which of the three it is (`staging/send.js`).
- A failure on the payment card said "failed" for three different things. The card now separates a
  transaction that landed and failed (with its hash and the safe next step), a status this page could
  not read (with a link to read it directly), and no payment at all (`staging/send.js`).
- `scripts/check_deployment.py` stopped at the first fetch that failed and reported it as a tree
  mismatch. Every fetch retries, a fetch that still fails is reported as NOT CHECKED with the URL, and
  the other checks carry on; a short read is never reported as a page that differs.
- The ledger a page prints beside a transaction was only checked on the judge page, and the pattern
  used there could not match where the hash and the number sit in different elements. Every page is
  checked now, the attribution is per hash, and a sentence that names several ledgers at once is left
  alone rather than guessed at.
- The transaction scanner read only `.html` and `.js`. It reads `.json` too, including `policy.json`,
  and follows the receipt file a staging file names, comparing `settlement_ledger` and `lock_ledger`
  against the transactions they belong to.
- The policy section of the front page said the account was "proven with payment 9"; the settlement
  the policy authorised is payment 12's, `8fde7c3a…` in ledger 6464971, which is what the page now says
  and links (`staging/index.html`).
- `state.amountProblem` was written and never read, and the request card's sentence was not refreshed
  when the wallet arrived, so it said "waiting for a wallet" after the wallet was there. The unused
  field is gone and the sentence is written when the wallet lands (`staging/payoutfirst-embed.js`,
  `staging/send.js`).

## v1.0.45 - 2026-12-27

- The front page's proof cards were the earlier deployment's transactions: "Payment 196", whose lock and
  claim invoked the earlier escrow in ledgers 6455590 and 6455594, and the policy-claim card, which
  pointed at `4e3d8b59…` in ledger 6431727, the broken payment-8 fixture, before this escrow existed.
  The two-party card is payment 1 on this escrow now (lock `2062f294…` in 6464488, claim `c5c7d9ea…` in
  6464489), and both policy-claim links point at payment 12's settlement `8fde7c3a…` in ledger 6464971,
  which is the receipt `policy.json` records (`staging/index.html`).
- `scripts/check_deployment.py` checked transaction links on the judge page only, which is how three
  stale ones survived on the front page. It now reads every transaction link in `staging/` back from the
  transaction's own operation and fails when one invoked any contract but this build's escrow, and it
  still checks the ledger the judge page prints beside a hash (`scripts/check_deployment.py`).
- The comment at the top of `staging/receipt.js` said the judge page walks payment 8; it walks 9.

## v1.0.44 - 2026-12-27

- The one-browser demo rounded an amount it could not hold. A number was read at seven decimals with
  `toFixed(7)`, so typing `0.00000035` signed `0.0000003` while the string path refused eight decimals.
  A number is now accepted only when it already sits on seven decimals, and the demo signs the text
  that was typed rather than a number built from it; anything finer says so instead of being rounded
  (`staging/pf-units.js`, `staging/payoutfirst-embed.js`). `scripts/amount_checks.mjs` covers
  `0.00000035`, `3.5e-7`, `0.10000005` and `1.23456789` as refusals.
- `/policy` showed payment 8 and `receipt-8-v2.json` as "the settlement this account authorised", while
  `policy.json` records payment 12 and that receipt is the broken fixture whose settlement is in ledger
  6431727, before this escrow existed. The block now shows payment 12, its settlement `8fde7c3a…` in
  ledger 6464971, its quote hash, and `receipt-12-v2.json` (`staging/policy.html`).
- The judge page's hostile-input summary counted five items and then described the other four as being
  about "the payment and the receipt", which left the page-only one unaccounted for. It now says what
  the four are: two about a receipt, one about the payment, one about this site's own pages
  (`staging/judge.html`).
- The list of things a judge can try still said every one of them is proven with transactions, while
  the floor item has no transaction and cannot have one. The sentence now says which four are proven
  with transactions and which one with the contract's own answer (`staging/judge.html`).
- The payment card on `/send` had a branch for a settled payment in the function that clears the round,
  where the payment has already been set to null: it could never run. Removed, and the sentence that
  matters, the one beside the request button, is set where the status actually arrives
  (`staging/send.js`).
- The request button on `/send` was still live on a payment that had already settled. The gate was set
  at paint time, and the payment's status arrives from the chain after that paint, so nothing ran again
  when the read landed: the card said "start a new round" while the button still worked. The gate and
  its sentence are one function now, called again the moment the status arrives (`staging/send.js`).
- The comment in `staging/pf-units.js` gave `0.0000003` as the amount a float multiply loses, and that
  one does not reproduce: `0.0000003 * 1e7` is exactly 3. The real case is `0.0000021`, which gives
  20.999999999999996 and signs 20. The comment, the header of `scripts/amount_checks.mjs`, and the
  v1.0.43 entries now carry the value that actually happens (`staging/pf-units.js`,
  `scripts/amount_checks.mjs`, this file).

## v1.0.43 - 2026-12-27

- The one-browser demo on `/` had the same float multiply the floor field did, in the two places it turns the typed amount into stroops. It reads the amount through `staging/pf-units.js` now, so a lock signs the amount the field shows; `scripts/amount_checks.mjs` covers the number form too, including `3e-7`, which is how JavaScript writes `0.0000003` (`staging/payoutfirst-embed.js`).
- The first refusal bullet on the judge page said its transaction was "linked in this line" and carried no link: the hash was in the hostile-input list further down. The bullet now links `9da22a38…`, FAILED in ledger 6465446, itself (`staging/judge.html`).
- `/send` let a finished payment make a new request, which was then refused when the answer came back. The request button stays off once the payment is CLAIMED or RECLAIMED, the card says to press Start a new round, and the action refuses too so a stale click cannot get past it (`staging/send.js`).
- The judge page's opening paragraph could still read as if everything on the path were a transaction. It now says which parts are: the payment and the five refusals are, the floor refusal is a call that is never submitted, and the receipt verdicts are this site's arithmetic over transactions a reader can open (`staging/judge.html`).
- The third kind of evidence was labelled "This page only" while it covers the receipt verdicts on `/receipt`. It is "This site only", and it names that page (`staging/judge.html`).
- The amount field on `/send` was read with a float multiply, the same way the floor field was, so an amount like 0.0000021 could sign a stroop less than it showed. `PF.stroops` now reads the digits through `staging/pf-units.js`, still answers NaN for junk so the existing checks behave, and `scripts/amount_checks.mjs` covers the round trip for the amounts a payment uses (`staging/pf-peer.js`).
- `.5` is an amount. The parser accepted `0.5` and refused `.5`, which was a rule this page made up: both now read as 5000000 stroops, and a bare `.` is still refused (`staging/pf-units.js`).

## v1.0.42 - 2026-12-27

- The judge page opened with a paragraph a reader could take to mean that everything on it has a transaction behind it. It now names the three kinds of evidence it uses and keeps them apart: on chain (payment 9's lock and claim, and the five refusal cases), simulation (the floor refusal, which has no hash), and this page only (the receipt verdicts and the page's own refusals). Each step already said which it was; the opening now says the distinction exists (`staging/judge.html`).
- The floor field was read with `Number()` and multiplied by 1e7, so "0.0000021" became 20.999999999999996 and rounded down to twenty stroops: the page showed one amount and the signature covered another. Amounts are now read from their digits, in a module with no dependencies, and eight decimals are refused rather than rounded (`staging/pf-units.js`, `staging/receive.js`). `scripts/amount_checks.mjs` checks the conversion and the round trip back to what the page prints for seven-decimal amounts, and CI runs it.
- Step 8 said the note "below" explained the simulation and referred to "the refusal list above" for a transaction linked in its own line. The note is now an anchor the sentence links to, and the bullet says the link is in that line (`staging/judge.html`).
- `check_repository_links` printed the number of distinct refs while calling them links: two links to the same wrong ref were counted once. It now counts links and says so, and still prints one line per file and ref (`scripts/check_deployment.py`).

## v1.0.41 - 2026-12-27

- The five refusal links on the judge page were the earlier deployment's transactions: every one of them invoked the earlier escrow, and the page printed their ledgers as if they were this build's. They are now this escrow's five cases from `evidence/refusals.json`, each with the ledger it actually landed in: `9da22a38…` FAILED in 6465446, `3de2d69a…` SUCCESS in 6465447, `0dd55406…` FAILED in 6465448, `4910d29c…` SUCCESS in 6465459, `d48a146e…` FAILED in 6465460. The two links in the hostile-input list were the same stale pair and moved with them (`staging/judge.html`).
- `scripts/check_deployment.py` now reads every transaction the judge page links back from the transaction's own operation and fails when one of them invoked any contract other than this build's escrow, and when the ledger the page prints beside a hash is not the ledger that transaction landed in. The five stale links would have failed it.
- Two evidence links on the judge page pointed at `blob/main`, which is not the branch these pages ship from and does not carry this build's evidence files, so a judge who followed one got a 404. Both now name the tag the page is served from, and `scripts/check_deployment.py` fails a release whose repository links name any other ref, so the next one cannot ship a dead link (`staging/judge.html`, `scripts/check_deployment.py`).
- The floor section described its refusal as if it were one of the ledger transactions. It is not: the page simulates the call before it submits anything, a failed simulation is never submitted, and this refusal has no transaction hash. The page now says that, and says which refusals do have transactions (`staging/judge.html`).
- The floor section quoted the recorded refusal as 0.1 against 0.15 PFT while `evidence/b-net-floor.json` stores 100000000 and 150000000, which are 10 and 15 PFT. The section now gives the evidence's own numbers with the conversion shown once, and keeps the demo's 0.1 PFT example labelled as the demo's own amount (`staging/judge.html`).
- The floor helper multiplied a decimal amount by 1.5 and rounded up, so "half again" was only true for amounts whose half lands on a stroop. It now adds half of the stroop count, rounded up, to the stroop count (`staging/receive.js`).
- `/reconcile` worked out its start ledger from the window input filled at load, so a chain that advanced before the click made the printed start name a range the scan had not used. The default range is now computed from the latest ledger at the moment of the click, and a window the reader has edited is kept exactly as typed (`staging/reconcile.js`).

## v1.0.40 - 2026-12-27

- The faucet paid 0.15 PFT once per address, which is one 0.1 PFT payment and 0.04875 left over: a second run of the demo needed a new address, and a jury session of three rounds spent six requests against a limit of five per IP per hour. The drip is now 0.5 PFT and the IP limit 20, and a refusal says when that IP's hour window resets (`functions/api/faucet.js`). A wallet whose drip is spent is told to start a new round, because a second ask on the same address cannot succeed (`staging/payoutfirst-embed.js`).
- The floor, which is the one thing this build adds, was reachable only by typing a floor above the amount and then finding a hidden button. `/receive` now names the floor as the contract's own rule in the field's own sentence and offers one press that sets it above the amount, and the judge path has a floor section with the three presses that make the escrow answer `Error(Contract, #18) BelowFloor` (`staging/receive.html`, `staging/receive.js`, `staging/judge.html`). The section says why the refusal cannot be a read-only check: `lock` authorises both parties before it compares the net with the floor.
- The README opens with the three links a judge needs, in the order to walk them.
- The README said the judge page walks payment 8 and gave payment 9's two hashes against payment 8's ledgers. It now names payment 9 with its own ledgers, and payment 8 with its own, which is what `evidence/testnet-state-manifest.json` and the judge page both say.
- `/reconcile` reported zero payouts on the deployed build. Its default window starts tens of thousands of ledgers back, and this RPC answers an empty page for a window that begins before its own search range, with no cursor to carry on from, so the scan stopped on the first empty answer and printed `0 payout(s)` for an escrow that has 31 payments on it. The scan now steps forward over an empty window until it reaches the latest ledger, and the round cap is 200 so a default window that grows with the chain still finishes. Measured against testnet with the fix: 204 events in 16 rounds, payouts 1 to 31, from ledger 6462775 to the latest ledger, including payment 27, which locked in ledger 6466406 and was claimed in 6466416 (`staging/reconcile.js`).
- `/reconcile` said its default window covers the whole life of the contract while coverage was decided by a fixed ledger. The sentence now names the ledger the default starts at, the totals name the ledger they actually started at, and the constant says why it is a fixed number: the contract's creation ledger cannot be read from RPC (`staging/reconcile.html`, `staging/reconcile.js`).
- `scripts/samples_checks.mjs` took its "older than this escrow" cutoff from a typed constant. It now reads the earliest ledger this build's evidence names, from `evidence/testnet-state-manifest.json`.
- `evidence/manifest.json` lists every file in `evidence/` with its sha256 and whether it is canonical for this build or the record of an earlier deployment, and `evidence/README.md` describes the two files it had left undescribed. Nothing was deleted.
- `docs/contract-provenance.md` records what the deployed artifact says about itself, the one spec sentence that disagrees with this source, and the rebuild plan that would close the gap; `scripts/wasm_provenance.py` measures that disagreement instead of describing it.

## v1.0.39 - 2026-12-27

- The pilot page widened past the phone it was read on: the escrow id in section 4 is one 56-character token, and with the page's default wrapping it could not break, so at 390px the document laid out at 506px and the browser scaled the whole page down. Long tokens now break inside their column, so the page stays at the width it is given (`staging/pilot.html`).
- The receipt page's sentence about its own buttons named the wrong order: it said the third button loads a v1 receipt while the v1 button is the second. The words now follow the buttons, and the buttons are unchanged (`staging/receipt.html`).

## v1.0.38 - 2026-12-27

- With the payout id read from the right field, the chain receipt on this page had one line left to fix: it carries no payout id, while the contract records one, so comparing the two failed a receipt that claims nothing. A chain receipt is built from the contract and carries only the fields it shows, so one that names no payout id now says what the contract records instead of failing; a signed receipt still has to carry it, because there it is part of what was signed (`staging/receipt.js`).
- `scripts/samples_checks.mjs` asserts the signed sample carries the payout id it was signed over.

## v1.0.37 - 2026-12-27

- The "Try a real chain receipt" button could not finish either, for the same reason as the v2 one: its sample was payment 94 with a settlement in ledger 6438764, both from the earlier deployment, under this escrow's id. The contract has no such payment, so the read failed. The button now loads payment 9, the receipt on this escrow that the judge page walks and that this page can actually prove (`staging/receipt.js`).
- `scripts/samples_checks.mjs` now also fails a sample whose settlement ledger is older than this escrow, which is the half of the rewrite that a signature check alone does not catch.

## v1.0.36 - 2026-12-27

- The receipt page compared the receipt's payout id with the destination's muxed id only. This escrow records the payout id as its own field, so payment 12's receipt was failed on that one line while every other value agreed: the "valid v2 receipt" button showed INVALID for a receipt the verifier reads as VALID. The page now reads the field the contract answers and treats zero or absent as "no payout id", so a receipt that names none is not failed by a 0 either (`staging/receipt.js`).

## v1.0.35 - 2026-12-27

- The receipt page's "valid v2 receipt" button showed INVALID, and had since it was written: its sample was a copy of `evidence/receipt-8-v2.json`, whose escrow field had been rewritten to this build's escrow without re-signing, so the signature covered neither the payload in the file nor the v1 one. The button now loads payment 12's signed receipt, the one the verifier reads as VALID, and its comment says so (`staging/receipt.js`).
- The "tampered" sample is now the same payment 12 receipt with one value changed and the original signature kept, so the verdict it shows is the edit and not a different key.
- The page refuses a v1 receipt by name, with the sentence the verifier prints, instead of reporting a signature mismatch for a receipt whose real problem is its version; the v1 support that followed from reading v1 as a partial proof is gone with it.
- `scripts/samples_checks.mjs` checks every planted sample offline against what its button promises, so a sample that stops being what it says cannot sit on the page again. It reads the page's own canonicalization and signature check.
- `evidence/README.md` records what `receipt-8-v2.json` actually is: a fixture whose escrow field was rewritten, not evidence about this build.

## v1.0.34 - 2026-12-27

- The receipt page's last read path follows the same rule as the rest of it. When the account contract's signer could not be read, the page said INVALID while every other unreadable source said "COULD NOT FINISH"; the escrow-read branch on a signed receipt had the same split. Both now end with no verdict and keep their wording, so a busy endpoint cannot tell the holder of a valid receipt that their receipt is wrong (`staging/receipt.js`).
- Swept every INVALID verdict in that file: the rest are data or input problems, not read failures - an empty box, unparseable JSON, a missing payload or signature, a v1 receipt, a signature that does not verify, a signer that is not the account's key, a receipt naming another escrow or network, values that disagree with the chain, and a link that carries no receipt. Those stay INVALID on purpose.
- The README and the build stamp move together in this tag, and `check_deployment.py` fails when they do not.

## v1.0.33 - 2026-12-27

- The README names the tag this branch is built on again. It said v1.0.30 while the build stamped v1.0.32, because only `staging/build.json` moved when the tag moved: the file a reader is told to check out is now checked against the stamp, so it cannot fall a release behind in silence (`scripts/check_deployment.py`, `check_build_stamp`).
- Everything else that names a tag or a host was swept: the only files still naming an earlier tag are the changelog entries for those releases, and the only files naming the earlier host are the evidence records that belong to the earlier deployment.

## v1.0.32 - 2026-12-27

- The same rule now holds on every read the verifier makes, not only on the escrow record. The settlement transaction's events, the Horizon transaction read and the token's `name()` read no longer turn a dead endpoint into a problem with the receipt: they retry, and a read that still does not answer ends the run UNRESOLVED instead of INVALID (`scripts/verify_receipt.py`, `legs_problems`, `claim_tx_check`, `_verify_chain`).
- A Horizon read that never answers is no longer reported as "there is no transaction on testnet", which is a claim about the chain the run had not established.
- Two more cases pin it: an overload injected into the settlement-events read, and a Horizon that never answers, must both end in no verdict rather than in INVALID (17 tests).

## v1.0.31 - 2026-12-27

- A verifier read that does not answer is no longer a wrong receipt. `scripts/verify_receipt.py` retries the escrow, account and transaction reads with a short backoff, and the RPC's own overload answer ("preflight queue full; retry later") counts as a busy endpoint rather than a contract saying no. When the retries run out the run ends UNRESOLVED and exits 2, a third outcome beside VALID and INVALID, instead of blaming the receipt for the network.
- `scripts/test_verify_receipt.py` reports that outcome as a temporary skip that names the endpoint, so a busy minute cannot show up as a failed test, and a new case pins it: a simulated overload must end in no verdict, not in INVALID.
- The receipt page retries the same reads before it says it could not finish, and keeps its "COULD NOT FINISH" verdict for the case where they still do not answer (`staging/receipt.js`).

## v1.0.30 - 2026-12-27

- The pilot page's evidence table names this build's own payments: payment 12 claimed with its signed receipt and payment 5 reclaimed after the deadline, both on `CA7HPFOADHANYKL2W5KWGRD57VMRAATDMWA4SNM77UCS6R54ZTUMQWMP`, instead of two payments that settled on the earlier escrow (`staging/pilot.html`).
- `staging/cost-model.json` is regenerated at a ledger after this escrow existed, so its stamp no longer predates the contract it names; `scripts/cost_model.mjs` resolves its import and writes beside itself instead of into a path from another machine.
- `scripts/check_deployment.py` prints the judge payment the page and the manifest name, not a number from an earlier payment.
- The policy snapshot carries the fee of the settlement it records, and the page says "not recorded" instead of NaN when a fee is absent (`staging/policy.json`, `staging/policy.html`).
- The homepage's gap list no longer claims the contract has no floor, which contradicted the FAQ on the same page (`staging/index.html`).
- The README and `PAGE-ONE.md` name the tag and the host this build actually serves.

## jalur B - the net floor in the contract

- The recipient's net floor is state, not a page rule: `lock` writes the floor the recipient set and refuses a payment whose net is below it, and `claim_to` refuses a settlement whose payouts would add up to less than it (`contracts/escrow/src/lib.rs`, `Error::BelowFloor`).
- Every payout leg carries its own floor (`Leg.min_net`), so a split is held to the floor leg by leg as well as in total (`Error::LegBelowFloor`).
- The settlement names the token and the payout id and both have to be the ones locked (`Error::TokenMismatch`, `Error::PayoutIdMismatch`); a payout id can be bound to one payment only (`Error::PayoutIdReused`).
- `/receive` asks the recipient for the least they will accept and signs it with the rest of the quote; `/send` refuses an answer whose floor or payout id does not match the lock it is about (`staging/receive.js`, `staging/pf-peer.js`).
- Tests: 28 in the escrow and 20 in the account, including the floor refusal, the split below its leg floor, a reused payout id and a claim authorised by someone other than the recipient.
- Deployed on testnet as `CA7HPFOADHANYKL2W5KWGRD57VMRAATDMWA4SNM77UCS6R54ZTUMQWMP`; the seven proofs are in `evidence/b-net-floor.json`.

## v1.0.28 — 2026-12-27

- Track says what it is asking from the first moment it opens: "asking the escrow contract for payment #N (payment_view, then read_payment)…", then each step of the event scan, and a step that has been waiting more than two seconds counts its own seconds instead of sitting still. The verdict at the end is unchanged (`staging/track.js`).
- The judge page's build stamp says the same thing the stamp file does: the release page names the commit the tag points at, and the repository's own tests can be run again from that tag, with no claim of a CI run on a tag (`staging/judge.js`).
- The build stamp says what it can stand behind: it names the tag and the commit behind it, and says the repository's own tests are the ones in the tree at that tag and can be run again from it, instead of claiming a CI run on the release page that a tag is not guaranteed to have (`staging/build.json`).
- The front page's hero is tighter vertically and its first paragraph runs the width of its column: the demo's first input is on the first screen at 1440x900 instead of 122px below it, with the same headline, the same type and the same blocks (`staging/app.css`).
- The plain-word controls on the front page reach a 44px target at a phone width, so "Start a new round" is 44px tall instead of 16px, while a desktop keeps the same line of text it always had (`staging/app.css`, `.linkish` at 560px and below).

## v1.0.27 — 2026-12-27

- An address is checked for its shape and for its own checksum before anything is looked up with it, by one function the sender page, the recipient page and the widget all call, so a mistyped character is named as a mistyped character instead of coming back as a wallet with no account. The widget carries a copy of the sentences and `scripts/guard_checks.mjs` compares it, with tests for a wrong shape, a wrong checksum, an empty address and the case where a bad address must never reach the ledger (`staging/pf-peer.js`, `addressProblem()`, `destinationProblem()`; `staging/receive.js`; `staging/payoutfirst-embed.js`).
- Track shows the status the contract has already given before the event scan starts, and says what the scan is looking for and what it found, instead of one silent line while it works. The verdict at the end is unchanged (`staging/track.js`).
- Capital labels go from 9.5px to 11.5px, and chips get a 40px minimum on a desktop and 44px at a phone width (`staging/app.css`).
- At a phone width the front page's four route buttons and the widget's own controls reach 44px, from 38px and 16px (`staging/index.html`).
- The widget starts with no channel picked, as `/receive` does: an unpicked card shows that channel's rate, not a fee for a choice nobody made, and the lock hint says why it is shut until one is picked (`staging/payoutfirst-embed.js`, `staging/pf-view.js`).
- A settled payment clears the widget's stale state instead of leaving it: the next round starts at the default amount with no channel picked and the fee cards read again, so they cannot sit on "reading..." after the money has moved. A claim now says what landed, in which wallet, and what that wallet holds afterwards, and the recipient side shows its balance (`staging/payoutfirst-embed.js`, `claim()`; `staging/pf-view.js`; `staging/index.html`).
- The widget's claim line is built by a function a check actually runs, not a sentence matched as text. The line that first reported what landed called a formatter that does not exist in the widget's scope, so the exception landed in the claim's catch and a claim that had already succeeded was reported as "claim refused"; a failure to read the ledger after a claim can no longer turn into a refusal either (`staging/pf-view.js`, `claimSentence()`; `staging/payoutfirst-embed.js`, `claim()`; `scripts/guard_checks.mjs` executes it).
- The wallet setup waits on the ledger under one budget instead of twenty attempts that could each take as long as they liked, and the sender page runs the whole step under one wall-clock limit rather than putting a limit on one stage of it: a stalled connection ends in a sentence that says what to do, and Retry funding is on screen and pressable instead of a disabled button (`staging/pf-peer.js`, `WALLET_WAIT_MS`; `staging/send.js`, `FUND_BUDGET_MS`, `walletBudget()`). A run that has already timed out stops speaking, so its next progress line cannot overwrite the sentence that explains the wait, and the busy flag is released by the run that took it, so Retry funding does what it looks like it does after a timeout (`staging/send.js`, `walletRuns`, `walletBusyRun`).
- A read that stalls instead of failing has a deadline: the balance cells and the wallet setup that wait on Horizon end in a sentence and give the button back, instead of leaving three cells on "reading..." and the wallet button disabled with no way forward (`staging/pf-peer.js`, `withDeadline()`; `scripts/guard_checks.mjs` covers it).

## v1.0.26 — 2026-12-27

- A saved wallet whose secret key does not pass its own checksum is caught when the page loads it, cleared, and said out loud, instead of throwing inside the keypair constructor where the exception stopped the page on "no wallet yet" (`staging/pf-peer.js`, `secretChecksumOk()`, `loadWallet()`). Both pages also wrap the keypair call and catch a failure in the first half of boot, so a broken entry can no longer leave a valid payment link in the URL with nothing on screen to act on (`staging/send.js`, `staging/receive.js`), and `/send` gains the same "Start clean in this browser" control `/receive` already had.
- `/receive` shows the inherited-state banner only when this page itself kept something, and its Start clean clears exactly those entries: the wallet this page made, the request it read, the answer it signed and the payment it was reading. The front page widget keeps its own wallets under different keys and they are no longer deleted from here (`staging/receive.js`).
- The destination guard is one path with four outcomes (no account, no trustline, a ledger that does not answer, an answer that cannot be read), and `scripts/guard_checks.mjs` exercises every one of them, including the two that stop the lock without a transaction (`scripts/guard_checks.mjs`, run in CI).
- The front-page widget runs the same destination check and the same balance check before it signs, in the same words as `/send`, so a widget lock cannot be signed for a payment that is certain to be refused (`staging/payoutfirst-embed.js`, `destProblemFor()`).
- At a phone width the route chips and the text fields are 44px tall, the size a thumb needs, and nothing is widened by it (`staging/app.css`).
- `/receive` starts with no channel picked: the fee depends on the choice, and the choice is part of what the signature covers. A payment that has settled clears the answer card on `/send`, so a shortfall or a fee read from before the press cannot sit next to money that has already moved, and a claim says what landed in this wallet and what it holds now (`staging/receive.js`, `staging/send.js`).
- `/pilot` says what the live read actually did: the snapshot sentence no longer stays on screen next to cells the contract had already answered (`staging/pilot.html`).
- The receipt link on the judge page is relative, so it can only ever open this build's own page, and the walkthrough gains a step that takes the front-page widget to the receipt for a payment the reader made, told apart from the settled payment 109 example (`staging/judge.html`).

## v1.0.25 — 2026-12-27

- `/send` refuses a lock whose destination cannot receive the payment, before anything is signed or sent: an address with no account on testnet, an address with no trustline for the token, and a check that could not be read each stop the lock and say what is missing. A transaction that lands and fails still carries the contract's own sentence when the refusal was a contract error, and no longer reads as "failed" with nothing to act on (`staging/pf-peer.js`, `destinationProblem()`, `failedTxCause()`, `sendSigned()`; `staging/send.js`, `lock()`).
- The balance guard keeps its rule that a balance it cannot read is a refusal, and the sender page says what that means before the press instead of printing a number it does not have (`staging/pf-guard.js`, `staging/send.js`).
- `/receive` restores the answer this browser signed and names which failure it is when it cannot: address not found, a different wallet, or a signature that does not verify. The route picker and the choice card follow the restored answer instead of their defaults (`staging/receive.js`, `restoreAnswer()`, `sameRequestAs()`).
- A returning visitor gets one control that clears the demo state on both pages, and nothing is deleted without it (`staging/receive.html`, `staging/receive.js`, `start-clean`).
- The front page puts the demo above the explanation sections, so the first input is about one screen down at 1440x900 and at 390x844 instead of seven and ten. Long addresses in running text wrap, and the document holds the viewport width at 390 (`staging/index.html`, `staging/app.css`).
- The reconciliation table scrolls inside its own box at 390 instead of pushing the page sideways (`staging/reconcile.html`).
- `/pilot` reads the channel fees from the escrow contract when the page opens instead of rendering the rates from a file shipped with the page, and says "not read" when the contract does not answer (`staging/pilot.html`).
- `/policy` names the WebAuthn origin and relying party the account on chain was registered for, and says the registration is bound to that origin, so a passkey made on a preview host cannot satisfy the account (`staging/policy.json`, `staging/policy2-evidence.json`, `staging/policy.html`).
- The receipt builder can describe a reclaim as well as a claim (`scripts/make_receipt.py`); the faucet checks cover the per-IP hourly limit as well as the per-address one (`scripts/faucet_checks.mjs`); the account script builds a 600-second period, which is what the accounts on chain run (`scripts/p3_account.py`); the escrow's ceiling comment says 250 bps, the value the constant holds (`contracts/escrow/src/lib.rs`).
- README names the tag this repository ships, and ARCHITECTURE no longer describes the paid-quote service as one that is running (`README.md`, `ARCHITECTURE.md`).

## v1.0.24 — 2026-12-26

- `/receive` puts back the answer this browser signed when the request it was signed for is the one being read, including when the request comes from the `#req=` link in the URL: a reload, or reopening the link, no longer costs a second signature (`staging/receive.js`, `restoreAnswer()`, `readRequest()`, `applyRequestFromUrl()`).
- The choose card on `/receive` never says the figures are waiting for a request while a stored request is being read back: it says it is reading, and the waiting sentence is kept for the case where there is no request at all (`staging/receive.js`, `state.reading`, `WAIT_SENTENCE` and `READING_SENTENCE`, `renderChoice()`).
- A saved wallet that is not a Stellar key pair is rejected when it is loaded, cleared, and explained on the page, instead of being carried until a signature fails in the middle of a flow (`staging/pf-peer.js`, `loadWallet()` and `walletLoadProblem`; `staging/send.js` and `staging/receive.js` say it in the wallet log).
- `/send` stops offering Retry funding for an address that has already had the demo faucet's one drip and holds nothing, and says that a new payment needs a new wallet instead of offering a button the faucet answers with 429 (`staging/send.js`, `LS_DRIPPED` and `showWallet()`).
- The front page sells the deal before it asks anyone to try it: one amount and the four routes it can take with the fee each one costs, the three rules that make the deal honest, and the two ways a payment ends, all above the demo. The row for the route the recipient picks in the demo lights up as they pick it (`staging/index.html`, and `staging/home.js` which reads the demo's own pressed state; it is a file rather than an inline script because the front page is served with `script-src 'self'`). The numbered steps and the facts list that repeated the same three rules are gone, so the page is shorter than before, not longer.

## v1.0.23 — 2026-12-26

- The demo widget on the front page starts at 0.1 PFT, the amount `/send` and `/receive` start at: `staging/payoutfirst-embed.js` (`DEFAULT_AMOUNT`, the state block) and the three static figures the served homepage shows before the widget paints, `staging/index.html` lines 74, 75 and 138. The amount field itself was already 0.1 since v1.0.21. The root `index.html` is a second copy of that page which the site does not serve, and it is left alone.
- The amount goes back to 0.1 after a claim and after "start a new round" (`staging/payoutfirst-embed.js`, `claim()` and `forget()`, through `defaultAmount()`), instead of keeping the amount of the payment that just settled.
- After the faucet answers that it sent a drip, the widget reads the sender balance until the drip is visible, so "Retry funding" disappears on the rule it already had (hidden when the sender holds PFT) instead of staying on screen and asking a second time for the 429 (`staging/payoutfirst-embed.js`, `fundOne()`).
- The recipient page says, above the four figures of the choose card, that they wait for a request, and takes the sentence away as soon as one is read (`staging/receive.html`, `staging/receive.js`, `renderChoice()`).
- `/send` says a shortfall before the lock is pressed, not only after: the answer card compares the signed total with the wallet balance, disables the lock, and names both numbers with the way out (`staging/send.js`, `readAnswer()`). The wallet card also says what is left when it holds less than a 0.1 PFT payment, without assuming where the PFT came from (`staging/send.js`, `showWallet()`).
- `/receive` recovers after a reload the way `/send` does: the request this browser read and the answer it signed are kept and put back, instead of asking for the link again (`staging/receive.js`, `LS_REQUEST` and `LS_ANSWER`).
- The contract-error wording lives in one module, `staging/pf-errors.js`, imported by `staging/pf-peer.js`; the embed keeps a copy because it is a single drop-in file, and `scripts/error_checks.mjs` (run in CI) fails if the two drift, if an unattributed error borrows a named contract's meaning, or if the balance guard is removed from `/send`.
- The corridor figure on `/pilot` says "about US$11.41 of the US$200" and the README matches, because 5.71% of US$200 is US$11.42 and the published pair is a rounded percentage against the published cost (`staging/pilot.html`, `README.md`).

## v1.0.22 — 2026-12-26

- `/send` compares the wallet's PFT balance with the total the lock will move before it builds a transaction (`staging/send.js`, `lock()`): a wallet that cannot pay is told both numbers, that nothing was sent and nothing was spent, that the demo faucet sends 0.15 PFT once per address and will not top it up again, and to make a request smaller than the balance it holds. A balance that cannot be read is not treated as a refusal; the contract still decides.
- A refusal the page cannot attribute no longer borrows another contract's sentence (`staging/pf-peer.js` and its copy in `staging/payoutfirst-embed.js`, `readableError()`): when the error text names neither the escrow nor the account, the page says the origin cannot be told, keeps the number, and points at the balance. A failed balance transfer used to print "the caller is not the sender recorded at lock time", which sent the reader after the wrong problem.
- The wallet card on `/send` is re-read as soon as the lock lands (`staging/send.js`, `lock()`), so the PFT figure cannot stay at its pre-lock value while the chain already shows the money gone. `/receive` already re-read it after a claim.

## v1.0.21 — 2026-12-26

- The demo faucet pays 0.15 PFT once per address instead of 5, enough to lock one 0.1 PFT payment with the channel fee on top; `/send` and the front page start at 0.1 PFT.
- When the faucet's own account cannot cover a drip it says that in its answer ("faucet empty", naming what it holds and what it pays) instead of a generic 502 about a wallet that is fine, and it does not spend the address's one drip, so the retry it asks for can still succeed. A faucet account that cannot be read answers "faucet unreadable" the same way.
- `/send` repeats the faucet's own answer when a drip fails, instead of the generic line that read like the wallet's fault.
- "Retry funding" stays on the page after a reload while the wallet holds no PFT, so a wallet that cannot lock anything is not left without the button that fixes it.
- `scripts/faucet_checks.mjs` covers the empty-faucet answer: a stand-in Horizon with less than one drip gets 503, the error names the faucet, and no address slot is claimed.

## v1.0.20 — 2026-12-26

- The payment card on `/send` never paints a payment the page has moved away from: a read that was already in flight when a new id appeared is dropped instead of written, so the card goes from "reading…" straight to the new payment with no stop on the old one.
- The request line on `/send` says the request expired the moment the deadline passes while the page is open, in the same words a page loaded after the deadline uses, instead of going on saying "request open".
- `/receipt` with no receipt in the link says its verdict is about the page's own sample, payment 109, and how to check your own; a receipt that arrives in the link still gets a verdict with no such note.
- `/track` and `/judge` carry a Content-Security-Policy like the pages that sign: their scripts are served as `track.js` and `judge.js`, with no inline script.
- `ARCHITECTURE.md` says what is true: every page loads the vendored SDK from this origin, and none from a CDN.
- `/send` and `/receive` hide "Create my wallet" once a wallet exists, including when the funding step fails, and leave "Retry funding" as the button that applies.
- A rejected answer on `/send` leaves the paste box and the Read button usable, so a different answer can be pasted without reloading the page.
- `/reconcile` says, on a narrow screen, that the table scrolls sideways.

## v1.0.19 — 2026-12-26

- The payment card on `/send` says when the payment it shows is not the one the open request is about: the note is written on every path that writes the id, so the next read no longer drops it.
- The sign button on `/receive` stops being offered the moment the deadline passes while the page is open, not only when the page is loaded.
- `/send` and `/receive` keep a gutter at 390 px: the content column is inset, and the document no longer runs edge to edge.
- The demo wallet introduction on `/send` is one paragraph instead of two that said the same thing.
- The faucet checks the wallet and its trustline before it claims the address slot, and gives the slot back when the send fails.
- The faucet's two limits are exercised in CI by `scripts/faucet_checks.mjs`, against a stand-in KV, a stand-in D1 and a stand-in Horizon: an address the old KV namespace already paid is refused 429 without touching D1, and an address neither store knows is claimed in D1.
- The recipient's choose card says the request expired instead of waiting for a request that is already past its deadline.
- The front page's footer script is its own file under `script-src 'self'`, and `/` carries the same policy as the pages that sign.
- `staging/plumbing.js` is deleted; no page loaded it, and `ARCHITECTURE.md` says so.
- The README records the one-time reset of the per-address allowance when the faucet limits moved to D1 (2026-12-26T10:53Z).
- `/send` no longer offers a two-minute deadline, which the five-minute floor refuses.

## v1.0.18 — 2026-12-26

- A receipt that arrives inside the link is the one checked, so the verdict belongs to the JSON on screen; a link that cannot be read is refused with an empty box instead of falling through to the sample receipt; and a run overtaken by a newer click no longer lands its verdict on top of it, because every run carries its own token and only the newest one may write.
- The receipt verdict names every value that disagrees instead of implying there is only one.
- A request past its deadline cannot be signed: the page measures the contract's clock when it reads the request, the button says "Request expired, ask for a new link" and is disabled, and the signing path refuses the click as well.
- After a claim, "Check the receipt" opens that payment's receipt, built from its own lock and settlement transactions, instead of the empty checker whose box starts with another payment's sample.
- A claim this browser's wallet signed is not reported as someone else's after a reload, and a duplicate of a transaction the session already sent is named as one rather than as a new send.
- A new request marks the payment above it as an earlier one; the claim card shows the new status as soon as the transaction lands; every countdown on a page moves on the same second; and `/send` has copy buttons for the address and the request link.
- `/send` refuses a deadline under five minutes or over thirty days, because the escrow stores an entry's time-to-live as (deadline - now + grace) / 5 in a u32.
- The front page says when a channel fee could not be read, and offers the way to retry, instead of showing "reading..." forever.
- The boot scripts of `/send` and `/receive` are served as `send.js` and `receive.js` and `/reconcile`'s page script as `reconcile.js`, so `script-src` is `'self'` on all four pages with no inline script; `/receipt` and `/reconcile` carry a Content-Security-Policy, and the duplicate headers on `/send` are gone.
- The faucet's two limits are claimed atomically in D1 when the `DB` binding is present, with the address slot released if the per-IP limit refuses the request; without the binding the KV path stays and the response names the store that answered. Schema in `migrations/0001_faucet_limits.sql`. Moving to D1 reset the per-address allowance once, at 2026-12-26T10:53Z, so an address funded before that point can receive one more drip; the old KV keys were not seeded into D1.
- `check_deployment.py` checks the effect of `_headers` against the headers the site sends, counts a 405 on a function route as a route that exists, hashes every served file, and reports the wasm it could not re-derive for the escrow and the account separately.
- The dead `contractAdapter` is deleted rather than repaired; nothing in `staging/` reads `status()`, because it never reports `EXPIRED` and `payment_view` is the only status the contract guarantees; the README's wasm read is the two-call RPC procedure that actually works; the judge page no longer numbers Track as a step; and the front page's fee rows say when a read failed.

## v1.0.17 — 2026-12-26

- Every countdown on a page keeps counting while it is on screen: the request line and the restored-request line on `/send`, and the request and claim deadlines on `/receive`.
- A refused claim says whose claim it was. The page records whether its own click produced the settlement, and when a claim was recorded before it, it says so, names the address the payment pays to, and re-renders the card instead of leaving the status row on LOCKED.
- Track reads the escrow again when a locked payment's deadline passes while the page is open.
- The judge page says, step by step, which value is a chain fact and which is this site's own rendering.
- Security headers: HSTS on every path, and a Content-Security-Policy on `/send` and `/receive`.
- `check_deployment.py` hashes the files the deployment serves and says plainly when the wasm cannot be re-derived here; the receipt verdict says what time it was read from the chain.
- The dead widget in `embed/` is removed; `/api/pubkey` no longer advertises a paid quote, and the README says what `/api/quote` actually answers.

## v1.0.16 — 2026-12-26

- A new request gives the paste box and the Read button back, so the answer it asks for can be pasted without reloading the page.
- One button on `/receive` copies the whole answer; the answer link points at `/send` instead of back at the receive page.
- The answer-versus-request comparison is one function, `answerMismatches`, called by the page and exercised by `scripts/answer_checks.mjs` in CI, including an answer signed over another token.
- `/receipt` defaults to payment 109, the payment `/judge` walks, and fills its verdict as the page loads.
- `/policy` says what is live and what is a snapshot where the reader meets it, and no longer names the old origin.
- The account contract has 20 tests, including a real P-256 WebAuthn assertion through `__check_auth`.
- The production Pages project no longer deploys automatically, and the stale `main.payoutfirst-staging.pages.dev` alias that served v1.0.7 was retired.

## v1.0.15 — 2026-12-26

- A new request now clears the answer read against the previous one and disables Lock, and Lock re-checks the answer against the request on screen before signing, so a stale signature cannot lock the old amount.
- `scripts/check_deployment.py` checks the judge payment's lock and claim against Horizon.
- Evidence points at payment 109, the payment `/judge` walks.
- `/policy` and the README state what the account policy does not bind.

## v1.0.14 — 2026-12-26

- The sender card's transaction link exists only when there is a transaction; no placeholder anchor.

## v1.0.13 — 2026-12-26

- Restored the table scroll wrapper on `/pilot` and `/reconcile`; v1.0.12's fit made the page wider than the viewport.

## v1.0.12 — 2026-12-26

- `/receive` accepts a payment id typed as the page prints it (`#116`), and a failed read clears the card.
- `/send` log line agrees with a LOCKED card; README step count matches `/judge`.
- Table fit attempt, reverted in v1.0.13.

## v1.0.11 — 2026-12-26

- The version stamp names the tag only, and `/build.json` carries no commit, so the stamp cannot disagree with itself.

## v1.0.10 — 2026-12-26

- `/reconcile` default scan no longer throws (`esc` scope), and renders its table and totals.
- Footer version stamp on every page, read from `/build.json`.
- Two judge sentences that said payment 104 now say 109; `/favicon.ico` answers 200; the duplicate refusal link is plain text.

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
| 109 | The judge path end to end now: lock `a7ea4224…` in ledger 6447466, claim `fd13d11f…` in ledger 6447471, receipt CHAIN-VERIFIED | `evidence/judge-run-109.json`, `/judge` |
| 99 | The earlier judge run, kept as it was run: lock `35f6e133…` in ledger 6444280, claim `4f137629…` in ledger 6444287 | `evidence/judge-run.json` |
| 8 | The passkey account authorised a settlement; the v2 receipt checks against the chain | `evidence/receipt-8-v2.json`, `/policy` |
| 97 | The policy account's own accepted claim, 0.003 PFT on the bank channel | `evidence/policy-account.json`, `/policy` |
| Contract errors #13, #6, #8 (not payment ids) | Destination mismatch, already settled, before the deadline, each paired with the allowed call | `evidence/refusals.json`, `/judge` |
| 59, 60, 94 | A claim, a reclaim after the deadline, and a two-address split | `evidence/`, `/pilot` |

**Pages added in this round.**

- `/policy` — the account policy, its live values read from the contract, the one settlement the passkey account authorised, and a second account whose three transactions show the policy accepting one call and refusing two.
- `/pilot/differentiation` — the four ways a payout can run with the function, event or verifier check behind each claim, who pays for what, why not a spreadsheet and a bank transfer, the fee at three amounts computed from the contract's bps, and what blocks mainnet.

**Changed in this round.** The landing page lost the account-policy block and gained links to the walkthrough and the pilot; the receive page opens on the claim for a claim link; the receipt page names the authoritative field for each value and translates the contract's error codes; the judge walkthrough gained the refusal ledger and now states which refusals carry diagnostic events; the README and the evidence index say which evidence is canonical and which is a record of earlier deployments; the scripts stop with a sentence instead of a traceback when the keys file is missing, and `scripts/check_deployment.py` checks all twelve transactions with no keys.

**Tests.** 16 escrow unit tests and 2 property tests (a fee-rate invariant over 250 generated cases, and a claim paying out exactly what was locked over 40 generated cases), plus 14 receipt-verifier tests. The property tests were shown to fail when the fee arithmetic was deliberately changed to round up.
