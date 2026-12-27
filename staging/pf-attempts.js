/* A transaction this page signed and could not confirm.
 *
 * A send whose answer never came leaves the page unable to say whether anything reached the network,
 * and a second press in that state can make a second payment. A flag in memory cannot answer the
 * question and does not survive a reload, so the attempt itself is written down here, before the
 * signature, and stays written until the ledger can answer it.
 *
 * What is written:
 *   hash       the transaction's own hash. A Stellar transaction hash covers the transaction body,
 *              not its signatures, so the value computed before signing is the hash the network
 *              answers with. Every hash this attempt could have been sent as is kept, and none of
 *              them is decided until all of them are.
 *   maxTime    the transaction's own time limit (timebounds maxTime), the one the network enforces.
 *              Not the payment's deadline, not the browser clock: those answer other questions.
 *   network, contract, side, paymentId, quoteHash, amount   what the attempt was for, so a record
 *              left behind by another build or another contract is not mistaken for this one.
 *
 * What may be concluded, and only this (decideAttempt):
 *   found in the ledger's history  -> it landed. SUCCESS means it landed and worked; FAILED means it
 *                                     landed and failed, which is not "it did not land".
 *   not found, and only then       -> it did not land, and only when BOTH hold: a confirmed ledger has
 *                                     closed after the transaction's own maxTime, and the history
 *                                     that was searched reaches back past the attempt and is current.
 *   anything else                  -> unknown, and unknown keeps the controls off. A timeout, one
 *                                     NOT FOUND, a successful read of something else, a changed
 *                                     sequence or a few more ledgers never decide it.
 */

const KEY = "pf.attempts.v1";
const KEEP = 40;

/* Storage that cannot be read is not storage with nothing in it. The difference is the whole guard:
 * "no attempts" is what lets a button open, so a broken read has to be said out loud and has to hold
 * the controls, never be mistaken for a clean slate. */
let STORAGE_PROBLEM = null;
export function storageProblem() { return STORAGE_PROBLEM; }

function readAll() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "[]");
    if (!Array.isArray(raw)) throw new Error("the record is not a list");
    return raw.filter((a) => a && Array.isArray(a.hashes));
  } catch (e) {
    STORAGE_PROBLEM = "this browser's storage could not be read, so this page cannot tell whether a send of yours is still unanswered. Nothing here will open a button until it can be read again.";
    return [];
  }
}

function writeAll(list) {
  // An attempt that is still open is never trimmed: it is the only record that a send may be in
  // flight, and dropping it would quietly release the control it holds.
  const open = list.filter((a) => a.state === "pending");
  const closed = list.filter((a) => a.state !== "pending").slice(-Math.max(0, KEEP - open.length));
  const body = JSON.stringify(open.concat(closed));
  try {
    localStorage.setItem(KEY, body);
    // written and read back: a store that silently drops the write is the same as no store at all,
    // and this record is the only thing standing between a reader and a second send
    if (localStorage.getItem(KEY) !== body) throw new Error("the write did not stay");
  } catch (e) {
    STORAGE_PROBLEM = "this browser's storage refused the record of this send. Nothing will be signed here until it can be written, because an attempt that is not written down cannot be checked afterwards.";
  }
}

function update(id, patch) {
  const list = readAll();
  const i = list.findIndex((a) => a.id === id);
  if (i < 0) return null;
  list[i] = Object.assign({}, list[i], patch, { updatedAt: Date.now() });
  writeAll(list);
  return list[i];
}

/* Written before the signature. If nothing can be computed the attempt is still written, with no
 * hash, because "there is an attempt and this page cannot name it" also blocks the controls: the
 * alternative is a page that forgets it pressed something. */
/* The SDK answers tx.hash() with a Uint8Array, and Uint8Array.toString ignores its argument: it
 * returns "32,84,116,...", not hex. Asking Horizon about that string is a 400, which this module
 * reads as "not answered yet", so every attempt would have stayed unknown for ever. Hex is built
 * byte by byte, and anything that is not a 64-character hash is refused rather than stored. */
