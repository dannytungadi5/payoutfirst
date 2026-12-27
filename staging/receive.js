import * as PF from "./pf-peer.js";
import { stroopsFromDecimal } from "./pf-units.js";
import { statusLabel, receiptOffer, receiptLinkView } from "./pf-view.js";
import * as AT from "./pf-attempts.js";

const $ = (id) => document.getElementById(id);
const say = (el, text, tone) => { el.textContent = text; if (tone) el.setAttribute("data-tone", tone); else el.removeAttribute("data-tone"); };

const LS_PAYMENT = "pf.peer.recipient.payment";
/* The choose card shows "—" before a request is read. Two states produce that, and they are not the
 * same sentence: a request that is still being read back, and no request at all. */
const WAIT_SENTENCE = "the four figures below wait for a request: read the one you were sent in step 02, and they fill in.";
const READING_SENTENCE = "reading the request this browser kept, one moment.";
const LS_REQUEST = "pf.peer.recipient.request";
const LS_ANSWER = "pf.peer.recipient.answer";

const state = {
  clockUnknown: false,
  reading: false,      // a stored request is being read back, which is not the same as no request
  wallet: null,
  // what this browser's own Claim click did: {mine:true,hash} when the click is the claim that
  // settled the payment, {mine:false,reason} when the escrow refused it. Read by renderPayment, so
  // a status poll cannot turn a refused click into "CLAIMED" with no owner.
  claim: null,
  keypair: null,
  request: null,
  route: "bank",
  // nothing is picked until the reader picks it: a default channel shows a fee for a choice
  // nobody made, and the fee is part of what they sign
  routePicked: false,
  split: "off",
  fees: {},
  signed: null,        // {entry, code, terms}
  payment: null,
  poll: null,
  lastCount: 0,
  busy: false,
  // a claim this browser signed and could not confirm, read from storage so a reload keeps it
  openClaim: null,
  saidAttempt: null,
  attemptPoll: null,
};

function card(id, st) {
  const el = $(id);
  if (el) el.setAttribute("data-state", st);
}

