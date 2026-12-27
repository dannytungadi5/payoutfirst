#!/usr/bin/env node
/* The two copies of the contract-error wording must not drift.
 *
 * staging/pf-errors.js is the module staging/pf-peer.js imports. staging/payoutfirst-embed.js is a
 * single drop-in file that cannot import anything, so it carries its own copy. A copy that quietly
 * drifts is how a failed balance transfer gets read as "not the sender" again, so this script
 * compares the two maps and the sentence for an error nobody has a meaning for, and checks that the
 * sender page still refuses a lock it cannot pay for before it sends one.
 */
import { readFileSync } from "node:fs";

const moduleSrc = readFileSync(new URL("../staging/pf-errors.js", import.meta.url), "utf8");
const embedSrc = readFileSync(new URL("../staging/payoutfirst-embed.js", import.meta.url), "utf8");
const sendSrc = readFileSync(new URL("../staging/send.js", import.meta.url), "utf8");

let failed = 0;
function check(name, ok, detail) {
  if (ok) { console.log("ok    " + name); return; }
  failed += 1;
  console.log("FAIL  " + name + (detail ? ": " + detail : ""));
}

function mapOf(src, name) {
  const i = src.indexOf("const " + name + " = {");
  if (i < 0) return null;
  const j = src.indexOf("};", i);
  return src.slice(i, j + 2);
}
function normalise(text) {
  return String(text || "").replace(/\s+/g, " ").trim();
}

const modEscrow = mapOf(moduleSrc, "ESCROW_ERRORS");
const modAccount = mapOf(moduleSrc, "ACCOUNT_ERRORS");
const modToken = mapOf(moduleSrc, "TOKEN_ERRORS");
const embedEscrow = mapOf(embedSrc, "ESCROW_ERRORS");
const embedAccount = mapOf(embedSrc, "ACCOUNT_ERRORS");
const embedToken = mapOf(embedSrc, "TOKEN_ERRORS");

check("the module declares both maps", !!modEscrow && !!modAccount);
check("the embed declares both maps", !!embedEscrow && !!embedAccount);
check("escrow map: module and embed agree", normalise(modEscrow) === normalise(embedEscrow));
check("account map: module and embed agree", normalise(modAccount) === normalise(embedAccount));
check("the module declares the token map", !!modToken);
check("token map: module and embed agree", normalise(modToken) === normalise(embedToken));

const mod = await import("data:text/javascript," + encodeURIComponent(moduleSrc));
const unknown = mod.explainContractError("HostError: Error(Contract, #10)", {});
check("an unattributed error names no other contract's meaning",
  !/sender recorded at lock time|recipient recorded at lock time|account does not allow/.test(unknown), unknown);
check("an unattributed error keeps the number", /error 10/.test(unknown), unknown);
check("an unattributed error points at the balance", /balance/i.test(unknown), unknown);
// the embed builds the same sentence by concatenation, so it is compared in its two halves
const halves = [
  "cannot tell which contract refused it, so it will not guess at a meaning",
  "Check the wallet balance first, then try again (contract error ",
];
check("the embed carries the same sentence", halves.every((h) => embedSrc.includes(h)), unknown);
check("the embed does not borrow a named meaning for an unattributed error",
  !/this message does not say which refused/.test(embedSrc));

const escrowRefusal = mod.explainContractError("Error(Contract, #6)", { knownOrigin: "escrow" });
check("a named escrow refusal still gets its sentence",
  /already claimed or already reclaimed/.test(escrowRefusal) && /escrow contract error 6/.test(escrowRefusal), escrowRefusal);
// The lock knows which contract refused it, so a number that arrives without an address in the text
// still gets the escrow's sentence. BelowFloor read as a balance problem is the exact mistake the
// unattributed fallback exists to avoid, and it is avoidable on a path that made the call itself.
const belowFloor = mod.explainContractError("HostError: Error(Contract, #18)", { knownOrigin: "escrow" });
check("a BelowFloor with no address in the text is named as the floor, not as a balance problem",
  /below the floor/.test(belowFloor) && !/balance/i.test(belowFloor), belowFloor);
check("a leg floor with no address in the text is named the same way",
  /floor that leg was given/.test(mod.explainContractError("Error(Contract, #19)", { knownOrigin: "escrow" })));
check("the floor refusal prints the name the judge page promises",
  /refused the lock with BelowFloor/.test(belowFloor), belowFloor);