function hexOf(bytes) {
  try { return Array.from(bytes || []).map((b) => Number(b).toString(16).padStart(2, "0")).join(""); }
  catch (e) { return null; }
}
const isHash = (h) => typeof h === "string" && /^[0-9a-f]{64}$/.test(h);

export function recordAttempt({ side, contract, network, paymentId, quoteHash, amount, prepared }) {
  let hash = null;
  try { const h = hexOf(prepared.hash()); hash = isHash(h) ? h : null; } catch (e) { hash = null; }
  const tb = prepared && prepared.timeBounds ? prepared.timeBounds : null;
  const maxTime = tb && tb.maxTime !== undefined && tb.maxTime !== null ? Number(tb.maxTime) : null;
  const attempt = {
    id: (hash || "unhashed") + ":" + Date.now() + ":" + Math.floor(Math.random() * 1e6),
    side: String(side || "unknown"),
    contract: String(contract || ""),
    network: String(network || ""),
    paymentId: paymentId === undefined || paymentId === null ? null : String(paymentId),
    quoteHash: quoteHash || null,
    amount: amount === undefined ? null : amount,
    hashes: hash ? [hash] : [],
    maxTime: Number.isFinite(maxTime) && maxTime > 0 ? maxTime : null,
    createdAt: Date.now(),
    state: "pending",
    why: "nothing has been read back yet",
  };
  const list = readAll(); list.push(attempt); writeAll(list);
  // fail-closed at the only moment it can be: this runs before the signature, so refusing here
  // means nothing is signed without a record that can be checked later
  if (STORAGE_PROBLEM) throw new Error(STORAGE_PROBLEM);
  return attempt;
}

export function attemptsFor({ contract, network, side }) {
  return readAll().filter((a) =>
    (!contract || a.contract === contract) && (!network || a.network === network) && (!side || a.side === side));
}

export function openAttempts(filter) {
  return attemptsFor(filter || {}).filter((a) => a.state === "pending");
}

export function settle(id, state, extra) {
  return update(id, Object.assign({ state }, extra || {}));
}

/* The rule, alone and pure, so a check can drive every branch without a network. */
export function decideAttempt(attempt, seen) {
  const txs = (seen && seen.txs) || {};
  const history = (seen && seen.history) || null;
  const hashes = (attempt && attempt.hashes) || [];
  if (!hashes.length) return { state: "unknown", why: "this attempt was written down without a transaction hash, so nothing can be matched to it" };
  const missing = hashes.filter((h) => !txs[h]);
  if (missing.length) return { state: "unknown", why: "the history could not be asked about this attempt's hash" };
  const found = hashes.filter((h) => txs[h] && txs[h].found);
  if (found.length) {
    const tx = txs[found[0]];
    return { state: "landed", hash: found[0], successful: !!tx.successful, ledger: tx.ledger || null,
      why: tx.successful
        ? "the transaction is in the ledger and it succeeded"
        : "the transaction is in the ledger and it failed: it landed, and failing is not the same as not landing" };
  }
  const maxTime = Number(attempt.maxTime);
  if (!Number.isFinite(maxTime) || maxTime <= 0) {
    return { state: "unknown", why: "the transaction carries no time limit this page can check, so nothing can prove it will never land" };
  }
  if (!history) return { state: "unknown", why: "the ledger's own history could not be read" };
  // Coverage has to be proved, never assumed. Every field below is a fact that must be present and
  // readable; a missing field used to skip its test, and skipping every test ended in "it did not
  // land", which is the one conclusion this rule must never reach without evidence.
  const latestClose = Number(history.latestCloseTime);
  if (!Number.isFinite(latestClose) || latestClose <= 0) {
    return { state: "unknown", why: "the newest ledger's closing time could not be read, so nothing shows the transaction's time limit has passed" };
  }
  if (!(latestClose > maxTime)) {
    return { state: "unknown", why: "no confirmed ledger has closed after this transaction's own time limit yet" };
  }
  const createdAt = Number(attempt.createdAt);
  if (!Number.isFinite(createdAt) || createdAt <= 0) {
    return { state: "unknown", why: "this attempt does not say when it was written down, so it cannot be shown to fall inside the history that was searched" };
  }
  const earliest = Number(history.earliestLedger);
  if (!Number.isFinite(earliest) || earliest <= 0) {
    return { state: "unknown", why: "the history did not say how far back it reaches, so it cannot be shown to cover this attempt" };
  }
  const earliestClose = Number(history.earliestLedgerCloseTime);
  if (!Number.isFinite(earliestClose) || earliestClose <= 0) {
    return { state: "unknown", why: "the oldest ledger the history still holds could not be dated, so its coverage cannot be shown" };
  }
  if (earliestClose > Math.floor(createdAt / 1000)) {
    return { state: "unknown", why: "the history that can be searched no longer reaches back to this attempt" };
  }
  return { state: "absent", why: "the transaction's own time limit has passed on confirmed ledgers, the history searched reaches back past the attempt, and it is not there" };
}

