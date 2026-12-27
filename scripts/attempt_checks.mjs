#!/usr/bin/env node
/* The rule that decides whether a signed-but-unanswered transaction landed.
 *
 * The rule is the whole point of this round, so it is checked branch by branch against a fake
 * history, without a network: a found hash decides it, and "not there" only decides it when the
 * transaction's own time limit has passed on confirmed ledgers AND the history searched reaches back
 * past the attempt. Everything else must stay unknown, because "unknown" is what keeps a button off.
 */
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../staging/pf-attempts.js", import.meta.url), "utf8");

// the module reads localStorage inside its functions; a plain map is enough to exercise the record
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

const mod = await import("data:text/javascript," + encodeURIComponent(src));
const { decideAttempt, recordAttempt, attemptsFor, openAttempts, settle } = mod;

let failed = 0;
function check(name, ok, detail) {
  if (ok) { console.log("ok    " + name); return; }
  failed += 1;
  console.log("FAIL  " + name + (detail ? ": " + detail : ""));
}

const NOW = 1_800_000_000;                     // seconds
const base = { id: "a1", side: "lock", contract: "C1", network: "net", hashes: ["aa"], maxTime: NOW, createdAt: NOW * 1000, state: "pending" };
const history = { latestLedger: 100, latestCloseTime: NOW + 60, earliestLedger: 128, earliestLedgerCloseTime: 1_600_000_000 };
const found = (successful) => ({ txs: { aa: { found: true, successful, ledger: 99 } }, history: null });
const absent = { txs: { aa: { found: false } }, history };

check("found and successful is landed", decideAttempt(base, found(true)).state === "landed");
check("found and failed is landed, not absent", decideAttempt(base, found(false)).state === "landed"
  && decideAttempt(base, found(false)).successful === false);
check("a failed transaction says it landed and failed",
  /landed, and failing is not the same as not landing/.test(decideAttempt(base, found(false)).why));

check("not found while the time limit is still ahead is unknown",
  decideAttempt(base, { txs: { aa: { found: false } }, history: { latestLedger: 100, latestCloseTime: NOW - 1, earliestLedger: 128, earliestLedgerCloseTime: 1_600_000_000 } }).state === "unknown");
check("not found with no time limit is unknown forever",
  decideAttempt(Object.assign({}, base, { maxTime: null }), { txs: { aa: { found: false } }, history }).state === "unknown");
check("not found with no time limit says why", /no time limit/.test(decideAttempt(Object.assign({}, base, { maxTime: null }), { txs: { aa: { found: false } }, history }).why));
check("not found with no history read is unknown",
  decideAttempt(base, { txs: { aa: { found: false } }, history: null }).state === "unknown");
check("not found with a hash that could not be asked about is unknown",
  decideAttempt(base, { txs: {}, history }).state === "unknown");
check("not found, time passed, history complete is absent",
  decideAttempt(base, { txs: { aa: { found: false } }, history }).state === "absent");
check("not found, time passed, history does not reach back is unknown",
  decideAttempt(base, { txs: { aa: { found: false } }, history: { latestLedger: 100, latestCloseTime: NOW + 60, earliestLedger: 900, earliestLedgerCloseTime: NOW + 30 } }).state === "unknown");
check("not found, time passed, oldest ledger undated is unknown",
  decideAttempt(base, { txs: { aa: { found: false } }, history: { latestLedger: 100, latestCloseTime: NOW + 60, earliestLedger: 900, earliestLedgerCloseTime: null } }).state === "unknown");
check("no hash at all is unknown", decideAttempt(Object.assign({}, base, { hashes: [] }), { txs: {}, history }).state === "unknown");
/* Every one of these is a field the rule needs and cannot have: not one of them may fall through to
 * "it did not land". A history that does not say how far back it reaches is not a complete history. */
const noEarliest = { latestLedger: 100, latestCloseTime: NOW + 60, earliestLedger: null, earliestLedgerCloseTime: 1_600_000_000 };
check("history with no earliest ledger is unknown, not absent",
  decideAttempt(base, { txs: { aa: { found: false } }, history: noEarliest }).state === "unknown");
const undatedEarliest = { latestLedger: 100, latestCloseTime: NOW + 60, earliestLedger: 128, earliestLedgerCloseTime: null };
check("history whose oldest ledger cannot be dated is unknown",
  decideAttempt(base, { txs: { aa: { found: false } }, history: undatedEarliest }).state === "unknown");
const noLatest = { latestLedger: 100, latestCloseTime: null, earliestLedger: 128, earliestLedgerCloseTime: 1_600_000_000 };
check("history with no newest close time is unknown",
  decideAttempt(base, { txs: { aa: { found: false } }, history: noLatest }).state === "unknown");
