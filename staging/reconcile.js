const RPC = "https://soroban-testnet.stellar.org";
// A default scan starts well before the escrow contract's first event, not 3000 ledgers back, so a
// demo left running for days cannot quietly lose its earliest payouts. The page then reports the
// earliest event it actually found and says so when that sits at the very start of the scan.
/* Where the default window starts. The contract's creation ledger cannot be read from RPC, so this is a
 * fixed ledger chosen to sit before this escrow's first event: the earliest transaction this build's
 * evidence names is at ledger 6464488, and the earlier deployment's fixture settles at 6431727. The page
 * never assumes the floor was early enough: coverage is decided by where the scan actually started, and
 * both ledgers are printed with the totals. */
const SCAN_FLOOR = 6430000;
const HORIZON = "https://horizon-testnet.stellar.org";
const DEFAULTS = {
  escrow: "CA7HPFOADHANYKL2W5KWGRD57VMRAATDMWA4SNM77UCS6R54ZTUMQWMP",
  token: "CBON6ENOEJVAR57UDUDMRWR5VMP6V5CYPXAC2SZ7HBPMTWAXX3ASLK6C",
};
const $ = (id) => document.getElementById(id);
const XLM = (n) => n === null || n === undefined ? "—" : (Number(n) / 1e7).toFixed(7);
const S = window.StellarSdk;

let rpcId = 0;
// set once the reader edits the ledger window, so the default can be recomputed on every scan
let windowTouched = false;
async function rpcCall(method, params) {
  const res = await fetch(RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
  });
  const body = await res.json();
  if (body.error) throw new Error(`${method}: ${body.error.message}`);
  return body.result;
}

const native = (b64) => {
  try { return S.scValToNative(S.xdr.ScVal.fromXDR(b64, "base64")); }
  catch (e) { return { undecoded: b64 }; }
};
// A field is only a number when it really is one. Older ledgers carry events whose value is a
// struct or bytes (the token's own events changed shape before the escrow existed), and String()
// on one of those gives "[object Object]", which BigInt() then refuses. Those read as null and are
// counted, so the page can say what it could not read instead of throwing.
let unreadableValues = 0;
const big = (v) => {
  if (v === null || v === undefined) return null;
  if (typeof v === "bigint") return v.toString();
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : null;
  if (typeof v === "string") return /^-?\d+$/.test(v.trim()) ? v.trim() : null;
  unreadableValues += 1;
  return null;
};
const N = (v) => v === null || v === undefined ? 0n : BigInt(v);
const str = (v) => v === null || v === undefined ? null : String(v);
const legsOf = (v) => (Array.isArray(v) ? v : []).map((l) => ({ to: String(l.to), bps: Number(l.bps) }));