/* Read the answer from the ledger's history. Horizon keeps failed transactions too, which is the
 * whole point: a failed attempt landed, and a source that dropped them would answer "not here" for a
 * transaction that did land. */
export async function resolveAttempts({ contract, network, horizon }) {
  const pending = openAttempts({ contract, network });
  if (!pending.length) return { open: [], landed: [], absent: [], unknown: [] };
  const getJson = async (url) => {
    try {
      const res = await fetch(url, { cache: "no-store" });
      if (res.status === 404) return { status: 404 };
      if (!res.ok) return { status: res.status };
      return { status: 200, body: await res.json() };
    } catch (e) { return { status: 0 }; }
  };
  let history = null;
  const readHistory = async () => {
    const root = await getJson(horizon + "/");
    if (root.status !== 200) return null;
    const latest = Number(root.body.history_latest_ledger || 0);
    if (!latest) return null;
    let latestCloseTime = Date.parse(root.body.history_latest_ledger_closed_at || "");
    if (!Number.isFinite(latestCloseTime)) {
      const head = await getJson(horizon + "/ledgers/" + latest);
      if (head.status !== 200) return null;
      latestCloseTime = Date.parse(head.body.closed_at || "");
    }
    if (!Number.isFinite(latestCloseTime)) return null;
    const earliest = Number(root.body.history_elder_ledger || 0) || null;
    let earliestCloseTime = null;
    if (earliest) {
      const el = await getJson(horizon + "/ledgers/" + earliest);
      if (el.status === 200) earliestCloseTime = Date.parse(el.body.closed_at || "");
    }
    return { latestLedger: latest, latestCloseTime: Math.floor(latestCloseTime / 1000), earliestLedger: earliest, earliestLedgerCloseTime: Number.isFinite(earliestCloseTime) ? Math.floor(earliestCloseTime / 1000) : null };
  };
  const out = { open: [], landed: [], absent: [], unknown: [] };
  for (const a of pending) {
    const txs = {};
    for (const h of a.hashes) {
      const res = await getJson(horizon + "/transactions/" + h);
      if (res.status === 200) txs[h] = { found: true, successful: !!res.body.successful, ledger: Number(res.body.ledger) || null };
      else if (res.status === 404) txs[h] = { found: false };
      // any other answer is not evidence either way: leave this hash unread
    }
    if (!a.hashes.some((h) => txs[h] && txs[h].found) && !history) history = await readHistory();
    const verdict = decideAttempt(a, { txs, history });
    if (verdict.state === "unknown") { update(a.id, { why: verdict.why }); out.unknown.push(a); }
    else { settle(a.id, verdict.state, verdict); (verdict.state === "landed" ? out.landed : out.absent).push(a); }
  }
  out.open = openAttempts({ contract, network });
  return out;
}

