import * as PF from "./pf-peer.js";
import { shortfall } from "./pf-guard.js";
import { stroopsFromAmount } from "./pf-units.js";
import { statusLabel, statusLine } from "./pf-view.js";
import * as AT from "./pf-attempts.js";

const $ = (id) => document.getElementById(id);
const say = (el, text, tone) => { el.textContent = text; if (tone) el.setAttribute("data-tone", tone); else el.removeAttribute("data-tone"); };
const LS_REQUEST = "pf.peer.request";
/* One drip per address, and the faucet answers a second ask with 429: this browser remembers which
 * addresses it has already had a drip for, so the page can stop offering a button that cannot work. */
const LS_DRIPPED = "pf.peer.dripped.";
const LS_PAYMENT = "pf.peer.payment";

const state = {
  clockUnknown: false,
  wallet: null,
  keypair: null,
  request: null,
  answer: null,
  payment: null,
  busy: false,
  // set when a lock's send never answered, for this session only. What actually holds the controls
  // off is the written-down attempt below: a flag in memory does not survive a reload, and a
  // successful read of something else does not answer whether this lock landed
  lockUnknown: false,
  // the written-down lock attempt this browser cannot answer yet, or null
  openLock: null,
  // the same for a reclaim: a reclaim whose answer never came must not leave its button lit
  openReclaim: null,
  // the answer log has already been told how that attempt ended, so a poll does not repeat it
  saidAttempt: null,
  // the page's own reasons for keeping the lock button off, kept here so one painter owns the button
  lockBlocked: true,
  // which written-down attempt raised lockUnknown, so only that attempt's verdict can clear it
  lockUnknownFor: null,
  // false until this tab has read the written-down attempts: a tab that has not looked yet cannot
  // say that nothing is in flight, so it does not offer a lock
  attemptsKnown: false,
  // the interval that watches an unanswered attempt, started when one appears rather than at load
  attemptPoll: null,
  poll: null,
};

/* A payment that has settled ends the round. A request made from this wallet afterwards is refused
 * when its answer comes back, because the payment this page is carrying is already done, and the
 * reader finds that out after doing the work. The button that makes a request stays off instead, and
 * the card says what to press. */
const SETTLED = ["CLAIMED", "RECLAIMED"];
const settledPayment = () => !!state.payment && SETTLED.includes(String(state.payment.status || ""));

/* Three states, not two. This page carries a payment id from the moment it loads, and whether that
 * payment is still open is read from the chain afterwards: until that read lands the page does not
 * know, and "does not know" is not "allowed". A button that starts enabled and is turned off when the
 * answer arrives has already offered a request for a round that is over. */
const STATUSES = ["LOCKED", "EXPIRED"].concat(SETTLED);
const statusKnown = () => !state.payment || (!!state.payment.status && STATUSES.includes(String(state.payment.status)));
const requestAllowed = () => !!state.wallet && statusKnown() && !settledPayment();

/* The request card's gate and the sentence next to it, in one place. Both depend on state.payment,
 * and that status is read from the chain after the first paint: a gate set once at load stayed open on
 * a payment that had already settled, because nothing ran again when the read landed. */
function paintRequestGate() {
  if ($("make")) $("make").disabled = !requestAllowed();
  sayRequestState();
}
function sayRequestState() {
  if (!$("req-log")) return;
  if (!state.wallet) { say($("req-log"), "waiting for a wallet"); return; }
  if (!statusKnown()) {
    // the read failed rather than being in flight: say which one it is, because one of them ends and
    // the other needs the reader to do something
    say($("req-log"), state.statusUnread
      ? "payment #" + state.payment.id + "'s status could not be read from the contract, so this page will not offer another request yet: it asks again every few seconds. Nothing here has changed, and the payment card below says what the last answer was."
      : "reading payment #" + state.payment.id + "'s status from the contract before this page offers another request: the button stays off until the answer is in.");
    return;
  }
  if (settledPayment()) {
    say($("req-log"), "payment #" + state.payment.id + " " + statusLine(state.payment.status) + ", so this round is finished. Press Start a new round below before making another request: a new request from this wallet would be refused when its answer came back.");
    return;
  }
  say($("req-log"), "ready for a new request");
}


function card(id, st) {
  const el = $(id);
  if (el) el.setAttribute("data-state", st);
}

const fmtTime = (unix) => (!unix ? "—" : new Date(unix * 1000).toLocaleString(undefined, { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "short" }));

/* The escrow's clock, read twice before this page gives up on it.
 *
 * The deadline and the reclaim window are the escrow's, so this page measures the skew against the
 * contract rather than assuming the browser is right. One failed read is retried; if both fail the
 * page says so, because a browser clock standing in for the contract's is a guess about the one
 * thing that decides whether a button should be offered. */
async function readContractClock() {
  for (let i = 0; i < 2; i++) {
    try {
      const now = await PF.contractNow();
      state.clockSkew = now - Math.floor(Date.now() / 1000);
      state.clockUnknown = false;
      return now;
    } catch (e) { /* the second try is the retry */ }
  }
  state.clockUnknown = true;
  return null;
}

function countdown(unix) {
  // The deadline is the escrow's, so the countdown has to be measured on the escrow's clock. When
  // that clock could not be read the skew is zero and this arithmetic silently becomes the reader's
  // own clock, which reads as certainty: say the time is unverified and show no number instead.
  if (state.clockUnknown) return "time not verified";
  const left = Math.round(unix - (Date.now() / 1000 + (state.clockSkew || 0)));
  if (!isFinite(left)) return "";
  if (left <= 0) return "passed";
  const m = Math.floor(left / 60), s = left % 60;
  return m > 0 ? "in " + m + "m " + s + "s" : "in " + s + "s";
}

/* a deadline is not a fixed string: the countdown beside it has to move, or a page left open says
   "in 4m 12s" an hour later */
function setCountdown(el, unix, prefix, settled) {
  if (!el) return;
  el.dataset.unix = String(unix || "");
  el.dataset.prefix = prefix || "";
  el.dataset.settled = settled ? "1" : "";
  el.textContent = (prefix || "") + (settled || !unix ? "" : " (" + countdown(unix) + ")");
}
setInterval(function () {
  Array.prototype.forEach.call(document.querySelectorAll("[data-unix]"), function (el) {
    const unix = Number(el.dataset.unix);
    if (!unix) return;
    el.textContent = (el.dataset.prefix || "") + (el.dataset.settled ? "" : " (" + countdown(unix) + ")");
  });
}, 1000);

/* One sentence for a request that is past its deadline, whether the page was loaded after it
   expired or it expired while the page sat open. The same words in both places, or a page left
   open keeps saying "request open" about a request the contract will refuse. */
function expiredRequestLine(req) {
  return "the request you made expired at " + fmtTime(req.deadline) + ": the contract refuses a lock whose deadline has passed, so this link can no longer be paid. Create a new request.";
}

/* a log line that carries a countdown has to keep counting: it is written once and then stays on
   screen, so the parenthetical is rewritten in place, and only while that same sentence is the one
   showing. A line that was replaced by another message stops being rewritten. */
function paintLog(el) {
  const unix = Number(el.dataset.tickUnix);
  const mark = el.dataset.tickMark || "";
  if (!unix || !mark) return;
  const text = el.textContent || "";
  if (text.indexOf(mark) !== 0) { delete el.dataset.tickUnix; delete el.dataset.tickMark; return; }
  el.textContent = text.replace(/\(in [^)]*\)/, "(" + countdown(unix) + ")");
}
function tickLog(el, unix, mark) {
  if (!el || !unix || !mark) return;
  el.dataset.tickUnix = String(unix);
  el.dataset.tickMark = String(mark);
  paintLog(el);
}
setInterval(function () {
  Array.prototype.forEach.call(document.querySelectorAll("[data-tick-unix]"), paintLog);
  // a request can run out while this page is open. The line that says it is open has to stop saying
  // that the moment it does, with the sentence a page loaded after the deadline would show.
  if (state.request && Number(state.request.deadline) && state.requestLive && !state.clockUnknown) {
    const now = Math.floor(Date.now() / 1000) + (state.clockSkew || 0);
    if (Number(state.request.deadline) <= now) {
      state.requestLive = false;
      say($("req-log"), expiredRequestLine(state.request), "bad");
    }
  }
}, 1000);

/* ------------------------------------------------------------------ wallet */