check("an attempt with no createdAt is unknown",
  decideAttempt(Object.assign({}, base, { createdAt: null }), { txs: { aa: { found: false } }, history }).state === "unknown");
check("a history that is an empty object is unknown",
  decideAttempt(base, { txs: { aa: { found: false } }, history: {} }).state === "unknown");

const two = Object.assign({}, base, { hashes: ["aa", "bb"] });
check("two hashes, one found, is landed",
  decideAttempt(two, { txs: { aa: { found: false }, bb: { found: true, successful: true, ledger: 5 } }, history }).state === "landed");
check("two hashes, one unreadable, stays unknown",
  decideAttempt(two, { txs: { aa: { found: false } }, history }).state === "unknown");
check("two hashes, both absent, is absent",
  decideAttempt(two, { txs: { aa: { found: false }, bb: { found: false } }, history }).state === "absent");

// what is written down, and where
/* The SDK's tx.hash() returns a Uint8Array, and Uint8Array.toString ignores its argument: a fake
 * that returned a hex string is exactly why the first version stored "32,84,116,..." and every
 * attempt stayed unknown for ever. This fake is the shape the SDK really returns. */
const prepared = { hash: () => new Uint8Array(32).fill(0xab), timeBounds: { minTime: "0", maxTime: String(NOW) } };
const rec = recordAttempt({ side: "lock", contract: "C1", network: "net", paymentId: null, quoteHash: "q", amount: 10, prepared });
check("the record keeps the transaction's own hash", rec.hashes[0] === "ab".repeat(32));
check("the record keeps the transaction's own time limit, not a deadline", rec.maxTime === NOW);
check("the record starts pending", rec.state === "pending");
check("the record is in storage, not only in memory",
  attemptsFor({ contract: "C1", network: "net" }).some((a) => a.id === rec.id));
check("a record for another contract or network is not this page's",
  attemptsFor({ contract: "C2", network: "net" }).length === 0
  && attemptsFor({ contract: "C1", network: "other" }).length === 0);
check("an open attempt is what blocks", openAttempts({ contract: "C1", network: "net" }).length === 1);
settle(rec.id, "absent", { why: "not there" });
check("a settled attempt stops blocking", openAttempts({ contract: "C1", network: "net" }).length === 0);
const noTime = recordAttempt({ side: "claim", contract: "C1", network: "net", paymentId: 7, prepared: { hash: () => new Uint8Array(32).fill(0xcd), timeBounds: { minTime: "0", maxTime: "0" } } });
check("a transaction with no time limit is stored as having none", noTime.maxTime === null);
check("a claim is filtered by side",
  openAttempts({ contract: "C1", network: "net", side: "claim" }).length === 1
  && openAttempts({ contract: "C1", network: "net", side: "lock" }).length === 0);

/* The whole rule depends on the hash that is written down being the 64 hex characters Horizon
 * accepts. This drives resolveAttempts against a fake Horizon and reads the URL it asked for. */
const asked = [];
globalThis.fetch = async (url) => {
  asked.push(String(url));
  if (String(url).includes("/transactions/")) return { status: 404, ok: false, json: async () => ({}) };
  if (String(url).endsWith("/")) return { status: 200, ok: true, json: async () => ({ history_latest_ledger: 100, history_latest_ledger_closed_at: new Date((NOW + 60) * 1000).toISOString(), history_elder_ledger: 128 }) };
  if (String(url).includes("/ledgers/")) return { status: 200, ok: true, json: async () => ({ closed_at: new Date(1_600_000_000 * 1000).toISOString() }) };
  return { status: 500, ok: false, json: async () => ({}) };
};
const rec2 = recordAttempt({ side: "lock", contract: "C9", network: "net", prepared: { hash: () => new Uint8Array(32).fill(0x5a), timeBounds: { minTime: "0", maxTime: String(NOW) } } });
check("the stored hash is 64 hex characters", /^[0-9a-f]{64}$/.test(rec2.hashes[0]), rec2.hashes[0]);
const res = await mod.resolveAttempts({ contract: "C9", network: "net", horizon: "https://horizon.example" });
const txAsk = asked.find((u) => u.includes("/transactions/")) || "";
check("Horizon is asked about that exact hash",
  txAsk.endsWith("/transactions/" + rec2.hashes[0]), txAsk);
check("the URL Horizon is asked for carries 64 hex, not a decimal list",
  /\/transactions\/[0-9a-f]{64}$/.test(txAsk), txAsk);
check("an unanswered attempt with a passed time limit and complete history resolves to absent",
  res.absent.length === 1 && res.open.length === 0, JSON.stringify(res.open.map((a) => a.hashes)));

/* The gates are only worth anything on the control they belong to. A gate that was pasted onto the
 * lock button instead of the claim button reads as "done" in a source grep for the field name, so
 * these read the expressions themselves and the view state that carries them. */
