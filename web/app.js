/* Recipient view — static demo of the PayoutFirst flow.
   All values come from the Stellar testnet run recorded in evidence.json.
   No build step, no framework, no network calls. */

const SENDER_MAX_FEE = 3.0;        // USDC, set by the sender
const RECIPIENT_MIN_IDR = 3000000; // IDR, set by the recipient
const RECIPIENT_MIN_USDC = 195.0;  // floor when the recipient keeps USDC

// Fee and net are not computed on this page. They come from the escrow contract and this page
// only displays them. The numbers below were read from the contract's payment_view on testnet
// (payment 1) before the fee model moved to per-channel bps; when the final contract with
// fee_for(amount, channel) lands these are replaced by its answer, unchanged.
// fee_for(amount, channel) and total_for(amount, channel) on the escrow contract, for 200.00.
// Nothing here is computed on this page: these are the contract's answers, per channel.
const CONTRACT = {
  address: "CDXKQBSUSJERRAGKD4234O34GEANAFML7JKGUNBBNUB4LIMDVPM746SA",
  source: "fee_for / total_for on the escrow contract, amount 200.00",
  byChannel: {
    bank_transfer: { fee: 2.5, net: 197.5, total: 202.5 },
    ewallet: { fee: 1.8, net: 198.2, total: 201.8 },
    cash_pickup: { fee: 4.5, net: 195.5, total: 204.5 },
    keep_usdc: { fee: 0.5, net: 199.5, total: 200.5 },
  },
};
const CONTRACT_FEE = {
  address: CONTRACT.address,
  source: CONTRACT.source,
  amount_usdc: 200,
  note: "the contract answers per channel; this page only displays them",
};
const AMOUNT_USDC = CONTRACT_FEE.amount_usdc;
const CHANNELS = [
  { id: "bank_transfer", name: "Bank transfer", note: "1-2 business days", rate: 16120.5, ccy: "IDR", onchain: true },
  { id: "ewallet", name: "E-wallet", note: "usually minutes", rate: 15980.0, ccy: "IDR" },
  { id: "cash_pickup", name: "Cash pickup", note: "agent, same day", rate: 16040.0, ccy: "IDR" },
  { id: "keep_usdc", name: "Keep as USDC", note: "stays on chain", rate: 1, ccy: "USDC" },
];
for (const c of CHANNELS) c.fee = CONTRACT.byChannel[c.id] ? CONTRACT.byChannel[c.id].fee : null;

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
  net_idr: "3183798.75",
  net_usdc: "197.50",
  quote_ttl_hours: 6,
  rate_idr_per_usdc: "16120.50",
  recipient: "GAJPTLOERWRFWCQVM2KG4I2V5BTR2OUGA644TXOJWXDFJZHRENKMSRS2",
  recipient_min_net_idr: "3000000.00",
  sender: "GAL2JMRMCWY2OAGEMILCJVRXHGPXCE7W5MLAEWXTEIKNH772XQGZUPZJ",
  sender_max_fee_usdc: "3.00",
};

const REAL_HASH = "a8f8d4980ccaa5641236e236b27817ef16438b984bcf6c3880f2d37288ceb61e";
const BALANCE_ID = "00000000a8cf0f6da4b94e096bee1e5ab1346ed6773c5b6a6ad5178cc6a186cc1c346814";

