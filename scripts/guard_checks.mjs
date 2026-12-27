// Checks the destination guard that runs before a lock is signed, with a stand-in ledger: an account
// that can receive, one that does not exist, one without the token trustline, a ledger that does not
// answer, one that answers with an error, and an answer that cannot be parsed. The last three must
// stop the lock rather than pass it: a transaction that will certainly fail still costs a fee.
//
// The widget cannot import the module, so it keeps its own copy of the same sentences; the copy is
// compared here instead of trusted.
import { readFileSync } from "node:fs";
import { addressProblem, destinationProblem } from "../staging/pf-peer.js";
import { claimSentence } from "../staging/pf-view.js";

const DEST = "GCOZHUGAOFLDE5YFVENNCBYUBUKB2FXOYNWX7DBT7E3G3QOODW6C2NJE";
let failures = 0;
const check = (ok, label, detail) => {
  console.log((ok ? "PASS " : "FAIL ") + label + (detail ? " — " + detail : ""));
  if (!ok) failures += 1;
};

async function withFetch(fn, run) {
  const original = globalThis.fetch;
  globalThis.fetch = fn;
  try { return await run(); } finally { globalThis.fetch = original; }
}

const answer = (status, body) => async () => ({ status, ok: status >= 200 && status < 300, json: async () => body });

const here = new URL(".", import.meta.url);
const peer = readFileSync(new URL("../staging/pf-peer.js", here), "utf8");
const embed = readFileSync(new URL("../staging/payoutfirst-embed.js", here), "utf8");
const send = readFileSync(new URL("../staging/send.js", here), "utf8");

await withFetch(answer(200, { balances: [{ asset_code: "PFT" }, { asset_type: "native" }] }), async () => {
  check((await destinationProblem(DEST)) === null, "an account with the token trustline passes");
});

await withFetch(answer(404, {}), async () => {
  const r = await destinationProblem(DEST);
  check(!!r && /has no account on testnet yet/.test(r.reason), "no account: the sentence says the address has no account", r ? r.reason.slice(0, 64) : "no sentence");
  check(!!r && /nothing was spent/.test(r.reason), "and that nothing was sent or spent");
});

await withFetch(answer(200, { balances: [{ asset_type: "native" }] }), async () => {
  const r = await destinationProblem(DEST);
  check(!!r && /holds no PFT trustline/.test(r.reason), "no trustline: the sentence names the token", r ? r.reason.slice(0, 64) : "no sentence");
});

await withFetch(async () => { throw new Error("offline"); }, async () => {
  const r = await destinationProblem(DEST);
  check(!!r && r.unreadable === true, "a ledger that does not answer is a stop, not a pass");
  check(!!r && /could not reach the ledger/.test(r.reason), "and says the check itself could not be made");
});

await withFetch(answer(500, {}), async () => {
  const r = await destinationProblem(DEST);
  check(!!r && r.unreadable === true && /answered 500/.test(r.reason), "a ledger error is a stop that names the status");
});

await withFetch(async () => ({ status: 200, ok: true, json: async () => { throw new Error("bad json"); } }), async () => {
  const r = await destinationProblem(DEST);
  check(!!r && r.unreadable === true, "an answer that cannot be parsed is a stop");
});

// address validation happens before any lookup, with one sentence wherever it runs
check(addressProblem("GCOZHUGAOFLDE5YFVENNCBYUBUKB2FXOYNWX7DBT7E3G3QOODW6C2NJE") === null, "a valid account address passes the address check");
check(/has to start with G and be 56 characters/.test(addressProblem("G123") || ""), "a wrong shape is refused", String(addressProblem("G123")));
const BAD_SUM = "GCOZHUGAOFLDE5YFVENNCBYUBUKB2FXOYNWX7DBT7E3G3QOODW6C2NJD";
check(/checksum does not match/.test(addressProblem(BAD_SUM) || ""), "a wrong checksum is refused", String(addressProblem(BAD_SUM)));
check(/no destination address was given/.test(addressProblem("", "destination address") || ""), "an empty address is refused");
await withFetch(async () => { throw new Error("the ledger should not be asked"); }, async () => {
  const r = await destinationProblem(BAD_SUM);
  check(!!r && /checksum does not match/.test(r.reason), "a bad checksum never reaches the ledger", r ? r.reason.slice(0, 64) : "no sentence");
});

