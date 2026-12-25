/* PayoutFirst view: the two-screen stage, drawn from one state object.
 *
 * Nothing here talks to the chain. The controller in payoutfirst-embed.js owns every number and
 * calls update(state); this file only decides what those numbers look like and which control is
 * live. That split keeps the screen honest: a value appears here only because the controller read
 * it, never because the view guessed it.
 */

const fmt = (units, max = 7) => {
  if (units === null || units === undefined || !isFinite(Number(units))) return "â";
  const n = Number(units);
  if (n === 0) return "0";
  return n.toFixed(max).replace(/0+$/, "").replace(/\.$/, "");
};

const short = (a) => (a ? String(a).slice(0, 5) + "â¦" + String(a).slice(-4) : "â");

const ROUTE_NAMES = { bank: "bank transfer", ewallet: "e-wallet", cash: "cash pickup", usdc: "keep as PFT" };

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
    set("[data-sender-addr]", state.sender ? short(state.sender.address) : "no wallet yet");
    set("[data-recipient-addr]", state.recipient ? short(state.recipient.address) : "no wallet yet");
    if (state.sender) $("[data-sender-addr]").title = state.sender.address;
    if (state.recipient) $("[data-recipient-addr]").title = state.recipient.address;

    const net = Number(state.amount) || 0;
    const quote = state.quote;
    const fee = quote ? quote.fee : null;
    const total = quote ? quote.total : net;

    set("[data-pay-total]", quote ? fmt(total) : fmt(net));
    set("[data-pay-net]", quote ? fmt(net) + " PFT" : net > 0 ? fmt(net) + " PFT (fee not read yet)" : "â");
    set("[data-pay-fee]", quote ? fmt(fee) + " PFT Â· " + quote.bps + " bps" : "â");
    set("[data-fee-cap]", fmt(state.feeCap) + " PFT");
    set("[data-pay-sub]", quote
      ? fmt(net) + " to the recipient, plus " + fmt(fee) + " for the route"
      : "the route fee comes from the contract, so it appears once a route is chosen");
    set("[data-sender-balance]", state.sender && state.sender.pft !== null ? fmt(state.sender.pft) + " PFT Â· " + fmt(state.sender.xlm, 2) + " XLM" : "â");

    /* ------------------------------------------------------- recipient side */
    set("[data-net-amount]", fmt(net));
    set("[data-net-sub]", state.quote
      ? "net locked at this number; the sender pays the " + fmt(fee) + " fee on top"
      : "the sender pays the fee on top, so this number does not move");

    const idr = $("[data-idr]");
    const rate = state.rates ? state.rates[state.route] : null;
    if (net > 0 && rate) {
      idr.hidden = false;
      idr.textContent = "â " + (net * rate).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        + " IDR at the simulated " + rate.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        + " IDR per PFT for this channel";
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
        el.querySelector("[data-route-fee]").textContent = state.walletsReady ? "readingâ¦" : "â";
        el.querySelector("[data-route-note]").textContent = "";
        return;
      }
      el.querySelector("[data-route-fee]").textContent = fmt(info.fee) + " fee";
      const note = el.querySelector("[data-route-note]");
      if (info.blocked) {
        el.setAttribute("data-blocked", "true");
        note.textContent = "sender pays " + fmt(info.total) + " Â· above the sender's " + fmt(state.feeCap) + " cap, so it cannot be locked";
      } else {
        el.removeAttribute("data-blocked");
        note.textContent = "sender pays " + fmt(info.total) + " Â· you receive " + fmt(net);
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

    const wallets = !!state.walletsReady;
    startBtn.hidden = wallets;
    startBtn.disabled = state.busy;
    startBtn.textContent = state.busy && state.phase === "funding" ? "Creating and fundingâ¦" : "Create two testnet wallets";

    lockBtn.hidden = !wallets;
    lockBtn.textContent = "Lock " + fmt(net) + " PFT" + (state.quote ? " + " + fmt(fee) + " fee" : "");
    lockBtn.disabled = state.busy || !state.canLock;

    reclaimBtn.hidden = !(state.phase === "expired" || state.phase === "locked" || state.phase === "reclaiming");
    reclaimBtn.disabled = state.busy || state.phase !== "expired";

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
      set("[data-lock-id]", "#" + pay.id + " Â· track it");
      const link = $("[data-lock-link]");
      link.hidden = false;
      link.href = "./track.html?id=" + encodeURIComponent(pay.id);
      set("[data-lock-status]", payRead ? (pay.status || "â") : "readingâ¦");
      set("[data-lock-clock]", !payRead ? "â"
        : pay.status === "CLAIMED" || pay.status === "RECLAIMED" ? pay.status.toLowerCase()
        : state.clock === null ? "â" : state.clock > 0 ? state.clock + "s left" : "deadline passed");
    }

    /* --------------------------------------------------------------- receipt */
    const receipt = $("[data-receipt]");
    const paid = payRead && pay.status === "CLAIMED";
    receipt.hidden = !paid;
    if (paid) {
      set("[data-receipt-id]", "payment #" + pay.id + " Â· " + fmt(Number(pay.net) / 1e7) + " PFT to " + short(pay.dest));
    }

    /* ---------------------------------------------------------------- policy */
    if (state.policy) {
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
    set("[data-tape-id]", pay ? "#" + pay.id : "â");
    set("[data-tape-status]", payRead ? pay.status : pay ? "readingâ¦" : "no payment yet");
    set("[data-tape-hash]", payRead ? pay.quoteHash : "â");
    set("[data-tape-legs]", payRead
      ? pay.legs.map((l) => (l.bps / 100) + "% â " + short(l.to)).join("  Â·  ")
      : "â");

    const txs = $("[data-tape-txs]");
    if (state.txs && state.txs.length) {
      txs.innerHTML = "";
      state.txs.forEach((tx) => {
        const a = document.createElement("a");
        a.href = "https://stellar.expert/explorer/testnet/tx/" + tx.hash;
        a.target = "_blank";
        a.rel = "noreferrer";
        a.textContent = tx.label + " " + tx.hash.slice(0, 10) + "â¦";
        txs.appendChild(a);
      });
    } else {
      txs.textContent = "â";
    }

    /* ------------------------------------------------------------------ log */
    // never "idle" once there is a payment: the line says what state the money is in
    const stateLine = pay
      ? "payment #" + pay.id + (payRead ? " is " + pay.status + " on the ledger" : " is being read from the contract")
      : "no payment yet: both wallets are ready, the recipient picks a route first";
    set("[data-log]", state.log && state.log !== "idle" ? state.log : stateLine);
    set("[data-claim-log]", state.claimLog && state.claimLog !== "idle" ? state.claimLog : (pay ? stateLine : "idle"));

    if (amountInput.value !== state.amountText) amountInput.value = state.amountText;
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
