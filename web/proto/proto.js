/* Five rounds, driven by the state a chain read would return. The prototype
   never signs anything: each action writes the recorded run's own values. */
(function () {
  var KEY = "pf-proto-v1";
  /* every value below is a mock label. The prototype never shows a real hash,
     a real address or a real transaction: the recorded run lives on the proof
     panel, and the two must not be mixed. */
  var REC = {
    wallet: "mock-wallet-01",
    fund: null,
    lock: "mock-lock-01",
    claim: "mock-claim-01",
    receipt: "mock-receipt-01"
  };
  var ROUTES = [
    { id: "bank", name: "Bank transfer", net: "3,224,100.00 IDR", fee: "2.50", total: "202.50", time: "1-2 business days" },
    { id: "ewallet", name: "E-wallet", net: "3,196,000.00 IDR", fee: "1.80", total: "201.80", time: "usually minutes" },
    { id: "cash", name: "Cash pickup", net: "3,208,000.00 IDR", fee: "4.50", total: "204.50", time: "agent, same day", blocked: true },
    { id: "usdc", name: "Keep as USDC", net: "200.00 USDC", fee: "0.50", total: "200.50", time: "stays on chain" }
  ];

  var state = read();
  var pending = null;
  var log = [];

  var $ = function (s) { return document.querySelector(s); };
  var el = {
    steps: $("#steps"), of: $("#roundOf"), name: $("#roundName"), h: $("#roundH"), p: $("#roundP"),
    result: $("#result"), resK: $("#resK"), resV: $("#resV"), resLink: $("#resLink"), copy: $("#copyBtn"),
    choice: $("#choice"), grid: $("#choiceGrid"), note: $("#note"), next: $("#nextBtn"), logBody: $("#logBody")
  };

  function read() {
    try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; }
  }
  function write() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} }
  function roundOf(s) {
    if (!s.wallet) return 1;
    if (s.funded === undefined) return 2;
    if (!s.locked) return 3;
    if (!s.claimed) return 4;
    return 5;
  }
  function addLog(line) { log.push(line); el.logBody.textContent = log.join("\n"); }

  var COPY = {
    1: { name: "Create wallet", h: "Create the wallet that will claim.",
         p: "A passkey is created in this browser. The address it controls appears here as soon as it exists.",
         btn: "Create wallet", done: "Wallet created" },
    2: { name: "Fund test tokens", h: "Put 200.00 USDC in the wallet.",
         p: "Mock tokens. Nothing is minted, and nothing leaves this page.",
         btn: "Fund 200.00 USDC", done: "Tokens funded" },
    3: { name: "Quote and lock", h: "Pick where the money lands.",
         p: "Four routes, one fee each. The sender pays the fee on top of the 200.00 USDC.",
         btn: "Lock the quote", done: "Quote locked" },
    4: { name: "Claim", h: "Claim the 200.00 USDC.",
         p: "In the real build the claim is signed by the passkey from round 1. Here nothing is signed.",
         btn: "Claim now", done: "Payment claimed" },
    5: { name: "Receipt", h: "The receipt, as the recipient sees it.",
         p: "Nothing below is a transaction. This round shows the shape of the receipt; the recorded run is on the proof panel.",
         btn: "Finish", done: "Walkthrough finished" }
  };

  function render() {
    var r = roundOf(state);
    var c = COPY[r];
    el.of.textContent = "Round " + r + " of 5";
    el.name.textContent = c.name;
    el.h.textContent = c.h;
    el.p.textContent = c.p;
    Array.prototype.forEach.call(el.steps.children, function (li) {
      var n = Number(li.getAttribute("data-r"));
      li.className = "st" + (n < r ? " done" : n === r ? " now" : "");
    });

    /* the result of the previous action, inline */
    var prev = null;
    if (r === 2) prev = { k: "Address", v: state.wallet };
    else if (r === 3 && state.funded) prev = { k: "Funding tx", v: state.funded };
    else if (r === 4) prev = { k: "Lock", v: state.locked };
    else if (r === 5) prev = { k: "Claim", v: state.claimed };
    el.result.hidden = !prev;
    if (prev) {
      el.resK.textContent = prev.k;
      el.resV.textContent = prev.v;
      el.resV.title = prev.v;
      el.resLink.hidden = true;
      el.copy.hidden = true;
    }

    /* round 5 fills the panel with the payment the receipt describes */
    var sum = $("#summary");
    if (sum) {
      sum.hidden = r !== 5;
      if (r === 5) {
        var rt5 = ROUTES.filter(function (x) { return x.id === (state.route || "bank"); })[0];
        sum.innerHTML = '<p class="choice-k">The payment</p><dl class="sum-dl">' +
          '<div><dt>Route</dt><dd>' + rt5.name + '</dd></div>' +
          '<div><dt>Arrives</dt><dd>' + rt5.net + '</dd></div>' +
          '<div><dt>Channel fee</dt><dd>' + rt5.fee + ' USDC, paid by the sender on top</dd></div>' +
          '<div><dt>Sender paid</dt><dd>' + rt5.total + ' USDC</dd></div>' +
          '<div><dt>Lock</dt><dd class="mono">' + (state.locked || "") + '</dd></div>' +
          '<div><dt>Claim</dt><dd class="mono">' + (state.claimed || "") + '</dd></div>' +
          '</dl>';
      }
    }

    /* round 3 carries the route choice */
    el.choice.hidden = r !== 3;
    if (r === 3) {
      el.grid.innerHTML = ROUTES.map(function (rt) {
        var on = state.route === rt.id;
        return '<button class="rt" type="button" data-id="' + rt.id + '" data-blocked="' + !!rt.blocked + '" aria-pressed="' + on + '">' +
          '<span class="rt-name">' + rt.name + '</span>' +
          '<span class="rt-net">' + rt.net + '</span>' +
          '<span class="rt-meta"><span>fee ' + rt.fee + '</span><span>sender pays ' + rt.total + '</span></span>' +
          '<span class="rt-meta"><span>' + rt.time + '</span>' +
          (rt.blocked ? '<span class="rt-tag">blocked by this demo\'s 3.00 cap</span>' : '<span class="rt-tag">' + (on ? "selected" : "available") + '</span>') +
          '</span></button>';
      }).join("");
      Array.prototype.forEach.call(el.grid.querySelectorAll(".rt"), function (b) {
        b.addEventListener("click", function () {
          state.route = b.getAttribute("data-id");
          addLog("route -> " + state.route);
          render();
        });
      });
    }

    /* the next button: disabled until this round's transaction is on the ledger */
    var route = ROUTES.filter(function (x) { return x.id === state.route; })[0];
    var blocked = r === 3 && route && route.blocked;
    el.next.textContent = c.btn;
    el.next.disabled = !!pending || blocked;
    if (pending) el.note.innerHTML = "<b>" + pending + "</b> is a label this prototype writes after a short pause. Nothing is sent.";
    else if (blocked) el.note.innerHTML = "<b>" + route.name + "</b> is over this demo's 3.00 fee cap. Pick another route; the contract would accept this one, this demo does not.";
    else if (r === 5 && state.receipt) el.note.innerHTML = "This is the last round. There is no transaction behind it; the recorded run is on the proof panel.";
    else el.note.innerHTML = "Press it to walk this round. Nothing is signed and nothing is sent.";
  }

  function advance() {
    var r = roundOf(state);
    var label = COPY[r].done;
    pending = label;
    render();
    addLog("action " + r + " -> " + label);
    setTimeout(function () {
      if (r === 1) state.wallet = REC.wallet;
      if (r === 2) state.funded = REC.fund;
      if (r === 3) state.locked = REC.lock;
      if (r === 4) state.claimed = REC.claim;
      if (r === 5) state.receipt = REC.receipt;
      if (r === 3 && !state.route) state.route = "bank";
      pending = null;
      write();
      render();
    }, 900);
  }

  el.next.addEventListener("click", function () {
    if (el.next.disabled) return;
    if (roundOf(state) === 5) {
      el.next.disabled = true;
      el.note.innerHTML = "Prototype only. There is nothing to open: the checkable run lives on the proof panel.";
      return;
    }
    advance();
  });

  el.copy.addEventListener("click", function () {
    var text = el.resV.title || el.resV.textContent;
    if (navigator.clipboard) navigator.clipboard.writeText(text);
    el.copy.textContent = "Copied";
    setTimeout(function () { el.copy.textContent = "Copy"; }, 1200);
  });

  /* a reload comes back to the round the chain state says */
  addLog("state read: " + (state.wallet ? "wallet present" : "no wallet") +
    (state.locked ? ", lock present" : "") + (state.claimed ? ", claim present" : ""));
  render();
})();