// the widget's copy has to say the same things, and run before it submits anything
for (const clause of [
  "has to start with G and be 56 characters of the base32 alphabet",
  "its checksum does not match the rest of it, which is what a mistyped character looks like",
  "has no account on testnet yet, so there is nothing to pay into",
  "exists but holds no ",
  "could not reach the ledger to check that the destination account exists",
  "when this page asked whether the destination account exists",
]) {
  check(embed.includes(clause), "the widget says: " + clause.slice(0, 48));
}
const guardAt = embed.indexOf("const destReason = await destProblemFor(dest);");
// the widget now goes through the page's own lock path, so the submit it must be guarded before is
// the shared one, not a copy of its own
const submitAt = embed.indexOf("PF.submitLock");
check(guardAt > 0 && submitAt > guardAt, "the widget checks the destination before it submits the lock");
check(!/submit\("lock"/.test(embed), "the widget no longer submits a lock through its own copy of the path");
check(/PF\.destinationProblem\(state\.answer\.terms\.dest/.test(send) && send.indexOf("PF.destinationProblem") < send.indexOf("PF.submitLock"),
  "the sender page checks the destination before it submits the lock");
check(peer.includes("export async function destinationProblem"), "the guard lives in the shared module");

/* The widget's stale state, which three separate readers saw: a channel that looked chosen before
 * anyone chose it, a fee line that kept saying it was still reading after the payment had settled,
 * and a claim that never said what landed. Each is a sentence or a state the source either has or
 * does not have, so each is checked here rather than trusted. */
const view = readFileSync(new URL("../staging/pf-view.js", here), "utf8");
const index = readFileSync(new URL("../staging/index.html", here), "utf8");
check(/\broute: null\b/.test(embed) && !/\broute: "bank"/.test(embed),
  "the widget starts with no channel picked");
check(/state\.quote = state\.feeKey === state\.amount && state\.route \?/.test(embed),
  "and publishes no fee for a channel nobody picked");
check(/no channel is picked yet/.test(view),
  "the lock hint says why it is shut before a channel is picked");
check(/data-recipient-balance/.test(view) && /data-recipient-balance/.test(index),
  "the recipient wallet's balance has a line on the page");
// The claim line is executed here, not matched as text: it once used a formatter that does not exist
// in the widget's scope, and the exception landed in the claim's catch, so a successful claim was
// reported as "claim refused". A sentence built from numbers has to run in a check.
let claimLine = null;
let claimThrew = null;
try {
  claimLine = claimSentence({ landed: 0.15, dest: DEST, hash: "4e75b6e79ab6ab3d21f7038726ed3cea64ce6fc316aa0f98e650e2c286daee84", balance: 0.25, tokenCode: "PFT" });
} catch (e) {
  claimThrew = e;
}
check(claimThrew === null, "the claim line builds without throwing", claimThrew ? String(claimThrew) : "");
check(!!claimLine && /claimed 0\.15 PFT/.test(claimLine) && /holds 0\.25 PFT/.test(claimLine),
  "and it says what landed and what the wallet holds", (claimLine || "").slice(0, 80));
let claimNoBalance = null;
try {
  claimNoBalance = claimSentence({ landed: 0.05, dest: DEST, hash: "ab12", balance: null, tokenCode: "PFT" });
} catch (e) { claimNoBalance = "threw: " + e; }
check(/could not be read/.test(claimNoBalance || ""), "and says so when the balance is not known", (claimNoBalance || "").slice(0, 80));
check(/claimSentence\(/.test(embed), "the widget calls that function instead of building the sentence inline");
check(embed.indexOf("await readFees();", embed.indexOf("async function claim(")) > 0,
  "and the fee read runs again for the next round instead of leaving the cards on reading");

/* A stalled connection is not a slow one. The reported screen was three cells on "reading..." and a
 * disabled button, with no end in sight, because the read they waited on had no deadline. */
check(/export function withDeadline\(/.test(peer), "the shared module bounds a read that never answers");
check(/const WALLET_WAIT_MS = \d+/.test(peer) && !/for \(let i = 0; i < 20/.test(peer),
  "the wallet setup has one budget for the whole wait, not twenty unbounded attempts");
check(/the wallet is saved in this browser: press Retry funding/.test(peer) || /The wallet is saved in this browser: press Retry funding/.test(peer),
  "and a wait that runs out says what the reader can do");
check(/\$\("fund"\)\.hidden = false;/.test(send), "the sender page puts Retry funding back when the wallet step fails");
check(/const FUND_BUDGET_MS = 45000/.test(send) && /Promise\.race\(\[createWalletWork\(note, live\), walletBudget\(\)\]/.test(send),
  "and the whole wallet step runs under that budget, not just one stage of it");
check(/let walletRuns = 0/.test(send) && /const live = \(\) => run === walletRuns/.test(send) && /if \(!live\(\)\) return;/.test(send),
  "and a run that has timed out cannot write over the sentence with a later progress line");
check(/walletRuns \+= 1;/.test(send), "the budget path closes the run it timed out, so the work behind it goes silent");
check(/let walletBusyRun = 0;/.test(send) && /if \(walletBusyRun === run\) \{ walletBusyRun = 0; state\.busy = false; \}/.test(send) && /finally \{\s*release\(\);/.test(send),
  "and the busy flag is released by the run that took it, on the timeout path too");
check(/withDeadline\(horizon\(\)\.loadAccount\(publicKey\), 20000/.test(peer), "the balance read has a deadline");
check((peer.match(/withDeadline\(horizon\(\)\.loadAccount/g) || []).length >= 3, "and so does every account read the wallet setup waits on");

console.log(failures === 0 ? "guard checks: all passed" : `guard checks: ${failures} failed`);
if (failures) process.exitCode = 1;