// read-only contract call, used for the treasury address the fee is paid to
async function readTreasury(escrow) {
  const tx = new S.TransactionBuilder(new S.Account("GAZ5HYD6KNJENLJXG5FAMHCHMB6GQ6IFINEJ7PWJZYL7A6OZZHHADZLN", "1"),
    { fee: S.BASE_FEE, networkPassphrase: S.Networks.TESTNET })
    .addOperation(new S.Contract(escrow).call("treasury")).setTimeout(30).build();
  const sim = await new S.rpc.Server(RPC).simulateTransaction(tx);
  if (S.rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  return String(S.scValToNative(sim.result.retval));
}

/* Escrow v2 events:
     lock     topics (lock, id)      value (sender, recipient, token, net, fee, route, deadline,
                                           quote_hash, dest, dest_muxed_id, legs)
     claimto  topics (claimto, id)   value (recipient, dest, dest_muxed_id, payout, fee, settled_at, legs)
     reclaim  topics (reclaim, id)   value (sender, net, fee, settled_at)
   The token contract's own event: topics (transfer, from, to, asset), value = amount. */
function readEvents(events) {
  const locks = new Map(), claims = new Map(), reclaims = new Map(), transfers = [];
  for (const e of events) {
    const topics = (e.topic || []).map(native);
    const value = native(e.value);
    const kind = topics[0];
    const id = topics[1] !== undefined ? big(topics[1]) : null;

    if (kind === "lock" && Array.isArray(value) && id !== null) {
      locks.set(id, {
        payout: id, net: big(value[3]), fee: big(value[4]),
        route: value[5] === null || value[5] === undefined ? "—" : String(value[5]),
        deadline: big(value[6]), dest: str(value[8]),
        muxedId: big(value[9]), legs: legsOf(value[10]),
        tx: e.txHash, ledger: e.ledger,
      });
    } else if (kind === "claimto" && Array.isArray(value) && id !== null) {
      claims.set(id, {
        payout: id, recipient: str(value[0]), dest: str(value[1]), muxedId: big(value[2]),
        amount: big(value[3]), fee: big(value[4]), settledAt: big(value[5]),
        legs: legsOf(value[6]), tx: e.txHash, ledger: e.ledger,
      });
    } else if (kind === "reclaim" && Array.isArray(value) && id !== null) {
      reclaims.set(id, { payout: id, amount: big(value[1]), fee: big(value[2]), tx: e.txHash, ledger: e.ledger });
    } else if (kind === "transfer" && Array.isArray(topics) && topics.length >= 3) {
      // a transfer to a muxed address carries its amount inside a map (amount, to_muxed_id),
      // not as a bare i128, so reading only the bare form dropped the leg and showed the payout
      // as MISSING while the money had in fact arrived
      const amount = value && typeof value === "object" && !Array.isArray(value) && value.amount !== undefined
        ? big(value.amount)
        : big(value);
      if (amount !== null) {
        transfers.push({ from: String(topics[1]), to: String(topics[2]), amount, tx: e.txHash, ledger: e.ledger });
      }
    }
  }
  return { locks, claims, transfers, reclaims };
}

// strkey for a muxed contract address (W...)
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function crc16(bytes) {
  let crc = 0;
  for (const b of bytes) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}
function base32enc(bytes) {
  let bits = 0, val = 0, out = "";
  for (const b of bytes) {
    val = (val << 8) | b; bits += 8;
    while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
function base32dec(str32) {
  let bits = 0, val = 0; const out = [];
  for (const ch of str32) {
    const i = B32.indexOf(ch);
    if (i < 0) continue;
    val = (val << 5) | i; bits += 5;
    if (bits >= 8) { out.push((val >>> (bits - 8)) & 0xff); bits -= 8; }
  }
  return Uint8Array.from(out);
}
function wAddress(muxedId, base) {
  const contract = base || $("escrow").value.trim() || DEFAULTS.escrow;
  if (typeof S.encodeMuxedContractAddress === "function") {
    try { return S.encodeMuxedContractAddress(contract, String(muxedId)); } catch (e) { /* fall through */ }
  }
  try {
    const body = base32dec(contract).subarray(1, 33);
    const payload = new Uint8Array(41);
    payload[0] = 22 << 3;
    payload.set(body, 1);
    new DataView(payload.buffer).setBigUint64(33, BigInt(muxedId));
    const crc = crc16(payload);
    const full = new Uint8Array(43);
    full.set(payload, 0);
    full[41] = crc & 255; full[42] = (crc >> 8) & 255;
    return base32enc(full);
  } catch (e) { return "W? " + e.message; }
}

// A muxed id belongs to the destination, not to the escrow. Deriving the address from the escrow
// contract, as this page used to, produced a W address that is not where the money went: the
// settlement transfers paid an account, tagged with the muxed id. So a contract destination gets
// its W address built from that contract, an account destination is named as the account with the
// id on it, and nothing is invented.
function muxedLabel(muxedId, dest) {
  if (!muxedId || !dest) return "—";
  const d = String(dest);
  if (d.startsWith("C")) return wAddress(muxedId, d);
  return `muxed id ${muxedId} on ${d.slice(0, 6)}…${d.slice(-4)}`;
}

// Historical evidence from the earlier escrow contract. Kept as recorded, never mixed into the
// live scan or its totals.
const RECORDED = [
  {
    payout: "1", muxedId: "1001",
    w: "WCABWK247IQSIXEEJBSMEDJLPKFNETUJURLO42ZEXFRFRY5XIA3WWAAAAAAAAAAD5EBQA",
    expected: "10.0000000", received: "10.0000000", state: "MATCHED",
    lock: { ledger: 6427183, hash: "c6a3cb9d2defe6c2679fc2dcb295a89c73942662541249a5caf01e3dc8903dd4" },
    txs: [{ ledger: 6427184, hash: "c94c59d5d5aeeaefc2f18dcc59c2bf7f30312ae952c2b9c725a2b95228f5c213" }],
    fee: "0.1000000",
  },
  {
    payout: "2", muxedId: "2002",
    w: "WCABWK247IQSIXEEJBSMEDJLPKFNETUJURLO42ZEXFRFRY5XIA3WWAAAAAAAAAAH2L7UW",
    expected: "12.0000000", received: "12.0000000", state: "MATCHED",
    lock: { ledger: 6427185, hash: "828b56cd7e176181e3a0ce9ab0934486be0f80c2a80470459f22581aadadb6e8" },
    txs: [{ ledger: 6427186, hash: "21ae4e36ff2e227c1aaef2bc0a31185a157ff37ea625523a302a02c8aa4cf1c3" }],
    fee: "0.1200000",
  },
  {
    payout: "3", muxedId: "—", w: "—",
    expected: "20.0000000", received: "0.0000000", state: "RECLAIMED",
    lock: { ledger: 6427190, hash: "1f50897c89a2e2e7847be35884f72a7f77ecf2dc81fd3e06d9ea79286b71c1b1" },
    txs: [{ ledger: 6427196, hash: "56c4023732bbe31abb78d119ad3fa84b13af37dfb35ba3dd53c9098b71f69397" }],
    fee: null,
  },
];

function txCell(list) {
  if (!list || !list.length) return "—";
  return list.map((t) => `<a class="mono" href="https://stellar.expert/explorer/testnet/tx/${t.hash}" target="_blank" rel="noreferrer">ledger ${t.ledger} · ${t.hash.slice(0, 10)}…</a>`).join("<br>");
}

// render() and renderRecorded() both build cells, so the escaper lives where both can see it
const esc = (s) => String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]));

