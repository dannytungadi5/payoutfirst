/* PayoutFirst - two screens, one payment.
 *
 * The recipient picks the route and sees the net; the sender locks it; the escrow contract decides
 * every step after that. Two real testnet wallets live in this browser, and the lock is signed by
 * both of them, because the contract requires both sides to agree before any money moves.
 *
 * This file owns the chain and the state; pf-view.js owns the pixels.
 *
 * It is an ES module and must be loaded as one (`<script type="module" src="./payoutfirst-embed.js">`,
 * which is what index.html does). Loaded as a classic script it cannot parse its `import` and will
 * throw, so there is no non-module build of it.
 *
 * What it exposes is exactly one global, set at the end of this file: `window.PayoutFirst = { boot,
 * state }`. There is no init(container, options): the page it lives on owns the markup, and this
 * file drives it in place.
 */
import { stroopsFromAmount } from "./pf-units.js";
import * as PF from "./pf-peer.js";
import * as AT from "./pf-attempts.js";

import { createView, claimSentence, statusLabel, statusLine } from "./pf-view.js";

const CFG = {
  escrow: "CA7HPFOADHANYKL2W5KWGRD57VMRAATDMWA4SNM77UCS6R54ZTUMQWMP",
  token: "CBON6ENOEJVAR57UDUDMRWR5VMP6V5CYPXAC2SZ7HBPMTWAXX3ASLK6C",
  account: "CDIOWU4LNFWTV7GT5VNUKADH47NKQYOLZEPORPDZKGX6IAQ2ZWVIJS3M",
  treasury: "GBF2NC6V4E64LTQPRA6LXIMIJWH7NSCAYJJKWRMEDHK2N3TCXSWRTBZR",
  tokenCode: "PFT",
  tokenIssuer: "GAXV423REMYNXMMT4RAZYRPE3MRBALCPOL24SHBDNXW2POCPXINMR7ZC",
  horizon: "https://horizon-testnet.stellar.org",
  rpc: "https://soroban-testnet.stellar.org",
  friendbot: "https://friendbot.stellar.org",
  // One fixed, simulated rate per channel, the same table the landing page shows. A demo that
  // needs a live FX feed is a demo that shows a different number every minute and nothing at all
  // when the feed is down; a fixed rate can be multiplied out by hand and checked against the
  // landing. The payout channels are simulated, and the page says so.
  rates: { bank: 16120.5, ewallet: 15980, cash: 16040, usdc: null },
  sdkUrl: "./sdk-17.5.0.min.js",
  passphrase: "Test SDF Network ; September 2015",
  // the sender's own ceiling for a route fee, in PFT. Above it the lock stays shut; the contract
  // has no such cap, so this is the sender's policy, not the contract's, and the page says so.
  feeCap: 0.02,
  minDeadlineSeconds: 30,
  maxDeadlineSeconds: 3600,
  defaultDeadline: 180,
  readSource: "GAZ5HYD6KNJENLJXG5FAMHCHMB6GQ6IFINEJ7PWJZYL7A6OZZHHADZLN",
  routes: ["bank", "ewallet", "cash", "usdc"],
};

const LS = {
  sender: "pf.wallet.sender",
  recipient: "pf.wallet.recipient",
  payment: "pf.payment",
  txs: "pf.txs",
  drip: "pf.drip.",
};

/* The escrow's own error codes. The account contract numbers its own errors separately, so a
 * number is only ever read through the map of the contract that refused. */
const ESCROW_ERRORS = {
  1: "the amount must be greater than zero",
  2: "the deadline must be in the future",
  3: "a payment needs at least one payout leg",
  4: "the legs must add up to exactly 10000 bps",
  5: "no payment with that id on this contract",
  6: "this payment was already claimed or already reclaimed",
  7: "the deadline has passed, so the recipient can no longer claim",
  8: "the deadline has not been reached, so the sender cannot reclaim yet",
  9: "the caller is not the recipient recorded at lock time",
  10: "the caller is not the sender recorded at lock time",
  11: "the quoted net is larger than the amount being locked",
  12: "the fee is above the ceiling the contract allows",
  13: "the claim asked to pay somewhere other than the destination locked at lock time",
  14: "the claim's quote hash, net, fee or expiry does not match what was locked",
  15: "an amount calculation overflowed",
  16: "that payout channel is not one the contract knows, so it has no agreed fee",
  17: "the legs carried by the settlement are not the legs agreed at lock time",
  18: "the net would be below the floor the recipient set, so the contract refused the lock with BelowFloor",
  19: "one leg would receive less than the floor that leg was given, so the contract refused the lock with LegBelowFloor",
  20: "the token in the lock is not the token this contract pays in",
  21: "the payout id in the claim is not the one recorded at lock time",
  22: "that payout id was already used by an earlier payment",
  23: "the floor cannot be negative",
  24: "the payout id is not a valid id",
  25: "the deadline is further out than the contract allows",
};
const ACCOUNT_ERRORS = {
  3: "the destination is not one this account allows",
  4: "the account's limit for this period would be exceeded",
  9: "the account does not allow this operation in this context",
};

/* The token contract's own numbers, and only the ones this build has evidence for. A lock moves the
 * token inside the escrow's call, so a token refusal arrives on the lock path carrying a number of
 * its own: 10 is a transfer the wallet cannot cover. A number that is not here is reported as an
 * unnamed token refusal, never borrowed from another contract's table. */
const TOKEN_ERRORS = {
  10: "the wallet does not hold enough PFT to cover this amount and the fee",
};

let cfg = CFG;

/* Which map a lock's refusal belongs to. `lock` moves the token inside the escrow's call and the
 * token refuses there when the wallet cannot cover the amount; the simulation text is only
 * "Error(Contract, #10)" with no address, so the number is the only thing that says which contract
 * refused. The escrow authenticates the sender with require_auth and raises neither 9 nor 10, so on
 * this path 10 is the token's; every other number stays the escrow's, whose call this is. */
