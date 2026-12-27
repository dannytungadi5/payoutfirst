const S = window.StellarSdk;
const RPC = "https://soroban-testnet.stellar.org";
const ESCROW = "CA7HPFOADHANYKL2W5KWGRD57VMRAATDMWA4SNM77UCS6R54ZTUMQWMP";
const TOKEN = "CBON6ENOEJVAR57UDUDMRWR5VMP6V5CYPXAC2SZ7HBPMTWAXX3ASLK6C";
const TOKEN_ASSET = "PFT:GAXV423REMYNXMMT4RAZYRPE3MRBALCPOL24SHBDNXW2POCPXINMR7ZC";
const SCAN_FLOOR = 6430000;                 // the ledger the escrow's first event sits in
const SIM_SOURCE = "GAZ5HYD6KNJENLJXG5FAMHCHMB6GQ6IFINEJ7PWJZYL7A6OZZHHADZLN";
const $ = (id) => document.getElementById(id);

/* The channel ids the escrow stores against the names the pages offer. Same four names the
 * recipient picks from, so a reader never sees "usdc" for the route they chose as "Keep as PFT". */
const ROUTE_NAMES = { bank: "Bank transfer", ewallet: "E-wallet", cash: "Cash pickup", usdc: "Keep as PFT" };
const routeName = (id) => ROUTE_NAMES[String(id)] || String(id || "—");



let rpcId = 0;
async function rpcCall(method, params) {
  const res = await fetch(RPC, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
  });
  const body = await res.json();
  if (body.error) throw new Error(body.error.message);
  return body.result;
}

// a read-only contract call: simulation, nothing signed, nothing sent
async function readContract(fn, id) {
  const account = new S.Account(SIM_SOURCE, "1");
  const tx = new S.TransactionBuilder(account, { fee: S.BASE_FEE, networkPassphrase: S.Networks.TESTNET })
    .addOperation(new S.Contract(ESCROW).call(fn, S.nativeToScVal(Number(id), { type: "u64" })))
    .setTimeout(30).build();
  const sim = await new S.rpc.Server(RPC).simulateTransaction(tx);
  if (S.rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  return S.scValToNative(sim.result.retval);
}

// The escrow's own clock, the one its deadline is written in: a read-only simulation of `now`.
async function readChainNow() {
  const account = new S.Account(SIM_SOURCE, "1");
  const tx = new S.TransactionBuilder(account, { fee: S.BASE_FEE, networkPassphrase: S.Networks.TESTNET })
    .addOperation(new S.Contract(ESCROW).call("now"))
    .setTimeout(30).build();
  const sim = await new S.rpc.Server(RPC).simulateTransaction(tx);
  if (S.rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  return Number(S.scValToNative(sim.result.retval));
}

// The transaction that carried a given event for this payment: the escrow emits one per step.
//
// One call from SCAN_FLOOR is not enough. getEvents serves a bounded window of ledgers per call,
// so asking once from the escrow's first event and taking the first page reaches only as far as
// that window: a payment locked after it reads as if it had no lock transaction at all. So the
// page walks forward from the escrow's first event in steps inside that window, and stops at the
// first page that has the event. It keeps what it actually covered, and the page prints it, so a
// reader can tell a payment with no event from a window that never reached the payment.
//
// Known limit, deliberately not claimed on the page: a claim routed through the relayer (the
// account contract's own claim path, where the transaction's signer is the relayer and not the
// recipient) is still written by the escrow as a claimto event, so it is found here, but a payment
// whose events were emitted more than the RPC's retention window ago cannot be reached at all and
// this read will report no transaction for it. Nothing else in the app routes a claim today.
const SCAN_STEP = 9000;                     // inside the RPC's per-call ledger window
let lastCoverage = "";

async function eventFor(kind, id) {
  const sym = S.xdr.ScVal.scvSymbol(kind).toXDR("base64");
  const num = S.xdr.ScVal.scvU64(S.xdr.Uint64.fromString(String(id))).toXDR("base64");
  const filters = [{ type: "contract", contractIds: [ESCROW], topics: [[sym, num]] }];
  const tip = Number((await rpcCall("getLatestLedger", {})).sequence) || 0;
  let from = SCAN_FLOOR;
  while (from <= tip) {
    const res = await rpcCall("getEvents", { startLedger: from, filters, limit: 100 });
    const events = (res.events || []).filter((e) => e.txHash);
    if (events.length) {
      lastCoverage = `read the escrow's events over ledgers ${SCAN_FLOOR}–${events[0].ledger}`;
      return events[0];
    }
    const reached = Math.min(from + SCAN_STEP - 1, tip);
    lastCoverage = `read the escrow's events over ledgers ${SCAN_FLOOR}–${reached} of ${tip}`;
    from = reached + 1;
  }
  lastCoverage = `read the escrow's events over ledgers ${SCAN_FLOOR}–${tip}, and there is no ${kind} event for payment ${id} in them`;
  return null;
}

// a BytesN<32> comes back from the contract as a byte array, and the receipt carries it as hex
const hexOf = (v) => {
  if (v === null || v === undefined) return "";
  const bytes = (v instanceof Uint8Array) ? Array.from(v) : (Array.isArray(v) ? v : null);
  if (!bytes) return String(v);
  return bytes.map((b) => Number(b).toString(16).padStart(2, "0")).join("");
};
const units = (v) => (Number(v) / 1e7).toFixed(7).replace(/0+$/, "").replace(/\.$/, "");
const when = (secs) => secs ? new Date(Number(secs) * 1000).toISOString().replace("T", " ").replace(".000Z", " UTC") : "—";
const short = (s) => (s ? String(s).slice(0, 8) + "…" + String(s).slice(-4) : "—");
const txLink = (h) => "https://stellar.expert/explorer/testnet/tx/" + h;

const esc = (s) => String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]));
function kv(k, v, cls) {
  return `<div class="kv"><span>${esc(k)}</span><span class="${esc(cls || "")}">${esc(v)}</span></div>`;
}