function renderRecorded() {
  $("historicalRows").innerHTML = RECORDED.map((r) => `<tr>
      <td class="mono">${r.payout}</td>
      <td class="mono">${r.muxedId}</td>
      <td class="mono">${r.w}</td>
      <td class="num">${r.expected}</td>
      <td class="num">${r.received}</td>
      <td class="s-${r.state}">${r.state}</td>
      <td>${txCell(r.txs)}</td>
    </tr>`).join("");
  $("historicalTotals").innerHTML = `<span>net owed <b>22.0000000</b></span><span>received <b>22.0000000</b></span>` +
    `<span>difference <b>0.0000000</b></span><span>records <b>3</b></span>`;
  $("historicalEvents").textContent = RECORDED.map((r) =>
    `payout ${r.payout}  lock ledger ${r.lock.ledger}  tx ${r.lock.hash}` +
    (r.fee ? `  fee ${r.fee}` : "") + "\n" +
    (r.state === "RECLAIMED"
      ? `payout ${r.payout}  reclaim ledger ${r.txs[0].ledger}  tx ${r.txs[0].hash}`
      : `payout ${r.payout}  claimto muxed ${r.muxedId}  W ${r.w}  amount ${r.received}  ledger ${r.txs[0].ledger}  tx ${r.txs[0].hash}`)
  ).join("\n");
  $("historicalLog").textContent = "Historical rows from the earlier contract only; not included in the live canonical scan or totals.";
}

// the share each leg is paid: bps of the net, the last leg taking the remainder
function legShares(total, legs) {
  const out = [];
  let distributed = 0n;
  legs.forEach((leg, i) => {
    const share = i === legs.length - 1 ? total - distributed : (total * N(leg.bps)) / 10000n;
    distributed += share;
    out.push(share);
  });
  return out;
}