const embedSrc = readFileSync(new URL("../staging/payoutfirst-embed.js", import.meta.url), "utf8");
const viewSrc = readFileSync(new URL("../staging/pf-view.js", import.meta.url), "utf8");
const blockOf = (src, startMarker, endMarker) => {
  const i = src.indexOf(startMarker);
  if (i < 0) return "";
  const j = src.indexOf(endMarker, i);
  return j < 0 ? src.slice(i, i + 400) : src.slice(i, j);
};
const canLockBlock = blockOf(embedSrc, "const canLock = walletsReady()", "const canClaim");
const canClaimBlock = blockOf(embedSrc, "const canClaim = held()", "view.update({");
check("the lock button is held off by an unanswered lock", /!state\.openAttempt/.test(canLockBlock));
check("the lock button is NOT held off by a claim or a reclaim",
  !/openClaim/.test(canLockBlock) && !/openReclaim/.test(canLockBlock), canLockBlock);
check("the claim button is held off by an unanswered claim",
  /!state\.openClaim/.test(canClaimBlock), canClaimBlock);
check("the claim button is held off by an unanswered reclaim",
  /!state\.openReclaim/.test(canClaimBlock), canClaimBlock);
check("the view state carries the unanswered reclaim",
  /reclaimUnknown: !!state\.openReclaim/.test(embedSrc));
check("the reclaim button's own disabled condition reads it",
  /reclaimBtn\.disabled = state\.busy \|\| state\.phase !== "expired" \|\| !!state\.reclaimUnknown/.test(viewSrc));

/* The same question asked through the reader that talks to Horizon: a response that simply does not
 * carry the coverage field, and a coverage request that fails, must both leave the attempt unknown. */
const askWith = async (root, ledgerStatus) => {
  const seen = [];
  globalThis.fetch = async (url) => {
    seen.push(String(url));
    if (String(url).includes("/transactions/")) return { status: 404, ok: false, json: async () => ({}) };
    if (String(url).endsWith("/")) return { status: 200, ok: true, json: async () => root };
    if (String(url).includes("/ledgers/")) return ledgerStatus === 200
      ? { status: 200, ok: true, json: async () => ({ closed_at: new Date(1_600_000_000 * 1000).toISOString() }) }
      : { status: ledgerStatus, ok: false, json: async () => ({}) };
    return { status: 500, ok: false, json: async () => ({}) };
  };
  return seen;
};
const fresh = (contract) => recordAttempt({ side: "lock", contract, network: "net", prepared: { hash: () => new Uint8Array(32).fill(0x11), timeBounds: { minTime: "0", maxTime: String(NOW) } } });

await askWith({ history_latest_ledger: 100, history_latest_ledger_closed_at: new Date((NOW + 60) * 1000).toISOString() }, 200);
fresh("CA");
const noField = await mod.resolveAttempts({ contract: "CA", network: "net", horizon: "https://horizon.example" });
check("a Horizon root without history_elder_ledger leaves the attempt unknown",
  noField.unknown.length === 1 && noField.absent.length === 0 && noField.open.length === 1,
  JSON.stringify({ u: noField.unknown.length, a: noField.absent.length }));

await askWith({ history_latest_ledger: 100, history_latest_ledger_closed_at: new Date((NOW + 60) * 1000).toISOString(), history_elder_ledger: 128 }, 500);
fresh("CB");
const failedElder = await mod.resolveAttempts({ contract: "CB", network: "net", horizon: "https://horizon.example" });
check("a failed request for the history's oldest ledger leaves the attempt unknown",
  failedElder.unknown.length === 1 && failedElder.absent.length === 0 && failedElder.open.length === 1,
  JSON.stringify({ u: failedElder.unknown.length, a: failedElder.absent.length }));

await askWith({ history_latest_ledger: 100, history_latest_ledger_closed_at: new Date((NOW + 60) * 1000).toISOString(), history_elder_ledger: null }, 200);
fresh("CC");
const nullElder = await mod.resolveAttempts({ contract: "CC", network: "net", horizon: "https://horizon.example" });
check("history_elder_ledger null leaves the attempt unknown",
  nullElder.unknown.length === 1 && nullElder.absent.length === 0, JSON.stringify({ u: nullElder.unknown.length, a: nullElder.absent.length }));

await askWith({ history_latest_ledger: 100, history_latest_ledger_closed_at: new Date((NOW + 60) * 1000).toISOString(), history_elder_ledger: 128 }, 200);
fresh("CD");
const good = await mod.resolveAttempts({ contract: "CD", network: "net", horizon: "https://horizon.example" });
check("a complete history still reaches absent",
  good.absent.length === 1 && good.unknown.length === 0, JSON.stringify({ u: good.unknown.length, a: good.absent.length }));