async function showWallet() {
  if (!state.wallet) { $("addr").textContent = "no wallet yet"; $("wallet-kv").hidden = true; return; }
  $("addr").textContent = state.wallet.publicKey;
  $("wallet-kv").hidden = false;
  // an empty cell is not an answer: say the balance is being read, and say when the read failed
  $("w-xlm").textContent = "reading...";
  $("w-pft").textContent = "reading...";
  $("w-line").textContent = "reading...";
  try {
    const b = await PF.balanceOf(state.wallet.publicKey);
    $("w-xlm").textContent = b.missing ? "not on chain yet" : b.xlm.toFixed(2);
    $("w-pft").textContent = b.missing ? "—" : b.pft.toFixed(7).replace(/0+$/, "").replace(/\.$/, "");
    $("w-line").textContent = b.trustline ? "yes" : "no";
    // The ready line is a claim about the balance, so it is written again with the balance just read.
    // It used to be one sentence from the moment the wallet was funded, and it kept saying the wallet
    // held what it held then: after a lock spent the quoted amount the page still offered the old
    // number to lock with. Only that one line is rewritten; every other sentence in this log stands.
    const walletLog = $("wallet-log");
    if (walletLog && /^ready: .* PFT to lock with$/.test(String(walletLog.textContent || ""))) {
      walletLog.textContent = Number(b.pft) > 0
        ? "ready: " + b.pft.toFixed(7).replace(/0+$/, "").replace(/\.$/, "") + " PFT to lock with"
        : "ready: this wallet holds 0 " + PF.CFG.tokenCode + " now, so there is nothing left to lock with: the lock spent what it quoted. Start a new round for a fresh wallet, or reclaim this payment.";
    }
    // A wallet that holds no PFT cannot lock anything, and the retry that fixes it was only offered
    // in the session that made the wallet: a reload left a wallet with nothing to lock and no
    // button to ask for more. The retry stays while the balance is zero.
    // the retry is only honest while the faucet could still answer it: an address that has already
    // had its drip and holds nothing will get 429, so the button is not offered and the card says why
    let dripped = false;
    try { dripped = localStorage.getItem(LS_DRIPPED + state.wallet.publicKey) === "1"; } catch (e) { /* the page still works */ }
    if (!b.missing && b.trustline) $("fund").hidden = Number(b.pft) > 0 || dripped;
    if (!b.missing && b.trustline && Number(b.pft) <= 0 && dripped) {
      say($("wallet-log"), "this address has already taken the demo faucet's one drip and holds 0 " + PF.CFG.tokenCode + ". The faucet answers a second ask with 429, so this wallet cannot be funded again: a new payment needs a new wallet, so start a new round.", "bad");
    }
    // A wallet holding less than the smallest useful payment can still lock a smaller one, and the
    // card never said so. The sentence does not say where the PFT came from: a wallet can be funded
    // by the faucet, by a transfer, or by a reclaim, and a page that assumes the faucet is wrong
    // about the other two.
    if (!b.missing && b.trustline && Number(b.pft) > 0 && Number(b.pft) < 0.1) {
      say($("wallet-log"), "this wallet holds " + PF.pft(Math.round(Number(b.pft) * 1e7)) + " " + PF.CFG.tokenCode + ". A new payment has to be smaller than that, or start a new round for a fresh wallet.");
    }
  } catch (e) {
    $("w-xlm").textContent = "could not be read";
    $("w-pft").textContent = "could not be read";
    $("w-line").textContent = "could not be read";
  }
}

const FUND_BUDGET_MS = 45000;

/* The whole wallet step runs under one wall-clock budget, not one stage of it. A limit on the
 * funding call alone still left a reader with a dead button for the sum of every read before it:
 * this covers everything the button waits for, from the first read to the last. */
function walletBudget() {
  return new Promise((_, reject) => setTimeout(() => reject(new Error(
    "the ledger did not answer within " + Math.round(FUND_BUDGET_MS / 1000) + " seconds while this page set the wallet up, so this is a reading problem and not a missing wallet. The wallet is saved in this browser: press Retry funding in a moment."
  )), FUND_BUDGET_MS));
}

// A run that has already timed out must not speak again: the work behind it keeps going, and it used
// to overwrite the timeout sentence with its own progress line a few seconds later.
let walletRuns = 0;
let walletBusyRun = 0;

async function createWalletWork(note, live) {
  await PF.sdk();
  if (!live()) return;
  state.wallet = PF.loadWallet("sender") || await PF.createWallet("sender");
  state.keypair = PF.sdkSync().Keypair.fromSecret(state.wallet.secret);
  await showWallet();
  if (!live()) return;
  note("asking the friendbot for XLM, opening a PFT trustline, then the demo faucet...");
  const b = await PF.ensureFunded(state.keypair, { withPft: true, say: note });
  if (!live()) return;
  await showWallet();
  if (!live()) return;
  if (b.pft > 0) {
    try { localStorage.setItem(LS_DRIPPED + state.wallet.publicKey, "1"); } catch (e) { /* the page still works */ }
    note("ready: " + b.pft.toFixed(7).replace(/0+$/, "").replace(/\.$/, "") + " PFT to lock with", "good");
  } else if (b.faucet && !b.faucet.ok) {
    // the faucet said why, so the page repeats it rather than guessing: a reader who is told the
    // faucet is empty knows the wallet is fine and there is nothing to fix here
    note("the faucet could not send PFT: it answered " + b.faucet.status + (b.faucet.error ? " " + b.faucet.error : "") + (b.faucet.detail ? " - " + b.faucet.detail : "") + " Nothing is wrong with this wallet; press Retry funding later.", "bad");
  } else {
    note("the wallet exists but the faucet has not sent PFT yet. It sends 0.5 PFT once per address and rate-limits by network, so it can refuse for a few minutes: press Retry funding.", "bad");
  }
  if (!live()) return;
  card("c-wallet", "done");
  // the wallet exists now, so the button that makes one has done its job: leaving it on screen
  // offers a second wallet to someone who already has one
  $("create").hidden = !!state.wallet;
  $("fund").hidden = false;
  // the wallet arriving is what turns "waiting for a wallet" into the next state, so the sentence is
  // written again here rather than only at the next click
  paintRequestGate();
}

async function createWallet() {
  if (state.busy) return;
  state.busy = true;
  const run = ++walletRuns;
  // the busy flag belongs to a run, not to the page: a run that has timed out must still release it,
  // and must not release a later run's. Retry funding is this same function, and it returns early
  // while busy is set, so a flag left behind makes a live-looking button that does nothing.
  walletBusyRun = run;
  const live = () => run === walletRuns;
  const release = () => { if (walletBusyRun === run) { walletBusyRun = 0; state.busy = false; } };
  const note = (line, kind) => { if (live()) say($("wallet-log"), line, kind); };
  $("create").disabled = true;
  note("creating a wallet in this browser...");
  try {
    await Promise.race([createWalletWork(note, live), walletBudget()]);
  } catch (e) {
    if (live()) {
      // this run is over: the work behind the budget keeps going, and it must not speak again
      walletRuns += 1;
      say($("wallet-log"), PF.readableError(e), "bad");
      // the key was made before the funding step could fail, so the wallet exists either way: the
      // button that makes one has done its job, and Retry funding is the one that applies now.
      // Retry has to be on screen too: a disabled button with a sentence next to it and nothing to
      // press is the same dead end the report described.
      if (state.wallet) {
        $("create").hidden = true;
        $("fund").hidden = false;
        $("make").disabled = false;
      }
      $("create").disabled = false;
    }
  } finally {
    release();
  }
}

/* ----------------------------------------------------------------- request */

/* The escrow computes an entry's TTL as (deadline - now + grace) / 5 in a u32, so a deadline far
   enough out can wrap that arithmetic and leave the escrow entry expiring early. The contract is
   not changed for this build; the page keeps the deadline inside a range where the arithmetic is
   plain: at least five minutes, at most thirty days. */
const MIN_DEADLINE_SECONDS = 300;
const MAX_DEADLINE_SECONDS = 30 * 24 * 60 * 60;
function deadlineProblem(seconds) {
  const n = Number(seconds);
  if (!isFinite(n) || n <= 0) return "the deadline has to be a number of seconds";
  if (n < MIN_DEADLINE_SECONDS) return "the deadline is under five minutes, which is too short to sign and lock a payment";
  if (n > MAX_DEADLINE_SECONDS) return "the deadline is more than thirty days away, which is outside the range this build signs for";
  return null;
}

