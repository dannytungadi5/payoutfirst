/* Recipient view — static demo of the PayoutFirst flow.
   All values come from the Stellar testnet run recorded in evidence.json.
   No build step, no framework, no network calls. */

const SENDER_MAX_FEE = 3.0;        // USDC, set by the sender
const RECIPIENT_MIN_IDR = 3000000; // IDR, set by the recipient
const RECIPIENT_MIN_USDC = 195.0;  // floor when the recipient keeps USDC

const CHANNELS = [
  { id: "bank_transfer", name: "Bank transfer", note: "1-2 business days", fee: 2.5, rate: 16120.5, ccy: "IDR", onchain: true },
  { id: "ewallet", name: "E-wallet", note: "usually minutes", fee: 1.8, rate: 15980.0, ccy: "IDR" },
  { id: "cash_pickup", name: "Cash pickup", note: "agent, same day", fee: 4.5, rate: 16040.0, ccy: "IDR" },
  { id: "keep_usdc", name: "Keep as USDC", note: "stays on chain", fee: 0.5, rate: 1, ccy: "USDC" },
];

/* The exact quote object that was hashed and put into the lock transaction. */
const REAL_QUOTE = {
  asset: "USDC:GBSW2SWUGNVNT3OLCBQC4NPHCPT2R55D5FMTZMQ2PNKKSN2QCE5IX433",
  channel: "bank_transfer",
  channel_label: "Bank transfer, 1-2 business days",
  expires_at: "2026-12-25T00:00:41Z",
  fee_percent: "1.25",
  fee_usdc: "2.50",
  gross_usdc: "200.00",
  label: "sandbox quote: rate and fee are simulated, not an anchor integration",
  net_idr: "3224100.00",
  net_usdc: "200.00",
  quote_ttl_hours: 6,
  rate_idr_per_usdc: "16120.50",
  recipient: "GAJPTLOERWRFWCQVM2KG4I2V5BTR2OUGA644TXOJWXDFJZHRENKMSRS2",
  recipient_min_net_idr: "3000000.00",
  sender: "GAL2JMRMCWY2OAGEMILCJVRXHGPXCE7W5MLAEWXTEIKNH772XQGZUPZJ",
  sender_max_fee_usdc: "3.00",
};

const REAL_HASH = "a8f8d4980ccaa5641236e236b27817ef16438b984bcf6c3880f2d37288ceb61e";
const BALANCE_ID = "00000000a8cf0f6da4b94e096bee1e5ab1346ed6773c5b6a6ad5178cc6a186cc1c346814";

/* every entry below is an invoke_host_function transaction on the deployed
   contract; the ledger number is the one the transaction was closed in */
const RUNS = [
  { label: "Builder run", lock: "1347a83067871d38f1e6d1ce86a2d60292038468a89322c6434b248fe81e8d19", lockLedger: "6429197",
    claim: "9e0daa156b4a4f8b2ac541e5930f8d761ee9431670184e1fec22a7f8af049732", claimLedger: "6429198" },
  { label: "Builder run · payment 8", lock: "cb66c06842540ef7536bd2b4a8914fa5bf72c277398c36d2b337d3127dd42ca7", lockLedger: "6429218",
    claim: null, claimLedger: null },
  { label: "Builder run · payment 14", lock: "ebf93dbe8f8a993a73cba8ce0c8564c96e5f41427271477b7628e75d032d2228", lockLedger: "6429247",
    claim: "846425e41c1518867cbf4451b4411012c9e8164dd78ea4cc763d54d9b870f314", claimLedger: "6429248" },
  { label: "Owner run · payment 15", lock: "ac39c252b45c65a80c4871a39571cc7b37a730bb0aa69e740f6b20fd29916edb", lockLedger: "6429365",
    claim: "c830a902c0beb4889584a222b23dea6675028eb33edf02a9f2e59764b74843f4", claimLedger: "6429366" },
];

/* ------------------------------------------------------------- sha256 */