function showAnswer(text, note, bad) {
  $("answer").className = "answer" + (bad ? " bad" : "");
  $("answer").innerHTML = esc(text) + (note ? `<small>${esc(note)}</small>` : "");
}

let deadlineTimer = null;
let tickTimer = null;

// A step that takes seconds must look like a step, not like a still page: the line counts the
// seconds it has been waiting once the wait passes two of them, and stops counting when the step it
// describes is over.
function stopTick() { if (tickTimer) { clearInterval(tickTimer); tickTimer = null; } }
function progress(line) {
  stopTick();
  const base = line;
  $("log").className = "log";
  $("log").textContent = base;
  const startedAt = Date.now();
  tickTimer = setInterval(() => {
    const s = Math.floor((Date.now() - startedAt) / 1000);
    if (s >= 2) $("log").textContent = base + " (" + s + "s)";
  }, 500);
}

async function look(id) {
  $("go").disabled = true;
  $("card").className = "card hidden";
  $("links").className = "links hidden";
  $("log").className = "log hidden";
  showAnswer("Asking the escrow contract for payment #" + id + "…", "", false);
  // the contract can take the better part of ten seconds, so the page says what it is asking and
  // counts while it waits, from the first moment it opens
  progress("asking the escrow contract for payment #" + id + " (payment_view, then read_payment)…");

  let view, record;
  try {
    view = await readContract("payment_view", id);
    record = await readContract("read_payment", id);
  } catch (e) {
    stopTick();
    const msg = String(e.message || e);
    if (/Error\(Contract, #5\)|#5\b/.test(msg)) {
      showAnswer(`There is no payment ${id} on this escrow.`, "The escrow answers contract error 5 for an id it never wrote, so there is nothing to track for that number.", true);
    } else {
      showAnswer(`Payment ${id} could not be read.`, msg.slice(0, 200), true);
    }
    $("go").disabled = false;
    return;
  }

  const status = String(view.status || "unknown");
  const net = units(view.net_amount);
  const fee = units(view.fee);
  const dest = String(view.dest || "");
  const settledAt = Number(record.settled_at || 0);

  // The contract answers in a second or two and the event scan that follows can take ten. The status
  // the contract already gave is shown first, and the scan says what it is looking for, so the page
  // is never one silent line while it works. The verdict at the end is unchanged.
  showAnswer("The contract says payment " + id + " is " + status + ".", "Reading the lock and the settlement from the escrow's own events…", false);
  progress("looking for the lock transaction in the escrow's events…");

  // the lock and the settlement, each from the escrow's own event for this payment
  let lockEv = null, settleEv = null, lookupError = "";
  try {
    lockEv = await eventFor("lock", id);
    progress(lockEv
      ? "lock found in ledger " + lockEv.ledger + "; looking for the settlement transaction…"
      : "no lock event yet; looking for the settlement transaction…");
    if (status === "CLAIMED") settleEv = await eventFor("claimto", id);
    if (status === "RECLAIMED") settleEv = await eventFor("reclaim", id);
  } catch (e) {
    lookupError = String(e.message || e).slice(0, 200);
  }
  stopTick();
  const notes = [];
  if (lookupError) notes.push("the transaction lookup did not finish: " + lookupError);
  if (lastCoverage) notes.push(lastCoverage);
  if (notes.length) {
    $("log").className = "log";
    $("log").textContent = notes.join(" · ");
  }

  if (status === "CLAIMED") {
    const legCount = (view.legs || []).length;
    showAnswer(`Yes. Payment ${id} was settled on ${when(settledAt)}: ${net} PFT was paid${legCount > 1 ? ` across ${legCount} legs, to the addresses listed below` : ` to ${short(dest)}`}.`,
      "Settled means the escrow paid the payout legs and marked the payment claimed. The settlement transaction is below.", false);
  } else if (status === "RECLAIMED") {
    showAnswer(`No, and it never will be: payment ${id} was not settled before its deadline, and the sender took the money back on ${when(settledAt)}.`,
      "Reclaimed means the escrow returned the locked amount to the sender after the deadline passed.", true);
  } else if (status === "EXPIRED") {
    showAnswer(`Not yet. Payment ${id} was never settled, and its deadline passed on ${when(record.deadline)}.`,
      "The escrow still holds the amount: the sender can reclaim it, and until a reclaim transaction lands the money has not gone back. This page reports the contract's state, nothing more.", true);
  } else if (status === "LOCKED") {
    showAnswer(`Not yet. Payment ${id} is locked and waiting: the recipient can claim it until ${when(record.deadline)}.`,
      "Locked means the amount is in the escrow and has not been paid out or returned.", false);
  } else {
    showAnswer(`Payment ${id} reads as ${status} on the escrow.`, "That is the contract's own status string, reported as it is.", true);
  }

  // on a reclaimed payment nothing was paid to the recipient: the escrow returned the net and the
  // fee to the sender, so the labels have to say that instead of reusing the paid-out wording
  const back = status === "RECLAIMED";
  const rows = [
    kv("payment id", String(id)),
    kv("status", status, "mono"),
    kv(back ? "net returned to the sender" : "net to the recipient", net + " PFT"),
    kv(back ? "fee returned with it" : "fee paid by the sender", fee + " PFT"),
    kv("route", routeName(view.route)),
    kv(status === "LOCKED" || status === "EXPIRED" ? "would pay to" : back ? "was meant to pay" : "paid to", short(dest) + " (" + String(dest).slice(0, 6) + "…" + String(dest).slice(-4) + ")"),
    kv("locked", lockEv ? when(new Date(lockEv.ledgerClosedAt || Date.now()).getTime() / 1000) + ` · ledger ${lockEv.ledger}` : "—"),
    kv("deadline", when(record.deadline)),
    kv(back ? "returned to the sender" : "settled", settledAt ? when(settledAt) : back ? "not returned" : "not settled"),
    kv(back ? "legs, never paid" : "legs", (view.legs || []).map((l) => `${Number(l.bps) / 100}% → ${short(String(l.to))}`).join(", ") || "—"),
  ];
  // two legs can legitimately name one address: the split is the route the sender set, not two
  // recipients, and saying nothing here made it read like a bug
  const legAddrs = new Set((view.legs || []).map((l) => String(l.to)));
  if ((view.legs || []).length > 1 && legAddrs.size === 1) {
    rows.push(kv("why one address twice", "both legs name the same address: the sender set the split as a route, not as two recipients, and the escrow pays each leg's share to the address that leg names"));
  }
  $("card").innerHTML = rows.join("");
  $("card").className = "card";

  // the answer is bound to the deadline: a page left open past it would keep saying the recipient
  // can still claim, so the page reads the contract again when the deadline passes
  // the deadline is the escrow's, so the page compares it with the escrow's own clock rather than
  // this browser's: a browser a minute fast would stop the read before the contract's deadline, and
  // one a minute slow would keep a page open past it. If the clock cannot be read, no timer is set:
  // the next read is the reader's, and nothing on the page claims a window it could not measure.
  let chainNow = null;
  try { chainNow = await readChainNow(); } catch (e) { chainNow = null; }
  clearTimeout(deadlineTimer);
  if (status === "LOCKED" && chainNow !== null && Number(record.deadline) > chainNow) {
    deadlineTimer = setTimeout(() => look(id), Math.min((Number(record.deadline) - chainNow) * 1000 + 3000, 2147483000));
  }

  const links = [];
  if (lockEv) links.push(`<a href="${esc(txLink(lockEv.txHash))}" target="_blank" rel="noreferrer">lock transaction ${esc(String(lockEv.txHash).slice(0, 10))}…</a>`);
  if (settleEv) links.push(`<a href="${esc(txLink(settleEv.txHash))}" target="_blank" rel="noreferrer">${back ? "reclaim transaction" : "settlement transaction"} ${esc(String(settleEv.txHash).slice(0, 10))}…</a>`);
  // a payment always records its sender, and the sender page is where that side of the flow lives:
  // without this link the reader of a Track page has no way back into it
  if (view && view.sender) links.push(`<a href="/send.html#payment=${id}">open this payment on the sender page</a>`);
  // the receipt for this payment, built from the escrow's own view and its own events, so the
  // link lands on this payment's answer instead of on the checker's sample
  if (lockEv && settleEv) {
    const receipt = {
      kind: "payoutfirst.receipt.chain.v1",
      network: "testnet",
      escrow: ESCROW,
      payment_id: Number(id),
      quote_hash: hexOf(view.quote_hash),
      sender: String(view.sender || ""),
      recipient: String(view.recipient || ""),
      account: String(view.recipient || ""),
      net: String(Number(view.net_amount || 0)),
      fee: String(Number(view.fee || 0)),
      deadline: String(Number(view.expiry || 0)),
      payout_address: String(view.dest || ""),
      legs: (view.legs || []).map((l) => ({ to: String(l.to), bps: Number(l.bps) })),
      channel: String(view.route || ""),
      asset: TOKEN_ASSET,
      token: TOKEN,
      settlement_kind: back ? "reclaim" : "claim",
      settlement_tx: settleEv.txHash,
      settlement_ledger: settleEv.ledger,
      claim_closed_at: new Date(Number(settledAt) * 1000).toISOString().replace(".000Z", "Z"),
      lock_tx: lockEv.txHash,
      lock_ledger: lockEv.ledger,
    };
    links.push(`<a href="/receipt#r=${encodeURIComponent(JSON.stringify(receipt))}">the receipt for this payment</a>`);
  } else {
    links.push(`<a href="/receipt">open the receipt checker</a>`);
  }
  $("links").innerHTML = links.join("");
  $("links").className = "links";

  $("go").disabled = false;
}

function runFromInput() {
  const raw = $("id").value.trim();
  const id = Number(raw);
  if (!raw || !Number.isInteger(id) || id <= 0) {
    showAnswer("That is not a payment id.", "A payment id is a whole number, the one the escrow wrote when the payment was locked.", true);
    return;
  }
  const url = new URL(window.location.href);
  url.searchParams.set("id", String(id));
  history.replaceState(null, "", url);
  look(id).catch((e) => {
    showAnswer(`Payment ${id} could not be read.`, String(e.message || e).slice(0, 200), true);
    $("go").disabled = false;
  });
}

$("form").addEventListener("submit", (ev) => { ev.preventDefault(); runFromInput(); });

const fromUrl = new URL(window.location.href).searchParams.get("id");
if (fromUrl) { $("id").value = fromUrl; runFromInput(); }