function lockRefusalOrigin(e) {
  const text = String((e && (e.message || e)) || e);
  const n = Number((text.match(/Contract,\s*#(\d+)/i) || [])[1]);
  return n === 10 ? "token" : "escrow";
}

function readableError(e, knownOrigin) {
  const text = String((e && (e.message || e)) || e);
  const m = text.match(/(?:Error\()?Contract,?\s*#(\d+)/i);
  if (!m) return text;
  const n = Number(m[1]);
  const origin = knownOrigin
    || (cfg.account && text.includes(cfg.account) ? "account" : cfg.escrow && text.includes(cfg.escrow) ? "escrow" : null);
  const named = origin ? { escrow: ESCROW_ERRORS, account: ACCOUNT_ERRORS, token: TOKEN_ERRORS }[origin] : null;
  // the sentence has to end: callers put their own sentence after it ("Nothing was sent by this
  // click."), and without the full stop the two ran together
  if (named && named[n]) return named[n] + " (" + origin + " contract error " + n + ").";
  if (named) return "the " + origin + " contract refused with error " + n + ", and this page has no sentence for that number (contract error " + n + ")";
  // The number on its own does not say which contract refused it, and a sentence borrowed from the
  // wrong one is worse than none: a failed balance transfer read as "not the sender" sends a reader
  // looking for the wrong problem. Name the number, say the origin is unknown, point at the balance.
  return "a contract refused with error " + n + ", and this page cannot tell which contract refused it, so it will not guess at a meaning. Check the wallet balance first, then try again (contract error " + n + ").";
}

/* ------------------------------------------------------------------ helpers */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const units = (stroops) => Number(stroops) / 1e7;
const short = (a) => (a ? String(a).slice(0, 5) + "..." + String(a).slice(-4) : "-");
const txLink = (hash) => "https://stellar.expert/explorer/testnet/tx/" + hash;

function loadSdk(url) {
  if (window.StellarSdk) return Promise.resolve(window.StellarSdk);
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = url;
    s.onload = () => (window.StellarSdk ? resolve(window.StellarSdk) : reject(new Error("the Stellar SDK did not load")));
    s.onerror = () => reject(new Error("the Stellar SDK could not be loaded; check the network and reload"));
    document.head.appendChild(s);
  });
}

function freshHash() {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  return b;
}

/* ------------------------------------------------------------------- state */

/* The amount a fresh round starts at, in one place: the state below, the field the page paints, the
 * amount a settled payment leaves behind, and the amount "start a new round" leaves behind all read
 * it here, so they cannot drift from each other or from /send and /receive. */
const DEFAULT_AMOUNT = 0.1;

function defaultAmount() {
  state.amount = DEFAULT_AMOUNT;
  state.amountText = String(DEFAULT_AMOUNT);
  state.quote = null;
  state.fees = {};
  state.feeKey = null;
  // the next round starts the way the page starts: no channel picked, so no fee on screen that
  // belongs to a choice the reader has not made yet
  state.route = null;
}

const state = {
  S: null,
  wallet: { sender: null, recipient: null },
  amount: 0.1,
  amountText: "0.1",
  lockAgain: false,
  // a lock whose send never answered: the payment's status decides whether it landed, so the lock
  // button stays off until a read of that status comes back
  lockUnknown: false,
  // the written-down lock attempt this browser cannot answer yet, or null: it is what holds the
  // button off, and it survives a reload where a flag in memory does not
  openAttempt: null,
  openClaim: null,
  openReclaim: null,
  attemptPoll: null,
  // no channel is picked here: the reader picks one, and until then the page shows no fee for a
  // choice that has not been made
  route: null,
  split: "off",
  fees: {},           // route -> {fee, total, bps, blocked}
  feeKey: null,       // the amount the fees above were read for
  quote: null,        // the selected route's numbers
  payment: null,      // payment_view, as the contract returns it
  clock: null,
  ledgerSkew: 0,
  policy: null,
  busy: null,         // 'funding' | 'locking' | 'claiming' | 'reclaiming'
  log: "idle",
  claimLog: "idle",
  txs: [],
  error: null,
};

let view = null;
let timers = { clock: null, quote: null };

async function restoreWallets() {
  let S = null;
  try { S = await sdk(); } catch (e) { S = null; }
  for (const role of ["sender", "recipient"]) {
    const raw = localStorage.getItem(LS[role]);
    if (!raw) continue;
    try {
      const w = JSON.parse(raw);
      if (!w || !w.publicKey || !w.secret) continue;
      // A saved secret and a saved address can both look right and belong to different key pairs.
      // The keypair built from the secret is the only thing that can tell, so it is compared here,
      // the same check the main page runs: an address on screen that would not be the address that
      // signs is worse than no wallet at all.
      if (!S) { state.wallet[role] = w; continue; }
      let same = false;
      try { same = S.Keypair.fromSecret(w.secret).publicKey() === w.publicKey; } catch (e) { same = false; }
      if (same) {
        state.wallet[role] = w;
      } else {
        localStorage.removeItem(LS[role]);
        state.log = "the saved " + role + " wallet's secret key and public key do not belong to the same key pair, so it was cleared. Create a new wallet to carry on.";
      }
    } catch (e) { /* a broken entry must not break the page */ }
  }
  const p = localStorage.getItem(LS.payment);
  if (p) {
    try { state.payment = { id: String(JSON.parse(p).id) }; } catch (e) { /* ignore */ }
  }
  // the transaction hashes are proof, so they survive a reload with the payment id they belong to
  const t = localStorage.getItem(LS.txs);
  if (t) {
    try { const list = JSON.parse(t); if (Array.isArray(list)) state.txs = list.filter((x) => x && x.hash); } catch (e) { /* ignore */ }
  }
}

function addTx(label, hash) {
  state.txs = [{ label, hash }].concat(state.txs || []);
  try { localStorage.setItem(LS.txs, JSON.stringify(state.txs)); } catch (e) { /* storage full: the page still works */ }
}

const walletsReady = () => !!(state.wallet.sender && state.wallet.recipient);
const settled = () => !!(state.payment && (state.payment.status === "CLAIMED" || state.payment.status === "RECLAIMED"));
// the contract reports LOCKED until the deadline passes and EXPIRED after it, and the sender can
// reclaim in both of those states, so both count as money still held by the escrow
const held = () => !!(state.payment && (state.payment.status === "LOCKED" || state.payment.status === "EXPIRED"));

function phase() {
  if (state.busy) return state.busy;
  if (!walletsReady()) return "idle";
  if (state.payment) {
    if (state.payment.status === "CLAIMED") return "claimed";
    if (state.payment.status === "RECLAIMED") return "reclaimed";
    if (state.payment.status === "EXPIRED") return "expired";
    if (state.payment.status === "LOCKED") return state.clock !== null && state.clock <= 0 ? "expired" : "locked";
  }
  if (state.quote && state.quote.blocked) return "blocked";
  return "ready";
}

function paint() {
  if (!view) return;
  const net = state.amount;
  const balance = state.wallet.sender ? state.wallet.sender.pft : null;
  const quote = state.quote;
  // a quote is only usable for the amount and route it was read for: a quote left over from the
  // previous keystroke would let the sender sign numbers that are no longer on the screen
  const quoteFresh = !!quote && state.feeKey === state.amount;
  const canLock = walletsReady()
    && !state.busy
    && !state.lockUnknown
    && !state.openAttempt
    && !state.payment
    && quoteFresh
    && !quote.blocked
    && net > 0
    && (balance === null || quote.total <= balance + 1e-9);
  const canClaim = held() && state.clock !== null && state.clock > 0 && !state.busy
    && !state.openClaim
    && !state.openReclaim;

  view.update({
    phase: phase(),
    amount: net,
    amountText: state.amountText,
    route: state.route,
    split: state.split,
    fees: state.fees,
    quote,
    sender: state.wallet.sender,
    recipient: state.wallet.recipient,
    walletsReady: walletsReady(),
    busy: !!state.busy,
    settled: settled(),
    lockAgain: !!state.lockAgain,
    lockUnknown: !!state.lockUnknown || !!state.openAttempt,
    reclaimUnknown: !!state.openReclaim,
    canLock,
    canClaim,
    payment: state.payment,
    clock: state.clock,
    policy: state.policy,
    rates: cfg.rates,
    log: state.log,
    claimLog: state.claimLog,
    txs: state.txs,
    feeCap: cfg.feeCap,
    editable: !state.payment,
  });
}

/* -------------------------------------------------------------------- sdk */

async function sdk() {
  if (!state.S) state.S = await loadSdk(cfg.sdkUrl);
  return state.S;
}

function rpcServer() { return new state.S.rpc.Server(cfg.rpc); }
function horizon() { return new state.S.Horizon.Server(cfg.horizon); }

/* A read-only call: simulate and take the contract's answer. No signing, no state change. */
async function readCall(method, args, contractId = cfg.escrow) {
  const S = await sdk();
  const server = rpcServer();
  const source = await server.getAccount(cfg.readSource);
  const contract = new S.Contract(contractId);
  const tx = new S.TransactionBuilder(source, { fee: S.BASE_FEE, networkPassphrase: cfg.passphrase })
    .addOperation(contract.call(method, ...args)).setTimeout(60).build();
  const sim = await server.simulateTransaction(tx);
  // the caller knows which contract it called, so the origin does not depend on the text carrying it
  if (S.rpc.Api.isSimulationError(sim)) throw new Error(readableError(sim.error, contractId === cfg.escrow ? "escrow" : contractId === cfg.account ? "account" : null));
  return S.scValToNative(sim.result.retval);
}

const i128 = (n) => state.S.nativeToScVal(BigInt(n), { type: "i128" });
const u64 = (n) => state.S.nativeToScVal(BigInt(n), { type: "u64" });
const sym = (s) => state.S.nativeToScVal(s, { type: "symbol" });
const addr = (a) => state.S.nativeToScVal(a, { type: "address" });

function legsScVal(legs) {
  const S = state.S;
  // The contract's leg carries a floor of its own; zero means the leg only has to take its share.
  return S.xdr.ScVal.scvVec(legs.map(([to, bps, minNet]) => S.xdr.ScVal.scvMap([
    new S.xdr.ScMapEntry({ key: S.xdr.ScVal.scvSymbol("bps"), val: S.nativeToScVal(bps, { type: "u32" }) }),
    new S.xdr.ScMapEntry({ key: S.xdr.ScVal.scvSymbol("min_net"), val: S.nativeToScVal(BigInt(minNet || 0), { type: "i128" }) }),
    new S.xdr.ScMapEntry({ key: S.xdr.ScVal.scvSymbol("to"), val: S.nativeToScVal(to, { type: "address" }) }),
  ])));
}

/* One transaction, signed by whoever the contract requires.
 *
 * The lock needs both sides. Only the source account's signature belongs in the transaction
 * envelope; every other required signer has to be attached to its own authorization entry, or the
 * network rejects the envelope for carrying a signature it was not asked for. */
/* The payout id a request is bound to, taken from the quote both sides already share. */
function payoutIdFor(quoteHex) {
  const hex = String(quoteHex || "").slice(0, 16).padEnd(16, "0");
  const value = BigInt("0x" + hex) & 0x7fffffffffffffffn;
  return value === 0n ? 1n : value;
}

/* The embed used to carry its own submit(): no attempt was written down, a send whose answer never
 * came had no unknown state, and forty seconds of NOT_FOUND was reported as "landed and failed".
 * Both of its transactions go through the module that owns that rule, so there is one answer. */

/* ------------------------------------------------------------------ wallets */

/* The same destination check the sender page runs, in the same words: the escrow refuses a lock to
 * an address with no account, or with no trustline for the token, after the sender has signed, and
 * that refusal names nothing a reader can act on. Kept in step with staging/pf-peer.js by
 * scripts/guard_checks.mjs. */
/* The same shape-and-checksum test the sender page runs, kept in step by scripts/guard_checks.mjs. */
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function crc16xmodem(bytes) {
  let crc = 0x0000;
  for (const b of bytes) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}
function addressChecksumOk(address) {
  const a = String(address || "").toUpperCase();
  if (!/^G[A-Z2-7]{55}$/.test(a)) return false;
  const bytes = [];
  let bits = 0;
  let value = 0;
  for (const ch of a) {
    const idx = B32.indexOf(ch);
    if (idx < 0) return false;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 0xff); bits -= 8; }
  }
  if (bytes.length !== 35 || bytes[0] !== 48) return false;
  return crc16xmodem(bytes.slice(0, 33)) === (bytes[33] | (bytes[34] << 8));
}
function addressProblem(value, what) {
  const label = what || "address";
  const a = String(value == null ? "" : value).trim();
  if (!a) return "no " + label + " was given";
  if (!/^G[A-Z2-7]{55}$/.test(a.toUpperCase())) {
    return "the " + label + " is not a Stellar account address: it has to start with G and be 56 characters of the base32 alphabet";
  }
  if (!addressChecksumOk(a)) {
    return "the " + label + " is not a Stellar account address: its checksum does not match the rest of it, which is what a mistyped character looks like";
  }
  return null;
}

async function destProblemFor(dest) {
  const code = cfg.tokenCode;
  const cannot = "the lock was not sent and nothing was spent.";
  if (!dest) return null;
  const bad = addressProblem(dest, "destination address");
  if (bad) return bad + ", so " + cannot;
  let res;
  try {
    res = await fetch(cfg.horizon + "/accounts/" + dest, { cache: "no-store" });
  } catch (e) {
    return "this page could not reach the ledger to check that the destination account exists, so " + cannot + " Try again in a moment.";
  }
  if (res.status === 404) {
    return "the destination address " + short(dest) + " has no account on testnet yet, so there is nothing to pay into. The lock was not sent and nothing was spent. Create that wallet first, which gives it an address and the " + code + " trustline, then lock again.";
  }
  if (!res.ok) {
    return "the ledger answered " + res.status + " when this page asked whether the destination account exists, so " + cannot + " Try again in a moment.";
  }
  let acct = null;
  try { acct = await res.json(); } catch (e) {
    return "the ledger's answer about the destination account could not be read, so " + cannot + " Try again in a moment.";
  }
  const holds = (acct.balances || []).some((b) => (b.asset_code || "XLM") === code);
  if (!holds) {
    return "the destination address " + short(dest) + " exists but holds no " + code + " trustline, so it cannot receive " + code + ". The lock was not sent and nothing was spent. Add the " + code + " trustline in that wallet, then lock again.";
  }
  return null;
}

async function balanceOf(publicKey) {
  const S = await sdk();
  try {
    const acct = await horizon().loadAccount(publicKey);
    const native = acct.balances.find((b) => b.asset_type === "native");
    const line = acct.balances.find((b) => b.asset_code === cfg.tokenCode && b.asset_issuer === cfg.tokenIssuer);
    return { xlm: native ? Number(native.balance) : 0, pft: line ? Number(line.balance) : 0, trustline: !!line };
  } catch (e) {
    return { xlm: 0, pft: 0, trustline: false, missing: true };
  }
}

async function refreshBalances() {
  for (const role of ["sender", "recipient"]) {
    if (!state.wallet[role]) continue;
    const b = await balanceOf(state.wallet[role].publicKey);
    state.wallet[role].pft = b.pft;
    state.wallet[role].xlm = b.xlm;
  }
}

async function fundOne(role, say) {
  const S = await sdk();
  const w = state.wallet[role];
  const label = role === "sender" ? "sender" : "recipient";
  let acct = null;
  try { acct = await horizon().loadAccount(w.publicKey); } catch (e) { acct = null; }

  if (!acct) {
    say(label + ": asking friendbot for testnet XLM...");
    const res = await fetch(cfg.friendbot + "?addr=" + encodeURIComponent(w.publicKey));
    say(label + ": friendbot answered " + res.status);
    for (let i = 0; i < 20 && !acct; i++) {
      await sleep(1500);
      try { acct = await horizon().loadAccount(w.publicKey); } catch (e) { acct = null; }
    }
    if (!acct) throw new Error(label + ": the new account is not visible on Horizon yet; wait a few seconds and press the button again");
  }

  const hasLine = () => acct.balances.some((b) => b.asset_code === cfg.tokenCode && b.asset_issuer === cfg.tokenIssuer);
  if (!hasLine()) {
    const kp = S.Keypair.fromSecret(w.secret);
    const tx = new S.TransactionBuilder(acct, { fee: "100000", networkPassphrase: cfg.passphrase })
      .addOperation(S.Operation.changeTrust({ asset: new S.Asset(cfg.tokenCode, cfg.tokenIssuer), limit: "1000000" }))
      .setTimeout(60).build();
    tx.sign(kp);
    const sent = await horizon().submitTransaction(tx);
    say(label + ": trustline for " + cfg.tokenCode + " - tx " + sent.hash);
    for (let i = 0; i < 20; i++) {
      await sleep(1500);
      acct = await horizon().loadAccount(w.publicKey);
      if (hasLine()) break;
    }
  }

  let faucet = null;
  const line = acct.balances.find((b) => b.asset_code === cfg.tokenCode);
  if (!line || Number(line.balance) <= 0) {
    say(label + ": asking the demo faucet for " + cfg.tokenCode + "...");
    const r = await fetch("/api/faucet", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ address: w.publicKey }),
    });
    const body = await r.json().catch(() => ({}));
    faucet = { ok: r.ok, status: r.status, error: body.error || null, sent: body.sent || null };
    if (!r.ok) {
      say(label + ": faucet " + r.status + " " + (body.error || "failed") + (body.detail ? " (" + body.detail + ")" : ""));
    } else {
      say(label + ": faucet sent " + body.sent + " " + cfg.tokenCode + " - tx " + body.hash);
      // "Retry funding" is hidden on one rule, that the sender holds PFT. A balance read that still
      // shows the old zero keeps that button on screen after the drip landed, and a second ask is
      // the 429 the faucet is right to give, so the balance is read until it shows the drip.
      for (let i = 0; i < 10; i++) {
        await sleep(1500);
        const seen = await balanceOf(w.publicKey).catch(() => null);
        if (seen && seen.pft > 0) break;
      }
    }
  }
  const after = await balanceOf(w.publicKey);
  state.wallet[role].pft = after.pft;
  state.wallet[role].xlm = after.xlm;
  return { role, faucet };
}