check("the leg floor prints its own name",
  /refused the lock with LegBelowFloor/.test(mod.explainContractError("Error(Contract, #19)", { knownOrigin: "escrow" })));
const accountRefusal = mod.explainContractError("Error(Contract, #4)", { knownOrigin: "account" });
check("a named account refusal still gets its sentence",
  /limit for this period/.test(accountRefusal) && /account contract error 4/.test(accountRefusal), accountRefusal);
// A lock moves the token inside the escrow's call, and the token refuses there when the wallet
// cannot cover the amount. Its 10 read through the escrow's map said "the caller is not the sender
// recorded at lock time", a check the escrow never makes, so the lock path picks the map by the
// number instead of assuming the contract it called.
const tokenShort = mod.explainContractError("HostError: Error(Contract, #10)", { knownOrigin: "token" });
check("the token's balance refusal is named as a balance, not as the sender",
  /not hold enough PFT/.test(tokenShort) && !/sender recorded at lock time/.test(tokenShort), tokenShort);
const notContract = mod.explainContractError("the faucet answered 503", {});
check("text with no contract error passes through", notContract === "the faucet answered 503", notContract);

// The balance guard is run, not matched. These call the rule the page imports, so a rule that
// stops refusing a short balance goes red here even if every line of send.js still reads right.
import { shortfall } from "../staging/pf-guard.js";
check("the rule refuses a lock one stroop short", !!shortfall({ held: 0.0999999, total: 0.1 }));
check("the rule allows a lock the balance covers exactly", !shortfall({ held: 0.1, total: 0.1 }));
check("the rule allows a lock the balance covers with room", !shortfall({ held: 0.15, total: 0.1 }));
check("an unreadable balance holds the lock instead of allowing it", !!shortfall({ held: null, missing: true, total: 0.1 }).unreadable);
check("the sender page imports the rule rather than carrying its own copy",
  /from "\.\/pf-guard\.js"/.test(sendSrc));