function fmtTime(unix) {
  if (!unix) return "—";
  const d = new Date(unix * 1000);
  return d.toLocaleString(undefined, { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "short" });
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

/* ------------------------------------------------------------------ wallet */

async function showWallet() {
  if (!state.wallet) { $("addr").textContent = "no wallet yet"; $("wallet-kv").hidden = true; return; }
  $("addr").textContent = state.wallet.publicKey;
  $("wallet-kv").hidden = false;
  // the same three states as the sender page: reading, could not be read, and an account that
  // really is not on chain yet. An empty cell would hide all three.
  $("w-xlm").textContent = "reading...";
  $("w-pft").textContent = "reading...";
  $("w-line").textContent = "reading...";
  try {
    const b = await PF.balanceOf(state.wallet.publicKey);
    $("w-xlm").textContent = b.missing ? "not on chain yet" : b.xlm.toFixed(2);
    $("w-pft").textContent = b.missing ? "—" : b.pft.toFixed(7).replace(/0+$/, "").replace(/\.$/, "");
    $("w-line").textContent = b.trustline ? "yes" : "no";
  } catch (e) {
    $("w-xlm").textContent = "could not be read";
    $("w-pft").textContent = "could not be read";
    $("w-line").textContent = "could not be read";
  }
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
// A request can expire while this page is open. The button has to stop being offered the moment it
// does, not only when the page is loaded: a live button that refuses when pressed is still an offer.
setInterval(function () {
  if (state.request && requestExpired() && !state.signed) {
    const b = $("sign");
    if (b && !b.disabled) {
      b.disabled = true;
      b.textContent = "Request expired, ask for a new link";
      say($("answer-log"), "this request expired at " + fmtTime(state.request.deadline) + ", so it can no longer be signed. Ask the sender for a new request.", "bad");
    }
  }
}, 5000);

setInterval(function () {
  Array.prototype.forEach.call(document.querySelectorAll("[data-unix]"), function (el) {
    const unix = Number(el.dataset.unix);
    if (!unix) return;
    el.textContent = (el.dataset.prefix || "") + (el.dataset.settled ? "" : " (" + countdown(unix) + ")");
  });
}, 15000);

async function createWallet() {
  if (state.busy) return;
  state.busy = true;
  $("create").disabled = true;
  say($("wallet-log"), "creating a wallet in this browser...");
  try {
    await PF.sdk();
    state.wallet = PF.loadWallet("recipient") || await PF.createWallet("recipient");
    state.keypair = PF.sdkSync().Keypair.fromSecret(state.wallet.secret);
    say($("wallet-log"), "wallet " + PF.short(state.wallet.publicKey) + " created in this browser");
    await showWallet();
    renderChoice();
    say($("wallet-log"), "asking the friendbot for testnet XLM and opening a PFT trustline...");
    const b = await PF.ensureFunded(state.keypair, {
      withPft: false,
      say: (line) => say($("wallet-log"), line),
    });
    await showWallet();
    say($("wallet-log"), "ready: " + b.xlm.toFixed(2) + " XLM for fees, trustline " + (b.trustline ? "open" : "missing"), "good");
    card("c-wallet", "done");
    $("fund").hidden = false;
    await unlockFlow();
  } catch (e) {
    say($("wallet-log"), PF.readableError(e), "bad");
    // the key was made before the funding step could fail, so the wallet exists either way: the
    // button that makes one has done its job, and Retry funding is the one that applies now
    if (state.wallet) $("create").hidden = true;
    $("create").disabled = false;
  }
  state.busy = false;
}

/* ----------------------------------------------------------------- request */

async function readRequest() {
  const raw = PF.codeFromPasted($("req-paste").value, "req");
  if (!raw) { say($("req-log"), "paste the request you were sent first", "bad"); return; }
  // what was stored before this read overwrites it: an answer is only put back when it was signed
  // for the same request, so the comparison has to be made against the old value
  let previousStored = null;
  try { previousStored = localStorage.getItem(LS_REQUEST); } catch (e) { /* the page still works */ }
  try {
    const req = PF.decodeRequest(raw);
    if (req.escrow && req.escrow !== PF.CFG.escrow) throw new Error("this request is for a different escrow contract");
    state.request = req;
    // the request this browser read is kept: a reload is the same reader coming back, and asking
    // for the link again is the step /send does not make them repeat
    try { localStorage.setItem(LS_REQUEST, raw); } catch (e) { /* the page still works */ }
    const clockNow = await readContractClock();
    $("req-kv").hidden = false;
    $("req-sender").textContent = PF.short(req.sender);
    $("req-amount").textContent = PF.pft(req.net) + " " + PF.CFG.tokenCode;
    setCountdown($("req-deadline"), req.deadline, fmtTime(req.deadline));
    $("req-hash").textContent = String(req.quote).slice(0, 16) + "…";
    $("req-paste-wrap").hidden = true;
    $("req-read").hidden = true;
    if (clockNow === null) {
      // the deadline is the escrow's, and a browser clock standing in for it is a guess: this page
      // says it could not read the clock instead of deciding from its own
      say($("req-log"), "this page could not read the escrow's clock after two tries, so it cannot say whether this request is still open: the deadline is " + fmtTime(req.deadline) + " by this browser's clock, and signing on that guess could sign a lock the escrow refuses. Nothing has been signed. Reload the page to try the read again.", "bad");
      card("c-request", "done");
      await unlockFlow();
      return;
    }
    if (requestExpired()) {
      say($("req-log"), "this request expired at " + fmtTime(req.deadline) + ", so it cannot be signed: the escrow refuses a lock whose deadline has passed. Ask the sender for a new request.", "bad");
      card("c-request", "done");
      await unlockFlow();
      return;
    }
    say($("req-log"), "request open: " + PF.pft(req.net) + " " + PF.CFG.tokenCode + " from " + PF.short(req.sender), "good");
    restoreAnswer(sameRequestAs(previousStored, raw));
    card("c-request", "done");
    await loadFees();
    await unlockFlow();
  } catch (e) {
    say($("req-log"), PF.readableError(e), "bad");
  }
}

/* An answer this browser signed is put back when the request it was signed for is the one on screen:
 * a reload, or reopening the link from the URL, should not cost a second signature. */
/* Two links can carry the same request in different encodings: padding, case, an extra parameter.
 * The stored one is compared by what it decodes to, not by the characters it happens to use, so an
 * equivalent link still restores the answer and a genuinely different request still does not. */
function sameRequestAs(stored, current) {
  if (!stored || !current) return false;
  if (stored === current) return true;
  try {
    const a = PF.decodeRequest(PF.codeFromPasted(stored, "req") || stored);
    const b = PF.decodeRequest(PF.codeFromPasted(current, "req") || current);
    const canon = (o) => JSON.stringify(Object.keys(o).sort().reduce((acc, k) => { acc[k] = o[k]; return acc; }, {}));
    return canon(a) === canon(b);
  } catch (e) { return false; }
}

function restoreAnswer(sameRequest) {
  if (!sameRequest) return;
  try {
    const link = localStorage.getItem(LS_ANSWER);
    if (!link || !state.request) return;
    // the answer has to belong to the wallet on this page now, and its signature has to still
    // verify: a wallet swapped in this browser, or a stored string that was edited, must not be
    // put back as if this browser had just signed it.
    // the stored value is the whole link the recipient sends back, so the code inside it is what
    // gets decoded: decoding the link itself fails, and that failure used to look like "nothing
    // was restored" instead of "the stored answer could not be read".
    const code = PF.codeFromPasted(link, "choice") || link;
    const answer = PF.codeToAnswer(code);
    if (!answer || answer.legacy || !answer.terms || !answer.sig) {
      say($("answer-log"), "an answer this browser saved earlier is not in the current format, so it was not put back. Sign the request again to get a fresh answer.", "bad");
      return;
    }
    // the signer is the address in the entry's credentials, not a field on the terms: the terms
    // this build signs carry escrow, sender, recipient, token, net, route, fee, total, quoteHash,
    // deadline, legs and dest, and no signer at all. Reading terms.signer made every restored
    // answer look like somebody else's.
    const signer = PF.entryAddress(answer.entry) || String((answer.terms && answer.terms.signer) || "");
    if (!signer) {
      say($("answer-log"), "an answer this browser saved earlier does not name the wallet that signed it, so this page cannot tell whose it is. It was not put back. Sign the request again to get a fresh answer.", "bad");
      return;
    }
    if (!state.wallet || !state.wallet.publicKey || signer !== state.wallet.publicKey) {
      say($("answer-log"), "an answer this browser saved earlier was signed by " + PF.short(signer) + ", which is not the wallet on this page (" + PF.short((state.wallet && state.wallet.publicKey) || "none") + "), so it was not put back. Sign the request again with this wallet.", "bad");
      return;
    }
    if (!PF.verifyTerms({ terms: answer.terms, sigHex: answer.sig, publicKey: signer })) {
      say($("answer-log"), "an answer this browser saved earlier does not carry a valid signature from this wallet, so it was not put back. Sign the request again.", "bad");
      return;
    }
    // the route on screen has to be the one the restored answer agreed to: leaving the picker on
    // its default shows bank selected over an answer that signed e-wallet
    if (answer.terms.route && PF.CFG.routes.includes(answer.terms.route)) {
      state.route = answer.terms.route;
      state.routePicked = true;
      renderRoutes();
      renderChoice();
    }
    $("answer-link-wrap").hidden = false;
    $("answer-link").value = link;
    say($("answer-log"), "this browser signed an answer to this request earlier, and its signature checks out against this wallet. The answer box above holds the link; sign again if the request has changed.", "good");
  } catch (e) { /* a broken entry must not break the page */ }
}

function applyRequestFromUrl() {
  const frag = new URLSearchParams(location.hash.slice(1));
  const req = frag.get("req");
  if (req) {
    $("req-paste").value = location.href;
    state.reading = true;
    renderChoice();
    readRequest().then(function () { state.reading = false; renderChoice(); });
    return true;
  }
  return false;
}

/* ------------------------------------------------------------------- fees */

function renderRoutes() {
  const box = $("routes");
  box.textContent = "";
  PF.CFG.routes.forEach((route) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip";
    b.dataset.route = route;
    b.setAttribute("aria-pressed", route === state.route && state.routePicked ? "true" : "false");
    const fee = state.fees[route];
    b.textContent = PF.CFG.routeNames[route] + (fee === undefined || fee === null ? "" : " · " + (fee / 100).toFixed(2) + "%");
    b.addEventListener("click", () => { state.route = route; state.routePicked = true; renderRoutes(); renderChoice(); });
    box.appendChild(b);
  });
}

async function loadFees() {
  const out = {};
  await Promise.all(PF.CFG.routes.map(async (route) => {
    try { out[route] = await PF.channelBps(route); } catch (e) { out[route] = null; }
  }));
  state.fees = out;
  renderRoutes();
  renderChoice();
}

async function renderChoice() {
  // the split is a choice about where the money goes, so the second destination is offered as soon
  // as a split is picked, before any request is read: it is the recipient's own address list
  const second = $("leg2").value.trim();
  $("leg2-wrap").hidden = state.split === "off";
  if (state.split === "off") {
    $("leg2-log").textContent = "";
    $("leg2-log").removeAttribute("data-tone");
  } else if (!second) {
    $("leg2-log").textContent = "optional: leave it empty and both legs pay to your own wallet";
    $("leg2-log").removeAttribute("data-tone");
  } else if (PF.isAccountId(second)) {
    $("leg2-log").textContent = "the other share pays to " + PF.short(second);
    $("leg2-log").removeAttribute("data-tone");
  } else {
    // the same check the signature runs, so the hint and the refusal name the same problem
    const bad = PF.addressProblem(second, "second address");
    $("leg2-log").textContent = (bad || "that address cannot be used") + ", so signing is blocked until it is fixed";
    $("leg2-log").setAttribute("data-tone", "bad");
  }
  if (state.wallet) {
    const legs = PF.splitLegs(state.wallet.publicKey, state.split, second);
    $("ch-dest").textContent = legs.map(([to, bps]) => (bps / 100) + "% to " + PF.short(to)).join(", ");
  } else {
    $("ch-dest").textContent = "your wallet, once you create it";
  }
  // never tell a reader to send themselves a link they already opened: while a stored request is
  // being read back the card says so, and only an empty card says the figures are waiting
  const wait = $("choose-wait");
  if (state.reading) {
    if (wait) { wait.hidden = false; wait.textContent = READING_SENTENCE; }
    $("choose-log").textContent = "reading the request…";
    return;
  }
  if (wait) { wait.hidden = !!state.request; wait.textContent = WAIT_SENTENCE; }
  if (!state.request) return;
  if (!state.routePicked) {
    $("ch-fee").textContent = "pick a channel to see its fee";
    $("ch-total").textContent = "\u2014";
    $("choose-log").textContent = "no channel is picked yet: the fee depends on it, and the one you pick is the one you sign";
    card("c-choose", "waiting");
    $("sign").disabled = true;
    return;
  }
  const net = Number(state.request.net);
  const bps = state.fees[state.route];
  let fee = null;
  try { fee = await PF.feeFor(net, state.route); } catch (e) { fee = bps === null || bps === undefined ? null : Math.floor(net * bps / 10000); }
  $("ch-net").textContent = PF.pft(net) + " " + PF.CFG.tokenCode;
  $("ch-fee").textContent = (fee === null ? "—" : PF.pft(fee) + " " + PF.CFG.tokenCode + " on " + (PF.CFG.routeNames[state.route] || state.route) + (bps === null || bps === undefined ? "" : " (" + bps + " bps, " + (bps / 100).toFixed(2) + "%)"));
  $("ch-total").textContent = fee === null ? "—" : PF.pft(net + fee) + " " + PF.CFG.tokenCode;
  $("choose-log").textContent = state.signed
    ? "you signed this channel and split; sign again if you change them"
    : "your choice is signed in the next step";
  card("c-choose", state.signed ? "done" : "waiting");
  $("sign").disabled = !(state.wallet && state.request) || state.busy;
}

/* ------------------------------------------------------------------- sign */

async function signLock(sendAnyway) {
  if (state.busy || !state.wallet || !state.request) return;
  if (!state.routePicked) {
    say($("answer-log"), "no channel is picked yet, so there is no fee to sign. Pick one above; the channel and its fee are part of what your signature covers.", "bad");
    return;
  }
  if (requestExpired()) {
    $("sign").disabled = true;
    $("sign").textContent = "Request expired, ask for a new link";
    say($("answer-log"), "this request expired at " + fmtTime(state.request.deadline) + ": the escrow refuses a lock whose deadline has passed, so nothing was signed and nothing was sent. Ask the sender for a new request.", "bad");
    return;
  }
  state.busy = true;
  $("sign").disabled = true;
  say($("answer-log"), "reading the contract's fee for this channel, so the number you sign is the number it charges...");
  try {
    const S = PF.sdkSync();
    const kp = state.keypair || S.Keypair.fromSecret(state.wallet.secret);
    const net = Number(state.request.net);
    const route = state.route;
    // the fee is part of what the recipient agrees to, so it is read before signing and never
    // guessed: a page that cannot read it has no number to put in front of them
    let fee = null;
    let total = null;
    let feeError = null;
    try {
      fee = await PF.feeFor(net, route);
      total = await PF.totalFor(net, route);
    } catch (e) {
      feeError = e;
    }
    if (feeError || fee === null || fee === undefined || total === null || total === undefined) {
      throw new Error("the contract's fee for " + (PF.CFG.routeNames[route] || route) + " could not be read just now, so there is no number to sign against. This is a read failure on the escrow contract, not something you did. Nothing was signed and nothing was sent; try again in a moment.");
    }
    fee = Number(fee);
    total = Number(total);
    // a payout destination cannot be undone once the money is locked, so a mistyped address stops
    // the signature here instead of becoming a payment to a stranger
    const second = $("leg2").value.trim();
    if (state.split !== "off" && second) {
      // one check decides this, the same one the sender page and the widget run, so a bad address is
      // described the same way wherever it was typed
      const bad = PF.addressProblem(second, "second address");
      if (bad) throw new Error(bad + ", so nothing was signed and nothing was sent. A payout to a mistyped address cannot be undone: fix it, or clear it to pay both legs to your own wallet.");
    }
    // The floor is the recipient's own number: the least this payment may pay them. It is signed
    // with the rest of the quote, and the contract refuses a lock below it.
    const floorField = $("floor") ? $("floor").value.trim() : "";
    let floor = 0;
    if (floorField) {
      // Read the digits, not a float: Number("0.0000003") * 1e7 is 2.9999999999999996, and rounding
      // that down signs a floor one stroop below the one on screen.
      try {
        floor = stroopsFromDecimal(floorField);
      } catch (e) {
        throw new Error("the floor has to be a plain amount of PFT, zero or more, with at most seven decimals (" + String(e.message) + "). Nothing was signed and nothing was sent.");
      }
      if (floor > Number(state.request.net) && !sendAnyway) {
        // The warning comes first, and the way to see the contract's own refusal is a separate,
        // deliberate step: signing a floor above the net can only end one way, and the reader
        // should see that ending rather than take this page's word for it.
        const anyway = $("sign-anyway");
        if (anyway) {
          anyway.hidden = false;
          throw new Error("your floor is more than the " + PF.pft(Number(state.request.net)) + " " + PF.CFG.tokenCode + " being sent, so the contract will refuse this lock. Lower the floor, ask for a larger payment, or sign it anyway and let the contract say no: nothing has been signed or sent yet.");
        }
        throw new Error("your floor is more than the " + PF.pft(Number(state.request.net)) + " " + PF.CFG.tokenCode + " being sent, so the contract would refuse this lock. Lower the floor or ask for a larger payment; nothing was signed and nothing was sent.");
      }
    }
    const legs = PF.splitLegs(state.wallet.publicKey, state.split, second);
    if (total !== net + fee) {
      throw new Error("the contract answered with a fee and a total that do not add up for " + (PF.CFG.routeNames[route] || route) + ". Nothing was signed and nothing was sent; try again in a moment, and if it keeps happening the contract's channel table is what needs a look.");
    }
    const args = PF.lockArgs({
      sender: state.request.sender,
      recipient: state.wallet.publicKey,
      net: Number(state.request.net),
      route: state.route,
      quoteHash: PF.bytesFromHex(state.request.quote),
      deadline: Number(state.request.deadline),
      legs,
      dest: state.wallet.publicKey,
      floor,
      payoutId: PF.payoutIdFor(state.request.quote),
    });
    const { entry, expiresAtLedger } = await PF.signLockEntry({ keypair: kp, args });
    const lock = PF.describeLock(entry);
    const terms = PF.termsFromLock(lock, fee, total);
    const sig = PF.signTerms({ keypair: kp, terms });
    const code = PF.entryToCode(entry, terms, sig);
    state.signed = { entry, code, terms, lock, expiresAtLedger };
    $("answer-code").hidden = false;
    $("answer-code").textContent = code;
    $("answer-link-wrap").hidden = false;
    // The link goes back to the sender, so it points at the sender page: opening it there fills the
    // paste box and reads the answer. It used to point at this page, which landed the sender on the
    // recipient flow instead.
    const link = location.origin + "/send#choice=" + code;
    $("answer-link").value = link;
    // the answer survives a reload too: the signature is this browser's, and losing the link to it
    // means signing again for no reason
    try { localStorage.setItem(LS_ANSWER, link); } catch (e) { /* the page still works */ }
    // One button that copies exactly the string the sender's paste box reads, so a 2 kB answer does
    // not have to be selected by hand: a hand-selection that drops the tail is the failure this
    // removes, and the paste box still refuses a truncated answer with its own sentence.
    $("answer-copy").onclick = async function () {
      const text = $("answer-link").value;
      try {
        await navigator.clipboard.writeText(text);
        say($("answer-log"), "copied the whole answer, " + text.length + " characters. Paste it into the sender's answer box.", "good");
      } catch (e) {
        $("answer-link").focus();
        $("answer-link").select();
        say($("answer-log"), "the browser would not let the page write to the clipboard, so the answer is selected instead: copy it with your own shortcut.", "bad");
      }
    };
    say($("answer-log"), "signed. You agreed to " + PF.pft(net) + " " + PF.CFG.tokenCode + " to you" + (legs.length > 1 ? " (" + legs.map(([to, bps]) => (bps / 100) + "% to " + PF.short(to)).join(", ") + ")" : "") + ", a " + PF.pft(fee) + " " + PF.CFG.tokenCode + " channel fee, and " + PF.pft(total) + " " + PF.CFG.tokenCode + " paid by the sender. Your signature covers those numbers: if the contract's fee for this channel changes before the sender locks, their page refuses the lock and asks you to sign again. Send the link above to the sender. The signature is valid until ledger " + expiresAtLedger + " (about an hour).", "good");
    card("c-answer", "done");
    renderChoice();
    waitForLock();
  } catch (e) {
    say($("answer-log"), PF.readableError(e), "bad");
  }
  state.busy = false;
  $("sign").disabled = false;
}

/* -------------------------------------------------------------- the payment */

async function renderPayment(p) {
  state.payment = p;
  // the payment id is the way back to this card after a plain reload, so it is kept with the wallet
  try { localStorage.setItem(LS_PAYMENT, JSON.stringify({ id: String(p.id), at: Date.now() })); } catch (e) { /* the page still works */ }
  $("claim-kv").hidden = false;
  // the payment-id field stays: a reader who has just read one payment usually has another to
  // read, and hiding it left no way back to a second id without a reload
  $("cl-id").textContent = "#" + p.id;
  $("cl-status").textContent = statusLabel(p.status);
  $("cl-net").textContent = PF.pft(p.net) + " " + PF.CFG.tokenCode;
  // what lands in this browser's wallet is the leg that names it, which is not the net when the
  // recipient split the payout to a second address: the two numbers have to be labelled apart
  const mine = state.wallet ? state.wallet.publicKey : null;
  const share = mine ? p.legs.filter((l) => l.to === mine).reduce((sum, l) => sum + Math.floor(Number(p.net) * l.bps / 10000), 0) : null;
  const others = p.legs.filter((l) => l.to !== mine);
  if (!mine) {
    $("cl-share").textContent = "create a wallet to see which leg pays here";
  } else if (!share) {
    $("cl-share").textContent = "none of the legs pay to this wallet";
  } else {
    $("cl-share").textContent = PF.pft(share) + " " + PF.CFG.tokenCode + (others.length ? " · " + others.map((l) => (l.bps / 100) + "% to " + PF.short(l.to) + " as a separate payee").join(", ") : "");
  }
  const bpsNow = state.fees ? state.fees[p.route] : null;
  $("cl-fee").textContent = PF.pft(p.fee) + " " + PF.CFG.tokenCode + " on " + (PF.CFG.routeNames[p.route] || p.route) + (bpsNow === null || bpsNow === undefined ? "" : " (" + bpsNow + " bps, " + (bpsNow / 100).toFixed(2) + "%)");
  const settled = p.status === "CLAIMED" || p.status === "RECLAIMED";
  setCountdown($("cl-deadline"), p.expiry, fmtTime(p.expiry), settled);
  $("cl-hash").textContent = p.quoteHash.slice(0, 16) + "…";
  $("cl-legs").textContent = p.legs.map((l) => (l.bps / 100) + "% to " + PF.short(l.to)).join(", ");
  $("cl-dest").textContent = PF.short(p.dest);
  $("claim-links").hidden = false;
  $("l-track").href = "./track.html?id=" + p.id;
  // The receipt belongs to one payment, so a card that moves to another id drops it before anything
  // else is painted. What is left on screen is decided by the rule, never by what was there before.
  if (state.receipt && String(state.receipt.id) !== String(p.id)) state.receipt = null;
  // "Check the receipt" used to open the empty checker, which fills its box with the sample receipt
  // for payment 109: the visitor asked about this payment and got a verdict about another one. The
  // link is built from this payment's own lock and settlement transactions, once per payment.
  paintReceiptLink(p);
  if (settled && !state.receipt) buildReceiptLink(p);
  // The window a claim has left belongs to the escrow, not to this browser: the same clock /send
  // reads before it offers a reclaim. A browser a minute fast refuses a claim the contract would
  // still take, and one a minute slow offers a button the contract refuses.
  const ledgerNow = await readContractClock();
  const claimable = ledgerNow !== null && p.status === "LOCKED" && p.recipient === (state.wallet && state.wallet.publicKey) && p.expiry > ledgerNow;
  if (ledgerNow === null) {
    say($("claim-log"), "this page could not read the escrow's clock after two tries, so it will not offer a claim it cannot time: reload the page to try the read again.", "bad");
  }
  $("claim-do").hidden = false;
  $("claim-do").disabled = !claimable || !!state.openClaim;
  $("claim-do").textContent = state.openClaim ? "A claim of yours has no answer yet" : "Claim to my wallet";
  card("c-claim", p.status === "LOCKED" ? "waiting" : "done");
  if (p.recipient !== (state.wallet && state.wallet.publicKey)) {
    say($("claim-log"), "payment #" + p.id + " was locked to " + PF.short(p.recipient) + ", which is not this browser's wallet, so this page cannot claim it", "bad");
  } else if (p.status === "CLAIMED") {
    // CLAIMED alone does not say who claimed it, and a page that shows CLAIMED right after a refused
    // click reads as if the click worked. The claim outcome decides the sentence.
    const c = state.claim;
    if (c && c.mine) {
      say($("claim-log"), "payment #" + p.id + " " + statusLabel("CLAIMED") + ": the claim this browser signed is the one that settled it" + (c.hash ? " (tx " + String(c.hash).slice(0, 10) + "…)" : "") + ", and the escrow paid the legs on chain, to the address each leg names", "good");
    } else if (c && c.reason === "already") {
      say($("claim-log"), "payment #" + p.id + " " + statusLabel("CLAIMED") + ", but not by the click you just made: a claim was recorded before it, so the escrow refused yours. Nothing was paid out of the escrow by this click; the only cost a refused claim can carry is the network fee for the attempt, and that fee is spent only if the attempt reached the network. The claim that settled it was signed by " + PF.short(p.recipient) + ", the address this payment pays to. Check the settlement transaction on Track before treating this payment as yours.", "bad");
    } else if (state.wallet && p.recipient === state.wallet.publicKey) {
      // the payment pays to this wallet, and only that address can claim it: so this wallet signed
      // the claim, and this page simply was not open when it landed. Saying "someone else claimed
      // it" here would read as if the money had been taken by a stranger.
      say($("claim-log"), "payment #" + p.id + " " + statusLabel("CLAIMED") + ": this wallet signed the claim and this page was reloaded after it landed. The escrow paid the legs on chain, to the address each leg names.", "good");
    } else {
      say($("claim-log"), "payment #" + p.id + " " + statusLabel("CLAIMED") + ": the escrow paid the legs on chain, to the address each leg names. This page did not sign that claim; it was signed by " + PF.short(p.recipient) + ", the address this payment pays to.", "good");
    }
  } else if (p.status === "RECLAIMED") {
    say($("claim-log"), "payment #" + p.id + " was reclaimed by the sender after the deadline", "bad");
  } else if (p.expiry <= ledgerNow) {
    $("claim-do").textContent = "Claim to my wallet (deadline passed)";
    say($("claim-log"), "the deadline has passed, so this payment can no longer be claimed", "bad");
  } else {
    say($("claim-log"), "payment #" + p.id + " is held by the escrow until the deadline. Claiming is signed by this browser's wallet.", "good");
    // while the money is still in the escrow it can still move without this page doing anything:
    // the sender can reclaim it the moment the deadline passes, so the card keeps reading the
    // contract instead of offering a Claim button for a payment that is already gone
    watchStatus();
  }
}

/* A receipt this page can hand over is the one the check page can confirm: every value below is
 * read from the contract and the two transactions, so the checker compares them with the chain
 * rather than with this page. If either transaction cannot be found, the link falls back to Track,
 * which builds the same receipt from the escrow's own events. */
/* The one place the receipt link is written. It shows a receipt only when the rule says this payment
 * has one of its own; otherwise the link is hidden rather than left pointing at another payment. */
function paintReceiptLink(p) {
  const link = $("l-receipt");
  if (!link) return;
  const offer = receiptOffer({
    status: p && p.status,
    viewingId: p && p.id,
    receiptId: state.receipt && state.receipt.id,
  });
  const view = receiptLinkView({ offer, id: p && p.id, href: state.receipt && state.receipt.href });
  link.hidden = view.hidden;
  if (view.href) link.setAttribute("href", view.href);
  else link.removeAttribute("href");
  link.textContent = view.text;
}

async function buildReceiptLink(p) {
  // A receipt is a record of a settlement, so before the payment settles there is none to offer, and
  // the painter already says so. What is built here is stored with the id it was built for.
  if (p.status !== "CLAIMED" && p.status !== "RECLAIMED") { paintReceiptLink(p); return; }
  try {
    const txs = await PF.findPaymentTxs(p);
    if (!txs.lock || !txs.settlement) throw new Error("the lock or the settlement transaction was not found");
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
    state.receipt = { id: p.id, href: "./receipt.html#r=" + encodeURIComponent(JSON.stringify(receipt)) };
  } catch (e) {
    // a receipt this page could not build is not offered at all; Track still reads the same payment
    state.receipt = null;
  }
  paintReceiptLink(p);
}

let statusPoll = null;
function watchStatus() {
  if (statusPoll) return;
  statusPoll = setInterval(async () => {
    if (!state.payment) { clearInterval(statusPoll); statusPoll = null; return; }
    try {
      const p = await PF.readPayment(state.payment.id);
      if (p.status !== state.payment.status) {
        await renderPayment(p);
        if (p.status !== "LOCKED") { clearInterval(statusPoll); statusPoll = null; }
      }
    } catch (e) { /* the next tick tries again */ }
  }, 8000);
}

async function readClaimById(id) {
  if (!id) return;
  say($("claim-log"), "reading payment #" + id + " from the contract...");
  // a claim outcome and a receipt both belong to one payment: reading another must not inherit either
  state.claim = null;
  state.receipt = null;
  paintReceiptLink(null);
  try {
    const p = await PF.readPayment(id);
    await renderPayment(p);
  } catch (e) {
    say($("claim-log"), PF.readableError(e), "bad");
    // a failed read must not leave the previous payment's card on screen looking like an answer
    state.payment = null;
    $("claim-kv").hidden = true;
    $("claim-do").hidden = true;
    $("claim-links").hidden = true;
    paintReceiptLink(null);
  }
}

/* A claim whose answer never came is written down before the signature, so the button stays off
 * after a reload too. The ledger's answer is the only thing that opens it again. */
function ensureAttemptPoll() {
  if (state.attemptPoll) return;
  if (!state.openClaim) return;
  state.attemptPoll = setInterval(() => { refreshAttempts().catch(() => {}); }, 10000);
}

async function refreshAttempts() {
  const where = { contract: PF.CFG.escrow, network: PF.CFG.passphrase };
  try { await AT.resolveAttempts(Object.assign({ horizon: PF.CFG.horizon }, where)); }
  catch (e) { /* an unreadable history leaves the attempt pending */ }
  const open = AT.openAttempts(Object.assign({ side: "claim" }, where));
  state.openClaim = open.length ? open[0] : null;
  ensureAttemptPoll();
  if ($("claim-do")) {
    if (state.openClaim) { $("claim-do").disabled = true; $("claim-do").textContent = "A claim of yours has no answer yet"; }
    else if ($("claim-do").textContent === "A claim of yours has no answer yet") $("claim-do").textContent = "Claim to my wallet";
  }
  if (state.openClaim) {
    say($("claim-log"), AT.attemptSentence(state.openClaim), "bad");
  } else {
    const last = AT.attemptsFor(Object.assign({ side: "claim" }, where)).slice(-1)[0];
    if (last && last.state !== "pending" && last.state !== "refused" && state.saidAttempt !== last.id) {
      state.saidAttempt = last.id;
      say($("claim-log"), AT.resolutionSentence(last), "good");
    }
  }
  return state.openClaim;
}

async function claim() {
  if (state.busy || !state.payment) return;
  state.busy = true;
  $("claim-do").disabled = true;
  say($("claim-log"), "signing the claim with this browser's wallet...");
  try {
    const S = PF.sdkSync();
    const kp = state.keypair || S.Keypair.fromSecret(state.wallet.secret);
    const res = await PF.claimPayment({ id: state.payment.id, keypair: kp });
    // this click produced a transaction, so this click is the claim that settled the payment
    state.claim = { mine: true, hash: res.hash };
    say($("claim-log"), "claimed by this browser: tx " + res.hash, "good");
    // the read that follows can take a second or two: the card says what just happened now, and the
    // chain's own value replaces it as soon as it arrives
    if ($("cl-status")) $("cl-status").textContent = statusLabel("CLAIMED") + " (this claim, this click)";
    $("claim-links").hidden = false;
    const a = document.createElement("a");
    a.href = PF.txLink(res.hash);
    a.textContent = "transaction";
    $("claim-links").appendChild(a);
    const p = await PF.readPayment(state.payment.id);
    await renderPayment(p);
    await showWallet();
    // what landed, and what this wallet holds now: the card said what was signed, not what arrived,
    // and a reader had to open the wallet card to find out
    const mine = (p.legs || []).filter((l) => l.to === state.wallet.publicKey)
      .reduce((sum, l) => sum + Math.floor(Number(p.net) * Number(l.bps) / 10000), 0);
    let held = null;
    try { const b = await PF.balanceOf(state.wallet.publicKey); held = b && !b.missing ? Number(b.pft) : null; } catch (e) { held = null; }
    say($("claim-log"), "claimed by this browser: tx " + res.hash + ". " + PF.pft(mine) + " " + PF.CFG.tokenCode + " landed in this wallet" + (held === null ? "." : ", which now holds " + PF.pft(Math.round(held * 1e7)) + " " + PF.CFG.tokenCode + "."), "good");
  } catch (e) {
    // A refused claim is not always an error the reader can act on: the usual reason is that the
    // payment was already claimed, here or in another browser, or that the deadline passed. Read
    // the payment back, record which of those it was, and re-render the card: otherwise the status
    // row keeps saying LOCKED and the log keeps the contract's number with no meaning attached.
    // a duplicate of a transaction this session already sent is not a new send: the hash is the one
    // this session recorded earlier, and the page says so instead of implying this click produced it
    const already = e && e.alreadySent ? "This session already submitted that exact transaction, so nothing new was sent: the hash is the one it recorded earlier. " : "";
    // A send whose answer never came is not a send that failed: the claim may be on its way. The
    // sentence says that, and the payment is read again below so the card answers it rather than
    // leaving the reader to guess whether pressing again would claim twice.
    // the network's own words for a send whose answer never came ("Request failed with status code
    // 503") tell a reader nothing they can act on, so this case carries the sentence and no
    // technical tail. It also never says "press again": until the payment is read, a second press
    // could claim a payment this click already claimed.
    const unknown = e && e.unknown
      ? "the claim may or may not have been sent, so this page is reading the payment again before you decide anything. Do not press Claim again until that read answers. "
      : "";
    const why = already + unknown + (e && e.unknown ? "" : PF.readableError(e));
    let handled = false;
    try {
      const now = await PF.readPayment(state.payment.id);
      const status = String(now.status || "").toLowerCase();
      // the same clock the card used to decide whether a claim could be offered: the deadline the
      // escrow holds, not this browser's, or the two disagree about whether the claim was late
      const ledgerNow = await readContractClock();
      if (status === "claimed" || now.claimed === true || now.claimTx) {
        state.claim = { mine: false, reason: "already" };
        handled = true;
      } else if (Number(now.expiry) && Number(now.expiry) < ledgerNow) {
        state.claim = { mine: false, reason: "deadline" };
        handled = true;
      }
      if (handled) {
        // the card now says whose claim it was; the escrow's own refusal stays on the same line so
        // the reader sees both what the contract answered and what it means for this click
        await renderPayment(now);
        say($("claim-log"), ($("claim-log").textContent || "") + " The escrow's answer to this click: " + why, "bad");
      }
    } catch (readErr) {
      // the read that was meant to answer the unknown send failed too: the reader is told that
      // plainly, and pointed at the page that reads the payment without claiming it
      if (e && e.unknown) why += "The payment could not be read either, so open the track page for #" + state.payment.id + " and read its status there before pressing anything. ";
    }
    if (!handled) say($("claim-log"), why, "bad");
    // the sentence above tells the reader not to press again until the payment is read, so the
    // button is left off for that case: a lit button beside that sentence is an invitation to
    // claim twice. A send whose answer never came is the only case that keeps it off; every other
    // refusal is one the reader can act on.
    if (e && e.unknown) await refreshAttempts();
    if (!(e && e.unknown && !handled) && !state.openClaim) $("claim-do").disabled = false;
  }
  state.busy = false;
}

/* --------------------------------------------------------------- the watcher */

/* The recipient has no message from the sender once the lock lands, so the page watches the
 * contract: the quote hash is this request's own random id, so a payment carrying it is this
 * payment and no other. It only reads when the payment count moves. */
function waitForLock() {
  if (state.poll || !state.request) return;
  state.poll = setInterval(async () => {
    if (!state.payment) {
      try {
        const n = await PF.paymentCount();
        if (n > state.lastCount) {
          state.lastCount = n;
          for (let id = n; id >= Math.max(1, n - 3); id--) {
            const p = await PF.readPayment(id);
            if (p.quoteHash === state.request.quote) {
              await renderPayment(p);
              clearInterval(state.poll);
              state.poll = null;
              return;
            }
          }
        }
      } catch (e) { /* the next tick tries again */ }
    } else if (state.payment.status === "LOCKED") {
      try {
        const p = await PF.readPayment(state.payment.id);
        if (p.status !== state.payment.status) await renderPayment(p);
      } catch (e) { /* keep the last reading */ }
    }
  }, 6000);
}

/* The escrow's clock, read twice before this page gives up on it.
 *
 * The deadline and the claim window are the escrow's, so the skew between this browser and the
 * contract is measured rather than assumed. One failed read is retried; if both fail the page says
 * so, because a browser clock standing in for the contract's is a guess about the one thing that
 * decides whether a signature is still worth anything. */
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

/* The deadline is the escrow's, not this browser's: the skew is measured once when the request is
   read, so a clock that is a few minutes off does not decide whether signing is offered. A clock
   that could not be read at all is not an expired request: it is an unknown one, and the page says
   so rather than deciding. */
function requestExpired() {
  if (!state.request || !Number(state.request.deadline)) return false;
  if (state.clockUnknown) return false;
  return Number(state.request.deadline) <= Math.floor(Date.now() / 1000) + (state.clockSkew || 0);
}

async function unlockFlow() {
  const hasWallet = !!state.wallet;
  const hasRequest = !!state.request;
  card("c-wallet", hasWallet ? "done" : "waiting");
  card("c-request", hasRequest ? "done" : hasWallet ? "waiting" : "off");
  card("c-choose", hasRequest ? "waiting" : "off");
  card("c-answer", hasRequest ? "waiting" : "off");
  card("c-claim", "waiting");
  $("req-read").disabled = !hasWallet;
  $("sign").disabled = !(hasWallet && hasRequest) || !!state.signed || requestExpired() || state.clockUnknown;
  $("sign").textContent = hasRequest && requestExpired() ? "Request expired, ask for a new link"
    : hasRequest && state.clockUnknown ? "Cannot read the escrow's clock: reload to try again"
    : "Sign this lock";
  $("create").hidden = hasWallet;
  // the card has to catch up with what just happened on this page: once the wallet exists the
  // request is signed by it, and the line that asked for a wallet is no longer true
  if (hasRequest && requestExpired()) {
    // an expired request is the thing to say, whatever the wallet is doing: it is why the button
    // beside this line is disabled, and it stays true after a wallet is created
    say($("req-log"), "this request expired at " + fmtTime(state.request.deadline) + ", so it cannot be signed: the escrow refuses a lock whose deadline has passed. Ask the sender for a new request.", "bad");
    // the card below says what it is waiting for: with an expired request there is nothing to choose
    if ($("choose-log")) say($("choose-log"), "this request expired, so there is nothing to choose here. Ask the sender for a new request.", "bad");
  } else if (hasRequest && state.clockUnknown) {
    // the deadline is the escrow's, and this page could not read its clock: the button stays off
    // until a reload can read it, instead of signing on the browser's clock
    say($("req-log"), "this page could not read the escrow's clock after two tries, so it cannot say whether this request is still open. Reload the page to try the read again.", "bad");
  } else if (hasWallet && hasRequest) {
    say($("req-log"), "request open: " + PF.pft(state.request.net) + " " + PF.CFG.tokenCode + " from " + PF.short(state.request.sender), "good");
  } else if (!hasWallet) {
    say($("req-log"), "create a wallet first: the request is signed by it");
  }
  // a claim link opened before this browser had a wallet showed the terms with Claim disabled.
  // The button is decided by the wallet, so it has to be decided again now that there is one.
  if (state.payment) await renderPayment(state.payment);
}

async function boot() {
  // the attempt a previous visit wrote down is read before this page offers a claim
  await refreshAttempts();
  ensureAttemptPoll();
  card("c-wallet", "waiting");
  card("c-request", "off");
  card("c-choose", "off");
  card("c-answer", "off");
  card("c-claim", "off");
  $("create").addEventListener("click", createWallet);
  $("fund").addEventListener("click", createWallet);
  $("req-read").addEventListener("click", readRequest);
  $("sign").addEventListener("click", () => signLock(false));
  if ($("sign-anyway")) $("sign-anyway").addEventListener("click", () => signLock(true));
  // The floor refusal is the one thing this build adds, and reaching it by hand means typing a number
  // and knowing it has to be above the amount. One press sets it, and the sentence says what the next
  // press will make the contract do.
  if ($("floor-above")) $("floor-above").addEventListener("click", () => {
    if (!state.request) {
      say($("floor-log"), "read the request you were sent first, in step 02: the floor is a number of PFT to compare with that amount.", "bad");
      return;
    }
    // "half again" in the token's smallest unit: net is a count of stroops, so half of it is rounded
    // up to the next stroop and no float multiply on a decimal amount can turn the promise into
    // something else for a small payment.
    const net = Number(state.request.net);
    const above = net + Math.ceil(net / 2);
    $("floor").value = PF.pft(above);
    say($("floor-log"), "your floor is now " + PF.pft(above) + " " + PF.CFG.tokenCode + " against a payment of " + PF.pft(net) + " " + PF.CFG.tokenCode + ". Press Sign this lock: this page stops you first, and the button it offers signs it anyway so the contract itself can refuse it with BelowFloor (#18).", "bad");
  });
  // the page prints ids as "#116", so a reader types what they see: strip everything that is not a
  // digit rather than handing BigInt a string it cannot convert
  $("claim-read").addEventListener("click", () => readClaimById(String($("claim-id").value).replace(/\D/g, "")));
  $("claim-do").addEventListener("click", claim);
  document.querySelectorAll("#splits .chip").forEach((b) => {
    b.addEventListener("click", () => {
      state.split = b.dataset.split;
      document.querySelectorAll("#splits .chip").forEach((o) => o.setAttribute("aria-pressed", o === b ? "true" : "false"));
      renderChoice();
    });
  });
  // a returning visitor inherits a wallet and a request this browser kept. That is useful, but it
  // has to be visible and it has to be undoable, so the page says what it found and offers one
  // control that starts from nothing.
  (function showInherited() {
    // only what this page itself keeps: the recipient wallet, the request it read, the answer it
    // signed and the payment it was reading. The front page widget keeps its own wallets under
    // pf.wallet.*, and clearing those from here would delete a demo this page never made.
    const keys = [LS_REQUEST, LS_ANSWER, LS_PAYMENT, PF.walletKey("recipient")];
    const found = keys.filter((k) => { try { return !!localStorage.getItem(k); } catch (e) { return false; } });
    if (!found.length) return;
    const what = [];
    if (found.includes(PF.walletKey("recipient"))) what.push("a wallet this page made");
    if (found.includes(LS_REQUEST)) what.push("the request you last opened");
    if (found.includes(LS_ANSWER)) what.push("the answer you signed");
    if (found.includes(LS_PAYMENT)) what.push("a payment id it was reading");
    // a banner with nothing to say is not a banner
    if (!what.length) return;
    const box = $("inherited");
    if (!box) return;
    box.hidden = false;
    $("inherited-log").textContent = "this browser still holds " + what.join(", ") + " from an earlier visit, and this page used it. Start clean clears exactly that, on this page, and leaves the chain and the front page demo wallets untouched.";
    $("start-clean").addEventListener("click", () => {
      for (const k of keys) { try { localStorage.removeItem(k); } catch (e) { /* the page still works */ } }
      try {
        for (const k of Object.keys(localStorage)) { if (k.indexOf("pf.peer.dripped.") === 0) localStorage.removeItem(k); }
      } catch (e) { /* the page still works */ }
      location.replace(location.pathname);
    });
  })();

  $("leg2").addEventListener("input", () => { renderChoice(); });

  state.wallet = PF.loadWallet("recipient");
  if (!state.wallet && PF.walletLoadProblem) say($("wallet-log"), PF.walletLoadProblem, "bad");
  try { await PF.sdk(); } catch (e) { say($("wallet-log"), PF.readableError(e), "bad"); return; }
  if (state.wallet) {
    // a secret can pass the shape check and still fail the keypair constructor (a wrong checksum
    // throws there); that exception used to escape boot() and stop the page
    let built = null;
    try { built = PF.sdkSync().Keypair.fromSecret(state.wallet.secret); } catch (e) { built = null; }
    if (!built) {
      try { localStorage.removeItem(PF.walletKey("recipient")); } catch (e) { /* the page still works */ }
      state.wallet = null;
      state.keypair = null;
      say($("wallet-log"), "the wallet this browser had saved does not pass its own checksum, so its secret key cannot sign anything and it has been cleared. Create a new wallet to carry on, or use start clean in this browser.", "bad");
    } else {
      state.keypair = built;
      const pairProblem = PF.pairProblem(state.wallet, state.keypair);
      if (pairProblem) {
        try { localStorage.removeItem(PF.walletKey("recipient")); } catch (e) { /* the page still works */ }
        state.wallet = null;
        state.keypair = null;
        say($("wallet-log"), pairProblem, "bad");
      } else {
        await showWallet();
        renderChoice();
      }
    }
  }
  renderRoutes();
  await unlockFlow();

  // a link pasted into a tab that already has this page open changes only the hash, so the same
  // work has to happen on a hash change as on a cold load: otherwise a claim link does nothing in
  // a tab that is already sitting on /receive
  function applyUrlState() {
    const claimParam = new URLSearchParams(location.hash.slice(1)).get("claim");
    if (claimParam) {
      // someone arriving from a claim link wants the payment, not a five step form: the steps that
      // only make sense when you are answering a request are taken off the page
      document.body.classList.add("claim-only");
      $("claim-id").value = claimParam;
      readClaimById(claimParam);
    } else {
      // no id in the URL: come back to the payment this browser was already looking at
      try {
        const stored = JSON.parse(localStorage.getItem(LS_PAYMENT) || "null");
        if (stored && stored.id) {
          $("claim-id").value = stored.id;
          // This is a convenience, not a claim that the payment is current: say so, with the id,
          // so a returning reader knows they are looking at an older payment and not a new one. It
          // goes after the read, because the read writes its own line into the same log.
          readClaimById(stored.id).then(function () {
            // The label must not replace the status the read just wrote: both are true and the reader
            // needs both. The label goes first, the status it landed on follows, and the tone of the
            // status is kept so a bad status does not read as a neutral one.
            const el = $("claim-log");
            const status = el.textContent || "";
            const tone = el.getAttribute("data-tone");
            say(el, "showing payment " + stored.id + ", which this browser looked at earlier. It is an older payment, not a new one: paste a request above, or open a claim link, to work on a different payment. " + status, tone);
          });
        }
      } catch (e) { /* a broken entry must not break the page */ }
    }
    if (!applyRequestFromUrl() && state.request === null) {
      // nothing in the URL: put back the request this browser read last, and the answer it signed
      // for it, instead of asking for both again. The paste box stays usable either way.
      try {
        const raw = localStorage.getItem(LS_REQUEST);
        if (raw) {
          $("req-paste").value = raw;
          state.reading = true;
          renderChoice();
          readRequest().then(function () { state.reading = false; renderChoice(); });
        }
      } catch (e) { /* a broken entry must not break the page */ }
    }
  }
  applyUrlState();
  window.addEventListener("hashchange", applyUrlState);
  if (state.wallet && state.request) waitForLock();
}

boot().catch((e) => {
  try { say($("wallet-log"), "this page stopped while starting up: " + PF.readableError(e) + ". Nothing was signed and nothing was sent. Reload the page, or use start clean in this browser.", "bad"); } catch (e2) { /* nothing left to say it with */ }
});