/* --------------------------------------------------------------------- fees */

async function readFees() {
  const S = await sdk();
  // read from the digits, like every other amount on the site: the float multiply signed a stroop
  // less than the field showed for values like 0.0000003
  let stroops = 0;
  try { stroops = stroopsFromAmount(state.amountText || state.amount); } catch (e) { stroops = 0; }
  if (!(stroops > 0)) { state.fees = {}; state.quote = null; return; }
  const out = {};
  await Promise.all(cfg.routes.map(async (route) => {
    try {
      const fee = Number(await readCall("fee_for", [i128(stroops), sym(route)]));
      const total = Number(await readCall("total_for", [i128(stroops), sym(route)]));
      const bps = Number(await readCall("channel_bps", [sym(route)]));
      out[route] = { fee: units(fee), total: units(total), bps, blocked: units(fee) > cfg.feeCap + 1e-12 };
    } catch (e) {
      out[route] = null;
    }
  }));
  state.fees = out;
  state.feeKey = state.amount;
  // only publish a quote that was read for the amount on screen right now, and only for a channel
  // the reader has actually picked
  state.quote = state.feeKey === state.amount && state.route ? (out[state.route] || null) : null;
  paint();
}

/* ----------------------------------------------------------------- payments */

function ledgerNow() {
  return Math.floor((Date.now() + state.ledgerSkew) / 1000);
}