/* What the network's answer about one transaction means. NOT_FOUND after any amount of waiting is
 * not a failure and not a landing: it is the absence of an answer, and treating it as "landed and
 * failed" is how a first transaction that is still on its way gets a second one built beside it. */
export function verdictOfGetTransaction(status) {
  const s = String(status == null ? "" : status);
  if (s === "SUCCESS") return { state: "landed", successful: true };
  if (s === "FAILED") return { state: "landed", successful: false };
  return { state: "unknown" };
}

/* Whether a flag raised by a send whose answer never came still holds its control.
 *
 * It is cleared only by the answer to that same attempt: the flag was raised for one written-down
 * attempt, and a verdict about any other attempt (or no verdict at all) leaves it holding. A landed
 * attempt keeps it holding too: the lock did happen, so a second lock for that payment is the one
 * thing the button must not offer. Absent is the only verdict that releases it. */
export function stillHeld(flagFor, lastAttempt) {
  if (!lastAttempt) return true;
  if (lastAttempt.state === "pending") return true;
  // the ledger answered and the transaction failed there: nothing was locked or settled, so the
  // verdict is known and the control must follow it instead of going on saying it has no answer
  if (lastAttempt.state === "landed" && lastAttempt.successful === false) return false;
  // a flag that does not name the attempt it belongs to cannot be matched to any verdict, so nothing
  // releases it: fail-closed beats a button that opens on a guess
  if (!flagFor || lastAttempt.id !== flagFor) return true;
  return lastAttempt.state !== "absent";
}

/* What the page says while an attempt is unresolved, and what it says once it is answered. The
 * reader has to be able to see why a button is off and what would turn it back on; a dead control
 * with no sentence is the thing this round exists to remove. */
export function attemptSentence(attempt) {
  const h = attempt.hashes && attempt.hashes[0] ? attempt.hashes[0] : null;
  const what = attempt.side === "lock" ? "lock" : attempt.side === "claim" ? "claim" : attempt.side === "reclaim" ? "reclaim" : "transaction";
  const link = h ? " Transaction: " + h + "." : "";
  if (!attempt.maxTime) {
    // There is no control here that releases this by hand, and a sentence that offered one would be
    // describing a button that does not exist. What exists is the payment's status, which is
    // read-only, and a different wallet if the reader needs to send again.
    return "A " + what + " was signed here and its answer never came, and that transaction carries no time limit this page can read. Nothing can prove it will never land, so this page will not decide it, and there is no button here that releases it by hand. Read the payment's status on the track page, which only reads: if the " + what + " is not there, the honest way forward is a fresh wallet rather than a second press from this one." + link;
  }
  return "A " + what + " was signed here and its answer never came. It stays written down across reloads, and the button stays off until the ledger answers: either the transaction is found (it landed), or its own time limit has passed on confirmed ledgers and the history searched covers the whole time it could have landed in and does not contain it. Until one of those is true, this is unknown, not safe." + link;
}

export function resolutionSentence(attempt) {
  const h = attempt.hashes && attempt.hashes[0] ? attempt.hashes[0] : "";
  if (attempt.state === "landed") {
    return "The " + attempt.side + " this page could not confirm is in the ledger" + (attempt.successful === false ? ", and it failed there: it landed, so nothing was left unsent." : " and it succeeded.") + (h ? " Transaction: " + h + "." : "");
  }
  if (attempt.state === "absent") {
    return "The " + attempt.side + " this page could not confirm did not land: its own time limit has passed on confirmed ledgers and the history searched covers the whole time it could have landed in. Nothing was sent by that press, and the button is open again." + (h ? " Transaction: " + h + "." : "");
  }
  return "";
}