async function makeRequest() {
  if (state.busy || !state.wallet) return;
  if (settledPayment()) {
    say($("req-log"), "payment #" + state.payment.id + " " + statusLine(state.payment.status) + ", so this round is finished: press Start a new round before making another request.", "bad");
    return;
  }
  // The same strict parser every other surface uses, and its own reason when it refuses: a request
  // for an amount the token cannot hold is refused here with that reason, not with "greater than
  // zero", which named the wrong problem and let a rounded number through.
  let net = 0;
  try { net = stroopsFromAmount(String($("amount").value)); }
  catch (e) { say($("req-log"), "this amount cannot be requested: " + e.message, "bad"); return; }
  if (!(net > 0)) { say($("req-log"), "the amount must be greater than zero", "bad"); return; }
  state.busy = true;
  $("make").disabled = true;
  say($("req-log"), "writing the request...");
  try {
    const now = await PF.contractNow();
    state.clockSkew = now - Math.floor(Date.now() / 1000);
    const problem = deadlineProblem($("window").value);
    if (problem) { say($("req-log"), problem + ". Pick a deadline between five minutes and thirty days.", "bad"); state.busy = false; $("make").disabled = false; return; }
    const deadline = now + Number($("window").value);
    const quote = PF.hex(PF.randomBytes(32));
    const req = {
      v: 1,
      escrow: PF.CFG.escrow,
      token: PF.CFG.token,
      sender: state.wallet.publicKey,
      net: String(net),
      quote,
      deadline,
      created: now,
    };
    state.request = req;
    // A new request makes any answer already read a stale one: it was signed over a different
    // amount, quote hash and deadline. Clear it, hide the lock, and say why, rather than leaving a
    // button that would lock the old terms.
    const hadAnswer = !!state.answer;
    state.answer = null;
    $("lock").hidden = true;
    $("lock").disabled = true;
    $("ans-kv").hidden = true;
    $("ans-paste").value = "";
    // and give the sender the field back: readAnswer() hides the paste box and the read button once
    // an answer has been read, so a new request has to bring them back or there is nowhere to put
    // the answer it asks for
    $("ans-paste-wrap").hidden = false;
    $("ans-read").hidden = false;
    if (hadAnswer) say($("ans-log"), "this request replaces the last one, so the answer you read is no longer valid: ask the recipient for an answer to this request and paste it here", "bad");
    try { localStorage.setItem(LS_REQUEST, JSON.stringify(req)); } catch (e) { /* the page still works */ }
    const code = PF.encodeRequest(req);
    $("req-out").value = location.origin + "/receive.html#req=" + code;
    $("req-out-wrap").hidden = false;
    say($("req-log"), "request for " + PF.pft(net) + " " + PF.CFG.tokenCode + " open until " + fmtTime(deadline) + " (" + countdown(deadline) + "). Send the link to the recipient.", "good");
    // The payment card above still shows the last payment this browser looked at, and a fresh
    // request next to it reads as if that payment were part of this round. It is not: it stays on
    // screen because it is still on the chain, so the card says which payment it is.
    if (state.payment && state.payment.id) {
      $("p-id").textContent = "#" + state.payment.id + " (an earlier payment, not this request)";
      say($("pay-log"), "payment #" + state.payment.id + " above is from an earlier round. It is still on the chain and still yours to reclaim after its deadline, but this page is now working on a new request.", "");
    }
    state.requestLive = true;
    tickLog($("req-log"), deadline, "request for ");
    card("c-request", "done");
    card("c-answer", "waiting");
  } catch (e) {
    say($("req-log"), PF.readableError(e), "bad");
  }
  state.busy = false;
  $("make").disabled = false;
}

/* ------------------------------------------------------------------ answer */