async function readPayment(id) {
  const S = await sdk();
  const p = await readCall("payment_view", [u64(id)]);
  try {
    const head = await rpcServer().getLatestLedger();
    const t = Number(head && (head.closeTime || head.close_time));
    if (t > 0) state.ledgerSkew = t * 1000 - Date.now();
  } catch (e) { /* the browser clock is the fallback; the contract still has the last word */ }
  return {
    id: String(p.id),
    status: String(p.status || "").toUpperCase(),
    net: Number(p.net_amount),
    fee: Number(p.fee),
    expiry: Number(p.expiry),
    route: String(p.route || ""),
    dest: String(p.dest || ""),
    legs: (p.legs || []).map((l) => ({ to: l.to, bps: Number(l.bps), minNet: Number(l.min_net || 0) })),
    floor: Number(p.floor || 0),
    payoutId: String(p.payout_id),
    quoteHash: Array.from(p.quote_hash || []).map((b) => Number(b).toString(16).padStart(2, "0")).join(""),
  };
}

/* The receipt link under a settled payment has to open that payment's receipt, not the checker's
 * sample. The receipt is built here exactly as the Track page builds it: the escrow's own view of
 * the payment, plus the two transactions and the ledgers they closed in, read from Horizon. If any
 * of that cannot be read, the link falls back to the Track page for this id, which is a lookup
 * rather than a verdict and says so. */