function render(events, escrow, treasury, nowSec) {
  const { locks, claims, transfers, reclaims } = readEvents(events);
  const byTx = new Map();
  for (const t of transfers) {
    const list = byTx.get(t.tx) || [];
    list.push(t);
    byTx.set(t.tx, list);
  }
  const rows = [];
  const lines = [];
  // settled net and what the settlements actually paid are the two numbers that must agree.
  // Payments still locked, and payments already reclaimed, are counted on their own line and
  // never folded into a shortfall: nothing is missing while a payment is simply not due yet.
  let settledNet = 0n, paid = 0n, stillLocked = 0n, expiredTotal = 0n, reclaimedTotal = 0n, feePaid = 0n;

  for (const [payoutId, lock] of locks) {
    const claim = claims.get(payoutId) || null;
    const reclaimed = reclaims.get(payoutId) || null;
    const legs = claim ? claim.legs : lock.legs;
    let st, received = null, shares = [];

    if (reclaimed) {
      st = "RECLAIMED";
      if (reclaimed.amount !== null) reclaimedTotal += N(reclaimed.amount);
    } else if (!claim) {
      // A payment with no claim and no reclaim is not automatically "not due yet": the escrow holds
      // it until its deadline, and after that deadline the contract itself answers EXPIRED and the
      // sender may reclaim. Reading only the lock and claim events called every one of those LOCKED
      // and counted them under "not due yet", which is the opposite of what the ledger says.
      const past = nowSec !== null && lock.deadline !== null && Number(lock.deadline) <= nowSec;
      st = past ? "EXPIRED" : "LOCKED";
      if (lock.net !== null) { if (past) expiredTotal += N(lock.net); else stillLocked += N(lock.net); }
    } else {
      shares = legShares(N(claim.amount), legs);
      const inTx = byTx.get(claim.tx) || [];
      const legAddrs = new Set(legs.map((l) => l.to));
      const toLegs = inTx.filter((t) => t.from === escrow && legAddrs.has(t.to));
      received = toLegs.reduce((a, t) => a + N(t.amount), 0n);
      const want = N(claim.amount);
      settledNet += want;
      paid += received;
      st = toLegs.length === 0 ? "MISSING" : received === want ? "MATCHED" : received < want ? "UNDERPAID" : "OVERPAID";
      if (treasury) {
        feePaid += inTx.filter((t) => t.from === escrow && t.to === treasury).reduce((a, t) => a + N(t.amount), 0n);
      }
    }

    const net = claim ? N(claim.amount) : (lock.net === null ? null : N(lock.net));
    const muxedId = claim ? claim.muxedId : lock.muxedId;
    const dest = claim ? claim.dest : lock.dest;
    const txs = Array.from(new Set([lock.tx, claim && claim.tx, reclaimed && reclaimed.tx].filter(Boolean)));
    rows.push({
      payout: esc(payoutId), muxedId: esc(muxedId), w: esc(muxedLabel(muxedId, dest)),
      expected: esc(XLM(net)), received: received === null ? "—" : esc(XLM(received)), st: esc(st), txs,
      legs: legs.length ? legs.map((l, i) => `${esc(l.bps / 100)}% → ${esc(l.to.slice(0, 6))}…` + (shares[i] !== undefined ? ` (${esc(XLM(shares[i]))})` : "")).join("<br>") : "—",
      route: esc(lock.route), fee: lock.fee === null ? null : esc(XLM(lock.fee)),
    });
  }

  $("rows").innerHTML = rows.length ? rows.map((r) => `<tr>
      <td class="mono">${r.payout}</td>
      <td class="mono">${r.muxedId === null ? "—" : r.muxedId}</td>
      <td class="mono">${r.w}</td>
      <td class="num">${r.expected}</td>
      <td class="num">${r.received}</td>
      <td class="mono">${r.legs}</td>
      <td class="s-${r.st}">${esc(r.st.replaceAll("_", " "))}</td>
      <td>${r.txs.length ? r.txs.map((h) => `<a class="mono" href="https://stellar.expert/explorer/testnet/tx/${h}" target="_blank" rel="noreferrer">${esc(h.slice(0, 10))}…</a>`).join("<br>") : "—"}</td>
    </tr>`).join("") : '<tr><td colspan="8" style="color:var(--dim)">no lock events in this window</td></tr>';

  $("totals").innerHTML = `<span>settled net <b>${XLM(settledNet)}</b></span>` +
    `<span>paid to the legs <b>${XLM(paid)}</b></span>` +
    `<span>difference <b>${XLM(paid - settledNet)}</b></span>` +
    `<span>still locked, not due yet <b>${XLM(stillLocked)}</b></span>` +
    `<span>expired, not reclaimed yet <b>${XLM(expiredTotal)}</b></span>` +
    `<span>reclaimed <b>${XLM(reclaimedTotal)}</b></span>` +
    (treasury ? `<span>fee to the treasury <b>${XLM(feePaid)}</b></span>` : "") +
    `<span>records <b>${rows.length}</b></span>` +
    (nowSec === null
      ? `<span>deadline comparison not run: the newest ledger's closing time could not be read, so EXPIRED and LOCKED are not separated here</span>`
      : "");

  for (const [id, l] of locks) lines.push(`lock     ledger ${l.ledger}  payout ${id}  net ${XLM(l.net)}  fee ${l.fee === null ? "—" : XLM(l.fee)}  route ${l.route}  legs ${l.legs.map((x) => x.bps + "@" + x.to).join(", ")}  tx ${l.tx}`);
  for (const [id, c] of claims) lines.push(`claimto  ledger ${c.ledger}  payout ${id}  dest ${c.dest}  muxed ${c.muxedId === null ? "none" : c.muxedId}  payout ${XLM(c.amount)}  fee ${XLM(c.fee)}  legs ${c.legs.map((x) => x.bps + "@" + x.to).join(", ")}  tx ${c.tx}`);
  for (const [id, r] of reclaims) lines.push(`reclaim  ledger ${r.ledger}  payout ${id}  returned ${XLM(r.amount)}  tx ${r.tx}`);
  for (const t of transfers) lines.push(`transfer ledger ${t.ledger}  ${t.from} → ${t.to}  ${XLM(t.amount)}  tx ${t.tx}`);
  $("events").textContent = lines.join("\n") || "no events";
  return { payouts: rows.length, states: rows.map((r) => r.st), settledNet, paid, stillLocked, expiredTotal, nowSec };
}

