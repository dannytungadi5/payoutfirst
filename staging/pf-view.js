/* PayoutFirst view: the two-screen stage, drawn from one state object.
 *
 * Nothing here talks to the chain. The controller in payoutfirst-embed.js owns every number and
 * calls update(state); this file only decides what those numbers look like and which control is
 * live. That split keeps the screen honest: a value appears here only because the controller read
 * it, never because the view guessed it.
 */

const fmt = (units, max = 7) => {
  if (units === null || units === undefined || !isFinite(Number(units))) return "-";
  const n = Number(units);
  if (n === 0) return "0";
  return n.toFixed(max).replace(/0+$/, "").replace(/\.$/, "");
};

const short = (a) => (a ? String(a).slice(0, 5) + "..." + String(a).slice(-4) : "-");

const ROUTE_NAMES = { bank: "bank transfer", ewallet: "e-wallet", cash: "cash pickup", usdc: "keep as PFT" };

/* Whether this page may offer a receipt for the payment on screen.
 *
 * A receipt is the record of one settlement. The link to it used to survive a move to another
 * payment, so a payment still held by the escrow could sit under the words "The receipt for this
 * payment" while the receipt that opened belonged to a different, already settled payment and read
 * CHAIN-VERIFIED. A reader could only conclude the payment in front of them had settled. The offer
 * therefore needs both facts: this payment settled, and a receipt built for this payment's own id. */
export function receiptOffer({ status, viewingId, receiptId }) {
  const settled = status === "CLAIMED" || status === "RECLAIMED";
  const viewing = viewingId === null || viewingId === undefined ? "" : String(viewingId);
  if (!settled || !viewing) return "none";
  const built = receiptId === null || receiptId === undefined ? "" : String(receiptId);
  if (!built) return "track";
  return viewing === built ? "receipt" : "none";
}

/* What the link shows for that offer. Kept here, next to the rule, so a check drives the same words
 * the page writes instead of matching them as text. */
export function receiptLinkView({ offer, id, href }) {
  if (offer === "receipt" && href) return { hidden: false, href, text: "The receipt for this payment" };
  if (offer === "track") return { hidden: false, href: "./track.html?id=" + id, text: "Open payment " + id + " on Track" };
  return { hidden: true, href: null, text: "The receipt appears here once this payment settles" };
}

/* The claim line, as a function so a check can run it. An earlier version built this sentence inside
 * the controller with a formatter that does not exist there: the ReferenceError it threw landed in the
 * claim's catch and turned a successful claim into "claim refused". A sentence built from numbers has
 * to be executed by a check, not only matched as text. */
export function claimSentence({ landed, dest, hash, balance, tokenCode }) {
  const held = typeof balance === "number" && isFinite(balance) ? fmt(balance) + " " + tokenCode : null;
  return "claimed " + fmt(landed) + " " + tokenCode + " to " + short(dest)
    + " - tx " + String(hash).slice(0, 10) + "..."
    + (held === null
      ? " - the recipient wallet's balance could not be read just now"
      : " - that wallet now holds " + held);
}

const THREAD_WORD = {
  idle: "no wallets yet",
  funding: "funding both sides",
  ready: "route agreed",
  blocked: "route refused",
  locking: "signing",
  locked: "held in escrow",
  claiming: "settling",
  claimed: "paid",
  expired: "deadline passed",
  reclaiming: "returning",
  reclaimed: "returned to sender",
  error: "stopped",
};

/* A raw RPC status is not a sentence for a reader: "NOT_FOUND" is the ledger saying it has not seen
 * this yet, which is a state of its own, not an error. Every label that paints a status goes through
 * here, so a raw value cannot leak onto the page.
 *
 * Two maps, because two positions: a cell can say "failed on the ledger" on its own, and a line that
 * follows "payment #80" needs a verb. Both are exported, so the pages that paint a status use one
 * sentence table instead of printing the enum and hoping it reads. */