async function horizonTx(hash) {
  const r = await fetch(cfg.horizon + "/transactions/" + encodeURIComponent(hash));
  if (!r.ok) throw new Error("horizon answered " + r.status);
  const j = await r.json();
  return { ledger: Number(j.ledger), at: String(j.created_at || "") };
}

async function paintReceiptLink(p) {
  const el = document.querySelector("[data-receipt-link]");
  if (!el) return;
  el.setAttribute("href", "./track.html?id=" + encodeURIComponent(p.id));
  try {
    const txs = state.txs || [];
    const lockTx = (txs.filter((t) => t.label === "lock")[0] || {}).hash;
    const kind = p.status === "RECLAIMED" ? "reclaim" : "claim";
    const settleTx = (txs.filter((t) => t.label === kind)[0] || {}).hash;
    if (!lockTx || !settleTx) throw new Error("this browser has no record of both transactions");
    const both = await Promise.all([horizonTx(lockTx), horizonTx(settleTx)]);
    const receipt = {
      kind: "payoutfirst.receipt.chain.v1",
      network: "testnet",
      escrow: cfg.escrow,
      payment_id: Number(p.id),
      quote_hash: String(p.quoteHash || ""),
      sender: String((state.wallet.sender || {}).publicKey || ""),
      recipient: String((state.wallet.recipient || {}).publicKey || ""),
      account: String((state.wallet.recipient || {}).publicKey || ""),
      net: String(Number(p.net)),
      fee: String(Number(p.fee)),
      deadline: String(Number(p.expiry)),
      payout_address: String(p.dest || ""),
      legs: (p.legs || []).map((l) => ({ to: String(l.to), bps: Number(l.bps) })),
      channel: String(p.route || ""),
      asset: cfg.tokenCode + ":" + cfg.tokenIssuer,
      token: cfg.token,
      settlement_kind: kind,
      settlement_tx: settleTx,
      settlement_ledger: both[1].ledger,
      claim_closed_at: both[1].at,
      lock_tx: lockTx,
      lock_ledger: both[0].ledger,
    };
    el.setAttribute("href", "./receipt.html#r=" + encodeURIComponent(JSON.stringify(receipt)));
  } catch (e) {
    /* the fallback is already set: a link to the lookup, not a verdict about a payment it is not */
  }
}

/* The attempt this browser wrote down before signing is the gate: a reload reads it back and the
 * lock stays off until the ledger answers it. */
function ensureAttemptPoll() {
  if (state.attemptPoll) return;
  if (!(state.openAttempt || state.openClaim || state.openReclaim)) return;
  state.attemptPoll = setInterval(() => { refreshAttempts().catch(() => {}); }, 10000);
}

async function refreshAttempts() {
  const where = { contract: PF.CFG.escrow, network: PF.CFG.passphrase };
  try { await AT.resolveAttempts(Object.assign({ horizon: PF.CFG.horizon }, where)); }
  catch (e) { /* an unreadable history leaves the attempt pending */ }
  const open = AT.openAttempts(Object.assign({ side: "lock" }, where));
  state.openAttempt = open.length ? open[0] : null;
  const oc = AT.openAttempts(Object.assign({ side: "claim" }, where));
  const orc = AT.openAttempts(Object.assign({ side: "reclaim" }, where));
  state.openClaim = oc.length ? oc[0] : null;
  state.openReclaim = orc.length ? orc[0] : null;
  ensureAttemptPoll();
  if (state.openClaim || state.openReclaim) {
    const a = state.openClaim || state.openReclaim;
    state.claimLog = AT.attemptSentence(a);
  }
  if (state.openAttempt) state.log = AT.attemptSentence(state.openAttempt);
  paint();
  return state.openAttempt;
}

async function refreshPayment() {
  if (!state.payment || !state.payment.id || !walletsReady()) return;
  const p = await readPayment(state.payment.id);
  const was = state.payment.status;
  state.payment = p;
  // A successful read of the payment is not proof about the send: the attempt written down before
  // the signature is what answers that, and only the ledger can answer it.
  if (state.lockUnknown || state.openAttempt) await refreshAttempts();
  // the payment's terms are the ledger's, not this browser's: show them, do not show the defaults
  state.amount = units(p.net);
  state.amountText = String(Number(state.amount.toFixed(7)));
  state.route = p.route || state.route;
  state.split = splitOfLegs(p.legs);
  if (was !== p.status && (p.status === "CLAIMED" || p.status === "RECLAIMED")) {
    state.claimLog = "payment #" + p.id + " " + statusLine(p.status);
    await refreshBalances();
  }
  if (p.status === "CLAIMED" || p.status === "RECLAIMED") paintReceiptLink(p);
  tickClock();
}

function tickClock() {
  if (state.payment && (state.payment.status === "LOCKED" || state.payment.status === "EXPIRED")) {
    state.clock = state.payment.expiry - ledgerNow();
  } else {
    state.clock = state.payment ? 0 : null;
  }
  paint();
}