async function readAnswer() {
  // The box is the only source of truth for this step. If it holds more than one answer, this
  // page will not choose between them: it says so and stops. Picking the first one, as it used to,
  // is how a stale answer from an earlier attempt got read as if it were the new one.
  const box = String($("ans-paste").value || "");
  const codes = box.split(/\s+/).filter((s) => /#choice=/.test(s) || /^pf\d/.test(s));
  if (new Set(codes).size > 1) {
    say($("ans-log"), "this box holds " + new Set(codes).size + " answers. Clear it and paste the one you want read: this page will not pick one for you, and reading the wrong one would show you terms nobody agreed to.", "bad");
    $("ans-kv").hidden = true;
    $("lock").hidden = true;
    return;
  }
  try { PF.sdkSync(); } catch (e) {
    say($("ans-log"), "the Stellar SDK is still loading; press Read the answer again in a moment.", "bad");
    return;
  }
  const raw = PF.codeFromPasted(box, "choice");
  if (!raw) { say($("ans-log"), "paste the answer you were sent first", "bad"); return; }
  // reading the answer means a simulation against the chain, which takes seconds: say so instead
  // of leaving "no answer open" on screen while it runs
  say($("ans-log"), "reading the answer against the chain…");
  $("pay-kv").hidden = true;
  try {
    let answer;
    try {
      answer = PF.codeToAnswer(raw);
    } catch (e) {
      throw new Error("that answer is not a complete signature. A link or code that was cut off when it was copied cannot be read; ask the recipient to send the whole link again");
    }
    if (answer.legacy) {
      throw new Error("this answer was made before the channel fee became part of the terms, so the fee it agreed to cannot be checked here. Nothing was sent. Ask the recipient to sign again from their page.");
    }
    const entry = answer.entry;
    const terms = PF.describeLock(entry);
    if (terms.contractId !== PF.CFG.escrow) throw new Error("this answer is signed for a different escrow contract");
    if (terms.method !== "lock") throw new Error("this answer does not authorise a lock");
    if (!PF.verifyTerms({ terms: answer.terms, sigHex: answer.sig, publicKey: terms.signer })) {
      throw new Error("the fee terms in this answer are not signed by the address that signed the lock, so this page cannot tell what the recipient agreed to pay. Nothing was sent. Ask them to send the answer again from their page.");
    }
    const drifted = PF.termsAgainstLock(answer.terms, terms);
    if (drifted.length) {
      throw new Error("the signed terms do not describe the lock they came with (" + drifted.join(", ") + " differ), so this page will not treat them as one agreement. Nothing was sent. Ask the recipient to send the answer again.");
    }
    const signed = answer.terms;
    const bps = await PF.channelBps(terms.route).catch(() => null);
    const feeNow = await PF.feeFor(terms.net, terms.route).catch(() => null);
    const totalNow = await PF.totalFor(terms.net, terms.route).catch(() => null);
    state.answer = { entry, terms, signed, feeNow, totalNow };
    $("ans-kv").hidden = false;
    $("a-recipient").textContent = PF.short(terms.recipient);
    $("a-net").textContent = PF.pft(terms.net) + " " + PF.CFG.tokenCode;
    $("a-route").textContent = PF.CFG.routeNames[terms.route] || terms.route;
    $("a-fee").textContent = PF.pft(signed.fee) + " " + PF.CFG.tokenCode + (bps === null ? "" : " (" + (bps / 100).toFixed(2) + "%)");
    $("a-total").textContent = PF.pft(signed.total) + " " + PF.CFG.tokenCode;
    $("a-fee-now").textContent = feeNow === null ? "could not be read" : PF.pft(feeNow) + " " + PF.CFG.tokenCode + " fee, " + PF.pft(totalNow === null ? Number(terms.net) + Number(feeNow) : totalNow) + " " + PF.CFG.tokenCode + " in total";
    $("a-legs").textContent = terms.legs.map((l) => (l.bps / 100) + "% to " + PF.short(l.to)).join(", ");
    setCountdown($("a-deadline"), terms.deadline, fmtTime(terms.deadline));
    $("a-hash").textContent = terms.quoteHash.slice(0, 16) + "…";
    $("a-signer").textContent = PF.short(terms.signer);
    $("a-expiry").textContent = terms.expiresAtLedger === null ? "—" : "until ledger " + terms.expiresAtLedger;

    const problems = [];
    if (state.request) {
      if (terms.sender !== state.wallet.publicKey) problems.push("the answer names a different sender (" + PF.short(terms.sender) + ")");
      if (terms.quoteHash !== state.request.quote) problems.push("the quote hash is not the one in your open request");
      if (Number(terms.net) !== Number(state.request.net)) problems.push("the amount is not the one you asked for");
      if (terms.deadline !== state.request.deadline) problems.push("the deadline is not the one you set");
    } else {
      problems.push("no request is open in this browser, so this page cannot check the answer against one; read the terms above before locking");
    }
    // the deadline is the escrow's, so it is read with the escrow's clock: the skew this page already
    // measured against the contract, not the browser's clock, which can be minutes off
    const deadlineNow = Math.floor(Date.now() / 1000) + (state.clockSkew || 0);
    if (terms.deadline <= deadlineNow) problems.push("the deadline in this answer has already passed");
    {
      const left = Number(terms.deadline) - deadlineNow;
      const problem = deadlineProblem(left);
      if (problem && left > 0) problems.push("the deadline in this answer is outside the range this build signs for: " + problem);
    }

    // the fee the recipient signed against the fee the contract charges now: a mismatch is not a
    // warning to click past, it is the reason the lock is not sent
    let feeStops = null;
    if (feeNow === null || totalNow === null) {
      feeStops = "the contract's fee for this channel could not be read just now, so there is nothing to compare the signed fee against. This is a read failure on the contract, not a mismatch. Read the answer again in a moment.";
    } else if (Number(feeNow) !== Number(signed.fee) || Number(totalNow) !== Number(signed.total)) {
      feeStops = "the channel fee is not the one the recipient signed: they signed a " + PF.pft(signed.fee) + " " + PF.CFG.tokenCode + " fee and " + PF.pft(signed.total) + " " + PF.CFG.tokenCode + " in total, and the contract charges a " + PF.pft(feeNow) + " " + PF.CFG.tokenCode + " fee and " + PF.pft(totalNow) + " " + PF.CFG.tokenCode + " in total now. The lock is refused, because the recipient agreed to the earlier number. Ask them to sign again with the fee as it is now.";
    }

    // The box stays usable until the answer is one this page will lock. Hiding it before the
    // checks meant a rejected answer left the reader with no way to paste a different one without
    // reloading the page, which is exactly the moment they need it.
    // the balance is read here, not only inside the lock: a shortfall the page can already see is
    // said before a press, in the same words the refusal uses, so the lock is not offered for a
    // payment this wallet cannot cover
    // A payment that already settled has nothing left to lock: re-reading its answer after a claim
    // used to run the balance check again and print a shortfall for money that had already left the
    // wallet. The stored payment decides, not the balance.
    const settledHere = !!state.payment && (state.payment.status === "CLAIMED" || state.payment.status === "RECLAIMED")
      && String(state.payment.quoteHash || "") === String(terms.quoteHash || "");
    let short = null;
    if (state.wallet && !feeStops && problems.length === 0 && !settledHere) {
      try {
        const held = await PF.balanceOf(state.wallet.publicKey);
        // the rule itself lives in pf-guard.js so a test can run it, not match its text
        short = shortfall({
          held: held ? Number(held.pft) : null,
          missing: !held || !!held.missing,
          total: Number(signed.total) / 1e7,
        });
      } catch (e) { /* a balance that cannot be read is not a refusal: the contract still decides */ }
    }
    const lockable = !feeStops && problems.length === 0 && !!state.wallet && !short;
    $("ans-paste-wrap").hidden = lockable;
    $("ans-read").hidden = lockable;
    // a request that is open in this browser is the check that matters; without one the terms are
    // shown and the sender decides, because nothing here can prove what they asked for
    // a payment this browser already locked has nothing left to lock: a second press would be a
    // second payment for the same answer, and the escrow would take its fee for it
    const alreadyLocked = !!state.payment && state.payment.status === "LOCKED"
      && String(state.payment.quoteHash || "") === String(terms.quoteHash || "");
    const blocked = !state.wallet || !!feeStops || !!short || settledHere || alreadyLocked || (!!state.request && problems.length > 0);
    state.alreadyLocked = alreadyLocked;
    // repainting the answer must not bring the general button back while a retry is waiting: that is
    // the one screen where two controls could both start a lock
    // one painter owns this button, so the page's own reasons are handed to it rather than written
    // over whatever the attempt gate had put there
    state.lockBlocked = blocked;
    paintLockControls();
    card("c-answer", "done");
    if (!state.wallet) {
      say($("ans-log"), "create a wallet first: the lock is signed by it. The terms above are what the recipient signed.", "bad");
    } else if (feeStops) {
      say($("ans-log"), feeStops, "bad");
    } else if (problems.length) {
      say($("ans-log"), "check this before locking: " + problems.join("; "), "bad");
    } else if (settledHere) {
      say($("ans-log"), "this answer became payment #" + state.payment.id + ", and the escrow has already settled it (" + statusLabel(state.payment.status) + "). There is nothing left to lock, and no balance check is shown for it.", "good");
    } else if (short && short.unreadable) {
      say($("ans-log"), "this page could not read the wallet's balance just now, so the lock stays shut: it will not sign a payment it cannot see the funds for. Nothing has been sent. Press Read the answer again in a moment, or check the balance on the wallet page.", "bad");
    } else if (short) {
      say($("ans-log"), "this lock needs " + PF.pft(signed.total) + " " + PF.CFG.tokenCode + " and this wallet holds " + PF.pft(Math.round(short.held * 1e7)) + " " + PF.CFG.tokenCode + ". Nothing has been sent. A new payment has to be smaller than that, or start a new round for a fresh wallet.", "bad");
    } else {
      say($("ans-log"), "the answer matches the request you made: same sender, amount, quote hash, deadline and channel fee. Locking moves " + PF.pft(signed.total) + " " + PF.CFG.tokenCode + " out of your wallet: " + PF.pft(terms.net) + " to them and " + PF.pft(signed.fee) + " fee.", "good");
    }
  } catch (e) {
    say($("ans-log"), PF.readableError(e), "bad");
  }
}

/* -------------------------------------------------------------------- lock */

async function lock() {
  if (state.busy || !state.answer || !state.wallet) return;
  // The answer must belong to the request on screen now. Comparing here as well as when the answer
  // was read is what stops a stale signature from locking terms nobody is looking at.
  if (state.request) {
    // One function, also exercised by scripts/answer_checks.mjs, so the check the page runs is the
    // check the test runs.
    const mismatch = PF.answerMismatches(state.answer.terms, state.request, PF.CFG.token);
    if (mismatch.length) {
      $("lock").disabled = true;
      say($("ans-log"), "this answer was signed for a different request (" + mismatch.join(", ") + "). Ask the recipient for an answer to the request on screen; nothing was locked.", "bad");
      return;
    }
  }
  state.busy = true;
  $("lock").disabled = true;
  say($("ans-log"), "checking the destination account and the signed fee against the ledger, then signing your half of the lock...");
  try {
    const S = PF.sdkSync();
    const kp = state.keypair || S.Keypair.fromSecret(state.wallet.secret);
    // the check is made again here, not only when the answer was read: the fee can move in between
    const feeNow = await PF.feeFor(state.answer.terms.net, state.answer.terms.route).catch(() => null);
    const totalNow = await PF.totalFor(state.answer.terms.net, state.answer.terms.route).catch(() => null);
    if (feeNow === null || totalNow === null) {
      throw new Error("the contract's fee could not be read just now, so the lock was not sent and nothing was spent. Try again in a moment.");
    }
    if (Number(feeNow) !== Number(state.answer.signed.fee) || Number(totalNow) !== Number(state.answer.signed.total)) {
      throw new Error("the channel fee changed after the recipient signed: " + PF.pft(state.answer.signed.fee) + " " + PF.CFG.tokenCode + " then, " + PF.pft(feeNow) + " " + PF.CFG.tokenCode + " now. The lock was not sent and nothing was spent. Ask them to sign again with the fee as it is now.");
    }
    // A lock this wallet cannot pay for is refused by the token contract, and that refusal names
    // nothing a reader can act on. Compare the balance with the total here, before a transaction is
    // built, so the page can say both numbers and send nothing that is certain to fail.
    let heldPft = null;
    try {
      const held = await PF.balanceOf(state.wallet.publicKey);
      if (held && !held.missing) heldPft = Number(held.pft);
    } catch (e) { /* a balance that cannot be read is not a refusal: the contract still decides */ }
    const guardNow = shortfall({ held: heldPft, missing: heldPft === null, total: PF.units(totalNow) });
    if (guardNow && guardNow.unreadable) {
      throw new Error("this page could not read the wallet's balance just now, so it will not sign a lock it cannot pay for. Nothing was sent and nothing was spent. Press the button again in a moment; if it keeps failing, open the wallet page and check the balance there.");
    }
    if (guardNow) {
      throw new Error("this lock needs " + PF.pft(totalNow) + " " + PF.CFG.tokenCode + " and this wallet holds " + PF.pft(Math.round(heldPft * 1e7)) + " " + PF.CFG.tokenCode + ". Nothing was sent and nothing was spent. The demo faucet sends 0.5 PFT once per address, so it will not top this wallet up again: make a request smaller than the balance you hold.");
    }
    // The destination is checked before a transaction is built. A lock to an address with no account,
    // or with no trustline for the token, is refused by the host after the sender has signed: that
    // refusal names nothing a reader can act on, and the sender still pays the fee for the attempt.
    const destProblem = await PF.destinationProblem(state.answer.terms.dest || state.answer.terms.recipient);
    if (destProblem) throw new Error(destProblem.reason);
    // A lock can lose a race it cannot see: the escrow numbers the payment as it executes, so a lock
    // that lands first moves the number this one was simulated against. That second attempt is a
    // signature and a send, so it is the reader's to press, never this page's to repeat: the first
    // attempt stops, says what happened, and the button below is what runs it again.
    const send = state.lockAgain ? PF.signLockAgain : PF.submitLock;
    // the press that got here owns the one send; the other control cannot start a second
    if ($("lock")) $("lock").disabled = true;
    if ($("lock-again")) $("lock-again").disabled = true;
    const res = await send({ args: state.answer.terms.args, recipientEntry: state.answer.entry, senderKeypair: kp,
      meta: { quoteHash: state.answer.terms.quoteHash, amount: state.answer.terms.net } });
    state.lockAgain = false;
    paintLockControls();
    const id = String(res.returned);
    state.payment = { id };
    // the id is the only way back to this payment, so it is written down before anything else can
    // fail: a reload with no parameters must still find the money
    try { localStorage.setItem(LS_PAYMENT, JSON.stringify({ id, at: Date.now(), lockTx: res.hash })); } catch (e) { /* the page still works */ }
    $("pay-kv").hidden = false;
    $("p-id").textContent = "#" + id;
    $("p-net").textContent = PF.pft(state.answer.terms.net) + " " + PF.CFG.tokenCode;
    $("p-deadline").textContent = fmtTime(state.answer.terms.deadline);
    $("p-claim").textContent = location.origin + "/receive.html#claim=" + id;
    $("pay-links").hidden = false;
    $("l-track").href = "./track.html?id=" + id;
    setTxLink(res.hash, "Lock transaction");
    $("check").hidden = false;
    say($("ans-log"), "locked payment #" + id + " - tx " + res.hash, "good");
    card("c-pay", "waiting");
    await refreshPayment();
    // the lock spent PFT, so the wallet card is re-read here: leaving the pre-lock figure on screen
    // is a stale number a reader has no reason to doubt
    await showWallet();
    watch();
  } catch (e) {
    // The lock is this escrow's call, so the number in a refusal is the escrow's to explain: without
    // the origin the page can only say "a contract refused with error 18", which names nothing.
    say($("ans-log"), lockFailure(e), "bad");
    // Only a lost race has a second attempt to offer, and it is offered rather than taken. Two
    // controls that can both start a lock would let the label hide what the press will do, so while
    // the retry is on screen the general button is off it: one action, one button, one send.
    state.lockAgain = !!(e && e.footprintRace);
    // a send whose answer never came is the one case where a second press could make a second
    // payment: the sentence says to read the status first, so the controls are turned off here and
    // the read that answers it (this page polls every few seconds) is what turns them back on
    state.lockUnknown = !!(e && e.unknown);
    // the flag is raised against the attempt that was written down for this press, so a verdict
    // about some other attempt can never release it
    if (state.lockUnknown) {
      const mine = AT.attemptsFor({ side: "lock", contract: PF.CFG.escrow, network: PF.CFG.passphrase }).slice(-1)[0];
      state.lockUnknownFor = mine ? mine.id : null;
    }
    paintLockControls();
    // the attempt was written down before the signature, so it is read from storage here: a page
    // that only remembered a flag in this tab would forget the press on reload
    if (state.lockUnknown) await refreshAttempts();
  }
  state.busy = false;
}

/* Which control can start a lock, in one place. Normally it is "Lock and pay". After a lost race it is
 * the retry alone, labelled with exactly what it does, and the general button is hidden and disabled so
 * no second press can start a lock from the same screen. */
function paintLockControls() {
  const again = $("lock-again");
  const normal = $("lock");
  // Nothing on this card may start a lock while a lock may be in flight. The attempt is read from
  // storage, so this holds after a reload; the sentence beside the button says what would open it.
  const open = state.openLock || null;
  // A tab that has not read the record yet, or one whose storage is broken, does not know whether an
  // earlier send is still unanswered. Not knowing is not permission: the button waits.
  if (!state.attemptsKnown || AT.storageProblem()) {
    if (again) { again.hidden = true; again.disabled = true; }
    if (normal) {
      normal.hidden = false; normal.disabled = true;
      normal.textContent = AT.storageProblem() ? "Storage is unreadable, so this page cannot check for an earlier send" : "Checking whether an earlier send is still unanswered";
    }
    return;
  }
  if (state.lockUnknown || open) {
    if (again) { again.hidden = true; again.disabled = true; }
    if (normal) {
      normal.hidden = false; normal.disabled = true;
      normal.textContent = "A lock of yours has no answer yet";
    }
    return;
  }
  if (normal && (normal.textContent === "A lock of yours has no answer yet"
    || normal.textContent === "Checking whether an earlier send is still unanswered"
    || normal.textContent === "Storage is unreadable, so this page cannot check for an earlier send")) normal.textContent = "Lock and pay";
  // the label names what is missing rather than offering the same button for a different situation:
  // without a request this page has nothing to compare the answer against, and a payment it already
  // locked has nothing left to lock
  if (normal && !state.lockBlocked) normal.textContent = state.alreadyLocked ? "This payment is already locked"
    : !state.request ? "Lock and pay (no request here to compare)" : "Lock and pay";
  if (state.lockAgain) {
    if (normal) { normal.hidden = true; normal.disabled = true; }
    if (again) { again.hidden = false; again.disabled = false; again.textContent = "Simulate and sign again"; }
    return;
  }
  if (again) { again.hidden = true; again.disabled = true; }
  if (normal) { normal.hidden = false; normal.disabled = !!state.lockBlocked; }
}

/* The attempt written down before the signature is what decides, not a flag: it is read from
 * storage on every load, so a reload cannot turn "a lock may be in flight" into "press again". The
 * ledger's answer is asked for on load and while an attempt is open, and nothing else clears it. */
/* A poll that starts only on the load that happened to find an attempt leaves a send that goes
 * unanswered later in the session with nothing watching it. This starts it when the attempt appears. */
function ensureAttemptPoll() {
  if (state.attemptPoll) return;
  if (!(state.openLock || state.openReclaim)) return;
  state.attemptPoll = setInterval(() => { refreshAttempts().catch(() => {}); }, 10000);
}

async function refreshAttempts() {
  const where = { contract: PF.CFG.escrow, network: PF.CFG.passphrase };
  try { await AT.resolveAttempts(Object.assign({ horizon: PF.CFG.horizon }, where)); }
  catch (e) { /* an unreadable history leaves the attempt pending, which is the safe answer */ }
  const open = AT.openAttempts(Object.assign({ side: "lock" }, where));
  state.openLock = open.length ? open[0] : null;
  const openReclaim = AT.openAttempts(Object.assign({ side: "reclaim" }, where));
  state.openReclaim = openReclaim.length ? openReclaim[0] : null;
  if (state.openReclaim && $("reclaim")) {
    $("reclaim").disabled = true;
    $("reclaim").textContent = "A reclaim of yours has no answer yet";
  }
  state.attemptsKnown = true;
  paintLockControls();
  ensureAttemptPoll();
  if (state.openLock) {
    say($("ans-log"), AT.attemptSentence(state.openLock), "bad");
    return state.openLock;
  }
  const last = AT.attemptsFor(Object.assign({ side: "lock" }, where)).slice(-1)[0];
  // The flag that held the button is released by the verdict on the attempt it was raised for, and
  // by nothing else. Unknown keeps holding, a verdict about another attempt keeps holding, and a
  // landed one keeps holding as well: the lock did happen, so a second one is what must not be
  // offered. Only "it did not land" lets the button and the sentence agree again.
  if (state.lockUnknown && !AT.stillHeld(state.lockUnknownFor, last)) {
    state.lockUnknown = false;
    state.lockUnknownFor = null;
    paintLockControls();
  }
  if (last && last.state !== "pending" && last.state !== "refused" && state.saidAttempt !== last.id) {
    state.saidAttempt = last.id;
    say($("ans-log"), AT.resolutionSentence(last), "good");
  }
  return null;
}

/* A lock can fail in three different ways, and a reader who is told only "failed" cannot tell them
 * apart: a transaction that landed and failed has a hash to open and spent its network fee; a refusal
 * before anything was built sent nothing at all; and a payment that does not exist is not a failure
 * of anything. Each sentence below names which one it is and what the safe next step is. */
function lockFailure(e) {
  // The one case where "nothing was sent" would be a lie. A send whose answer never came may be on
  // its way to the escrow, and a second press could make a second payment, so the sentence says what
  // is unknown and sends the reader to the payment's status before anything else.
  if (e && e.unknown) {
    return "the network did not answer this lock, so this page cannot tell whether it was sent: it may already be on its way to the escrow. Read the payment's status below before pressing anything. If a new payment appears, the lock landed and there is nothing to send; if no new payment appears, it did not land and the attempt is yours to repeat. "
      + "Nothing here can tell whether it left this browser, and the network's own error text does not say either.";
  }
  if (e && e.footprintRace) {
    return "another payment landed first, so the escrow's payment number moved after this lock was simulated, and the host refused the write. Nothing was locked, and this page did not send a second transaction on its own: the failed attempt spent its network fee and nothing else. Press Simulate and sign again to simulate this lock once more and sign it once. Transaction: "
      + PF.txLink(e.hash);
  }
  if (e && e.writeFailed) {
    return "the lock transaction landed on chain and failed: the escrow's storage refused a write, and this page will not claim to know why. Nothing was locked and the money did not move; the network fee for that attempt was spent. Next step: check the ledger's own record of the attempt, then press Lock and pay again if the terms still stand. Transaction: "
      + PF.txLink(e.hash);
  }
  if (e && e.landed) {
    const why = e.detail || "the ledger's own reason for it could not be read";
    return "the lock transaction landed on chain and failed, so nothing was locked and the money did not move: " + why
      + ". The network fee for that attempt was spent. Next step: check that the wallet holds enough " + PF.CFG.tokenCode
      + " for the amount plus the fee, and that the destination still holds its trustline, then press the lock button again. Transaction: "
      + PF.txLink(e.hash);
  }
  const said = PF.readableError(e, "escrow");
  return /nothing was sent|nothing was spent/i.test(said) ? said : said + " Nothing was sent by this click.";
}

/* A reclaim that failed is not always a reclaim that did not happen: a send whose answer never came
 * may already have settled the payment, and pressing again would be a second transaction against a
 * payment that has none left to give. Each case says which of those it is. */
function reclaimFailure(e) {
  if (e && e.unknown) {
    return "the network did not answer this reclaim, so this page cannot tell whether it was sent. Read the payment's status below before pressing again: if it shows the money back with you, the reclaim already happened and there is nothing to repeat; if it still shows the money held, the reclaim did not land and the press is yours to make. "
      + "Nothing here can tell whether it left this browser, and the network's own error text does not say either.";
  }
  if (e && e.landed) {
    return "the reclaim transaction landed on chain and failed, so the money is still held by the escrow: " + (e.detail || "the ledger's own reason for it could not be read") + ". The network fee for that attempt was spent. Next step: press Reclaim again once the deadline has passed on the ledger. Transaction: " + PF.txLink(e.hash);
  }
  return PF.readableError(e) + " Nothing was paid out by this click: no transaction was sent, so the only thing that could have cost anything did not.";
}

/* ---------------------------------------------------------------- the payment */

function storedPayment() {
  try { return JSON.parse(localStorage.getItem(LS_PAYMENT) || "{}") || {}; } catch (e) { return {}; }
}

/* The transaction hashes are the proof a reader can check, so they live with the payment id rather
 * than only in the log line of the moment: a reload must still show the lock, and after a reclaim
 * the reclaim transaction replaces it. */
/* A transaction link exists only when there is a transaction. A placeholder anchor with "#" is a
 * dead end that looks like a link, so this either sets a real explorer target or removes the link
 * from the page entirely. */
function setTxLink(hash, label) {
  const el = $("l-tx");
  const real = /^[0-9a-f]{64}$/i.test(String(hash || ""));
  if (!real) { el.hidden = true; el.removeAttribute("href"); el.textContent = "Lock transaction"; return; }
  el.href = PF.txLink(hash);
  el.textContent = label;
  el.hidden = false;
}

function showStoredTx(id) {
  const stored = storedPayment();
  if (String(stored.id) !== String(id)) return;
  if (stored.reclaimTx) {
    setTxLink(stored.reclaimTx, "Reclaim transaction");
  } else if (stored.lockTx) {
    setTxLink(stored.lockTx, "Lock transaction");
  }
}

/* --------------------------------------------------------------- the receipt */

/* A receipt for this payment, built from the contract and the two transactions, not from anything
 * this page remembers. It carries no signature: the check page reads every value again from the
 * chain, which is what makes it worth something. */
async function makeReceipt() {
  if (!state.payment || !state.payment.id) return;
  $("mkreceipt").disabled = true;
  say($("receipt-log"), "reading the contract, the lock transaction and the settlement transaction...");
  try {
    const p = await PF.readPayment(state.payment.id);
    const txs = await PF.findPaymentTxs(p);
    if (!txs.lock) throw new Error("the lock transaction was not found in either party's history, so this receipt cannot be built from the chain");
    if (!txs.settlement) throw new Error("this payment has not settled yet, so there is no claim or reclaim transaction for the receipt to name");
    const receipt = {
      kind: "payoutfirst.receipt.chain.v1",
      network: "testnet",
      escrow: PF.CFG.escrow,
      payment_id: Number(p.id),
      quote_hash: p.quoteHash,
      sender: p.sender,
      recipient: p.recipient,
      account: p.recipient,
      net: String(p.net),
      fee: String(p.fee),
      deadline: String(p.expiry),
      payout_address: p.dest,
      legs: p.legs.map((l) => ({ to: l.to, bps: l.bps })),
      channel: p.route,
      asset: PF.CFG.tokenCode + ":" + PF.CFG.tokenIssuer,
      token: PF.CFG.token,
      settlement_kind: p.status === "RECLAIMED" ? "reclaim" : "claim",
      settlement_tx: txs.settlement.hash,
      settlement_ledger: txs.settlement.ledger,
      claim_closed_at: txs.settlement.created_at,
      lock_tx: txs.lock.hash,
      lock_ledger: txs.lock.ledger,
    };
    $("receipt-wrap").hidden = false;
    $("receipt-json").value = JSON.stringify(receipt, null, 2);
    $("l-receipt").href = location.origin + "/receipt#r=" + encodeURIComponent(JSON.stringify(receipt));
    $("l-receipt").textContent = "Open this receipt on the check page";
    say($("receipt-log"), "receipt for payment #" + p.id + ": lock " + txs.lock.hash.slice(0, 10) + "… in ledger " + txs.lock.ledger + ", " + txs.settlement.fn + " " + txs.settlement.hash.slice(0, 10) + "… in ledger " + txs.settlement.ledger + ". The link above opens it on the page that checks it against the chain.", "good");
  } catch (e) {
    say($("receipt-log"), PF.readableError(e), "bad");
  }
  $("mkreceipt").disabled = false;
}

/* The card keeps showing the last payment after a new request is made, because that payment is
   still on the chain. The id has to say which payment it is on every path that writes it: the label
   written once when the request was made was overwritten by the next read, so the card went back to
   a bare "#161" beside a request that is not its own. */
function earlierPaymentNote(p) {
  const req = state.request;
  if (!req || !p) return "";
  // the quote hash is the request's identity, so it decides when both sides have one; the deadline
  // is the fallback, and a payment this page has only just been told the id of says nothing yet
  if (p.quoteHash && req.quote) {
    return String(p.quoteHash) === String(req.quote) ? "" : " (an earlier payment, not this request)";
  }
  if (p.expiry != null && req.deadline != null) {
    return Number(p.expiry) === Number(req.deadline) ? "" : " (an earlier payment, not this request)";
  }
  return "";
}

async function refreshPayment() {
  if (!state.payment || !state.payment.id) return;
  // The payment this read is about, fixed at the start: a read that was already in flight when the
  // page moved to another payment comes back with the old one, and painting it would put the
  // previous payment's status on the card under the new id. That is the flash a reader sees as the
  // card going back to the old payment between "reading" and the answer.
  const wanted = String(state.payment.id);
  // A different payment id means everything on this card belongs to the previous payment until the
  // read comes back: the status, the log, the links. Clearing it first is the difference between
  // "reading" and showing payment #154's id over payment #132's RECLAIMED.
  if (state.shownId !== state.payment.id) {
    state.shownId = state.payment.id;
    $("pay-kv").hidden = false;
    $("p-id").textContent = "#" + state.payment.id + earlierPaymentNote(state.payment);
    $("p-status").textContent = "reading…";
    $("p-net").textContent = "—";
    $("p-deadline").textContent = "—";
    $("p-claim").textContent = "—";
    $("pay-links").hidden = true;
    if ($("l-receipt")) { $("l-receipt").href = "./track.html?id=" + state.payment.id; $("l-receipt").textContent = "Open payment " + state.payment.id + " on Track"; }
    say($("pay-log"), "reading payment #" + state.payment.id + " from the contract…");
  }
  try {
    const p = await PF.readPayment(wanted);
    // the page moved on while this read was in flight: the answer is about a payment the card is no
    // longer showing, so it is dropped rather than painted
    if (!state.payment || String(state.payment.id) !== wanted) return;
    state.payment = p;
    state.statusUnread = false;
    // the status came back, so the question an unknown send left open is answered: if a payment
    // appeared the card now says so and there is nothing to send; if none appeared the reader may
    // lock again. A read that fails leaves the flag set and the controls off, and the poll retries.
    if (state.lockUnknown || state.openLock) await refreshAttempts();
    // the status decides whether another request may be made, and the first paint ran before this
    // read landed: apply the gate again here rather than waiting for a second visit
    paintRequestGate();
    $("pay-kv").hidden = false;
    $("p-id").textContent = "#" + p.id + earlierPaymentNote(p);
    $("p-status").textContent = statusLabel(p.status);
    $("p-net").textContent = PF.pft(p.net) + " " + PF.CFG.tokenCode;
    // a settled payment has no clock left to run: the deadline only matters while the money is held
    const settled = p.status === "CLAIMED" || p.status === "RECLAIMED";
    if (settled) {
      // The answer card belongs to the moment before the press. A shortfall, a "checking the fee"
      // line or a fee read left over from that moment is a stale warning next to money that has
      // already moved, so the card is cleared once the payment settles.
      $("ans-kv").hidden = true;
      $("lock").hidden = true;
      say($("ans-log"), "payment #" + p.id + " " + statusLine(p.status) + ": the escrow settled the terms this answer agreed to. There is nothing left to sign here; start a new round for another payment.", "good");
    }
    setCountdown($("p-deadline"), p.expiry, fmtTime(p.expiry), settled);
    // A claim link is only a claim link while there is something left to claim. A payment that has
    // been claimed or reclaimed has nothing, and printing the same address there sends the recipient
    // to a page that can only refuse them: the row says what the payment's state is instead.
    const claimableNow = p.status === "LOCKED" || p.status === "EXPIRED";
    $("p-claim").textContent = claimableNow
      ? location.origin + "/receive.html#claim=" + p.id
      : "— (this payment is " + String(statusLabel(p.status)).toLowerCase() + ", so its claim link has nothing left to claim)";
    $("pay-links").hidden = false;
    $("l-track").href = "./track.html?id=" + p.id;
    // the receipt CTA must never open the empty checker: until a receipt is built for this
    // payment, it points at this payment on Track, where the receipt link is built from the chain
    if ($("l-receipt") && !String($("l-receipt").getAttribute("href") || "").includes("#r=")) {
      $("l-receipt").href = "./track.html?id=" + p.id;
      $("l-receipt").textContent = "Open payment " + p.id + " on Track";
    }
    showStoredTx(p.id);

    // Two things decide whether this page may offer a reclaim: whether the wallet in this session
    // is the sender the payment recorded, and whether the ledger's clock has passed the deadline.
    // Neither the browser's clock nor the mere existence of a payment can answer either question.
    const mine = !!state.wallet && p.sender === state.wallet.publicKey;
    const ledgerNow = await readContractClock();
    const held = p.status === "LOCKED" || p.status === "EXPIRED";
    // a reclaim is only offered once the escrow's own clock is past the deadline: a clock this page
    // could not read is not the deadline passing
    const pastDeadline = ledgerNow !== null && p.expiry <= ledgerNow;
    // a payment this browser already reclaimed has nothing left to reclaim: a greyed button
    // that still says "Reclaim after the deadline" reads as an offer that is unavailable
    $("reclaim").hidden = !(mine && held);
    $("reclaim").disabled = !(mine && held && pastDeadline) || !!state.openReclaim;
    $("reclaim").textContent = state.openReclaim ? "A reclaim of yours has no answer yet" : "Reclaim after the deadline";
    $("mkreceipt").hidden = !settled;
    refreshNewRound();

    card("c-pay", p.status === "LOCKED" ? "waiting" : "done");
    if (p.status === "CLAIMED") {
      say($("pay-log"), "payment #" + p.id + " is CLAIMED: the recipient took it to their own wallet. The escrow paid " + PF.pft(p.net) + " " + PF.CFG.tokenCode + " to the addresses the legs name, and " + PF.pft(p.fee) + " " + PF.CFG.tokenCode + " was the channel fee.", "good");
    } else if (p.status === "RECLAIMED") {
      say($("pay-log"), "payment #" + p.id + " is RECLAIMED: the money is back in your wallet", "good");
    } else if (!state.wallet) {
      say($("pay-log"), "payment #" + p.id + " belongs to sender " + PF.short(p.sender) + ". This browser has no wallet, and only the sender can reclaim a payment.", "bad");
    } else if (!mine) {
      say($("pay-log"), "payment #" + p.id + " belongs to sender " + PF.short(p.sender) + ", and only that sender can reclaim it. This browser's wallet is " + PF.short(state.wallet.publicKey) + ".", "bad");
    } else if (pastDeadline) {
      say($("pay-log"), "payment #" + p.id + " is still locked and past its deadline on the ledger, so you can reclaim it", "bad");
    } else {
      say($("pay-log"), "payment #" + p.id + " is held by the escrow; the recipient can claim it until the deadline", "good");
    }
  } catch (e) {
    if (!state.payment || String(state.payment.id) !== wanted) return;
    // A read that did not come back is not a payment that failed, and a payment that does not exist is
    // neither. The card names which of the three this is, because the reader's next step differs.
    state.statusUnread = true;
    $("p-status").textContent = "not read yet";
    card("c-pay", "unknown");
    say($("pay-log"), "this page could not read payment #" + state.payment.id + " from the contract: " + PF.readableError(e) + " That is a read that did not come back, not a payment that failed: nothing was signed or sent by it, and this page cannot yet say whether the money is held or settled. It asks again every few seconds. The payment can also be read directly: " + location.origin + "/track.html?id=" + state.payment.id + ".", "bad");
    paintRequestGate();
  }
}

function watch() {
  if (state.poll) return;
  state.poll = setInterval(() => { if (state.payment) refreshPayment(); }, 7000);
}

async function reclaim() {
  if (state.busy || !state.payment) return;
  state.busy = true;
  $("reclaim").disabled = true;
  say($("pay-log"), "signing the reclaim with this browser's wallet...");
  try {
    const S = PF.sdkSync();
    const kp = state.keypair || S.Keypair.fromSecret(state.wallet.secret);
    const res = await PF.reclaimPayment({ id: state.payment.id, keypair: kp });
    say($("pay-log"), "reclaimed - tx " + res.hash, "good");
    // the reclaim is a transaction too: it is written with the payment so a reload still shows it
    const stored = storedPayment();
    try { localStorage.setItem(LS_PAYMENT, JSON.stringify({ ...stored, id: state.payment.id, reclaimTx: res.hash })); } catch (e) { /* the page still works */ }
    $("pay-links").hidden = false;
    $("l-tx").href = PF.txLink(res.hash);
    $("l-tx").textContent = "Reclaim transaction";
    $("l-tx").hidden = false;
    await refreshPayment();
    await showWallet();
  } catch (e) {
    say($("pay-log"), reclaimFailure(e), "bad");
    // a reclaim whose answer never came is the one case where the button stays off: the sentence
    // above says to read the status first, and the page reads it every few seconds, so the read that
    // settles it is what turns the button back on.
    if (e && e.unknown) await refreshAttempts();
    if (!(e && e.unknown) && !state.openReclaim) $("reclaim").disabled = false;
  }
  state.busy = false;
}

/* Start a new round without losing a payment that is still open.
 *
 * A round is the request, the answer and the payment card in front of you. Clearing the round must
 * not throw away a payment the escrow still holds: if it is still LOCKED or EXPIRED, its id stays in
 * this browser, the card says so, and the links to track it and to its claim page stay on screen. A
 * settled payment has nothing left to look after, so its record is cleared. */
function startNewRound() {
  const open = state.payment && (state.payment.status === "LOCKED" || state.payment.status === "EXPIRED");
  const openId = open ? state.payment.id : null;
  if (!open) {
    try { localStorage.removeItem(LS_PAYMENT); } catch (e) { /* the page still works */ }
  }
  try { localStorage.removeItem(LS_REQUEST); } catch (e) { /* the page still works */ }
  if (state.poll) { clearInterval(state.poll); state.poll = null; }
  state.request = null;
  state.answer = null;
  state.payment = null;

  // back to the start of the flow, with the wallet untouched
  $("req-out-wrap").hidden = true;
  $("req-out").value = "";
  $("amount").value = "0.1";
  $("window").value = "1800";
  $("ans-paste").value = "";
  $("ans-kv").hidden = true;
  $("ans-read").hidden = false;
  $("lock").hidden = true;
  $("lock").disabled = true;
  $("pay-kv").hidden = true;
  $("pay-links").hidden = true;
  $("receipt-wrap").hidden = true;
  $("receipt-log").textContent = "";
  $("mkreceipt").hidden = true;
  $("reclaim").hidden = true;
  $("check").hidden = true;
  $("l-tx").hidden = true;
  say($("ans-log"), "no answer open");
  card("c-answer", "off");
  card("c-request", state.wallet ? "waiting" : "off");
  sayRequestState();
  paintRequestGate();
  card("c-pay", open ? "waiting" : "off");

  if (open) {
    say($("pay-log"), "payment #" + openId + " is still open: this round is cleared, but the payment is not. It stays on the chain and in this browser, so reloading brings it back into this card.");
    $("carry").hidden = false;
    $("carry-log").textContent = "Payment #" + openId + " is still held by the escrow. Track it, or send its claim link to the recipient again.";
    $("l-carry-track").href = "./track.html?id=" + openId;
    $("l-carry-claim").href = location.origin + "/receive.html#claim=" + openId;
    $("carry-links").hidden = false;
  } else if (state.payment && state.payment.status === "LOCKED") {
    say($("pay-log"), "payment #" + state.payment.id + " is locked: the escrow holds it until the deadline, and the recipient can claim it until then", "good");
  } else {
    say($("pay-log"), "nothing locked yet");
    $("carry").hidden = true;
    $("carry-links").hidden = true;
  }
  // the address bar no longer names the old payment, so a reload does not reopen it
  try { history.replaceState(null, "", location.pathname); } catch (e) { /* the page still works */ }
  refreshNewRound();
}

/* The button only makes sense when there is a round to start over from. */
/* One control that clears what this page keeps and only what this page keeps: the sender wallet,
 * the request and the payment record. The front page widget keeps its own wallets under different
 * keys, and those are not touched here. */
function startClean() {
  // one press does not delete a key: the wallet's secret is in this browser and nothing can restore
  // it, so the press is confirmed, and a declined one changes nothing
  if (!confirm("Clear the demo wallet, the request and the payment record this browser kept? The wallet's secret key is deleted from this browser and cannot be recovered. Nothing on the chain changes: a payment already locked stays locked until it is claimed or reclaimed.")) return;
  // the attempt records belong to the wallet being cleared: leaving them behind keeps the next
  // round's Lock button off for a send the new wallet never made
  const keys = [PF.walletKey("sender"), LS_REQUEST, LS_PAYMENT, "pf.attempts.v1"];
  for (const k of keys) { try { localStorage.removeItem(k); } catch (e) { /* the page still works */ } }
  try { for (const k of Object.keys(localStorage)) { if (k.indexOf(LS_DRIPPED) === 0) localStorage.removeItem(k); } } catch (e) { /* the page still works */ }
  location.replace(location.pathname);
}

function refreshNewRound() {
  $("newround").hidden = !(state.request || state.payment || !$("carry").hidden);
}

function unlockFlow() {
  const hasWallet = !!state.wallet;
  card("c-wallet", hasWallet ? "done" : "waiting");
  card("c-request", hasWallet ? "waiting" : "off");
  card("c-answer", "off");
  card("c-pay", "off");
  paintRequestGate();
  $("create").hidden = hasWallet;
  refreshNewRound();
}

async function boot() {
  // Before anything on this page offers a lock: the attempt a previous visit wrote down is read from
  // storage and asked about, so a reload lands on the same "unknown" the last visit ended on.
  await refreshAttempts();
  ensureAttemptPoll();
  // an attempt written down in another tab is this tab's business too: without this, a second tab
  // that loaded before the send would keep offering a lock it knows nothing about
  window.addEventListener("storage", (ev) => {
    if (ev.key && ev.key !== "pf.attempts.v1" && ev.key !== LS_PAYMENT) return;
    refreshAttempts().catch(() => {});
    // the other tab may also have written the payment this one is showing: an attempt record alone
    // leaves the card saying "not locked yet" about a payment that is on the chain
    if (state.payment && state.payment.id) refreshPayment().catch(() => {});
  });
  $("create").addEventListener("click", createWallet);
  // the second attempt is a press of its own: nothing is simulated, signed or sent before it
  if ($("lock-again")) $("lock-again").addEventListener("click", () => {
    if (state.busy) return;                       // a press that arrives during a send is not a second send
    // this press owns the one send it starts: both controls go off before the flow begins
    $("lock-again").hidden = true;
    $("lock-again").disabled = true;
    if ($("lock")) { $("lock").hidden = true; $("lock").disabled = true; }
    lock();
  });
  $("fund").addEventListener("click", createWallet);
  // the two things this page asks a person to hand over are a link and an address, and both are long
  // enough that selecting them by hand is where a copy goes wrong
  const copy = async (text, label) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      say($("wallet-log"), label + " copied");
    } catch (e) {
      say($("wallet-log"), "this browser would not let the page copy: select the text and copy it yourself", "bad");
    }
  };
  if ($("copy-addr")) $("copy-addr").addEventListener("click", () => copy($("addr").textContent, "address"));
  if ($("copy-req")) $("copy-req").addEventListener("click", () => copy($("req-out").value, "request link"));
  $("make").addEventListener("click", makeRequest);
  $("newround").addEventListener("click", startNewRound);
  if ($("start-clean")) $("start-clean").addEventListener("click", startClean);
  $("ans-read").addEventListener("click", readAnswer);
  $("lock").addEventListener("click", lock);
  $("check").addEventListener("click", refreshPayment);
  $("mkreceipt").addEventListener("click", makeReceipt);
  $("reclaim").addEventListener("click", reclaim);

  state.wallet = PF.loadWallet("sender");
  if (!state.wallet && PF.walletLoadProblem) say($("wallet-log"), PF.walletLoadProblem, "bad");
  try { await PF.sdk(); } catch (e) { say($("wallet-log"), PF.readableError(e), "bad"); return; }
  if (state.wallet) {
    // A secret can pass the shape check and still fail the keypair constructor: a wrong checksum
    // throws there, and that exception used to escape boot() and leave the page on "no wallet yet"
    // with a valid payment link in the URL and no way out of it.
    let built = null;
    try { built = PF.sdkSync().Keypair.fromSecret(state.wallet.secret); } catch (e) { built = null; }
    if (!built) {
      try { localStorage.removeItem(PF.walletKey("sender")); } catch (e) { /* the page still works */ }
      state.wallet = null;
      state.keypair = null;
      say($("wallet-log"), "the wallet this browser had saved does not pass its own checksum, so its secret key cannot sign anything and it has been cleared. Create a new wallet to carry on, or use start clean in this browser.", "bad");
    } else {
      state.keypair = built;
      const pairProblem = PF.pairProblem(state.wallet, state.keypair);
      if (pairProblem) {
        try { localStorage.removeItem(PF.walletKey("sender")); } catch (e) { /* the page still works */ }
        state.wallet = null;
        state.keypair = null;
        say($("wallet-log"), pairProblem, "bad");
      } else {
        await showWallet();
      }
    }
  }
  // the request lines count against the contract's clock, not this browser's
  const contractClock = await readContractClock();

  try {
    const raw = localStorage.getItem(LS_REQUEST);
    if (raw) {
      const req = JSON.parse(raw);
      if (req && req.quote) {
        state.request = req;
        $("req-out").value = location.origin + "/receive.html#req=" + PF.encodeRequest(req);
        $("req-out-wrap").hidden = false;
        // the deadline is the ledger's, so the page asks the contract whether the request still
        // stands instead of trusting the clock in this browser or a stored status
        if (contractClock === null) {
          // the deadline is the escrow's, and this page could not read its clock: it says so instead
          // of calling the request open or expired on the browser's clock
          say($("req-log"), "this page could not read the escrow's clock after two tries, so it cannot say whether that earlier request is still open. Reload the page to try the read again.", "bad");
          card("c-request", "done");
        } else if (req.deadline - contractClock > 0) {
          state.requestLive = true;
          say($("req-log"), "an earlier request is still open: " + PF.pft(req.net) + " " + PF.CFG.tokenCode + " until " + fmtTime(req.deadline) + " (" + countdown(req.deadline) + "). Create a new one to replace it.");
          // the sentence carries a countdown and stays on screen until something replaces it, so it
          // keeps counting through the shared log ticker
          tickLog($("req-log"), req.deadline, "an earlier request is still open");
        } else {
          say($("req-log"), expiredRequestLine(req), "bad");
        }
        card("c-request", "done");
      }
    }
  } catch (e) { /* a broken entry must not break the page */ }
  unlockFlow();
  if (state.request) card("c-answer", "waiting");

  const frag = new URLSearchParams(location.hash.slice(1));
  const choice = frag.get("choice");
  if (choice) { $("ans-paste").value = location.href; readAnswer(); }
  const payment = frag.get("payment");
  if (payment) {
    state.payment = { id: payment };
  } else {
    // no id in the URL: the payment this browser locked is still this browser's to look after
    try {
      const stored = JSON.parse(localStorage.getItem(LS_PAYMENT) || "null");
      if (stored && stored.id) state.payment = { id: String(stored.id) };
    } catch (e) { /* a broken entry must not break the page */ }
  }
  if (state.payment) {
    $("check").hidden = false;
    await refreshPayment();
    watch();
  } else {
    // the third case a reader can meet: there is no payment, so there is nothing on the chain to read
    $("p-status").textContent = "no payment";
    say($("pay-log"), "this browser has no payment to look at yet: no lock has been sent from here, so there is nothing on the contract to read. A payment appears here once a lock from this wallet lands.");
  }
}

boot().catch((e) => {
  // a failure in the first half of boot must not leave the page silent: say it where the page
  // already talks, and point at the one control that starts from nothing
  try { say($("wallet-log"), "this page stopped while starting up: " + PF.readableError(e) + ". Nothing was signed and nothing was sent. Reload the page, or use start clean in this browser.", "bad"); } catch (e2) { /* nothing left to say it with */ }
});