const TXS = [
  { title: "Lock 197.50 USDC with the quote hash", hash: "50fbc3a092bdd911d93713a56927988f9eb2e5c826c4c17f4ec06b7d46bad306" },
  { title: "Recipient claims inside the window", hash: "4993c92519b23bbfc3479f276e02ef9a9c58ea694d78d8c7762b65d3ee6ff75e" },
  { title: "Sender reclaims after the deadline", hash: "dc7d5fdfcb9c02f00d92412cdd3e2d22b705895d1dc0270953efc85a0f99af30" },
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

function quoteFor(ch) {
  const ans = CONTRACT.byChannel[ch.id] || { fee: 0, net: 0, total: 0 }; // the contract's answer
  const netUsdc = ans.net;                  // from the contract, not computed here
  const feeUsdc = ans.fee;                  // from the contract, paid by the sender on top
  const totalUsdc = ans.total;              // total_for(amount, channel), not computed here
  const netIdr = ch.ccy === "IDR" ? netUsdc * ch.rate : netUsdc;
  const feeOk = feeUsdc <= SENDER_MAX_FEE;
  const netOk = ch.ccy === "IDR" ? netIdr >= RECIPIENT_MIN_IDR : netUsdc >= RECIPIENT_MIN_USDC;
  return { ch, netUsdc, feeUsdc, totalUsdc, netIdr, feeOk, netOk, allowed: feeOk && netOk };
}

// The quote the recipient is looking at right now. AGREE takes this object, so the channel,
// the split and the expiry the recipient saw are the ones that get locked.
function activeQuote() {
  const ch = CHANNELS.find((c) => c.id === state.channel);
  const q = quoteFor(ch);
  const round = (n) => Math.round(n * 100) / 100;
  const parts = state.splitOn ? [state.split, 100 - state.split] : [100];
  const legs = parts.map((share) => {
    const netUsdc = round(q.netUsdc * share / 100);
    return {
      share_percent: share,
      channel: ch.id,
      net_usdc: netUsdc.toFixed(2),
      net_idr: ch.ccy === "IDR" ? (netUsdc * ch.rate).toFixed(2) : null,
    };
  });
  const quote = {
    amount_usdc: q.netUsdc.toFixed(2),
    asset: REAL_QUOTE.asset,
    channel: ch.id,
    channel_label: ch.name.toLowerCase(),
    expires_at: new Date(state.issuedAt + QUOTE_TTL_MS).toISOString(),
    fee_source: CONTRACT_FEE.source,
    fee_usdc: q.feeUsdc.toFixed(2),
    issued_at: new Date(state.issuedAt).toISOString(),
    legs,
    net_idr: ch.ccy === "IDR" ? q.netIdr.toFixed(2) : null,
    net_usdc: q.netUsdc.toFixed(2),
    rate_idr_per_usdc: ch.ccy === "IDR" ? ch.rate.toFixed(2) : null,
    recipient: REAL_QUOTE.recipient,
    sender_pays_usdc: q.totalUsdc.toFixed(2),
  };
  const hash = sha256Hex(canonical(quote));
  const expired = Date.now() > state.issuedAt + QUOTE_TTL_MS;
  return { quote, hash, expired };
}

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

/* ---------------------------------------------------------------- state */

const QUOTE_TTL_MS = 6 * 60 * 60 * 1000;
const STORE_KEY = "payoutfirst.recipient";
const stored = (() => { try { return JSON.parse(localStorage.getItem(STORE_KEY) || "{}"); } catch (e) { return {}; } })();
const state = {
  screen: "decide",
  channel: CHANNELS.some((c) => c.id === stored.channel) ? stored.channel : "bank_transfer",
  split: Number.isFinite(stored.split) ? stored.split : 60,
  splitOn: !!stored.splitOn,
  shownNet: AMOUNT_USDC,
  issuedAt: Date.now(),
  agreedQuote: null,
};
function persist() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify({ channel: state.channel, split: state.split, splitOn: state.splitOn })); } catch (e) {}
}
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
  const cap = narrow ? Math.floor(avail / 6.4) : 210;   // 390-wide: ~56px, so the amount never runs off the edge
  let size = Math.floor(150 * (avail / natural) * 0.97);
  size = Math.max(30, Math.min(cap, size));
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
    btn.dataset.fee = q.feeUsdc.toFixed(2);
    btn.dataset.net = q.netUsdc.toFixed(2);
    btn.dataset.total = q.totalUsdc.toFixed(2);
    btn.dataset.selectable = String(q.allowed);
    if (!q.allowed) { btn.disabled = true; btn.setAttribute("aria-disabled", "true"); }
    const net = ch.ccy === "IDR" ? fmt(q.netIdr, 2) + " IDR" : fmt(q.netUsdc) + " USDC";
    btn.innerHTML = `
      <span class="t-name">${ch.name}</span>
      <span class="t-sub">${q.allowed
        ? `${ch.note} · fee ${fmt(ch.fee)} USDC from the contract`
        : `blocked · fee ${fmt(ch.fee)} over cap ${fmt(SENDER_MAX_FEE)}`}</span>
      <span class="t-net">${net}</span>
      <span class="t-tag">${q.allowed ? "Selected by recipient" : `Blocked · fee ${fmt(ch.fee)} over sender cap ${fmt(SENDER_MAX_FEE)}`}</span>
    `;
    btn.addEventListener("click", () => {
      if (!q.allowed) return;              // a channel over the sender's fee cap cannot be chosen
      state.channel = ch.id;
      persist();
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

  $("#netUsdc").textContent = `${fmt(q.netUsdc)} USDC after fee ${fmt(q.ch.fee)}`;
  $("#netRate").textContent = q.ch.ccy === "IDR" ? `rate ${fmt(q.ch.rate)}` : "no conversion";
  const live = $("#liveHash");
  if (live) {
    const a = activeQuote();
    live.textContent = `quote hash ${a.hash.slice(0, 16)}…${a.hash.slice(-8)} · expires ${new Date(a.quote.expires_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
    live.title = a.hash;
    live.dataset.hash = a.hash;
    const qh = $("#quoteHash");
    if (qh) { qh.textContent = `${a.hash.slice(0, 8)}…${a.hash.slice(-8)}`; qh.title = a.hash; qh.dataset.hash = a.hash; }
  }
  const feeNote = $("#feeNote");
  if (feeNote) feeNote.textContent = `Fee and net come from the contract (${CONTRACT_FEE.source}), not from this page: ${CONTRACT_FEE.note}.`;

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

  const cap = $("#senderCap");
  if (cap) cap.textContent = `max fee ${fmt(SENDER_MAX_FEE)} USDC`;
  renderSplit(q);
  fitAmount();
  paintFlow();
}

function renderSplit(q) {
  const on = state.splitOn;
  $("#splitBody").hidden = !on;
  if (!on) return;
  const a = q.netUsdc * (state.split / 100);
  const b = q.netUsdc - a;
  $("#legA").textContent = `${fmt(a)} USDC`;
  $("#legB").textContent = `${fmt(b)} USDC`;
  $("#legANote").textContent = `${state.split}% of ${fmt(q.netUsdc)}`;
  $("#legBNote").textContent = `${100 - state.split}% of ${fmt(q.netUsdc)}`;
  const both = $("#splitChannel");
  if (both) both.textContent = q.allowed
    ? `both legs use ${q.ch.name.toLowerCase()} · fee ${fmt(q.feeUsdc)} USDC from the contract`
    : `${q.ch.name.toLowerCase()} is blocked: fee ${fmt(q.feeUsdc)} is over the sender's cap of ${fmt(SENDER_MAX_FEE)} · a split cannot use it`;
}

function renderLockFacts() {
  const a = state.agreedQuote;
  const route = $("#lockRoute");
  if (route) route.textContent = a ? `Route · ${a.quote.channel_label}` : "Route · not agreed yet";
  if (!a) {
    $("#lockFacts").innerHTML = '<div><dt>Quote</dt><dd>no quote agreed yet</dd></div>';
    return;
  }
  const q = a.quote;
  const legs = q.legs.map((l) =>
    `<div><dt>${l.share_percent}% leg</dt><dd>${l.channel.replace("_", " ")} · ${fmt(Number(l.net_usdc))} USDC${l.net_idr ? ` · ${fmt(Number(l.net_idr), 2)} IDR` : ""}</dd></div>`).join("");
  $("#lockFacts").innerHTML = `
    <div><dt>Recipient receives</dt><dd>${fmt(Number(q.net_usdc))} USDC${q.net_idr ? ` · ${fmt(Number(q.net_idr), 2)} IDR` : ""}</dd></div>
    <div><dt>Sender pays</dt><dd>${fmt(Number(q.sender_pays_usdc))} USDC (amount + fee ${fmt(Number(q.fee_usdc))} from the contract)</dd></div>
    <div><dt>Channel</dt><dd>${q.channel_label}</dd></div>
    ${legs}
    <div><dt>Quote hash</dt><dd>${a.hash}</dd></div>
    <div><dt>Expires</dt><dd>${q.expires_at}</dd></div>
  `;
}

function renderClaimFacts() {
  $("#claimFacts").innerHTML = `
    <div><dt>Received</dt><dd>${state.agreedQuote ? fmt(Number(state.agreedQuote.quote.net_usdc)) + " USDC (net from the contract)" : "no quote agreed yet"}</dd></div>
    <div><dt>Fee you paid</dt><dd>0.00 (sponsored)</dd></div>
    <div><dt>Claim tx</dt><dd>${TXS[1].hash}</dd></div>
  `;
}

function renderProof() {
  const text = canonical(REAL_QUOTE);
  const local = sha256Hex(text);
  $("#quoteJson").textContent = JSON.stringify(REAL_QUOTE, null, 2);
  $("#hashLocal").textContent = local;

  const verdict = $("#hashVerdict");
  const note = $("#verdictNote");
  const ok = local === REAL_HASH;
  verdict.textContent = ok ? "Match" : "No match";
  verdict.className = "verdict" + (ok ? "" : " bad");
  note.textContent = ok
    ? "The hash of the quote on this page equals the memo of the transaction that locked the money. Change one character in the quote and the comparison breaks."
    : "The quote on this page does not hash to the memo on chain. Do not trust this page.";

  $("#proofFacts").innerHTML = `
    <div><dt>Balance id</dt><dd>${BALANCE_ID}</dd></div>
    <div><dt>Net</dt><dd>197.50 USDC at 16,120.50 IDR/USDC</dd></div>
    <div><dt>Window</dt><dd>recipient until ${REAL_QUOTE.expires_at}, sender after</dd></div>
    <div><dt>Canonical form</dt><dd>${text.length} characters, keys sorted, no spaces</dd></div>
  `;

  $("#proofLinks").innerHTML = TXS.map((t) => `
    <a href="https://stellar.expert/explorer/testnet/tx/${t.hash}" target="_blank" rel="noreferrer">
      <span>${t.title}</span><span class="arrow">open</span>
    </a>`).join("");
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
      contract: "https://stellar.expert/explorer/testnet/contract/CCABWK247IQSIXEEJBSMEDJLPKFNETUJURLO42ZEXFRFRY5XIA3WWV5P",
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
      contract: "https://stellar.expert/explorer/testnet/contract/CCABWK247IQSIXEEJBSMEDJLPKFNETUJURLO42ZEXFRFRY5XIA3WWV5P",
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
        <a href="${p.links.contract}" target="_blank" rel="noreferrer">Contract</a>
        <a href="${p.links.lock}" target="_blank" rel="noreferrer">Lock tx</a>
        <a href="${p.links.claim}" target="_blank" rel="noreferrer">${p.claimLabel}</a>
      </div>
    </article>`).join("");
}

/* --------------------------------------------------------- countdown */

function tick() {
  const a = state.agreedQuote;
  const left = (a ? new Date(a.quote.expires_at).getTime() : state.issuedAt + QUOTE_TTL_MS) - Date.now();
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

  $("#agreeBtn").addEventListener("click", () => {
    const a = activeQuote();
    if (a.expired) {
      $("#agreeFine").textContent = "This quote has expired. Reload the page for a fresh one.";
      return;
    }
    state.agreedQuote = a;
    renderLockFacts();
    setScreen("locked");
  });
  $("#claimBtn").addEventListener("click", () => setScreen("claimed"));
  $("#toProofBtn").addEventListener("click", () => setScreen("proof"));
  $("#toProofFromLock").addEventListener("click", () => setScreen("proof"));
  $("#restartBtn").addEventListener("click", () => setScreen("decide"));

  const toggle = $("#splitToggle");
  if (toggle) toggle.checked = state.splitOn;
  const range = $("#splitRange");
  if (range) range.value = String(state.split);
  $("#splitToggle").addEventListener("change", (e) => {
    state.splitOn = e.target.checked;
    persist();
    renderNet(false);
    requestAnimationFrame(drawFlow);
  });
  $("#splitRange").addEventListener("input", (e) => {
    state.split = Number(e.target.value);
    persist();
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