async function reconcile() {
  // one scan at a time: a second click while the RPC is answering would run two scans at once
  $("run").disabled = true;
  const escrow = $("escrow").value.trim() || DEFAULTS.escrow;
  const token = $("token").value.trim() || DEFAULTS.token;
  // the window is read after the latest ledger is, so the default is computed from the chain at the
  // moment of the click instead of from the value the page filled in at load time
  // the page size is 200 in normal use. ?limit=N lowers it so the "page came back full and the
  // endpoint would not advance inside that ledger" case can be exercised on purpose.
  // This endpoint ignores a limit under 100 and always cuts a page at 100 events, so 100 is the real
  // page size: a page that comes back with 100 is the only one that can hide events behind it.
  const limit = 100;
  unreadableValues = 0;
  $("log").textContent = "reading RPC…";
  $("incomplete").hidden = true;              // a fresh scan starts out with no warning
  try {
    let treasury = null;
    try { treasury = await readTreasury(escrow); } catch (e) { treasury = null; }
    const latest = await rpcCall("getLatestLedger", {});
    // The default window means "everything since the scan floor", and the floor is a fixed ledger, so
    // the range is worked out here, from the latest ledger at this moment. Reading it from the input
    // that was filled at load time let the chain advance in between, and the printed start then named
    // a range the scan had not used. A window the reader has edited is kept exactly as typed.
    const back = windowTouched ? Number($("window").value || 3000) : Math.max(1, latest.sequence - SCAN_FLOOR);
    if (!windowTouched) $("window").value = String(back);
    const startLedger = Math.max(1, latest.sequence - back);
    // This endpoint does not page by cursor when startLedger is sent: it answers the same first
    // page again, and it refuses a cursor on its own ("startLedger must be positive"). So the page
    // never trusts a cursor. Each round asks from a ledger it has not read yet, and the next round
    // starts at the last ledger this one returned (+1, or the same ledger again when the page came
    // back full and may have stopped in the middle of it). A round that returns nothing ends that
    // window, not the range: the scan steps over it and carries on, which is what the SCAN_STEP
    // block below is for.
    const filters = [{ type: "contract", contractIds: [escrow, token] }];
    let events = [], seen = new Set(), pages = 0, assumed = false;
    let from = startLedger, scannedTo = startLedger - 1, cutLedger = null, prevFull = false, capped = false;
    // This endpoint searches a bounded window forward from startLedger and answers an empty page
    // when nothing inside that window matches, with no cursor to carry on from: an empty page is the
    // end of the window, not the end of the range. The window is not documented, and it was measured
    // between 2,775 and 12,775 ledgers on testnet, so the scan steps by less than the smallest size
    // it could be. Without this, a default window that starts tens of thousands of ledgers back
    // returned no events at all and the page reported zero payouts for a contract that has them.
    const SCAN_STEP = 2000;
    while (pages < 200) {
      const res = await rpcCall("getEvents", { startLedger: from, filters, limit });
      const batch = res.events || [];
      const batchSeen = new Map();
      pages += 1;
      if (!batch.length) {
        // nothing in this window: step over it and keep going until the latest ledger is reached
        if (from + SCAN_STEP > latest.sequence) {
          scannedTo = Math.max(scannedTo, latest.sequence);
          break;
        }
        from += SCAN_STEP;
        scannedTo = Math.max(scannedTo, from - 1);
        continue;
      }
      let fresh = 0, top = from;
      for (const e of batch) {
        const ledger = Number(e.ledger) || 0;
        if (ledger > top) top = ledger;
        // several events can share one ledger, and a full page can stop in the middle of one, so
        // the identity of an event is what it says, not the token that points at it
        // the event id is unique per event and stable across re-asks. When it is missing, fall back
        // to what the event says plus its position in this page: two identical transfers in one
        // transaction get different positions, and the same event read twice keeps its position,
        // so nothing is merged into one and nothing is counted twice. When position is all the
        // page gives us, the run says so rather than presenting the totals as certain.
        const base = e.id || [e.txHash, e.ledger, e.transactionIndex, e.operationIndex, (e.topic || []).join("|"), e.value].join("~");
        const nth = (batchSeen.get(base) || 0) + 1;
        batchSeen.set(base, nth);
        if (!e.id && (e.transactionIndex === undefined || e.operationIndex === undefined)) assumed = true;
        const key = e.id ? e.id : base + "#" + nth;
        if (seen.has(key)) continue;
        seen.add(key); events.push(e); fresh += 1;
      }
      scannedTo = Math.max(scannedTo, top);
      if (!fresh) {
        // The page before this one came back full and asking again from that ledger added nothing.
        // This endpoint will not page inside a ledger, so anything after that boundary in ledger top
        // was never read: say so instead of presenting the totals as complete. The test is on the
        // page before, because this one is usually a short re-ask and would hide the cut.
        if (prevFull) cutLedger = top;
        break;
      }
      const full = batch.length >= limit;
      prevFull = full;
      from = full ? top : top + 1;              // a full page may have cut a ledger in half
      if (from > latest.sequence) break;
    }
    const usable = events.filter((e) => e.inSuccessfulContractCall !== false);
    // A payment with no claim is only "not due yet" while its deadline is still ahead, and the only
    // clock that decides that is the ledger's. The contract answers EXPIRED from the same number, so
    // the page reads the closing time of the newest ledger once per scan and uses it for every row.
    // Without it (the read failed) the page says so rather than guessing in either direction.
    let nowSec = null;
    try {
      const head = await fetch(HORIZON + "/ledgers/" + latest.sequence).then((r) => r.json());
      const t = Date.parse(head.closed_at);
      if (Number.isFinite(t)) nowSec = Math.floor(t / 1000);
    } catch (e) { nowSec = null; }
    const summary = render(usable, escrow, treasury, nowSec);
    $("sourceTag").textContent = "LIVE SCAN";
    $("eventsTag").textContent = "LIVE FROM RPC";
    // the round cap is a second way to stop before the end: say so, instead of letting the
    // totals read as if the whole window had been scanned
    if (pages >= 200 && from <= latest.sequence) capped = true;
    const cut = $("incomplete");
    cut.hidden = cutLedger === null && !capped;
    if (capped && cutLedger === null) {
      cut.textContent = "INCOMPLETE: the scan stopped after " + pages + " rounds at ledger " + scannedTo + " of " + latest.sequence + ", so any events after that point were not read. Raise the ledger window or scan again before trusting these totals.";
    }
    if (cutLedger !== null) {
      cut.textContent = `INCOMPLETE: the RPC returned a full page of ${limit} events and would not advance past ledger ${cutLedger}, so any events after that point in that ledger were not read. The payouts and totals below can be lower than reality. Raise the ledger window or read that ledger directly before trusting them.`;
    }
    // What the scan can honestly say about coverage. It is decided by where the scan starts against
    // the floor it is meant to start from, never by where the first event happens to fall: a window
    // that begins between two events would otherwise look like it had covered the whole contract.
    const firstEventLedger = events.length ? Math.min(...events.map((e) => Number(e.ledger) || 0)) : null;
    const fullCoverage = startLedger <= SCAN_FLOOR;
    const coverage = fullCoverage
      ? (firstEventLedger === null
        ? ` · no contract events in this window (the scan started at ledger ${startLedger})`
        : ` · full coverage: the scan starts at ledger ${startLedger}, before the first event it found (ledger ${firstEventLedger}), so no event of the escrow or its token is left out`)
      : ` · coverage starts at ledger ${startLedger}: earlier events are not included, and the totals below cover only this window`;
    $("log").textContent = `latest ledger ${latest.sequence} · scanned ${startLedger}..${scannedTo} of ${latest.sequence} in ${pages} round${pages === 1 ? "" : "s"} (${events.length} contract events)${coverage}`
      + (cutLedger === null ? "" : ` · INCOMPLETE: stopped inside ledger ${cutLedger}`)
      + (capped ? " · INCOMPLETE: stopped at the round cap, the window is not fully read" : "")
      + (assumed ? " · some events came without an id, so identical transfers were counted by their position in the page" : "")
      + (unreadableValues ? ` · PARTIAL: ${unreadableValues} event value${unreadableValues === 1 ? "" : "s"} in this window are not numbers (older token events carry a struct), so they are left out of the totals; a payout whose settlement used one of them would read MISSING or UNDERPAID, not as paid` : "")
      + ` · ${summary.payouts} payout(s) · ${summary.states.join(", ")}` +
      (treasury ? ` · fee paid to ${treasury}` : " · the treasury address could not be read, so the fee line is left out");
  } catch (e) {
    // a scan that throws is not a scan that found nothing: say which read failed and leave the
    // table alone, rather than showing an empty table that reads as "no payouts"
    $("sourceTag").textContent = "SCAN FAILED";
    $("eventsTag").textContent = "NOT READ";
    const cut = $("incomplete");
    cut.hidden = false;
    cut.textContent = "The scan did not finish: " + String(e.message || e).slice(0, 220)
      + ". Nothing in the table below is a result of this scan. Raise or lower the ledger window, or scan again.";
    $("log").textContent = "ERROR " + e.message;
  } finally {
    $("run").disabled = false;
  }
}

$("run").addEventListener("click", reconcile);
$("window").addEventListener("input", () => { windowTouched = true; });
$("escrow").value = DEFAULTS.escrow;
$("token").value = DEFAULTS.token;
renderRecorded();
(async () => {
  // the initial window is what makes the first scan cover the contract's whole life
  try {
    const latest = await rpcCall("getLatestLedger", {});
    $("window").value = String(Math.max(1, latest.sequence - SCAN_FLOOR));
  } catch (e) { /* the scan below reports the failure itself */ }
  reconcile();
})();