/* The flag a send raises is released only by the verdict on that same attempt: absent releases it,
 * unknown keeps it, another attempt's verdict keeps it, and a landed one keeps it too. */
const { stillHeld } = mod;
const A = { id: "a1", state: "absent" };
const P = { id: "a1", state: "pending" };
const L = { id: "a1", state: "landed" };
const OTHER = { id: "a2", state: "absent" };
check("the same attempt, proved not to have landed, releases the flag", stillHeld("a1", A) === false);
check("an unresolved attempt keeps the flag", stillHeld("a1", P) === true);
check("a verdict about another attempt keeps the flag", stillHeld("a1", OTHER) === true);
check("a landed attempt keeps the flag: no second lock for that payment", stillHeld("a1", L) === true);
// the ledger answered and the transaction failed there: the verdict is known, and nothing was locked
const LF = { id: "a1", state: "landed", successful: false };
check("a landed attempt the ledger says failed releases the flag", stillHeld("a1", LF) === false);
check("a landed attempt the ledger says succeeded keeps it", stillHeld("a1", { id: "a1", state: "landed", successful: true }) === true);
check("no verdict at all keeps the flag", stillHeld("a1", null) === true);
check("an attempt with no id of its own is not released by any verdict", stillHeld(null, A) === true);
check("send.js releases the flag only through that rule",
  /!AT\.stillHeld\(state\.lockUnknownFor, last\)/.test(readFileSync(new URL("../staging/send.js", import.meta.url), "utf8")));
check("send.js raises the flag against the attempt it wrote down",
  /state\.lockUnknownFor = mine \? mine\.id : null;/.test(readFileSync(new URL("../staging/send.js", import.meta.url), "utf8")));

/* The network's answer about one transaction: NOT_FOUND is not a failure, and calling it one is how
 * a first transaction that is still on its way gets a second one built beside it. */
const { verdictOfGetTransaction, storageProblem } = mod;
check("SUCCESS is landed and successful", verdictOfGetTransaction("SUCCESS").state === "landed"
  && verdictOfGetTransaction("SUCCESS").successful === true);
check("FAILED is landed and failed, which is not unknown",
  verdictOfGetTransaction("FAILED").state === "landed" && verdictOfGetTransaction("FAILED").successful === false);
check("NOT_FOUND is unknown, never landed", verdictOfGetTransaction("NOT_FOUND").state === "unknown");
check("an empty or missing status is unknown", verdictOfGetTransaction("").state === "unknown"
  && verdictOfGetTransaction(null).state === "unknown" && verdictOfGetTransaction(undefined).state === "unknown");

/* Storage that cannot be written is not a record: the attempt must refuse to exist rather than let a
 * signature happen with nothing written down. */
const goodStore = globalThis.localStorage;
globalThis.localStorage = { getItem: () => null, setItem: () => { throw new Error("quota"); }, removeItem: () => {} };
let threw = null;
try { recordAttempt({ side: "lock", contract: "CS", network: "net", prepared: { hash: () => new Uint8Array(32).fill(1), timeBounds: { minTime: "0", maxTime: "1" } } }); }
catch (e) { threw = e; }
check("a store that refuses the write makes the attempt refuse to exist", !!threw);
check("and the page is told storage is the problem", !!storageProblem());

globalThis.localStorage = { getItem: () => "{not json", setItem: () => {}, removeItem: () => {} };
const corrupt = attemptsFor({ contract: "CS", network: "net" });
check("a store that cannot be read is not read as an empty one", corrupt.length === 0 && !!storageProblem());
globalThis.localStorage = goodStore;

/* The tab that has not read the record yet, and the tab where another one wrote it, are both cases
 * where the lock button must not be offered. */
const sendNow = readFileSync(new URL("../staging/send.js", import.meta.url), "utf8");
check("the lock waits until this tab has read the written-down attempts",
  /if \(!state\.attemptsKnown \|\| AT\.storageProblem\(\)\)/.test(sendNow)
  && /state\.attemptsKnown = true;/.test(sendNow));
check("a send written down in another tab reaches this one",
  /window\.addEventListener\("storage"/.test(sendNow) && /refreshAttempts\(\)\.catch/.test(sendNow));
check("the peer never settles a NOT_FOUND as landed",
  /verdictOfGetTransaction\(got\.status\)/.test(readFileSync(new URL("../staging/pf-peer.js", import.meta.url), "utf8"))
  && !/if \(got\.status !== "SUCCESS"\) \{/.test(readFileSync(new URL("../staging/pf-peer.js", import.meta.url), "utf8")));

console.log(failed ? failed + " check(s) failed" : "all attempt checks passed");
process.exit(failed ? 1 : 0);