const K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text);
  const bitLen = bytes.length * 8;
  const withPad = new Uint8Array((((bytes.length + 9) >> 6) + 1) << 6);
  withPad.set(bytes);
  withPad[bytes.length] = 0x80;
  const view = new DataView(withPad.buffer);
  view.setUint32(withPad.length - 4, bitLen >>> 0, false);
  view.setUint32(withPad.length - 8, Math.floor(bitLen / 4294967296), false);

  let h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));

  for (let off = 0; off < withPad.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h = [(h[0] + a) >>> 0, (h[1] + b) >>> 0, (h[2] + c) >>> 0, (h[3] + d) >>> 0,
         (h[4] + e) >>> 0, (h[5] + f) >>> 0, (h[6] + g) >>> 0, (h[7] + hh) >>> 0];
  }
  return h.map((x) => x.toString(16).padStart(8, "0")).join("");
}

/* --------------------------------------------------------- canonical */

function canonical(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (typeof value === "object") {
    return "{" + Object.keys(value).sort()
      .map((k) => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
  }
  return JSON.stringify(value);
}

/* ------------------------------------------------------------- helpers */

const fmt = (n, digits = 2) => n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/* the amount that arrives is the quoted amount; the channel fee is added on
   top of it and paid by the sender, so it is never taken out of the net */
const SEND_AMOUNT = 200;

function quoteFor(ch) {
  const netUsdc = SEND_AMOUNT;
  const netIdr = ch.ccy === "IDR" ? netUsdc * ch.rate : netUsdc;
  const total = netUsdc + ch.fee;
  const feeOk = ch.fee <= SENDER_MAX_FEE;
  const netOk = ch.ccy === "IDR" ? netIdr >= RECIPIENT_MIN_IDR : netUsdc >= RECIPIENT_MIN_USDC;
  return { ch, netUsdc, netIdr, total, feeOk, netOk, allowed: feeOk && netOk };
}

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

/* ---------------------------------------------------------------- state */

const state = { screen: "decide", channel: "bank_transfer", split: 60, splitOn: false, shownNet: SEND_AMOUNT };
let flowPaths = [];

/* ------------------------------------------------------------ flow lines */

function drawFlow() {
  const col = $("#flowCol");
  const svg = $("#flowLines");
  if (!col || !svg) return;
  svg.innerHTML = "";
  flowPaths = [];
  const rect = col.getBoundingClientRect();
  const narrow = window.matchMedia("(max-width: 900px)").matches;
  if (narrow || rect.width < 80 || rect.height < 80) return;

  const terms = $$("#channels .terminal");
  if (!terms.length) return;

  const W = rect.width;
  const H = rect.height;
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  const yMid = H / 2;
  const first = terms[0].getBoundingClientRect();
  const firstLeft = Math.max(40, first.left - rect.left);
  const junctionX = Math.max(28, Math.round(firstLeft * 0.32));
  const ns = "http://www.w3.org/2000/svg";

  const source = document.createElementNS(ns, "rect");
  source.setAttribute("x", 0);
  source.setAttribute("y", yMid - 4);
  source.setAttribute("width", 8);
  source.setAttribute("height", 8);
  source.setAttribute("fill", "#4a4a52");
  svg.appendChild(source);

  const trunk = document.createElementNS(ns, "path");
  trunk.setAttribute("d", `M8 ${yMid} H${junctionX}`);
  trunk.setAttribute("stroke", "#4a4a52");
  trunk.setAttribute("stroke-width", "2");
  svg.appendChild(trunk);

  const label = document.createElementNS(ns, "text");
  label.setAttribute("x", 8);
  label.setAttribute("y", yMid - 30);
  label.setAttribute("fill", "#5e5e66");
  label.setAttribute("font-family", "PlexMono, monospace");
  label.setAttribute("font-size", "8.5");
  label.setAttribute("letter-spacing", "2");
  label.textContent = "SENDER LOCKED · 200.00 USDC";
  svg.appendChild(label);

  const dot = document.createElementNS(ns, "circle");
  dot.setAttribute("cx", junctionX);
  dot.setAttribute("cy", yMid);
  dot.setAttribute("r", 5);
  dot.setAttribute("fill", "#0b0b0c");
  dot.setAttribute("stroke", "#ccff00");
  dot.setAttribute("stroke-width", "2");
  svg.appendChild(dot);

  terms.forEach((t) => {
    const r = t.getBoundingClientRect();
    const x1 = Math.round(r.left - rect.left);
    const y1 = Math.round(r.top - rect.top + r.height / 2);
    const dx = Math.round((x1 - junctionX) * 0.55);
    const p = document.createElementNS(ns, "path");
    p.setAttribute("d", `M${junctionX} ${yMid} C ${junctionX + dx} ${yMid}, ${x1 - dx} ${y1}, ${x1} ${y1}`);
    p.dataset.id = t.dataset.id;
    svg.appendChild(p);
    flowPaths.push(p);
  });

  paintFlow();
}

function paintFlow() {
  flowPaths.forEach((p) => {
    const ch = CHANNELS.find((c) => c.id === p.dataset.id);
    const q = ch ? quoteFor(ch) : null;
    const selected = p.dataset.id === state.channel;
    const blocked = !!(q && !q.allowed);
    p.classList.toggle("lit", selected && !blocked);
    p.classList.toggle("blocked", blocked);
    p.classList.toggle("dim", !selected && !blocked);
  });
}

/* --------------------------------------------------------------- amount */

function fitAmount() {
  const box = $(".screen-decide .net-amount");
  if (!box) return;
  const narrow = window.matchMedia("(max-width: 900px)").matches;
  const avail = box.parentElement.clientWidth - (narrow ? 16 : 0);
  if (!avail) return;
  box.style.fontSize = "150px";
  const natural = box.scrollWidth;
  if (!natural) return;
  const cap = narrow ? 110 : 210;
  let size = Math.floor(150 * (avail / natural) * 0.97);
  size = Math.max(34, Math.min(cap, size));
  box.style.fontSize = size + "px";
}

function setNetText(v) {
  const whole = Math.floor(v);
  $("#netWhole").textContent = fmt(whole, 0);
  $("#netDec").textContent = (v - whole).toFixed(2).slice(1);
}

function animateNet(from, to) {
  if (reduceMotion() || from === to) { setNetText(to); return; }
  const start = performance.now();
  const duration = 420;
  const step = (t) => {
    const p = Math.min(1, (t - start) / duration);
    const eased = 1 - Math.pow(1 - p, 3);
    setNetText(from + (to - from) * eased);
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/* -------------------------------------------------------------- screens */

function setScreen(name) {
  state.screen = name;
  $$(".screen").forEach((s) => { s.hidden = s.dataset.screen !== name; });
  const body = $("#heroBody");
  if (body) body.dataset.screen = name;

  const order = ["decide", "decide", "agree", "locked", "claimed", "proof"];
  const current = { decide: 0, locked: 3, claimed: 4, proof: 5 }[name];
  $$("#rail li").forEach((li, i) => {
    li.classList.toggle("on", i === current);
    li.classList.toggle("done", i < current);
  });


  if (name === "proof") renderProof();
  if (name !== "decide") window.scrollTo({ top: 0, behavior: reduceMotion() ? "auto" : "smooth" });
  requestAnimationFrame(drawFlow);
}

/* -------------------------------------------------------------- render */

function renderChannels() {
  const box = $("#channels");
  box.innerHTML = "";
  CHANNELS.forEach((ch) => {
    const q = quoteFor(ch);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "terminal";
    btn.setAttribute("role", "radio");
    btn.setAttribute("aria-checked", String(ch.id === state.channel));
    btn.dataset.blocked = String(!q.allowed);
    btn.dataset.id = ch.id;
    const net = ch.ccy === "IDR" ? fmt(q.netIdr, 2) + " IDR" : fmt(q.netUsdc) + " USDC";
    const rate = ch.ccy === "IDR" ? fmt(ch.rate) : "no conversion";
    btn.innerHTML = `
      <span class="t-name">${ch.name}</span>
      <span class="t-net">${net}</span>
      <span class="t-rows">
        <span><i>Fee</i><b>${fmt(ch.fee)} USDC</b></span>
        <span><i>Sender pays</i><b>${fmt(q.total)} USDC</b></span>
        <span><i>Rate</i><b>${rate}</b></span>
        <span><i>Time</i><b>${ch.note}</b></span>
      </span>
      <span class="t-tag">${q.allowed
        ? (ch.id === state.channel ? "Selected" : "Available")
        : `Blocked by this demo's ${fmt(SENDER_MAX_FEE)} fee cap`}</span>
    `;
    btn.addEventListener("click", () => {
      state.channel = ch.id;
      renderChannels();
      renderNet(true);
      drawFlow();
    });
    box.appendChild(btn);
  });
  requestAnimationFrame(drawFlow);
}

function renderNet(animated) {
  const q = quoteFor(CHANNELS.find((c) => c.id === state.channel));
  const target = q.ch.ccy === "IDR" ? q.netIdr : q.netUsdc;

  $("#netCur").textContent = q.ch.ccy;
  if (animated) animateNet(state.shownNet, target);
  else setNetText(target);
  state.shownNet = target;

  $("#netUsdc").textContent = `${fmt(q.netUsdc)} USDC arrives · fee ${fmt(q.ch.fee)} on top`;
  $("#netRate").textContent = `sender pays ${fmt(q.total)} USDC`;

  const limits = $("#limits");
  limits.innerHTML = `
    <div class="limit ${q.feeOk ? "" : "fail"}">
      <span class="pill">${q.feeOk ? "within" : "over"}</span>
      Sender cap: fee at most ${fmt(SENDER_MAX_FEE)} USDC${q.feeOk ? "" : `, this one is ${fmt(q.ch.fee - SENDER_MAX_FEE)} over`}
    </div>
    <div class="limit ${q.netOk ? "" : "fail"}">
      <span class="pill">${q.netOk ? "meets" : "short"}</span>
      Your floor: ${q.ch.ccy === "IDR" ? fmt(RECIPIENT_MIN_IDR, 0) + " IDR" : fmt(RECIPIENT_MIN_USDC) + " USDC"}${q.netOk ? "" : `, short by ${q.ch.ccy === "IDR" ? fmt(RECIPIENT_MIN_IDR - q.netIdr, 0) + " IDR" : fmt(RECIPIENT_MIN_USDC - q.netUsdc) + " USDC"}`}
    </div>
  `;

  const cta = $("#agreeBtn");
  cta.disabled = !q.allowed;
  cta.textContent = q.allowed ? "Agree to this quote" : "This channel breaks a limit";
  $("#agreeFine").textContent = q.allowed
    ? "Agreeing locks the price. The sender cannot change it afterwards."
    : "Pick another channel, or ask the sender to raise the fee cap.";

  renderSplit(q);
  fitAmount();
  paintFlow();
}

function renderSplit(q) {
  const on = state.splitOn;
  $("#splitBody").hidden = !on;
  if (!on) return;
  const keep = CHANNELS.find((c) => c.id === "keep_usdc");
  const first = q.ch.id === "keep_usdc" ? quoteFor(CHANNELS.find((c) => c.id === "bank_transfer")) : q;
  const blocked = !first.allowed;
  $("#legACh").textContent = first.ch.name;
  $("#legBCh").textContent = keep ? keep.name : "Keep as USDC";
  $("#legAWrap").classList.toggle("is-blocked", blocked);
  if (blocked) {
    $("#legA").textContent = "\u2014";
    $("#legANote").textContent = `blocked by the ${fmt(SENDER_MAX_FEE)} fee cap`;
    $("#legB").textContent = `${fmt(first.netUsdc)} USDC`;
    $("#legBNote").textContent = "all of it, as USDC";
    return;
  }
  const a = first.netUsdc * (state.split / 100);
  const b = first.netUsdc - a;
  $("#legA").textContent = `${fmt(a)} USDC`;
  $("#legB").textContent = `${fmt(b)} USDC`;
  $("#legANote").textContent = `${state.split}% of ${fmt(first.netUsdc)}`;
  $("#legBNote").textContent = `${100 - state.split}% of ${fmt(first.netUsdc)}`;
}

function renderLockFacts() {
  const route = $("#lockRoute");
  if (route) route.textContent = `Route · ${REAL_QUOTE.channel_label.toLowerCase()}`;
  $("#lockFacts").innerHTML = `
    <div><dt>Amount</dt><dd>200.00 USDC</dd></div>
    <div><dt>Channel</dt><dd>bank transfer</dd></div>
    <div><dt>Fee</dt><dd>2.50 USDC, paid by the sender on top</dd></div>
    <div><dt>Expires</dt><dd>${REAL_QUOTE.expires_at}</dd></div>
  `;
}

function renderClaimFacts() {
  $("#claimFacts").innerHTML = `
    <div><dt>Received</dt><dd>200.00 USDC</dd></div>
    <div><dt>Fee you paid</dt><dd>0.00 (sponsored)</dd></div>
    <div><dt>Claim tx</dt><dd>4993c92519b23bbfc3479f276e02ef9a9c58ea694d78d8c7762b65d3ee6ff75e</dd></div>
  `;
}

function renderProof() {
  const box = $("#proofRuns");
  if (box) {
    box.innerHTML = RUNS.map((r) => `
      <li>
        <span class="pr-k">${r.label}</span>
        <a class="pr-v" href="https://stellar.expert/explorer/testnet/tx/${r.lock}" target="_blank" rel="noreferrer">
          lock ${r.lock.slice(0, 12)}… <em>ledger ${r.lockLedger}</em>
        </a>
        ${r.claim
          ? `<a class="pr-v" href="https://stellar.expert/explorer/testnet/tx/${r.claim}" target="_blank" rel="noreferrer">
               claim ${r.claim.slice(0, 12)}… <em>ledger ${r.claimLedger}</em>
             </a>`
          : `<span class="pr-v pr-miss">claim hash not captured</span>`}
      </li>`).join("");
  }
  const links = $("#proofLinks");
  if (links) {
    links.innerHTML = `
      <a href="https://github.com/dannytungadi5/payoutfirst" target="_blank" rel="noopener noreferrer">
        <span>Repository, source and evidence files</span><span class="arrow">open</span>
      </a>`;
  }
}

/* --------------------------------------------------- payment evidence */

const PAYMENTS = [
  {
    id: "PF-7D97B743B3",
    caseLabel: "A · claimed before the deadline",
    channel: "bank transfer",
    locked: "197.50",
    deadline: "",
    before: { locked: "197.50", recipient: "0.00", status: "LOCKED" },
    after: { locked: "0.00", recipient: "197.50", status: "CLAIMED" },
    rejections: [],
    note: "Claimed inside the window. Once the recipient claims, the sender's reclaim path closes.",
    claimLabel: "Claim tx",
    links: {
      balance: "https://stellar.expert/explorer/testnet/claimable-balance/00000000a8cf0f6da4b94e096bee1e5ab1346ed6773c5b6a6ad5178cc6a186cc1c346814",
      lock: "https://stellar.expert/explorer/testnet/tx/50fbc3a092bdd911d93713a56927988f9eb2e5c826c4c17f4ec06b7d46bad306",
      claim: "https://stellar.expert/explorer/testnet/tx/4993c92519b23bbfc3479f276e02ef9a9c58ea694d78d8c7762b65d3ee6ff75e",
    },
  },
  {
    id: "PF-B5370D1CE5",
    caseLabel: "B · never claimed, sender took it back",
    channel: "bank transfer",
    locked: "75.00",
    deadline: "2026-12-24T18:00:19Z",
    before: { locked: "75.00", recipient: "200.00", sender: "725.00", status: "LOCKED" },
    after: { locked: "0.00", recipient: "200.00", sender: "800.00", status: "RECLAIMED" },
    note: "",
    rejections: [
      ["Sender reclaim before the deadline", "op_cannot_claim"],
      ["Recipient claim after the deadline", "op_cannot_claim"],
    ],
    claimLabel: "Reclaim tx",
    links: {
      balance: "https://stellar.expert/explorer/testnet/claimable-balance/00000000cea576ad80204574416cd3edfb4469781ce584559c1ed3d46842d5e5e557fd7e",
      lock: "https://stellar.expert/explorer/testnet/tx/3665bf88847709f9d32da366fcedaad7c6b4edd94ed1a29a088c516b6f21faa9",
      claim: "https://stellar.expert/explorer/testnet/tx/dc7d5fdfcb9c02f00d92412cdd3e2d22b705895d1dc0270953efc85a0f99af30",
    },
  },
];

function payRows(s) {
  const cls = s.status === "CLAIMED" ? " class=\"st-ok\"" : s.status === "LOCKED" ? " class=\"st-lock\"" : "";
  return `
    <div><dt>Locked</dt><dd>${s.locked}</dd></div>
    <div><dt>Recipient</dt><dd>${s.recipient}</dd></div>
    ${s.sender ? `<div><dt>Sender</dt><dd>${s.sender}</dd></div>` : ""}
    <div><dt>Status</dt><dd${cls}>${s.status}</dd></div>`;
}

function renderPayments() {
  const box = $("#payCards");
  if (!box) return;
  box.innerHTML = PAYMENTS.map((p) => `
    <article class="pay-card">
      <div class="pay-head-row">
        <span class="pay-id">${p.id}</span>
        <span class="pay-case">${p.caseLabel}</span>
      </div>
      <div class="pay-amount"><b>${p.locked}</b><span class="pay-unit">USDC locked · ${p.channel}</span></div>
      ${p.deadline ? `<p class="pay-deadline">Deadline ${p.deadline} · missed</p>` : ""}
      <div class="pay-states">
        <div class="pay-state"><span class="ps-label">Before</span><dl>${payRows(p.before)}</dl></div>
        <div class="pay-arrow" aria-hidden="true">→</div>
        <div class="pay-state"><span class="ps-label">After</span><dl>${payRows(p.after)}</dl></div>
      </div>
      ${p.note ? `<p class="pay-note-body">${p.note}</p>` : ""}
      ${p.rejections.length ? `<div class="pay-rej">${p.rejections.map((r) => `
        <div class="rj"><span>${r[0]}</span><code>${r[1]}</code></div>`).join("")}
        <p class="rj-note">Both refused by the ledger, not by this page.</p></div>` : ""}
      <div class="pay-links">
        <a href="${p.links.balance}" target="_blank" rel="noreferrer">Balance</a>
        <a href="${p.links.lock}" target="_blank" rel="noreferrer">Lock tx</a>
        <a href="${p.links.claim}" target="_blank" rel="noreferrer">${p.claimLabel}</a>
      </div>
    </article>`).join("");
}

/* --------------------------------------------------------- countdown */

function tick() {
  const left = new Date(REAL_QUOTE.expires_at).getTime() - Date.now();
  const el = $("#countdown");
  if (!el) return;
  if (left <= 0) { el.textContent = "expired"; return; }
  const h = Math.floor(left / 3600000);
  const m = Math.floor((left % 3600000) / 60000);
  el.textContent = `in ${h}h ${String(m).padStart(2, "0")}m`;
}

/* ------------------------------------------------------------- wiring */

function init() {
  renderChannels();
  renderNet(false);
  renderLockFacts();
  renderClaimFacts();
  renderPayments();
  tick();
  setInterval(tick, 30000);

  $("#agreeBtn").addEventListener("click", () => setScreen("locked"));
  $("#claimBtn").addEventListener("click", () => setScreen("claimed"));
  $("#toProofBtn").addEventListener("click", () => setScreen("proof"));
  $("#toProofFromLock").addEventListener("click", () => setScreen("proof"));
  $("#restartBtn").addEventListener("click", () => setScreen("decide"));

  $("#splitToggle").addEventListener("change", (e) => {
    state.splitOn = e.target.checked;
    renderNet(false);
    requestAnimationFrame(drawFlow);
  });
  $("#splitRange").addEventListener("input", (e) => {
    state.split = Number(e.target.value);
    renderSplit(quoteFor(CHANNELS.find((c) => c.id === state.channel)));
  });

  let resizeTimer = null;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { fitAmount(); drawFlow(); }, 120);
  });

  const wanted = new URLSearchParams(location.search).get("screen");
  if (wanted && ["decide", "locked", "claimed", "proof"].includes(wanted)) setScreen(wanted);
  else requestAnimationFrame(drawFlow);

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => { fitAmount(); drawFlow(); });
  }
}

document.addEventListener("DOMContentLoaded", init);