check("the sender page asks the rule before it locks",
  /shortfall\(\{/.test(sendSrc));

check("the sender page reads the balance before it locks",
  /const held = await PF\.balanceOf\(state\.wallet\.publicKey\);/.test(sendSrc));
check("the sender page refuses a lock it cannot pay for",
  /shortfall\(\{ held: heldPft, missing: heldPft === null, total: PF\.units\(totalNow\) \}\)/.test(sendSrc));
check("the refusal says nothing was sent",
  /Nothing was sent and nothing was spent/.test(sendSrc));
check("the sender page also says a shortfall before the press",
  /this lock needs .* and this wallet holds/.test(sendSrc) && /Nothing has been sent/.test(sendSrc));


/* ---------------------------------------------------------------- receive.js, the unknown send
 * A claim whose send never answered is the one failure a reader can make worse by pressing again,
 * and receive.js is not rendered by any other check. These assertions hold its wording and its
 * button to each other: the sentence must forbid the second press, the raw transport text must not
 * be printed for this case, and the button must be left off so the screen and the sentence agree.
 */
const receiveSrc = readFileSync(new URL("../staging/receive.js", import.meta.url), "utf8");
const unknownAt = receiveSrc.indexOf("const unknown = e && e.unknown");
check("receive.js has the unknown-send branch", unknownAt > 0);
const unknownBlock = unknownAt > 0 ? receiveSrc.slice(unknownAt, unknownAt + 900) : "";
check("the unknown sentence says the claim may or may not have been sent",
  /may or may not have been sent/.test(unknownBlock));
check("the unknown sentence forbids the second press",
  /Do not press Claim again until that read answers/.test(unknownBlock));
check("the unknown sentence prints no raw transport text",
  /\(e && e\.unknown \? "" : PF\.readableError\(e\)\)/.test(unknownBlock));
check("the unknown branch never says to try again",
  !/\btry again\b/i.test(unknownBlock) && !/press (Claim )?again(?! until)/i.test(unknownBlock.replace(/Do not press Claim again/g, "")));
check("a failed re-read points at the track page instead of a second press",
  /open the track page for #/.test(receiveSrc));
check("the claim button is left off after an unknown send",
  /if \(!\(e && e\.unknown && !handled\) && !state\.openClaim\) \$\("claim-do"\)\.disabled = false;/.test(receiveSrc));


/* ------------------------------------------------- the send whose answer never came
 * pf-peer.js marks this case with err.unknown. For a while nothing read that flag, so three places
 * went on to say "nothing was sent" about a send that may have been on its way. These checks hold the
 * marker to its readers: every surface that can receive it must say the status is unknown and send
 * the reader to the payment before another press.
 */
const peerSrc = readFileSync(new URL("../staging/pf-peer.js", import.meta.url), "utf8");
// The lock moves the token inside the escrow's call, so the contract that refused is not always the
// contract this page called. The origin now comes from the number: the token's 10 is a balance the
// wallet does not have, and every other number keeps the escrow's map. These read the page, so they
// run here, after peerSrc is loaded.
check("both lock simulations ask which map the refusal belongs to",
  /readableError\(skeleton\.error, lockRefusalOrigin\(skeleton\.error\)\)/.test(peerSrc)
  && /readableError\(final\.error, lockRefusalOrigin\(final\.error\)\)/.test(peerSrc));
check("the lock does not force the escrow's map on a number that may be the token's",
  !/readableError\((skeleton|final)\.error, "escrow"\)/.test(peerSrc));
check("the lock keeps the escrow's map for every other number",
  /return n === 10 \? "token" : "escrow";/.test(peerSrc));
check("the escrow raises neither 9 nor 10, so the lock's 10 cannot be its own",
  /NotSender = 10,/.test(readFileSync(new URL("../contracts/escrow/src/lib.rs", import.meta.url), "utf8"))
  && !/Error::NotSender/.test(readFileSync(new URL("../contracts/escrow/src/lib.rs", import.meta.url), "utf8")));
check("a read from the escrow passes the escrow as the origin",
  /readableError\(sim\.error, contractOrigin\(contractId\)\)/.test(peerSrc));
check("the embed's lock chooses its map the same way",
  /readableError\(e, lockRefusalOrigin\(e\)\)/.test(embedSrc) && !/readableError\(e, "escrow"\)/.test(embedSrc));
check("the sender page reads the answer's deadline with the escrow's clock",
  /deadlineNow = Math\.floor\(Date\.now\(\) \/ 1000\) \+ \(state\.clockSkew \|\| 0\)/.test(sendSrc)
  && !/terms\.deadline <= Date\.now\(\) \/ 1000/.test(sendSrc));
check("pf-peer.js marks a send whose answer never came", /err\.unknown = true;/.test(peerSrc));
// The floor refusal has to end before the sentence the caller puts after it starts.
const floorSentence = mod.explainContractError("HostError: Error(Contract, #18)", { knownOrigin: "escrow" });
check("the floor refusal ends with a full stop", /\.$/.test(floorSentence), floorSentence);
check("the embed ends its refusal sentence the same way", /contract error " \+ n \+ "\)."/.test(embedSrc));
// A clock the page could not read is reported, never used as an answer, on both pages that decide
// from a deadline.
check("send.js retries the contract clock and marks it unknown",
  /async function readContractClock\(\)/.test(sendSrc) && /for \(let i = 0; i < 2; i\+\+\)/.test(sendSrc)
  && /state\.clockUnknown = true;/.test(sendSrc));
check("send.js no longer falls back to the browser clock for a reclaim or an open request",
  !/try \{ ledgerNow = await PF\.contractNow\(\); \} catch/.test(sendSrc)
  && !/contractClock === null \? Math\.floor\(Date\.now\(\) \/ 1000\)/.test(sendSrc));
check("the receive page's sign button says why it is not offered",
  /Cannot read the escrow's clock: reload to try again/.test(receiveSrc));
check("send.js will not lock a payment it already locked",
  /alreadyLocked/.test(sendSrc) && /This payment is already locked/.test(sendSrc));
check("clearing the wallet asks first and clears the attempt records",
  /if \(!confirm\(/.test(sendSrc) && /"pf\.attempts\.v1"\]/.test(sendSrc));
// The deadline belongs to the escrow, so every page that shows or acts on one reads the contract's
// clock: the countdowns follow the measured skew, and a clock that could not be read is reported
// instead of being replaced by the browser's.
const trackSrc = readFileSync(new URL("../staging/track.js", import.meta.url), "utf8");
check("both countdowns measure on the escrow's clock",
  /const left = Math\.round\(unix - \(Date\.now\(\) \/ 1000 \+ \(state\.clockSkew \|\| 0\)\)\)/.test(sendSrc)
  && /const left = Math\.round\(unix - \(Date\.now\(\) \/ 1000 \+ \(state\.clockSkew \|\| 0\)\)\)/.test(receiveSrc));
check("the receive page retries the clock once and then says it could not read it",
  /for \(let i = 0; i < 2; i\+\+\)/.test(receiveSrc) && /state\.clockUnknown = true;/.test(receiveSrc)
  && /could not read the escrow's clock after two tries/.test(receiveSrc));
check("a clock it could not read is never offered as an expired request",
  /if \(state\.clockUnknown\) return false;/.test(receiveSrc)
  && /\|\| state\.clockUnknown;/.test(receiveSrc));
check("the track page compares the deadline with the escrow's own clock",
  /readChainNow/.test(trackSrc) && /Number\(record\.deadline\) > chainNow/.test(trackSrc)
  && !/record\.deadline\) \* 1000 > Date\.now\(\)/.test(trackSrc));
const readers = ["send.js", "receive.js", "payoutfirst-embed.js"]
  .map((f) => readFileSync(new URL("../staging/" + f, import.meta.url), "utf8"));
check("every surface that can receive it reads it",
  readers.every((src) => /e && e\.unknown/.test(src)),
  "a marker with no reader is how \"nothing was sent\" got printed about a send that may have gone out");

const lockBlockAt = sendSrc.indexOf("function lockFailure(e) {");
const lockBlock = lockBlockAt >= 0 ? sendSrc.slice(lockBlockAt, lockBlockAt + 3000) : "";
check("the lock failure has an unknown branch", /if \(e && e\.unknown\) \{/.test(lockBlock));
check("the unknown lock sentence says the status is unknown",
  /cannot tell whether it was sent/.test(lockBlock));
check("the unknown lock sentence sends the reader to the payment first",
  /Read the payment's status below before pressing anything/.test(lockBlock));
check("the unknown lock branch comes before the nothing-was-sent fallback",
  lockBlockAt >= 0
  && lockBlock.indexOf("e.unknown") >= 0
  && lockBlock.indexOf("e.unknown") < lockBlock.indexOf("Nothing was sent by this click"));

const reclaimAt = sendSrc.indexOf("function reclaimFailure(e) {");
const reclaimBlock = reclaimAt >= 0 ? sendSrc.slice(reclaimAt, reclaimAt + 1200) : "";
check("the reclaim failure has an unknown branch", reclaimAt >= 0 && /if \(e && e\.unknown\) \{/.test(reclaimBlock));
check("the unknown reclaim sentence says what a landed reclaim would mean",
  /the reclaim already happened and there is nothing to repeat/.test(reclaimBlock));
check("the reclaim button is left off after an unknown send",
  /if \(!\(e && e\.unknown\) && !state\.openReclaim\) \$\("reclaim"\)\.disabled = false;/.test(sendSrc));

const embedCatchAt = embedSrc.indexOf("} catch (e) {\n    if (e && e.footprintRace) {");
const embedCatch = embedCatchAt >= 0 ? embedSrc.slice(embedCatchAt, embedCatchAt + 2000) : "";
check("the embed's lock catch has an unknown branch", /\} else if \(e && e\.unknown\) \{/.test(embedCatch));
check("the embed never calls an unknown send a refusal",
  embedCatch.indexOf("e.unknown") >= 0 && embedCatch.indexOf("e.unknown") < embedCatch.indexOf('"lock refused: "'));
check("the embed's unknown sentence says the status is unknown",
  /cannot tell whether it was sent/.test(embedCatch));


/* ------------------------------------------------------------- the controls, not just the words
 * A sentence that says "do not press" beside a button that is still lit is the defect this whole
 * round is about, and a check that only matches sentences cannot see it. These read the source for
 * the consequence: what holds the control off, and what is allowed to give it back.
 */
const paintAt = sendSrc.indexOf("function paintLockControls() {");
const paintBlock = paintAt >= 0 ? sendSrc.slice(paintAt, paintAt + 1600) : "";
const viewSrc = readFileSync(new URL("../staging/pf-view.js", import.meta.url), "utf8");

check("send.js: both lock controls are off while an attempt is open or a send is unknown",
  /if \(state\.lockUnknown \|\| open\) \{/.test(paintBlock)
  && /normal\.disabled = true/.test(paintBlock)
  && /again\.disabled = true/.test(paintBlock));
check("send.js: the button says what it is waiting for",
  /A lock of yours has no answer yet/.test(paintBlock));
check("send.js: the gate is the written-down attempt, read from storage",
  /const open = state\.openLock \|\| null;/.test(paintBlock)
  && /AT\.openAttempts\(/.test(sendSrc));
check("send.js: a successful status read does not clear the gate",
  /if \(state\.lockUnknown \|\| state\.openLock\) await refreshAttempts\(\);/.test(sendSrc));
check("send.js: the flag is cleared only by that attempt's own verdict",
  (sendSrc.match(/state\.lockUnknown = false/g) || []).length === 1
  && /if \(state\.lockUnknown && !AT\.stillHeld\(state\.lockUnknownFor, last\)\) \{\n    state\.lockUnknown = false;/.test(sendSrc));
check("send.js: an unknown send reads the attempt back instead of trusting a flag",
  /if \(state\.lockUnknown\) await refreshAttempts\(\);/.test(sendSrc));
check("send.js: the attempt is read before the page offers a lock",
  /await refreshAttempts\(\);\n  ensureAttemptPoll\(\);/.test(sendSrc));

check("embed: the lock button is off while an attempt is open",
  /const canLock = walletsReady\(\)[\s\S]{0,240}&& !state\.openAttempt/.test(embedSrc));
check("embed: the view is told the lock is unknown while an attempt is open",
  /lockUnknown: !!state\.lockUnknown \|\| !!state\.openAttempt/.test(embedSrc));
check("embed: a successful status read does not clear the gate",
  !/if \(state\.lockUnknown\) state\.lockUnknown = false;/.test(embedSrc)
  && /if \(state\.lockUnknown \|\| state\.openAttempt\) await refreshAttempts\(\);/.test(embedSrc));
check("embed: the button label says it is waiting",
  /lockUnknown[\s\S]{0,200}A lock of yours has no answer yet/.test(viewSrc));

check("receive.js: the claim button is off while an attempt is open",
  /\$\("claim-do"\)\.disabled = !claimable \|\| !!state\.openClaim;/.test(receiveSrc));
check("receive.js: an unknown claim reads the attempt back",
  /if \(e && e\.unknown\) await refreshAttempts\(\);/.test(receiveSrc));
check("receive.js: the claim button says what it is waiting for",
  /A claim of yours has no answer yet/.test(receiveSrc));
check("the poll starts when an attempt appears, not only at load",
  /function ensureAttemptPoll\(\)/.test(sendSrc) && /ensureAttemptPoll\(\);/.test(sendSrc)
  && /function ensureAttemptPoll\(\)/.test(receiveSrc) && /ensureAttemptPoll\(\);/.test(receiveSrc)
  && /function ensureAttemptPoll\(\)/.test(embedSrc) && /ensureAttemptPoll\(\);/.test(embedSrc));
check("an attempt that is still open is never trimmed out of storage",
  /const open = list\.filter\(\(a\) => a\.state === "pending"\);/.test(readFileSync(new URL("../staging/pf-attempts.js", import.meta.url), "utf8")));
check("check_deployment is fail-closed on a header failure",
  /header_failures = check_headers_effect\(\)[\s\S]{0,300}return 1/.test(readFileSync(new URL("./check_deployment.py", import.meta.url), "utf8")));
check("check_deployment is fail-closed on a function route failure",
  /function_failures = check_functions\(\)[\s\S]{0,300}return 1/.test(readFileSync(new URL("./check_deployment.py", import.meta.url), "utf8")));
check("every surface records the attempt through the same module",
  /import \* as AT from "\.\/pf-attempts\.js"/.test(sendSrc)
  && /import \* as AT from "\.\/pf-attempts\.js"/.test(receiveSrc)
  && /import \* as AT from "\.\/pf-attempts\.js"/.test(embedSrc));
check("the attempt is written before the signature, on both send paths",
  /const attempt = recordAttempt\([\s\S]{0,400}prepared\.sign\(signers\[0\]\);/.test(peerSrc)
  && /const attempt = recordAttempt\([\s\S]{0,400}covered\.sign\(senderKeypair\);/.test(peerSrc));

console.log(failed ? failed + " check(s) failed" : "all checks passed");
process.exit(failed ? 1 : 0);