function startClock() {
  if (timers.clock) clearInterval(timers.clock);
  timers.clock = setInterval(async () => {
    if (!state.payment) return;
    tickClock();
    if (state.payment.status === "LOCKED" && state.clock <= 0 && !state.busy) {
      // the deadline is the ledger's: re-read it once so the page shows what the contract shows
      try { await refreshPayment(); } catch (e) { /* keep the last reading */ }
    }
  }, 1000);
}

/* -------------------------------------------------------------------- policy */

async function readPolicy() {
  try {
    const S = await sdk();
    const [allow, limit, periodLen, period] = await Promise.all([
      readCall("allowlist", [], cfg.account),
      readCall("limit", [], cfg.account),
      readCall("period_len", [], cfg.account),
      readCall("period", [], cfg.account),
    ]);
    state.policy = {
      allowlist: (allow || []).map(String),
      limit: units(limit),
      periodLen: Number(periodLen),
      spent: units(period && period.spent ? period.spent : 0),
    };
  } catch (e) {
    state.policy = null;
  }
  paint();
}

/* ------------------------------------------------------------------ actions */

async function start() {
  if (state.busy) return;
  state.busy = "funding";
  state.log = "creating two session wallets in this browser...";
  paint();
  const say = (line) => { state.log = line; paint(); };
  try {
    const S = await sdk();
    for (const role of ["sender", "recipient"]) {
      if (!state.wallet[role]) {
        const kp = S.Keypair.random();
        state.wallet[role] = { publicKey: kp.publicKey(), secret: kp.secret() };
        localStorage.setItem(LS[role], JSON.stringify(state.wallet[role]));
        say(role + " wallet " + short(kp.publicKey()) + " created");
      }
    }
    paint();
    const senderFunding = await fundOne("sender", say);
    await fundOne("recipient", say);
    const senderPft = state.wallet.sender && typeof state.wallet.sender.pft === "number" ? state.wallet.sender.pft : null;
    if (senderPft === null) {
      state.log = "wallets created; the sender balance has not come back from Horizon yet";
    } else if (senderPft <= 0) {
      // A drip is paid once per address, so "already sent" is not something a retry can fix: the
      // honest next step is a new pair of wallets, not a second press on the same button.
      const why = senderFunding && senderFunding.faucet && senderFunding.faucet.error;
      state.log = why === "already sent"
        ? "this wallet has already had its one drip and holds no " + cfg.tokenCode + " now, so the faucet will not pay it again. Start a new round: that makes a fresh pair of wallets, and the faucet pays each address once."
        : "wallets created, but the faucet has not sent " + cfg.tokenCode + " to the sender wallet, so there is nothing to lock. The testnet faucet rate-limits by address and by network, so it can refuse for a few minutes: press Retry funding, or start a new round later.";
    } else {
      state.log = "both wallets are funded and can hold " + cfg.tokenCode;
    }
    await readFees();
  } catch (e) {
    state.log = "ERROR " + readableError(e);
  }
  state.busy = null;
  paint();
}

// the faucet refuses while it is rate-limiting, and the only honest way out is to ask again
async function retryFunding() {
  if (state.busy) return;
  if (!state.wallet.sender || !state.wallet.recipient) { await start(); return; }
  state.busy = "funding";
  state.log = "asking the faucet again...";
  paint();
  const say = (line) => { state.log = line; paint(); };
  try {
    const senderFunding = await fundOne("sender", say);
    await fundOne("recipient", say);
    await refreshBalances();
    // the sentence has to describe what the faucet did, not what the wallet happens to hold: a
    // wallet that was funded earlier still shows a balance when the faucet refuses this ask.
    const pft = typeof state.wallet.sender.pft === "number" ? state.wallet.sender.pft : null;
    const held = pft !== null ? units(Math.round(pft * 1e7)) + " " + cfg.tokenCode : "an unknown amount";
    const f = senderFunding && senderFunding.faucet;
    if (!f) {
      state.log = "the sender wallet already held " + held + ", so the faucet was not asked again.";
    } else if (f.ok) {
      state.log = "the faucet sent " + (f.sent || "the drip") + " " + cfg.tokenCode + " to the sender wallet; it now holds " + held + ".";
    } else {
      state.log = "the faucet refused with " + f.status + (f.error ? " " + f.error : "") + ", so nothing new was sent. The sender wallet still holds " + held + ".";
    }
  } catch (e) {
    state.log = "funding failed: " + readableError(e);
  }
  state.busy = null;
  paint();
}

async function quoteSoon() {
  if (timers.quote) clearTimeout(timers.quote);
  timers.quote = setTimeout(async () => {
    if (!walletsReady()) { state.quote = null; state.fees = {}; paint(); return; }
    try {
      await readFees();
      // a read that answered for no route at all is a failure the page has to say out loud: the
      // route chips show "could not be read" and the log says what to do about it
      if (state.fees && Object.values(state.fees).every((x) => !x)) {
        state.log = "the contract did not answer the fee for any route just now. Nothing was signed and nothing was sent: this is a read failure, not a refusal. Pick a route or change the amount to try again.";
        paint();
      }
    } catch (e) {
      state.log = "the contract did not answer the fee: " + readableError(e) + ". Nothing was signed and nothing was sent. Pick a route or change the amount to try again.";
      paint();
    }
  }, 260);
}