const STATUS_SENTENCE = {
  NOT_FOUND: "not seen on the ledger yet",
  SUCCESS: "on the ledger",
  FAILED: "failed on the ledger",
  LOCKED: "held by the escrow",
  CLAIMED: "paid to the recipient",
  RECLAIMED: "returned to the sender",
  EXPIRED: "past its deadline and still held",
};
const statusLabel = (value) => {
  const key = String(value == null ? "" : value).toUpperCase();
  if (STATUS_SENTENCE[key]) return STATUS_SENTENCE[key];
  return value == null || value === "" ? "-" : String(value);
};
const STATUS_LINE = {
  NOT_FOUND: "is not on the ledger yet",
  SUCCESS: "is on the ledger",
  FAILED: "failed on the ledger",
  LOCKED: "is held by the escrow, waiting for the recipient",
  CLAIMED: "is paid to the recipient",
  RECLAIMED: "is back with the sender",
  EXPIRED: "is past its deadline and still held",
};
const statusLine = (value) => {
  const key = String(value == null ? "" : value).toUpperCase();
  if (STATUS_LINE[key]) return STATUS_LINE[key];
  return value == null || value === "" ? "-" : "is " + String(value);
};
export { statusLabel, statusLine };

export function createView(root) {
  const $ = (sel) => root.querySelector(sel);
  
const set = (sel, text) => { const el = $(sel); if (el && el.textContent !== text) el.textContent = text; };
  const stage = $("#stage");
  const amountInput = $("[data-amount]");
  const routeEls = Array.from(root.querySelectorAll("[data-route]"));
  const splitEls = Array.from(root.querySelectorAll("[data-split]"));

  let last = null;

  function update(state) {
    last = state;
    stage.dataset.phase = state.phase;


    /* ---------------------------------------------------------- sender side */
    // a wallet restored from this browser's storage carries its public key, not an "address"
    // field, so the header has to fall back to it instead of drawing a bare dash
    const addrOf = (w) => (w ? w.address || w.publicKey : null);
    set("[data-sender-addr]", addrOf(state.sender) ? short(addrOf(state.sender)) : "no wallet yet");
    set("[data-recipient-addr]", addrOf(state.recipient) ? short(addrOf(state.recipient)) : "no wallet yet");
    if (addrOf(state.sender)) $("[data-sender-addr]").title = addrOf(state.sender);
    if (addrOf(state.recipient)) $("[data-recipient-addr]").title = addrOf(state.recipient);

    const net = Number(state.amount) || 0;
    const quote = state.quote;
    const fee = quote ? quote.fee : null;
    const total = quote ? quote.total : net;

    set("[data-pay-total]", quote ? fmt(total) : fmt(net));
    // a fee belongs to the channel the reader picked: with no channel picked there is no read
    // running, so the line carries the amount alone instead of waiting for a fee nobody asked for
    set("[data-pay-net]", quote
      ? fmt(net) + " PFT"
      : !state.route
        ? (net > 0 ? fmt(net) + " PFT" : "-")
        : net > 0 ? fmt(net) + " PFT (fee not read yet)" : "-");
    set("[data-pay-fee]", quote ? fmt(fee) + " PFT - " + quote.bps + " bps" : "-");
    // the cap is an absolute number, so it also implies a ceiling on the amount for this route:
    // say it, instead of letting a sender discover it by pressing a dead button
    const capCeiling = quote && quote.bps ? (state.feeCap * 10000) / quote.bps : null;
    set("[data-fee-cap]", fmt(state.feeCap) + " PFT" + (capCeiling ? " · up to " + fmt(capCeiling) + " PFT here" : ""));
    set("[data-pay-sub]", quote
      ? fmt(net) + " to the recipient, plus " + fmt(fee) + " for the route"
      : "the route fee comes from the contract, so it appears once a route is chosen");
    set("[data-sender-balance]", state.sender && state.sender.pft !== null ? fmt(state.sender.pft) + " PFT - " + fmt(state.sender.xlm, 2) + " XLM" : "-");
    set("[data-recipient-balance]", state.recipient && typeof state.recipient.pft === "number" ? fmt(state.recipient.pft) + " PFT" : "-");

    /* ------------------------------------------------------- recipient side */
    set("[data-net-amount]", fmt(net));
    set("[data-net-sub]", state.quote
      ? "net locked at this number; the sender pays the " + fmt(fee) + " fee on top"
      : "the sender pays the fee on top, so this number does not move");

    const idr = $("[data-idr]");
    const rate = state.rates ? state.rates[state.route] : null;
    if (net > 0 && rate) {
      idr.hidden = false;
      const money = (value) => value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const landed = money(net * rate);
      const perPft = money(rate);
      // on a 1 PFT quote the landed amount and the rate are the same number, so name the rate
      // only when it says something the landed amount does not already say
      idr.textContent = landed === perPft
        ? "about " + landed + " IDR, converted at the simulated channel rate"
        : "about " + landed + " IDR at the simulated " + perPft + " IDR per PFT for this channel";
    } else if (net > 0 && state.rates) {
      idr.hidden = false;
      idr.textContent = "kept as PFT on this route: no conversion, no rate";
    } else {
      idr.hidden = true;
    }

    routeEls.forEach((el) => {
      const key = el.dataset.route;
      const info = state.fees ? state.fees[key] : null;
      const pressed = state.route === key;
      el.setAttribute("aria-pressed", pressed ? "true" : "false");
      el.disabled = !state.walletsReady || state.busy || state.settled;
      if (!info) {
        el.removeAttribute("data-blocked");
        // state.fees is written when a read finishes, so a route with no entry after that is a read
        // that failed, not one that is still running: saying "reading..." forever hides a failure
        const failed = !!(state.fees && Object.keys(state.fees).length);
        el.querySelector("[data-route-fee]").textContent = failed ? "could not be read" : state.walletsReady ? "reading..." : "-";
        el.querySelector("[data-route-note]").textContent = failed
          ? "the contract did not answer this route's fee just now - pick a route or change the amount to try again"
          : "";
        return;
      }
      // an unpicked card shows that channel's own rate, not a fee: the fee is what the reader pays
      // once they choose, and a fee on every card reads as four choices already made
      el.querySelector("[data-route-fee]").textContent = pressed
        ? fmt(info.fee) + " fee"
        : fmt(info.bps / 100) + "% channel";
      const note = el.querySelector("[data-route-note]");
      if (!pressed) {
        el.removeAttribute("data-blocked");
        note.textContent = "";
        return;
      }
      if (info.blocked) {
        el.setAttribute("data-blocked", "true");
        note.textContent = "sender pays " + fmt(info.total) + " - above the sender's " + fmt(state.feeCap) + " cap, so it cannot be locked";
      } else {
        el.removeAttribute("data-blocked");
        note.textContent = "sender pays " + fmt(info.total) + " - you receive " + fmt(net);
      }
    });

    splitEls.forEach((el) => {
      el.setAttribute("aria-pressed", state.split === el.dataset.split ? "true" : "false");
      el.disabled = !state.walletsReady || state.busy || state.settled;
    });

    if (state.split === "off") {
      set("[data-legs]", "one leg to this wallet");
    } else {
      const first = Number(state.split);
      set("[data-legs]", "two legs, " + first + "% and " + (100 - first) + "% of the net, both to this wallet");
    }

    /* ------------------------------------------------------------- controls */
    const startBtn = $('[data-action="start"]');
    const lockBtn = $('[data-action="lock"]');
    const reclaimBtn = $('[data-action="reclaim"]');
    const claimBtn = $('[data-action="claim"]');
    const fundBtn = $('[data-action="fund"]');
    const lockHint = $('[data-lock-hint]');

    const wallets = !!state.walletsReady;
    startBtn.hidden = wallets;
    startBtn.disabled = state.busy;
    startBtn.textContent = state.busy && state.phase === "funding" ? "Creating and funding..." : "Create two testnet wallets";

    lockBtn.hidden = !wallets;
    // the label says what the press will do. After a lost race the same button simulates and signs
    // again, so it says that instead of the amount: one control, and it never hides its action. A
    // send whose answer never came disables it outright, and the label says what it is waiting for.
    lockBtn.textContent = state.lockUnknown
      ? "A lock of yours has no answer yet"
      : state.lockAgain
      ? "Simulate and sign again"
      : "Lock " + fmt(net) + " PFT" + (state.quote ? " + " + fmt(fee) + " fee" : "");
    lockBtn.disabled = state.busy || !state.canLock;

    // a dead button with no reason is the worst state on this screen: say which condition
    // failed, and offer the only honest way out when the faucet has not funded the sender
    const senderPft = state.sender && typeof state.sender.pft === "number" ? state.sender.pft : null;
    fundBtn.hidden = !(wallets && senderPft !== null && senderPft <= 0);
    fundBtn.disabled = !!state.busy;
    fundBtn.textContent = state.busy === "funding" ? "Asking the faucet..." : "Retry funding";
    let lockWhy = "";
    if (wallets && !state.busy) {
      if (senderPft !== null && senderPft <= 0) lockWhy = "the sender wallet holds no PFT yet, so there is nothing to lock";
      else if (!state.route) lockWhy = "no channel is picked yet: the fee depends on the channel, and nothing is locked before you choose one";
      else if (!state.quote) lockWhy = "reading the route fee from the contract";
      else if (state.quote.blocked) {
        const ceiling = state.quote.bps ? (state.feeCap * 10000) / state.quote.bps : null;
        lockWhy = "this route's fee passes your cap of " + fmt(state.feeCap) + " PFT"
          + (ceiling ? " above " + fmt(ceiling) + " PFT" : "")
          + ", so lower the amount or pick another route";
      }
      else if (senderPft !== null && state.quote.total > senderPft + 1e-9) {
        lockWhy = "the sender holds " + fmt(senderPft) + " PFT and this route needs " + fmt(state.quote.total) + " PFT";
      }
    }
    lockHint.hidden = !lockWhy;
    set("[data-lock-hint]", lockWhy);

    reclaimBtn.hidden = !(state.phase === "expired" || state.phase === "locked" || state.phase === "reclaiming");
    // an unanswered reclaim holds its own button off, and only that button: the lock has nothing to
    // do with a reclaim that may be in flight
    reclaimBtn.disabled = state.busy || state.phase !== "expired" || !!state.reclaimUnknown;

    claimBtn.disabled = state.busy || !state.canClaim;

    $("[data-start-hint]").hidden = wallets;

    // a payment restored from storage carries only its id until the contract is read back, so the
    // view must be able to draw that stub: reading state.payment.legs before it is filled in used
    // to throw on the first paint and stop the whole boot.
    const pay = state.payment;
    const payRead = !!(pay && Array.isArray(pay.legs));
    const meta = $("[data-lock-meta]");
    meta.hidden = !pay;
    if (pay) {
      set("[data-lock-id]", "#" + pay.id + " - track it");
      const link = $("[data-lock-link]");
      link.hidden = false;
      link.href = "./track.html?id=" + encodeURIComponent(pay.id);
      set("[data-lock-status]", payRead ? statusLabel(pay.status) : "reading...");
      set("[data-lock-clock]", !payRead ? "-"
        : pay.status === "CLAIMED" ? "settled before the deadline"
        : pay.status === "RECLAIMED" ? "passed before a claim"
        : state.clock === null ? "-" : state.clock > 0 ? state.clock + "s left" : "deadline passed");
    }

    /* --------------------------------------------------------------- receipt */
    const receipt = $("[data-receipt]");
    const paid = payRead && pay.status === "CLAIMED";
    receipt.hidden = !paid;
    if (paid) {
      set("[data-receipt-id]", "payment #" + pay.id + " - " + fmt(Number(pay.net) / 1e7) + " PFT to " + short(pay.dest));
    }

    /* ---------------------------------------------------------------- policy */
    // the landing page no longer carries the policy block (it points at /policy.html), so this
    // only paints when the elements are actually on the page
    if (state.policy && $("[data-policy-allow]")) {
      set("[data-policy-allow]", state.policy.allowlist.length + (state.policy.allowlist.length === 1 ? " destination" : " destinations"));
      $("[data-policy-allow]").title = state.policy.allowlist.join(", ");
      set("[data-policy-limit]", fmt(state.policy.limit) + " PFT per " + state.policy.periodLen + "s");
      set("[data-policy-spent]", fmt(state.policy.spent) + " PFT this period");
    }

    /* --------------------------------------------------------------- thread */
    set("[data-thread-state]", THREAD_WORD[state.phase] || state.phase);
    const node = $("[data-node-hold]");
    if (state.payment && (state.payment.status === "LOCKED" || state.payment.status === "CLAIMED")) {
      node.textContent = state.payment.status === "CLAIMED" ? "paid out" : fmt(Number(state.payment.net) / 1e7 + Number(state.payment.fee) / 1e7) + " PFT";
    } else if (state.payment && state.payment.status === "RECLAIMED") {
      node.textContent = "returned";
    } else if (state.quote) {
      node.textContent = "waiting";
    } else {
      node.textContent = "empty";
    }

    /* ----------------------------------------------------------------- tape */
    set("[data-tape-id]", pay ? "#" + pay.id : "-");
    set("[data-tape-status]", payRead ? statusLabel(pay.status) : pay ? "reading..." : "no payment yet");
    set("[data-tape-hash]", payRead ? pay.quoteHash : "-");
    set("[data-tape-legs]", payRead
      ? pay.legs.map((l) => (l.bps / 100) + "% -> " + short(l.to)).join("  -  ")
      : "-");

    const txs = $("[data-tape-txs]");
    if (state.txs && state.txs.length) {
      txs.innerHTML = "";
      state.txs.forEach((tx) => {
        const a = document.createElement("a");
        a.href = "https://stellar.expert/explorer/testnet/tx/" + tx.hash;
        a.target = "_blank";
        a.rel = "noreferrer";
        a.textContent = tx.label + " " + tx.hash.slice(0, 10) + "...";
        txs.appendChild(a);
      });
    } else {
      txs.textContent = "-";
    }

    /* ------------------------------------------------------------------ log */
    // never "idle" once there is a payment: the line says what state the money is in
    const stateLine = pay
      // statusLine phrases the state to follow the id ("payment #80 failed on the ledger"), which
      // the cell label cannot do: gluing "is" onto it printed "is failed on the ledger"
      ? "payment #" + pay.id + (payRead ? " " + statusLine(pay.status) : " is being read from the contract")
      : wallets
        ? "no payment yet: both wallets are ready, the recipient picks a route first"
        : "no payment yet: create the two wallets, then the recipient picks a route";
    set("[data-log]", state.log && state.log !== "idle" ? state.log : stateLine);
    set("[data-claim-log]", state.claimLog && state.claimLog !== "idle" ? state.claimLog : (pay ? stateLine : "idle"));

    if (amountInput.value !== state.amountText) amountInput.value = state.amountText;

    // Once a payment exists its terms are on the ledger and cannot move again, so the controls
    // that would change them are off: a screen that still accepts a new amount would be offering
    // to rewrite a locked quote. This runs last, because the route and split rendering above
    // decides which one looks selected and must not re-enable a control the payment has closed.
    const editable = state.editable !== false;
    amountInput.disabled = !editable;
    routeEls.forEach((el) => { el.disabled = !editable; });
    splitEls.forEach((el) => { el.disabled = !editable; });
  }

  return {
    update,
    onAmount(fn) { amountInput.addEventListener("input", () => fn(amountInput.value)); },
    onRoute(fn) { routeEls.forEach((el) => el.addEventListener("click", () => fn(el.dataset.route))); },
    onSplit(fn) { splitEls.forEach((el) => el.addEventListener("click", () => fn(el.dataset.split))); },
    onAction(name, fn) {
      root.querySelectorAll('[data-action="' + name + '"]').forEach((el) => el.addEventListener("click", fn));
    },
    current() { return last; },
  };
}
