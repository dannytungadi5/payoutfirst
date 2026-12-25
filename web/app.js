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
  asset: "PFT:GD6HDZQPEQOQZHOCALTMB5OIDESNW5HQHQQC3W6DIIZHMUI6FZA7SPJZ",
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
  recipient: "CBSZKQLFEAZKY3TNZTHH5ZIAGOV4Z7CJ2HF3NGWJSBXTXX7FOKB3DNMN",
  recipient_min_net_idr: "3000000.00",
  sender: "GDLI63FYUT34PJSMSW2PUCANHXVKNHMLZZ5GQS7UJG676UB7VJYS565I",
  sender_max_fee_usdc: "3.00",
};

const REAL_HASH = "31fa2d4f94557dce25b2b844d50ac6719b55f98952ca5f9b659b2dcfb8e0c698";

/* the regression run on the final contract, in ledger order. Each hash is an
   invoke_host_function transaction; the three simulation rejections never
   reached the network, so they carry a stated result instead of a hash. */
const RUNS = [
  { kind: "Lock", hash: "bfd663d2b589755ce4c89d2a9496067942cef7e1b1f6cc0f01fb982201c1d2b7", ledger: "6431712" },
  { kind: "Claim", hash: "8ad762202292ae7f64a8c88e228cdf77b9d4906065355f909cde9cfc4f8b80ca", ledger: "6431713" },
  { kind: "Rejected", note: "a second claim on the same payment was rejected in simulation with AlreadySettled, no ledger hash" },
  { kind: "Rejected", note: "a third-party claim was rejected in simulation because the recipient did not authorise it, no ledger hash" },
  { kind: "Lock", hash: "efb31ac413cf8901ffc3fd25d1f8fdbdac0e87714d2b556b2d5000dfda26e0f7", ledger: "6431718" },
  { kind: "Reclaim", hash: "55062a3637315baaa361e561b13a752970df64f5ae42f8c1d66a87b1bbe19ad7", ledger: "6431723",
    note: "past the deadline, the sender took the money back" },
  { kind: "Lock", hash: "34f6dfd7c7164f48f7aaf1badd3e3ad16090d7af5c661292c47469e84439cd3b", ledger: "6431724" },
  { kind: "Claim", hash: "f733096cfcc9ddd6decac182e482ca2c5e99640e9afdaff8dc724f7029473398", ledger: "6431725",
    note: "paid a 95 / 5 split in one transaction, two legs" },
  { kind: "Lock", hash: "26f2eded37072689a18c18f161a3287e627630aa53ce0b427134b1403b286cec", ledger: "6431726" },
  { kind: "Claim", hash: "4e3d8b5950a627bbfdeb28b13fc401b83204688abce4b6258fd5f846567da43a", ledger: "6431727",
    note: "signed by a passkey signer on the recipient's account contract" },
  { kind: "Rejected", note: "a lock without the recipient's signature was rejected in simulation, no ledger hash" },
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

/* the net is printed at its value: a counter that runs through other numbers
   would show figures that are not the quote */
function animateNet(from, to) { setNetText(to); }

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

  const floor = $("#floorNote");
  if (floor) {
    floor.textContent = q.ch.ccy === "IDR"
      ? `minimum ${fmt(RECIPIENT_MIN_IDR, 0)} IDR`
      : `minimum ${fmt(RECIPIENT_MIN_USDC)} USDC`;
  }

  const cta = $("#agreeBtn");
  cta.disabled = !q.allowed;
  cta.setAttribute("aria-disabled", String(!q.allowed));
  cta.textContent = q.allowed ? "Agree to this quote" : "This channel breaks a limit";
  $("#agreeFine").textContent = q.allowed
    ? "Agreeing locks the price. The sender cannot change it afterwards."
    : "Pick another channel, or ask the sender to raise the fee cap.";

  renderSplit(q);
  fitAmount();
  paintFlow();
}

function renderSplit(q) {
  const keep = CHANNELS.find((c) => c.id === "keep_usdc");
  const isKeep = q.ch.id === "keep_usdc";
  const toggle = $("#splitToggle");
  /* keeping the whole amount as USDC is already one leg: there is nothing to split */
  if (toggle) {
    toggle.disabled = isKeep;
    if (isKeep && state.splitOn) { state.splitOn = false; toggle.checked = false; }
  }
  const on = state.splitOn && !isKeep;
  $("#splitBody").hidden = !on;
  if (!on) return;
  const first = q;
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
    <div><dt>Channel fee</dt><dd>2.50 USDC, paid by the sender on top</dd></div>
    <div><dt>Network fee you paid</dt><dd>0.00, covered by a sponsor in a fee-bump</dd></div>
  `;
}

function renderProof() {
  const box = $("#proofRuns");
  if (box) {
    box.innerHTML = RUNS.map((r) => `
      <li class="pr-${r.kind.toLowerCase()}">
        <span class="pr-k">${r.kind}</span>
        ${r.hash
          ? `<a class="pr-v" href="https://stellar.expert/explorer/testnet/tx/${r.hash}" target="_blank" rel="noreferrer" title="${r.hash}">${r.hash.slice(0, 10)}…${r.hash.slice(-6)}</a>
             <span class="pr-l">ledger ${r.ledger}</span>`
          : `<span class="pr-v pr-miss">no ledger hash</span>
             <span class="pr-l">not on chain</span>`}
        ${r.note ? `<span class="pr-note">${r.note}</span>` : ""}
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

/* start over: every control back to its first position, address bar clean,
   page back at the top, first screen showing */
function resetDemo() {
  state.screen = "decide";
  state.channel = "bank_transfer";
  state.split = 60;
  state.splitOn = false;
  state.shownNet = SEND_AMOUNT;

  const toggle = $("#splitToggle");
  if (toggle) { toggle.checked = false; toggle.disabled = false; }
  const range = $("#splitRange");
  if (range) range.value = "60";
  const body = $("#splitBody");
  if (body) body.hidden = true;

  renderChannels();
  renderNet(false);
  setScreen("decide");

  if (history.replaceState) history.replaceState(null, "", location.pathname);
  window.scrollTo({ top: 0, left: 0, behavior: "auto" });
}

function init() {
  renderChannels();
  renderNet(false);
  renderLockFacts();
  renderClaimFacts();
  tick();
  setInterval(tick, 30000);

  $("#agreeBtn").addEventListener("click", () => setScreen("locked"));
  $("#claimBtn").addEventListener("click", () => setScreen("claimed"));
  $("#toProofBtn").addEventListener("click", () => setScreen("proof"));
  $("#toProofFromLock").addEventListener("click", () => setScreen("proof"));
  $("#restartBtn").addEventListener("click", resetDemo);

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