async function lock() {
  if (state.busy) return;
  const S = await sdk();
  let net = 0;
  try { net = stroopsFromAmount(state.amountText || state.amount); }
  catch (e) { state.log = "this amount cannot be signed: " + e.message; paint(); return; }
  if (!(net > 0)) { state.log = "the amount must be greater than zero"; paint(); return; }
  if (!state.quote) { state.log = "the route fee has not been read from the contract yet"; paint(); return; }
  if (state.quote.blocked) { state.log = "this route is above your fee cap, so it cannot be locked"; paint(); return; }
  state.busy = "locking";
  state.log = "signing the lock with both wallets...";
  paint();
  try {
    const fee = Number(await readCall("fee_for", [i128(net), sym(state.route)]));
    const deadline = ledgerNow() + cfg.defaultDeadline;
    const dest = state.wallet.recipient.publicKey;
    const legs = state.split === "off"
      ? [[dest, 10000]]
      : [[dest, Number(state.split) * 100], [dest, 10000 - Number(state.split) * 100]];
    // The two guards the sender page runs, before anything is signed. A lock the escrow will refuse
    // costs the sender a fee and names nothing a reader can act on, and a check that cannot be read
    // is a stop rather than a pass.
    const destReason = await destProblemFor(dest);
    if (destReason) { state.busy = null; state.log = destReason; paint(); return; }
    const heldPft = typeof state.wallet.sender.pft === "number" ? state.wallet.sender.pft : null;
    if (heldPft === null) {
      state.busy = null;
      state.log = "this page could not read the sender wallet's balance, so it will not sign a lock it cannot pay for. Nothing was sent and nothing was spent.";
      paint();
      return;
    }
    const need = units(net) + units(Math.round(fee));
    if (heldPft + 1e-12 < need) {
      state.busy = null;
      state.log = "this lock needs " + need.toFixed(7) + " " + cfg.tokenCode + " and the sender wallet holds " + heldPft.toFixed(7) + " " + cfg.tokenCode + ". Nothing was sent and nothing was spent.";
      paint();
      return;
    }
    // One hash for the lock and for the payout id derived from it: the two must not disagree.
    const quoteBytes = freshHash();
    const quoteHex = Array.from(quoteBytes).map((b) => b.toString(16).padStart(2, "0")).join("");
    const lockArgs = [
      addr(state.wallet.sender.publicKey),
      addr(state.wallet.recipient.publicKey),
      addr(cfg.token),
      i128(net),
      sym(state.route),
      state.S.nativeToScVal(quoteBytes, { type: "bytes" }),
      u64(deadline),
      legsScVal(legs),
      addr(dest),
      i128(state.floor || 0),
      u64(payoutIdFor(quoteHex)),
    ];
    // The same lock path /send uses: the recipient's own authorization entry, the footprint taken
    // from a simulation of the envelope that is signed, and the race handled the same way. A surface
    // that shipped its own copy of this drifted from the page the judge reads, and that is what this
    // call removes.
    const senderKp = S.Keypair.fromSecret(state.wallet.sender.secret);
    const recipientKp = S.Keypair.fromSecret(state.wallet.recipient.secret);
    // the recipient's entry comes from the module that owns it, the same one the receive page hands
    // the sender: this file used to build its own copy, which meant a third simulation per lock and
    // a second place to keep right
    const recipientEntry = (await PF.signLockEntry({ keypair: recipientKp, args: lockArgs })).entry;
    const sendLock = state.lockAgain ? PF.signLockAgain : PF.submitLock;
    const res = await sendLock({ args: lockArgs, recipientEntry, senderKeypair: senderKp,
      meta: { quoteHash: quoteHex, amount: units(state.amount) } });
    state.lockAgain = false;
    state.payment = { id: String(res.returned) };
    localStorage.setItem(LS.payment, JSON.stringify({ id: String(res.returned) }));
    addTx("lock", res.hash);
    state.log = "locked payment #" + res.returned + " - fee " + units(fee) + " " + cfg.tokenCode + " - tx " + res.hash.slice(0, 10) + "...";
    await refreshPayment();
    await refreshBalances();
    state.claimLog = "payment #" + res.returned + " is held; the recipient can claim it before the deadline";
  } catch (e) {
    if (e && e.footprintRace) {
      // a lost race is not a refusal to report and forget: the second attempt is the reader's press
      state.lockAgain = true;
      state.log = "another payment landed first, so the escrow's payment number moved after this lock was simulated and the host refused the write. Nothing was locked, and this page sent nothing a second time. Press Simulate and sign again to simulate this lock once more and sign it once.";
    } else if (e && e.writeFailed) {
      state.log = "the lock transaction landed on chain and failed: the escrow's storage refused a write, and this page will not claim to know why. Nothing was locked. The ledger's own record is " + txLink(e.hash);
    } else if (e && e.landed) {
      state.log = "the lock transaction landed on chain and failed, so nothing was locked: " + (e.detail || "the ledger's own reason could not be read") + ". The network fee for that attempt was spent. " + txLink(e.hash);
    } else if (e && e.unknown) {
      state.lockUnknown = true;
      // the one case where a refusal is not a refusal: the attempt was written down before the
      // signature, so it is read from storage here and the sentence says what would settle it
      await refreshAttempts();
      state.log = state.openAttempt ? AT.attemptSentence(state.openAttempt)
        : "the network did not answer this lock, so this page cannot tell whether it was sent: it may already be on its way to the escrow. Read the payment's status below before pressing again.";
    } else {
      state.log = "lock refused: " + readableError(e, lockRefusalOrigin(e));
    }
  }
  state.busy = null;
  paint();
}

async function claim() {
  if (state.busy || !held()) return;
  const S = await sdk();
  state.busy = "claiming";
  state.claimLog = "signing the claim with the recipient wallet...";
  paint();
  try {
    const p = await readPayment(state.payment.id);
    const legs = p.legs.map((l) => [l.to, l.bps]);
    const res = await PF.claimPayment({ id: state.payment.id, keypair: S.Keypair.fromSecret(state.wallet.recipient.secret) });
    addTx("claim", res.hash);
    state.log = "the recipient claimed payment #" + p.id + " - tx " + res.hash.slice(0, 10) + "...";
    // the money has moved at this point, so nothing after it may report a refusal: a failed read is
    // a failed read, and the claim still happened
    try { await refreshPayment(); } catch (e) { /* the ledger read is the fallback, not the claim */ }
    try { await refreshBalances(); } catch (e) { /* the balance line says so instead */ }
    // say what landed and what the wallet holds now, in one line, because "claimed" alone leaves the
    // reader to work out whether the money arrived
    state.claimLog = claimSentence({
      landed: units(p.net),
      dest: p.dest,
      hash: res.hash,
      balance: state.wallet.recipient && typeof state.wallet.recipient.pft === "number" ? state.wallet.recipient.pft : null,
      tokenCode: cfg.tokenCode,
    });
    // the settled payment's amount is not the next payment's amount: the field goes back to the
    // default the page starts at, so the next round is one press away
    defaultAmount();
    // and the cards go back to real numbers instead of sitting on "reading..." for the next round
    try { await readFees(); } catch (e) { /* the cards say the fee could not be read */ }
  } catch (e) {
    if (e && e.unknown) {
      await refreshAttempts();
      state.claimLog = state.openClaim ? AT.attemptSentence(state.openClaim)
        : "the claim may or may not have been sent, so this page is reading it back before you press anything. " + readableError(e);
    } else state.claimLog = "claim refused: " + readableError(e);
  }
  state.busy = null;
  paint();
}

async function reclaim() {
  if (state.busy || !held()) return;
  const S = await sdk();
  state.busy = "reclaiming";
  state.log = "signing the reclaim with the sender wallet...";
  paint();
  try {
    const res = await PF.reclaimPayment({ id: state.payment.id, keypair: S.Keypair.fromSecret(state.wallet.sender.secret) });
    addTx("reclaim", res.hash);
    state.log = "reclaimed payment #" + state.payment.id + " - tx " + res.hash.slice(0, 10) + "...";
    await refreshPayment();
    await refreshBalances();
  } catch (e) {
    if (e && e.unknown) {
      await refreshAttempts();
      state.log = state.openReclaim ? AT.attemptSentence(state.openReclaim)
        : "the reclaim may or may not have been sent, so this page is reading it back before you press anything. " + readableError(e);
    } else state.log = "reclaim refused: " + readableError(e);
  }
  state.busy = null;
  paint();
}

function splitOfLegs(legs) {
  if (!legs || legs.length !== 2) return "off";
  const a = legs[0].bps;
  const b = legs[1].bps;
  if (a === 6000 && b === 4000) return "60";
  if (a === 5000 && b === 5000) return "50";
  return "off";
}

function forgetWhat() {
  return state.payment
    ? "This clears the two wallets and payment #" + state.payment.id + " from this browser. The keys are gone for good, and the chain is not touched."
    : "This clears the two wallets from this browser. The keys are gone for good, and the chain is not touched.";
}

/* The reset is a two-step control that lives on the page.
 *
 * A native confirm() cannot say what a payment id is, some embedded browsers block it outright, and
 * it cannot be styled or read back, so the question and the answer are drawn here: the first press
 * explains exactly what is lost, and nothing is cleared until the second press. */
function wireReset() {
  const button = document.querySelector('[data-action="forget"]');
  if (!button) return;

  const box = document.createElement("div");
  box.setAttribute("data-forget-confirm", "");
  box.hidden = true;
  box.style.cssText = "margin-top:10px;padding:12px;border:1px solid var(--ink);background:#fff;box-shadow:4px 4px 0 var(--rule);";

  const what = document.createElement("p");
  what.setAttribute("data-forget-what", "");
  what.style.cssText = "margin:0 0 10px;font-size:12px;line-height:1.55;color:var(--ink);";

  const actions = document.createElement("div");
  actions.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;";

  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "btn ghost";
  cancel.textContent = "Cancel";
  cancel.style.cssText = "padding:8px 12px;font-size:11px;";

  const yes = document.createElement("button");
  yes.type = "button";
  yes.className = "btn";
  yes.textContent = "Yes, start over";
  yes.style.cssText = "padding:8px 12px;font-size:11px;";

  actions.appendChild(cancel);
  actions.appendChild(yes);
  box.appendChild(what);
  box.appendChild(actions);
  button.parentNode.insertBefore(box, button.nextSibling);

  button.addEventListener("click", () => {
    what.textContent = forgetWhat();
    box.hidden = false;
    button.hidden = true;
  });
  cancel.addEventListener("click", () => {
    box.hidden = true;
    button.hidden = false;
  });
  yes.addEventListener("click", () => {
    box.hidden = true;
    button.hidden = false;
    forget();
  });
}

function forget() {
  for (const k of [LS.sender, LS.recipient, LS.payment, LS.txs]) localStorage.removeItem(k);
  state.wallet = { sender: null, recipient: null };
  state.payment = null;
  state.quote = null;
  state.fees = {};
  state.clock = null;
  state.txs = [];
  state.log = "started a new round; the wallets from the last round are gone from this browser, the chain is untouched";
  state.claimLog = "idle";
  defaultAmount();
  paint();
}

/* --------------------------------------------------------------------- boot */

async function boot() {
  // the attempt a previous visit wrote down is read before this widget offers a lock
  await refreshAttempts();
  ensureAttemptPoll();
  view = createView(document);
  view.onAmount((raw) => {
    state.amountText = raw;
    // the text is what decides, not a number built from it: Number("0.00000035") is 3.5e-7, and
    // rounding that to seven decimals signed 0.0000003 for a field that said 0.00000035
    let stroops = 0;
    try {
      stroops = stroopsFromAmount(String(raw == null ? "" : raw).trim());
      // the line this reader wrote about the previous amount is not about this one: a valid amount
      // typed after an invalid one must not keep the old sentence on screen
      if (String(state.log || "").indexOf("this amount cannot be signed:") === 0) state.log = "";
    } catch (e) {
      state.log = "this amount cannot be signed: " + e.message;
    }
    state.amount = stroops > 0 ? stroops / 1e7 : 0;
    // the old quote belongs to the old amount, so it goes now, not when the new one arrives
    state.quote = null;
    state.fees = {};
    paint();
    quoteSoon();
  });
  view.onRoute((route) => {
    state.route = route;
    state.quote = null;
    paint();
    if (state.feeKey === state.amount && state.fees[route]) {
      state.quote = state.fees[route];
      paint();
    } else {
      quoteSoon();
    }
  });
  view.onSplit((split) => {
    state.split = split;
    state.quote = null;
    paint();
    quoteSoon();
  });
  view.onAction("start", start);
  view.onAction("lock", lock);
  view.onAction("claim", claim);
  view.onAction("reclaim", reclaim);
  wireReset();
  view.onAction("fund", retryFunding);

  await restoreWallets();
  paint();

  try {
    await sdk();
  } catch (e) {
    state.log = readableError(e);
    paint();
    return;
  }

  readPolicy();

  if (walletsReady()) {
    // each step stands on its own: a failed balance read or a failed fee read must not stop the
    // page from re-reading the payment it already holds, which is what the sender needs to reclaim
    try { await refreshBalances(); } catch (e) { /* the page still works without a balance */ }
    paint();
    if (state.payment && state.payment.id) {
      try {
        await refreshPayment();
        state.claimLog = "restored payment #" + state.payment.id + " and re-read it from the contract";
      } catch (e) {
        state.claimLog = "the stored payment could not be read: " + readableError(e);
      }
      paint();
    }
    try { await readFees(); } catch (e) { state.log = "the contract did not answer the fee: " + readableError(e); paint(); }
    startClock();
  } else {
    state.log = "idle";
    paint();
  }
}

window.PayoutFirst = { boot, state };

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", boot);
} else {
  boot();
}
