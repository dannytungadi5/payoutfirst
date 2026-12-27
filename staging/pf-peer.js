import { explainContractError } from "./pf-errors.js";
import { recordAttempt, settle as settleAttempt, verdictOfGetTransaction } from "./pf-attempts.js";
import { stroopsFromAmount } from "./pf-units.js";

/* PayoutFirst - the machinery behind the two peer pages.
 *
 * send.html and receive.html run in two different browsers, with two different wallets and no
 * shared storage. The escrow contract is the only thing both sides trust: it asks the sender and
 * the recipient to sign the lock, and it pays only the destination and the legs that were locked.
 *
 * The one thing that travels between the two pages is a signed Soroban authorization entry. It
 * carries the whole lock - sender, recipient, amount, channel, quote hash, deadline, legs and
 * destination - so the side that receives it can show exactly what it is agreeing to, and the side
 * that sends it never hands over a secret. A signature is not a key: it can only authorise this one
 * invocation.
 *
 * Nothing in this file holds anyone else's key, and nothing here talks to a server of ours.
 */

export const CFG = {
  escrow: "CA7HPFOADHANYKL2W5KWGRD57VMRAATDMWA4SNM77UCS6R54ZTUMQWMP",
  token: "CBON6ENOEJVAR57UDUDMRWR5VMP6V5CYPXAC2SZ7HBPMTWAXX3ASLK6C",
  account: "CDIOWU4LNFWTV7GT5VNUKADH47NKQYOLZEPORPDZKGX6IAQ2ZWVIJS3M",
  tokenCode: "PFT",
  tokenIssuer: "GAXV423REMYNXMMT4RAZYRPE3MRBALCPOL24SHBDNXW2POCPXINMR7ZC",
  horizon: "https://horizon-testnet.stellar.org",
  rpc: "https://soroban-testnet.stellar.org",
  friendbot: "https://friendbot.stellar.org",
  sdkUrl: "./sdk-17.5.0.min.js",
  passphrase: "Test SDF Network ; September 2015",
  // a funded account this demo only ever reads from: a simulation needs a source account, and it
  // must not be one of the two parties, so that a read can never be mistaken for their action
  readSource: "GAZ5HYD6KNJENLJXG5FAMHCHMB6GQ6IFINEJ7PWJZYL7A6OZZHHADZLN",
  routes: ["bank", "ewallet", "cash", "usdc"],
  routeNames: { bank: "Bank transfer", ewallet: "E-wallet", cash: "Cash pickup", usdc: "Keep as PFT" },
  // how long a request stays open, in seconds, and how long a signature stays valid
  requestSeconds: 1800,
  signatureLedgers: 720,
};

/* The error maps and the sentence they produce live in staging/pf-errors.js, so this page and the
 * embed cannot each grow their own copy of the meaning of a number. This wrapper only supplies the
 * two addresses the origin is recognised by. */
export function readableError(e, knownOrigin) {
  return explainContractError(String((e && (e.message || e)) || e), {
    knownOrigin: knownOrigin || null,
    account: CFG.account,
    escrow: CFG.escrow,
  });
}

/* ------------------------------------------------------------------ basics */

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* A read that never comes back is not a slow read. A connection that stalls instead of failing used
 * to leave the balance cells on "reading..." and the button that made the wallet disabled, with no
 * end in sight and nothing to press. Every read that a reader is waiting on goes through here, so a
 * stall ends in a sentence instead of a screen that never changes. */
export function withDeadline(promise, ms, what) {
  let timer = null;
  const guard = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(what + " did not answer within " + Math.round(ms / 1000) + " seconds, so this is a reading problem and not an empty wallet")), ms);
  });
  return Promise.race([promise, guard]).finally(() => { if (timer) clearTimeout(timer); });
}
export const units = (stroops) => Number(stroops) / 1e7;
// exact, from the digits: the float multiply this replaced signed a stroop less than the amount on
// screen for values like 0.0000003. Junk still answers NaN here, which is what the callers check.
export const stroops = (amount) => { try { return stroopsFromAmount(amount); } catch (e) { return NaN; } };
export const short = (a) => (a ? String(a).slice(0, 5) + "..." + String(a).slice(-4) : "-");
export const txLink = (hash) => "https://stellar.expert/explorer/testnet/tx/" + hash;
export const hex = (bytes) => Array.from(bytes || []).map((b) => Number(b).toString(16).padStart(2, "0")).join("");
export const bytesFromHex = (s) => Uint8Array.from(String(s).match(/../g) || [], (h) => parseInt(h, 16));
export const pft = (stroopsValue) => units(stroopsValue).toFixed(7).replace(/0+$/, "").replace(/\.$/, "");

/* The Stellar SDK, loaded once. In a browser it comes from the CDN as a plain script; a harness
 * that already has it can put it on globalThis and this function will use that instead. */
let cachedSdk = null;
export async function sdk() {
  if (cachedSdk) return cachedSdk;
  if (globalThis.StellarSdk) { cachedSdk = globalThis.StellarSdk; return cachedSdk; }
  cachedSdk = await new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = CFG.sdkUrl;
    s.onload = () => (globalThis.StellarSdk ? resolve(globalThis.StellarSdk) : reject(new Error("the Stellar SDK did not load")));
    s.onerror = () => reject(new Error("the Stellar SDK could not be loaded; check the network and reload"));
    document.head.appendChild(s);
  });
  return cachedSdk;
}

export function sdkSync() {
  if (cachedSdk) return cachedSdk;
  if (globalThis.StellarSdk) { cachedSdk = globalThis.StellarSdk; return cachedSdk; }
  throw new Error("the Stellar SDK is still loading");
}

export function rpcServer() { return new (sdkSync().rpc.Server)(CFG.rpc); }
export function horizon() { return new (sdkSync().Horizon.Server)(CFG.horizon); }

/* Which contract a refusal came from, when this page made the call itself.
 *
 * A simulation error's text does not always carry the address of the contract that refused it. A
 * number read through the wrong map is worse than no sentence at all, so on a path where the caller
 * knows which contract it called, the origin travels with the call instead of being recovered from
 * the text: the floor's refusal (BelowFloor, escrow error 18) otherwise arrives looking like a
 * balance problem. */
function contractOrigin(contractId) {
  if (contractId === CFG.escrow) return "escrow";
  if (contractId === CFG.account) return "account";
  return null;
}

/* Which map a lock's refusal belongs to.
 *
 * `lock` is the escrow's call, but it moves the token inside that call, and the token refuses there
 * when the wallet cannot cover the amount: the simulation answers "HostError: Error(Contract, #10)"
 * and the text carries no address at all, so the number used to be read through the escrow's map,
 * where 10 says "the caller is not the sender recorded at lock time". That sentence is about a check
 * the escrow never makes - it authenticates the sender with require_auth instead of comparing
 * addresses, and raises neither 9 nor 10 anywhere in contracts/escrow/src/lib.rs - so on this path
 * 10 is the token's. It is the only number this build remaps: every other number the token can
 * produce is one the escrow's own lock can produce too, and there the escrow's map is right, because
 * the escrow is the contract this page called. */
function lockRefusalOrigin(errorText) {
  const n = Number((String(errorText == null ? "" : errorText).match(/Contract,\s*#(\d+)/i) || [])[1]);
  return n === 10 ? "token" : "escrow";
}

/* A read-only call: simulate and take the contract's answer. No signing, no state change. */
export async function readCall(method, args, contractId = CFG.escrow) {
  const S = sdkSync();
  const server = rpcServer();
  const source = await server.getAccount(CFG.readSource);
  const contract = new S.Contract(contractId);
  const tx = new S.TransactionBuilder(source, { fee: S.BASE_FEE, networkPassphrase: CFG.passphrase })
    .addOperation(contract.call(method, ...args)).setTimeout(60).build();
  const sim = await server.simulateTransaction(tx);
  if (S.rpc.Api.isSimulationError(sim)) throw new Error(readableError(sim.error, contractOrigin(contractId)));
  return S.scValToNative(sim.result.retval);
}

export async function latestLedger() {
  const head = await rpcServer().getLatestLedger();
  return { sequence: Number(head.sequence), time: Number(head.closeTime || head.close_time) || null };
}

/* One transaction, signed by whoever the contract requires.
 *
 * Only the source account's signature belongs in the envelope; every other required signer has to
 * be attached to its own authorization entry, or the network rejects the envelope for carrying a
 * signature it was not asked for. */
export async function submit(method, args, signers, contractId = CFG.escrow, meta = null) {
  const S = sdkSync();
  const server = rpcServer();
  const source = await server.getAccount(signers[0].publicKey());
  const contract = new S.Contract(contractId);
  const tx = new S.TransactionBuilder(source, { fee: S.BASE_FEE, networkPassphrase: CFG.passphrase })
    .addOperation(contract.call(method, ...args)).setTimeout(180).build();
  const prepared = await server.prepareTransaction(tx);
  const op = prepared.operations[0];
  if (op.auth) {
    const latest = await server.getLatestLedger();
    for (let i = 0; i < op.auth.length; i++) {
      const who = entryAddress(op.auth[i]);
      if (!who) continue;                                  // source-account credentials
      const kp = signers.find((k) => k.publicKey() === who);
      if (kp && who !== signers[0].publicKey()) {
        op.auth[i] = await S.authorizeEntry(op.auth[i], kp, latest.sequence + CFG.signatureLedgers, CFG.passphrase);
      }
    }
  }
  // written down before the signature: the hash covers the transaction body, so this is the hash the
  // network will answer with, and an answer that never comes must not be able to erase the attempt
  const attempt = recordAttempt({
    side: (meta && meta.side) || method, contract: contractId, network: CFG.passphrase,
    paymentId: meta && meta.paymentId, quoteHash: meta && meta.quoteHash, amount: meta && meta.amount, prepared,
  });
  prepared.sign(signers[0]);
  return sendSigned(prepared, attempt, contractOrigin(contractId));
}

/* A transaction this session already submitted. The escrow settles a payment once, but a second
   click can produce the same transaction (same source, same sequence) and the network answers with
   that same hash: the page must not present a hash it already recorded as a new send. */
const SENT = new Set();
export function sentHere(hash) { return SENT.has(String(hash || "")); }

/* A transaction can land and fail for reasons no contract numbered: the address being paid has no
 * account on testnet yet, or it holds no trustline for the token. Those are the failures a first-time
 * reader meets, and "the transaction landed on chain and failed" tells them nothing they can act on.
 * The addresses the call names are read out of the transaction that was submitted and checked against
 * Horizon, so the sentence names what is missing and what to do about it. */
const shortAddr = (a) => String(a).slice(0, 6) + "\u2026" + String(a).slice(-4);

async function failedTxCause(prepared) {
  const S = sdkSync();
  const found = [];
  try {
    const op = prepared.operations[0];
    const fn = op && op.func && typeof op.func.value === "function" ? op.func.value() : null;
    const hf = fn && fn.invokeHostFunctionOp ? fn.invokeHostFunctionOp.hostFunction : null;
    const call = hf && typeof hf.value === "function" ? hf.value().invokeContract : null;
    const args = (call && typeof call.args === "function" ? call.args() : []) || [];
    for (const a of args) {
      let v = null;
      try { v = S.scValToNative(a); } catch (e) { v = null; }
      if (typeof v === "string" && /^G[A-Z2-7]{55}$/.test(v) && !found.includes(v)) found.push(v);
    }
  } catch (e) { /* arguments that cannot be read give no sentence from here */ }
  for (const addr of found) {
    try {
      const res = await fetch(CFG.horizon + "/accounts/" + addr, { cache: "no-store" });
      if (res.status === 404) {
        return "the address " + shortAddr(addr) + " has no account on testnet yet, so there is nothing for the escrow to pay into. Create and fund that wallet first (the demo faucet gives it testnet XLM and the token trustline), then lock again";
      }
      if (res.ok) {
        const acct = await res.json();
        const code = CFG.tokenCode;
        const holds = (acct.balances || []).some((b) => (b.asset_code || "XLM") === code);
        if (!holds) return "the address " + shortAddr(addr) + " exists but holds no " + code + " trustline, so the escrow cannot pay it in " + code + ". Add the trustline in that wallet, then lock again";
      }
    } catch (e) { /* horizon did not answer: no sentence from here */ }
  }
  // the fee is paid in XLM by the source account: a balance under the reserve cannot carry a lock
  try {
    const res = await fetch(CFG.horizon + "/accounts/" + prepared.source, { cache: "no-store" });
    if (res.ok) {
      const acct = await res.json();
      const native = (acct.balances || []).find((b) => b.asset_type === "native");
      if (native && Number(native.balance) < 1.5) {
        return "this wallet holds " + native.balance + " XLM, and a lock needs more than the network fee plus the minimum reserve. Add testnet XLM to " + shortAddr(prepared.source) + ", then lock again";
      }
    }
  } catch (e) { /* no sentence from here */ }
  return null;
}

/* A failed transaction carries the host's own words in its diagnostic events, XDR-encoded. The
 * strings inside them sit in those bytes verbatim, so a trap can be read without a decoder: it is
 * how the page knows that the write it lost was a footprint problem rather than a refusal. */
function xdrText(blob) {
  try {
    const raw = String(blob || "");
    if (typeof atob === "function") return atob(raw);
    return Buffer.from(raw, "base64").toString("binary");
  } catch (e) { return ""; }
}

/* What the host said, read as data rather than as a sentence.
 *
 * A trap carries no contract number, so the reason lives in the diagnostic events. Those events are
 * XDR, and a page that searched their bytes for a phrase would tell a reader "another payment landed
 * first" about any storage failure that happened to mention the same words. This reads the events
 * structurally instead: an error event, its SCE_STORAGE type, and the ledger key the host refused. A
 * write to the escrow's own payment key is the race, because that key is numbered as the transaction
 * executes. Anything else is reported as a failed write with the evidence, and no cause is claimed. */
export function readHostFailure(got) {
  const S = sdkSync();
  const out = { storage: false, escrowKey: null, reason: null };
  for (const blob of (got.diagnosticEventsXdr || [])) {
    let event = null;
    try { event = S.xdr.DiagnosticEvent.fromXDR(String(blob), "base64"); } catch (e) { continue; }
    const body = event && event.event && event.event.body && event.event.body.v0;
    const topics = (body && body.topics) || [];
    if (!topics.length) continue;
    let head = null;
    try { head = S.scValToNative(topics[0]); } catch (e) { continue; }
    if (head !== "error") continue;
    const errorTopic = topics[1];
    const type = errorTopic && errorTopic.error && errorTopic.error.type;
    // the SDK spells this enum member "sceStorage" and the protocol calls it SCE_STORAGE, so the
    // comparison is on the letters alone rather than on one spelling of them
    const typeName = String((type && (type.name || type.value || type)) || "").replace(/[^a-z]/gi, "").toLowerCase();
    if (typeName !== "scestorage") continue;
    out.storage = true;
    let detail = null;
    try { detail = S.scValToNative(body.data); } catch (e) { detail = null; }
    if (Array.isArray(detail)) {
      if (typeof detail[0] === "string") out.reason = detail[0];
      const key = detail[2];
      if (Array.isArray(key) && key.length >= 2 && String(key[0]) === "Escrow") out.escrowKey = String(key[1]);
    }
  }
  return out;
}

export async function sendSigned(prepared, attempt = null, origin = null) {
  const S = sdkSync();
  const server = rpcServer();
  // The one call whose failure is ambiguous. If the request never reached the network nothing was
  // sent; if it did, the transaction may be on its way, so this page must not tell the reader to try
  // again. It says which of the two it cannot tell apart, and points at the payment's status.
  let sent = null;
  try {
    sent = await server.sendTransaction(prepared);
  } catch (e) {
    const err = new Error("this page could not tell whether the transaction reached the network: " + horizonErrorText(e)
      + ". It may have been submitted. Check the payment's status first, and send again only if the ledger does not show it.");
    err.unknown = true;
    // the attempt stays written down as pending: this is the case the record exists for
    if (attempt) settleAttempt(attempt.id, "pending", { why: "the network did not answer the send" });
    throw err;
  }
  if (sent.status === "ERROR") {
    const error = new Error(readableError(JSON.stringify(sent.errorResult || sent.status), origin));
    // a duplicate of a transaction this session already sent is not a new send: say so, and let the
    // page name the transaction it already has instead of implying this click produced it
    if (sent.hash && SENT.has(String(sent.hash))) { error.hash = sent.hash; error.alreadySent = true; }
    // the network answered with a refusal, so this attempt did not land and cannot land later
    if (attempt) settleAttempt(attempt.id, "refused", { why: "the network refused the transaction before it could land" });
    throw error;
  }
  let got = await server.getTransaction(sent.hash);
  for (let i = 0; i < 40 && got.status === "NOT_FOUND"; i++) {
    await sleep(1000);
    try { got = await server.getTransaction(sent.hash); }
    catch (e) {
      // a read that fails inside the wait is not an answer either: the transaction may be on its way
      const err = new Error("the send was accepted by the network, but this page could not read the transaction back: " + horizonErrorText(e) + ". It may still land, so nothing here will call it failed and nothing will send a second one.");
      err.unknown = true;
      if (attempt) settleAttempt(attempt.id, "pending", { why: "the read of the transaction failed after the send was accepted" });
      throw err;
    }
  }
  const verdict = verdictOfGetTransaction(got.status);
  if (verdict.state === "unknown") {
    // forty seconds of NOT_FOUND is not a failure: the transaction is either on its way or was never
    // accepted, and this page cannot tell which, so the attempt stays open and the controls stay off
    const err = new Error("the network accepted this send but the ledger did not show the transaction within forty seconds. It may still land, so this page will not call it failed and will not send a second one: the written-down attempt is checked against the ledger's history.");
    err.unknown = true;
    err.hash = sent.hash;
    if (attempt) settleAttempt(attempt.id, "pending", { why: "the transaction was not in the ledger forty seconds after the send" });
    throw err;
  }
  if (!verdict.successful) {
    // A failed transaction carries the contract's own number in its result. Without it three very
    // different refusals (a destination that does not exist, legs that do not add to 10000, a fee
    // over the ceiling) all read as "failed", which tells the reader nothing they can act on.
    let reason = null;
    try {
      const raw = JSON.stringify(got.resultXdr || "") + " " + JSON.stringify(got.resultMetaXdr || "");
      const m = raw.match(/(?:Error\()?Contract,?\s*#(\d+)/i);
      if (m) reason = explainContractError("Contract, #" + m[1], { escrow: CFG.escrow, account: CFG.account });
    } catch (e) { /* no readable result: the plain sentence below still names the transaction */ }
    // a host error (no such account, no trustline, no XLM for the fee) carries no contract number,
    // so the sentence comes from the ledger state instead of from the result
    let cause = reason;
    if (!cause) { try { cause = await failedTxCause(prepared); } catch (e) { cause = null; } }
    // A trap carries no contract number: the reason is in the diagnostic events, where the host
    // names the storage key it refused. The text sits verbatim inside those XDR blobs, so it can be
    // read without a decoder.
    const host = readHostFailure(got);
    const diagnostics = (got.diagnosticEventsXdr || []).map(xdrText).join(" ");
    // the race is one specific thing: a write to the escrow's numbered payment key that the footprint
    // did not declare. Every other storage failure is a failed write, and this page does not guess at
    // its cause; a failure that is not a storage error at all keeps the contract's own reason.
    const race = host.storage && host.escrowKey !== null;
    const writeFailed = host.storage && host.escrowKey === null;
    const err = new Error(race
      ? "another payment landed between this page's simulation and this lock, so the escrow numbered it differently than the footprint promised and the host refused the write. Nothing was locked" + " " + txLink(sent.hash)
      : writeFailed
        ? "the transaction landed on chain and failed: the escrow's storage refused a write, and this page will not claim why. Nothing was locked. The ledger's own record of the attempt is " + txLink(sent.hash)
        : (reason
          ? "the transaction landed on chain and the contract refused it: " + reason
          : cause
            ? "the transaction landed on chain and failed: " + cause
            : "the transaction landed on chain and failed, and this page could not read the cause from the ledger") + " " + txLink(sent.hash));
    err.hash = sent.hash;
    err.diagnostics = diagnostics;
    err.footprintRace = race;
    err.writeFailed = writeFailed;
    // the page has to be able to say which kind of failure this is: this one landed and failed, and
    // the sentence it can offer the reader is the reason, without the transaction link twice
    err.landed = true;
    err.detail = reason || cause || null;
    // landed and failed: in the ledger, which is not the same as "did not land"
    if (attempt) settleAttempt(attempt.id, "landed", { successful: false, hash: sent.hash, ledger: got.ledger || null, why: "the transaction is in the ledger and it failed" });
    throw err;
  }
  let returned = null;
  try { if (got.returnValue) returned = S.scValToNative(got.returnValue); } catch (e) { returned = null; }
  SENT.add(String(sent.hash));
  if (attempt) settleAttempt(attempt.id, "landed", { successful: true, hash: sent.hash, ledger: got.ledger || null, why: "the transaction is in the ledger and it succeeded" });
  return { hash: sent.hash, returned };
}

/* ------------------------------------------------------------------ wallets */

export const walletKey = (role) => "pf.peer.wallet." + role;

/* A saved wallet that cannot be parsed is worse than none: the page carries it until a keypair call
 * or a signature fails halfway through a flow, with nothing saying why. It is checked here, cleared,
 * and the reason is left in walletLoadProblem for the page to say out loud. */
export let walletLoadProblem = null;

/* A Stellar secret is base32 with a CRC16-XModem checksum in its last two bytes. The shape check
 * alone accepts a secret whose checksum is wrong, and the keypair constructor then throws deep inside
 * boot(), which stops the page with "no wallet yet" on screen. The checksum is read here, before
 * anything is built from it. */
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function crc16xmodem(bytes) {
  let crc = 0x0000;
  for (const b of bytes) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}
function base32Body(s) {
  const bytes = [];
  let bits = 0;
  let value = 0;
  for (const ch of s) {
    const idx = B32.indexOf(ch);
    if (idx < 0) return null;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 0xff); bits -= 8; }
  }
  return bytes.length === 35 ? bytes : null;             // 1 version byte, 32 key bytes, 2 checksum
}
function strkeyChecksumOk(s, versionByte) {
  if (!s || s.length !== 56) return false;
  const bytes = base32Body(s);
  if (!bytes || bytes[0] !== versionByte) return false;
  const sum = bytes[33] | (bytes[34] << 8);
  return crc16xmodem(bytes.slice(0, 33)) === sum;
}
export function secretChecksumOk(secret) {
  const s = String(secret || "").toUpperCase();
  if (!/^S[A-Z2-7]{55}$/.test(s)) return false;
  return strkeyChecksumOk(s, 144);                       // 18 << 3: ed25519 seed
}
export function addressChecksumOk(address) {
  const a = String(address || "").toUpperCase();
  if (!/^G[A-Z2-7]{55}$/.test(a)) return false;
  return strkeyChecksumOk(a, 48);                        // 6 << 3: ed25519 public key
}

/* An address has to be a Stellar account address before anything is looked up with it: the shape,
 * and the CRC16 checksum inside it. A mistyped address that passes the shape check costs a network
 * round trip and comes back as "no account", which reads like an empty wallet rather than a typo.
 * One function decides this so every page says the same thing about the same input. */
export function addressProblem(value, what) {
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

export function loadWallet(role) {
  walletLoadProblem = null;
  try {
    const raw = localStorage.getItem(walletKey(role));
    if (!raw) return null;
    const w = JSON.parse(raw);
    const secretShape = !!w && typeof w.secret === "string" && /^S[A-Z2-7]{55}$/.test(w.secret);
    const keyOk = !!w && typeof w.publicKey === "string" && /^G[A-Z2-7]{55}$/.test(w.publicKey);
    if (!secretShape || !keyOk) {
      try { localStorage.removeItem(walletKey(role)); } catch (e2) { /* the page still works */ }
      walletLoadProblem = "the wallet this browser had saved is not a Stellar key pair, so it could not be used and has been cleared. Create a new wallet to carry on.";
      return null;
    }
    if (!secretChecksumOk(w.secret)) {
      try { localStorage.removeItem(walletKey(role)); } catch (e2) { /* the page still works */ }
      walletLoadProblem = "the wallet this browser had saved does not pass its own checksum, so its secret key cannot sign anything and it has been cleared. Create a new wallet to carry on.";
      return null;
    }
    return { publicKey: w.publicKey, secret: w.secret };
  } catch (e) {
    try { localStorage.removeItem(walletKey(role)); } catch (e2) { /* the page still works */ }
    walletLoadProblem = "the wallet this browser had saved could not be read, so it has been cleared. Create a new wallet to carry on.";
    return null;
  }
}

/* A secret and a public key that both look like Stellar keys can still belong to different
 * wallets: the shapes pass, the pair does not. The keypair built from the secret is the only
 * thing that can tell them apart, so it is compared here and the page says why when they differ. */
export function pairProblem(wallet, keypair) {
  if (!wallet || !keypair) return null;
  try {
    if (keypair.publicKey() === wallet.publicKey) return null;
  } catch (e) {
    return "the saved wallet's secret key could not be read, so it cannot sign anything. It has been cleared; create a new wallet to carry on.";
  }
  return "the saved wallet's secret key and public key do not belong to the same key pair, so the address on screen is not the address that would sign. The saved wallet has been cleared; create a new wallet to carry on.";
}

export function saveWallet(role, wallet) {
  try { localStorage.setItem(walletKey(role), JSON.stringify(wallet)); } catch (e) { /* storage full: the page still works for this tab */ }
}

export async function createWallet(role) {
  const S = sdkSync();
  const kp = S.Keypair.random();
  const wallet = { publicKey: kp.publicKey(), secret: kp.secret() };
  saveWallet(role, wallet);
  return wallet;
}

export async function balanceOf(publicKey) {
  try {
    const acct = await withDeadline(horizon().loadAccount(publicKey), 20000, "the account's balance");
    const native = acct.balances.find((b) => b.asset_type === "native");
    const line = acct.balances.find((b) => b.asset_code === CFG.tokenCode && b.asset_issuer === CFG.tokenIssuer);
    return { xlm: native ? Number(native.balance) : 0, pft: line ? Number(line.balance) : 0, trustline: !!line };
  } catch (e) {
    // Horizon says 404 for an account that does not exist yet, and anything else is a reading
    // problem: an outage is not an empty wallet, and the page must not say it is
    const status = (e && e.response && e.response.status) || (e && e.status);
    if (status === 404) return { xlm: 0, pft: 0, trustline: false, missing: true };
    throw new Error("the balance could not be read from Horizon" + (status ? " (HTTP " + status + ")" : "") + ", so this is a reading problem and not an empty wallet");
  }
}

/* Friendbot for the account, a trustline so it can hold PFT, and - only when asked - the demo
 * faucet for a starting balance. The faucet sends 0.5 PFT once per address and rate-limits by IP, so
 * a refusal is reported as a refusal and never retried in a loop. */
const WALLET_WAIT_MS = 25000;

/* What Horizon said when it refused a transaction, in words a reader can act on. A Horizon error
 * carries the operation codes in its body; anything else is reported with its status, never with the
 * raw exception text alone. */
function horizonErrorText(e) {
  const body = e && e.response && e.response.data;
  if (body && body.extras && body.extras.result_codes) {
    const codes = body.extras.result_codes;
    const ops = Array.isArray(codes.operations) && codes.operations.length ? " (" + codes.operations.join(", ") + ")" : "";
    return (body.title || "the network refused it") + ops;
  }
  const status = e && e.response && e.response.status;
  const said = (e && e.message) ? String(e.message) : "the network refused it";
  return said + (status ? " (HTTP " + status + ")" : "");
}

export async function ensureFunded(keypair, { withPft = false, say = () => {} } = {}) {
  const S = sdkSync();
  const publicKey = keypair.publicKey();
  let acct = null;
  try { acct = await withDeadline(horizon().loadAccount(publicKey), 20000, "the account's balance"); } catch (e) { acct = null; }

  if (!acct) {
    say("asking the testnet friendbot for XLM...");
    const res = await fetch(CFG.friendbot + "?addr=" + encodeURIComponent(publicKey));
    say("friendbot answered " + res.status);
    // one budget for the whole wait, not twenty attempts that can each take as long as they like:
    // a stalled connection used to leave this loop running for minutes with the button disabled
    const until = Date.now() + WALLET_WAIT_MS;
    while (!acct && Date.now() < until) {
      await sleep(1500);
      try { acct = await withDeadline(horizon().loadAccount(publicKey), 8000, "the new account"); } catch (e) { acct = null; }
    }
    if (!acct) throw new Error("the ledger did not answer within " + Math.round(WALLET_WAIT_MS / 1000) + " seconds while this page waited for the new account to appear, so this is a reading problem and not a missing account. The wallet is saved in this browser: press Retry funding in a moment.");
  }

  const hasLine = () => acct.balances.some((b) => b.asset_code === CFG.tokenCode && b.asset_issuer === CFG.tokenIssuer);
  if (!hasLine()) {
    const tx = new S.TransactionBuilder(acct, { fee: "100000", networkPassphrase: CFG.passphrase })
      .addOperation(S.Operation.changeTrust({ asset: new S.Asset(CFG.tokenCode, CFG.tokenIssuer), limit: "1000000" }))
      .setTimeout(60).build();
    tx.sign(keypair);
    // A response this page cannot read is a status, not a crash. The hash is checked before anything
    // is built from it, and a trustline whose acceptance cannot be confirmed stops the flow here:
    // the faucet is not asked, and the page says what it knows instead of throwing a TypeError.
    let sent = null;
    try {
      sent = await horizon().submitTransaction(tx);
    } catch (e) {
      throw new Error("the " + CFG.tokenCode + " trustline transaction was not accepted: " + horizonErrorText(e) + ". The wallet exists and is saved in this browser; no token was requested. Press Retry funding in a moment.");
    }
    const trustHash = sent && typeof sent.hash === "string" && /^[0-9a-f]{64}$/i.test(sent.hash) ? sent.hash : "";
    if (!trustHash) {
      throw new Error("the " + CFG.tokenCode + " trustline was sent but the ledger's answer carried no transaction hash, so this page cannot confirm it was accepted. The wallet exists and is saved in this browser; the faucet has not been asked and no token has moved. Press Retry funding in a moment; if it happens again, the Horizon endpoint is answering something this page cannot read.");
    }
    say("trustline for " + CFG.tokenCode + " - tx " + trustHash.slice(0, 10) + "...");
    const lineUntil = Date.now() + WALLET_WAIT_MS;
    while (Date.now() < lineUntil) {
      await sleep(1500);
      try { acct = await withDeadline(horizon().loadAccount(publicKey), 8000, "the account's trustline"); } catch (e) { /* keep the last reading */ }
      if (acct && hasLine()) break;
    }
    if (!acct || !hasLine()) {
      throw new Error("the trustline transaction was sent, but the ledger did not answer within " + Math.round(WALLET_WAIT_MS / 1000) + " seconds to confirm it, so this is a reading problem and not a missing trustline. Press Retry funding in a moment.");
    }
  }

  const line = acct.balances.find((b) => b.asset_code === CFG.tokenCode);
  // what the faucet said, so the page can repeat it instead of guessing: "the faucet has not sent
  // PFT yet" reads like the wallet's fault when the faucet is the one that is out
  let faucet = null;
  if (withPft && (!line || Number(line.balance) <= 0)) {
    say("asking the demo faucet for " + CFG.tokenCode + "...");
    const r = await fetch("/api/faucet", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ address: publicKey }),
    });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) {
      faucet = { ok: false, status: r.status, error: String(body.error || ""), detail: String(body.detail || "") };
      say("the faucet refused with " + r.status + " " + (body.error || "") + (body.detail ? " (" + body.detail + ")" : ""));
    } else {
      faucet = { ok: true, status: r.status, sent: body.sent, hash: String(body.hash || "") };
      say("faucet sent " + body.sent + " " + CFG.tokenCode + " - tx " + String(body.hash || "").slice(0, 10) + "...");
      // The faucet's transaction lands a few ledgers after its answer, and reading the balance once,
      // three seconds later, showed zero: the next step then tried to spend money the wallet did not
      // have yet and the page blamed the contract. Wait for the balance the faucet announced.
      const want = Number(body.sent || 0);
      const paidUntil = Date.now() + WALLET_WAIT_MS;
      while (Date.now() < paidUntil) {
        await sleep(1500);
        const seen = await balanceOf(publicKey).catch(() => null);
        if (seen && Number(seen.pft || 0) >= want * 0.999) break;
      }
    }
  }
  const balance = await balanceOf(publicKey);
  if (faucet) balance.faucet = faucet;
  return balance;
}

/* ----------------------------------------------------------------- contract */

export async function readPayment(id) {
  const S = sdkSync();
  const p = await readCall("payment_view", [u64(Number(id))]);
  return {
    id: String(p.id),
    status: String(p.status || "").toUpperCase(),
    sender: String(p.sender),
    recipient: String(p.recipient),
    amount: Number(p.amount),
    net: Number(p.net_amount),
    fee: Number(p.fee),
    route: String(p.route || ""),
    quoteHash: hex(p.quote_hash),
    expiry: Number(p.expiry),
    dest: String(p.dest),
    floor: Number(p.floor || 0),
    payoutId: String(p.payout_id),
    legs: (p.legs || []).map((l) => ({ to: String(l.to), bps: Number(l.bps), min_net: Number(l.min_net || 0) })),
  };
}

export async function paymentCount() {
  return Number(await readCall("count", []));
}

export async function channelBps(route) {
  return Number(await readCall("channel_bps", [sym(route)]));
}

export async function feeFor(net, route) {
  return Number(await readCall("fee_for", [i128(net), sym(route)]));
}

export async function totalFor(net, route) {
  return Number(await readCall("total_for", [i128(net), sym(route)]));
}

export async function contractNow() {
  return Number(await readCall("now", []));
}

/* The newest payments that carry this quote hash. The quote hash is the request's own random id,
 * so a match is proof that this payment is the one the two sides agreed on, without either side
 * having to trust the other's message. */
/* The two transactions that made a payment real: the one that locked it and the one that settled
 * it. The contract records the payment but not their hashes, so they are read out of the two
 * parties' own operation history. The lock carries no payment id, so it is found by the quote hash
 * it locked; a settlement is found by the payment id it settled. */
export async function findPaymentTxs(payment, { lookback = 200 } = {}) {
  const S = sdkSync();
  const server = horizon();
  const out = { lock: null, settlement: null };
  const want = String(payment.id);
  const quote = String(payment.quoteHash || "");
  const hexOf = (v) => (v instanceof Uint8Array ? hex(v) : String(v));
  // an operation row does not carry the transaction's ledger number, so the transaction itself is
  // read once for it: the receipt names the ledger, and the check page compares it
  const txInfo = async (hash) => {
    const res = await fetch(`${CFG.horizon}/transactions/${hash}`);
    if (!res.ok) throw new Error("Horizon answered " + res.status + " for transaction " + hash);
    const t = await res.json();
    return { hash, ledger: Number(t.ledger), created_at: t.created_at, successful: t.successful === true };
  };
  for (const who of [payment.sender, payment.recipient]) {
    if (!who || (out.lock && out.settlement)) continue;
    let page;
    try { page = await server.operations().forAccount(who).order("desc").limit(lookback).call(); }
    catch (e) { continue; }
    for (const op of page.records || []) {
      if (op.type !== "invoke_host_function" || !Array.isArray(op.parameters)) continue;
      let vals;
      try {
        vals = op.parameters.map((q) => S.scValToNative(S.xdr.ScVal.fromXDR(q.value, "base64")));
      } catch (e) { continue; }
      if (String(vals[0]) !== CFG.escrow) continue;
      const fn = String(vals[1] || "");
      if (fn === "lock" && !out.lock && quote && hexOf(vals[7]) === quote) out.lock = await txInfo(op.transaction_hash);
      if ((fn === "claim_to" || fn === "claim" || fn === "reclaim") && !out.settlement && String(vals[2]) === want) {
        out.settlement = { ...(await txInfo(op.transaction_hash)), fn };
      }
    }
  }
  return out;
}

export async function findPaymentByQuote(quoteHex, { sender = null, lookback = 12 } = {}) {
  const count = await paymentCount();
  if (!count) return null;
  const from = Math.max(1, count - lookback + 1);
  for (let id = count; id >= from; id--) {
    let p;
    try { p = await readPayment(id); } catch (e) { continue; }
    if (p.quoteHash !== quoteHex) continue;
    if (sender && p.sender !== sender) continue;
    return p;
  }
  return null;
}

/* --------------------------------------------------------------- encoding */

const i128 = (n) => sdkSync().nativeToScVal(BigInt(n), { type: "i128" });
const u64 = (n) => sdkSync().nativeToScVal(BigInt(n), { type: "u64" });
const sym = (s) => sdkSync().nativeToScVal(String(s), { type: "symbol" });
export const addr = (a) => sdkSync().nativeToScVal(String(a), { type: "address" });
export const bytes32 = (bytes) => sdkSync().nativeToScVal(bytes, { type: "bytes" });

export function legsScVal(legs) {
  const S = sdkSync();
  return S.xdr.ScVal.scvVec(legs.map(([to, bps, minNet]) => S.xdr.ScVal.scvMap([
    new S.xdr.ScMapEntry({ key: S.xdr.ScVal.scvSymbol("bps"), val: S.nativeToScVal(Number(bps), { type: "u32" }) }),
    new S.xdr.ScMapEntry({ key: S.xdr.ScVal.scvSymbol("min_net"), val: i128(minNet || 0) }),
    new S.xdr.ScMapEntry({ key: S.xdr.ScVal.scvSymbol("to"), val: S.nativeToScVal(String(to), { type: "address" }) }),
  ])));
}

export function randomBytes(n = 32) {
  const b = new Uint8Array(n);
  (globalThis.crypto || {}).getRandomValues ? globalThis.crypto.getRandomValues(b) : b.fill(0);
  return b;
}

/* The nine arguments of lock(), in the order the contract declares them. Both pages build them
 * from the same function, and the recipient's page rebuilds them from the request, so the two
 * sides cannot disagree about a single byte. */
export function lockArgs({ sender, recipient, net, route, quoteHash, deadline, legs, dest, floor, payoutId }) {
  return [
    addr(sender),
    addr(recipient),
    addr(CFG.token),
    i128(net),
    sym(route),
    bytes32(quoteHash),
    u64(deadline),
    legsScVal(legs || [[recipient, 10000]]),
    addr(dest || recipient),
    i128(floor || 0),
    u64(payoutId),
  ];
}

/* The payout id a request is bound to. It is taken from the quote the two sides already share, so
 * the recipient does not have to invent one and two payments can never carry the same id. */
export function payoutIdFor(quoteHex) {
  const hex = String(quoteHex || "").slice(0, 16).padEnd(16, "0");
  const value = BigInt("0x" + hex) & 0x7fffffffffffffffn;
  return value === 0n ? 1n : value;
}

/* ------------------------------------------------------------- auth entries */

/* The SDK exposes a parsed authorization entry in two shapes depending on where it came from: the
 * entry the network hands back in a simulation, and the entry that was decoded from XDR. These
 * readers take either, and never guess. */
function arm(obj, ...names) {
  for (const n of names) {
    if (obj && obj[n] !== undefined && obj[n] !== null) return obj[n];
  }
  return undefined;
}

export function entryAddress(entry) {
  const S = sdkSync();
  const creds = entry && entry.credentials;
  if (!creds) return null;
  const node = arm(creds, "address", "addressV2");
  if (!node) return null;                                    // source-account credentials: no address
  const a = node.address;
  if (typeof a === "string") return a;
  try { return S.Address.fromScAddress(a).toString(); } catch (e) { return null; }
}

export function entryExpiry(entry) {
  const creds = entry && entry.credentials;
  const node = arm(creds, "address", "addressV2");
  if (!node) return null;
  const v = arm(node, "signatureExpirationLedger", "signature_expiration_ledger");
  return v === undefined ? null : Number(v);
}

export function entryNonce(entry) {
  const node = arm(entry && entry.credentials, "address", "addressV2");
  if (!node) return null;
  const v = arm(node, "nonce");
  return v === undefined || v === null ? null : BigInt(v);
}

/* A signature made somewhere else carries its own nonce, and the host only lets a transaction touch
 * the nonce keys its footprint declares. The simulation that built this transaction declared the
 * nonce it invented, not the one the other side signed, so the other side's key is added here, at
 * the XDR level where the footprint is a plain list. Nothing else about the footprint changes: a
 * signature entry touches no other storage of its own. */
function coverNonce(prepared, address, nonce) {
  const S = sdkSync();
  if (nonce === null || nonce === undefined) return null;
  const envelope = S.xdr.TransactionEnvelope.fromXDR(prepared.toXDR(), "base64");
  const footprint = envelope.v1.tx.ext.sorobanData.resources.footprint;
  const key = S.xdr.LedgerKey.contractData(new S.xdr.LedgerKeyContractData({
    contract: new S.Address(String(address)).toScAddress(),
    key: S.xdr.ScVal.scvLedgerKeyNonce(new S.xdr.ScNonceKey({ nonce })),
    durability: S.xdr.ContractDataDurability.temporary,
  }));
  const enc = (k) => k.toXDR("base64");
  const wanted = enc(key);
  const list = footprint.readWrite;
  if (!Array.isArray(list)) return null;
  const has = () => list.some((k) => { try { return enc(k) === wanted; } catch (e) { return false; } });
  if (!has()) list.push(key);
  if (!has()) return null;
  return S.TransactionBuilder.fromXDR(envelope.toXDR("base64"), CFG.passphrase);
}

export function entryInvocation(entry) {
  const S = sdkSync();
  const root = entry.rootInvocation || entry.root_invocation;
  const fn = root.function;
  const cf = arm(fn, "contractFn", "contract_fn") || fn.value;
  if (!cf) throw new Error("this code does not carry a contract call");
  const contractId = typeof cf.contractAddress === "string" ? cf.contractAddress
    : S.Address.fromScAddress(arm(cf, "contractAddress", "contract_address")).toString();
  const method = String(arm(cf, "functionName", "function_name") || "");
  return { contractId, method, args: cf.args || [] };
}

/* What the entry actually authorises, read out of the entry itself rather than out of a message
 * that claims to describe it. */
export function describeLock(entry) {
  const S = sdkSync();
  const inv = entryInvocation(entry);
  const nat = inv.args.map((a) => S.scValToNative(a));
  const legList = (nat[7] || []).map((l) => ({ to: String(l.to), bps: Number(l.bps) }));
  return {
    contractId: inv.contractId,
    method: inv.method,
    args: inv.args,
    sender: String(nat[0]),
    recipient: String(nat[1]),
    token: String(nat[2]),
    net: Number(nat[3]),
    route: String(nat[4]),
    quoteHash: hex(nat[5]),
    deadline: Number(nat[6]),
    legs: legList,
    dest: String(nat[8]),
    floor: Number(nat[9] || 0),
    payoutId: String(nat[10]),
    signer: entryAddress(entry),
    expiresAtLedger: entryExpiry(entry),
  };
}

/* ------------------------------------------------------------- the signed terms
 *
 * The entry's signature covers the lock, and the lock has no fee argument: the contract works the
 * fee out from the channel when the lock lands. So the fee and the total the recipient is shown are
 * signed here as well, over exactly the terms below, with the same key that signs the entry. The
 * sender's page checks that signature, then checks that the contract's fee for that channel is
 * still the number the recipient signed. If it is not, the lock is refused before it is built.
 *
 * Both signatures are made by the wallet in each browser. Nothing here holds a key. */

const TERMS_DOMAIN = "payoutfirst.terms.v1";

/* The terms a recipient signs, taken from the lock they are signing plus the two numbers the
 * contract gave them for it. */
export function termsFromLock(lock, fee, total) {
  return {
    escrow: lock.contractId,
    sender: lock.sender,
    recipient: lock.recipient,
    token: lock.token,
    net: Number(lock.net),
    route: lock.route,
    fee: Number(fee),
    total: Number(total),
    quoteHash: lock.quoteHash,
    deadline: Number(lock.deadline),
    legs: (lock.legs || []).map((l) => ({ to: String(l.to), bps: Number(l.bps) })),
    dest: lock.dest,
    floor: Number(lock.floor || 0),
    payoutId: String(lock.payoutId),
  };
}

/* One fixed order and no whitespace, so both browsers sign the same bytes whatever their JSON
 * would have done with key order. */
export function termsText(t) {
  return TERMS_DOMAIN + "\n" + JSON.stringify([
    String(t.escrow), String(t.sender), String(t.recipient), String(t.token),
    String(t.net), String(t.route), String(t.fee), String(t.total),
    String(t.quoteHash), String(t.deadline),
    (t.legs || []).map((l) => [String(l.to), Number(l.bps)]),
    String(t.dest), String(t.floor || 0), String(t.payoutId),
  ]);
}

const termsBytes = (t) => new TextEncoder().encode(termsText(t));

export function signTerms({ keypair, terms }) {
  return hex(keypair.sign(termsBytes(terms)));
}

export function verifyTerms({ terms, sigHex, publicKey }) {
  try {
    const S = sdkSync();
    const kp = S.Keypair.fromPublicKey(String(publicKey || ""));
    return kp.verify(termsBytes(terms), bytesFromHex(sigHex));
  } catch (e) { return false; }
}

/* The signed terms against the lock they came with. Anything the two disagree about is named, so
 * the page can say which field is wrong instead of just "invalid". */
export function termsAgainstLock(t, lock) {
  const bad = [];
  const eq = (name, a, b) => { if (String(a) !== String(b)) bad.push(name); };
  eq("escrow", t.escrow, lock.contractId);
  eq("sender", t.sender, lock.sender);
  eq("recipient", t.recipient, lock.recipient);
  eq("token", t.token, lock.token);
  eq("amount", Number(t.net), Number(lock.net));
  eq("channel", t.route, lock.route);
  eq("quote hash", t.quoteHash, lock.quoteHash);
  eq("deadline", Number(t.deadline), Number(lock.deadline));
  eq("destination", t.dest, lock.dest);
  const a = (t.legs || []).map((l) => String(l.to) + ":" + Number(l.bps)).join(",");
  const b = (lock.legs || []).map((l) => String(l.to) + ":" + Number(l.bps)).join(",");
  if (a !== b) bad.push("split");
  eq("floor", Number(t.floor || 0), Number(lock.floor || 0));
  eq("payout id", String(t.payoutId), String(lock.payoutId));
  if (Number(t.total) !== Number(t.net) + Number(t.fee)) bad.push("total");
  return bad;
}

/* The answer the recipient sends back: their signed entry, the terms they signed, and that
 * signature. The entry alone still decodes, so an answer made before the fee was signed can be
 * recognised and refused with a reason instead of an error. */
const b64url = (s) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
/* Decoding a code that came from a URL or a paste. A link in an older format, a truncated copy or a
 * hand-edited one is not an exceptional state, it is a wrong input, so it is reported as one: the
 * raw atob/URI errors ("URI malformed", "Invalid character") say nothing a reader can act on. */
function decodeBase64Json(text, what) {
  const clean = String(text || "").trim().replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
  const padded = clean + "=".repeat((4 - (clean.length % 4)) % 4);
  let json;
  try {
    json = decodeURIComponent(escape(atob(padded)));
  } catch (e) {
    throw new Error("this " + what + " is not readable: the code in it is not valid base64, which usually means the link is from an older format or was cut short when it was copied. Ask for the link again and copy the whole thing.");
  }
  try {
    return JSON.parse(json);
  } catch (e) {
    throw new Error("this " + what + " carries a code that is not readable JSON, so it cannot be a " + what + " from this build. Ask for the link again and copy the whole thing.");
  }
}
const unb64url = (s) => {
  const b64 = String(s).replace(/-/g, "+").replace(/_/g, "/");
  try {
    return decodeURIComponent(escape(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4))));
  } catch (e) {
    throw new Error("this answer is not readable: the code in it is not valid base64, which usually means the link is from an older format or was cut short when it was copied. Ask the recipient to send the whole link again.");
  }
};

export function entryToCode(entry, terms, sig) {
  const b64 = entry.toXDR("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  if (!terms || !sig) return b64;
  return "pf2." + b64url(JSON.stringify({ v: 2, e: b64, t: terms, s: sig }));
}

export function codeToEntry(code) {
  const S = sdkSync();
  const clean = String(code || "").trim().replace(/\s+/g, "");
  const b64 = clean.replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
  return S.xdr.SorobanAuthorizationEntry.fromXDR(padded, "base64");
}

export function codeToAnswer(code) {
  const clean = String(code || "").trim().replace(/\s+/g, "");
  if (clean.startsWith("pf2.")) {
    let body;
    try { body = JSON.parse(unb64url(clean.slice(4))); } catch (e) { body = null; }
    if (!body || body.v !== 2 || !body.e || !body.t || !body.s) {
      throw new Error("that answer code is not complete; ask the recipient to copy the whole link again");
    }
    return { entry: codeToEntry(body.e), terms: body.t, sig: body.s, legacy: false };
  }
  return { entry: codeToEntry(clean), terms: null, sig: null, legacy: true };
}

/* A signature from one side over the lock, with no simulation and no other party's help: the
 * invocation is built here from the same nine arguments, and the signature is valid for a window
 * of ledgers that the other side can check. */
export async function signLockEntry({ keypair, args, validForLedgers = CFG.signatureLedgers }) {
  const S = sdkSync();
  const head = await latestLedger();
  const invocation = new S.xdr.SorobanAuthorizedInvocation({
    function: S.xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new S.xdr.InvokeContractArgs({
        contractAddress: new S.Address(CFG.escrow).toScAddress(),
        functionName: "lock",
        args,
      })
    ),
    subInvocations: [],
  });
  const nonce = new DataView(randomBytes(8).buffer).getBigUint64(0) & 0x7fffffffffffffffn;
  const credentials = S.xdr.SorobanCredentials.sorobanCredentialsAddress(new S.xdr.SorobanAddressCredentials({
    address: new S.Address(keypair.publicKey()).toScAddress(),
    nonce,
    signatureExpirationLedger: head.sequence + validForLedgers,
    signature: S.xdr.ScVal.scvVec([]),
  }));
  const entry = new S.xdr.SorobanAuthorizationEntry({ credentials, rootInvocation: invocation });
  const signed = await S.authorizeEntry(entry, keypair, head.sequence + validForLedgers, CFG.passphrase);
  return { entry: signed, expiresAtLedger: head.sequence + validForLedgers, signedAtLedger: head.sequence };
}

/* The lock itself, sent by the sender: the recipient's signed entry arrives from the other
 * browser, the sender signs its own, and only then does any money move. */
/* A lock is refused by the host when the address it pays has no account, or has no trustline for the
 * token. That refusal arrives after the sender has signed and after a transaction has been submitted,
 * and it names nothing a reader can act on. Both conditions are readable from Horizon before anything
 * is built, so they are read there, and an answer this page could not read is a stop rather than a
 * pass: a transaction that will certainly fail still costs the sender a fee. */
export async function destinationProblem(dest) {
  const code = CFG.tokenCode;
  const cannot = "the lock was not sent and nothing was spent.";
  const cannotCap = "The lock was not sent and nothing was spent.";
  if (!dest) return null;
  const bad = addressProblem(dest, "destination address");
  if (bad) return { reason: bad + ", so " + cannot };
  let res;
  try {
    res = await fetch(CFG.horizon + "/accounts/" + dest, { cache: "no-store" });
  } catch (e) {
    return { unreadable: true, reason: "this page could not reach the ledger to check that the destination account exists, so " + cannot + " Try again in a moment." };
  }
  if (res.status === 404) {
    return { reason: "the destination address " + short(dest) + " has no account on testnet yet, so there is nothing to pay into. " + cannotCap + " Create that wallet first, which gives it an address and the " + code + " trustline, then lock again." };
  }
  if (!res.ok) {
    return { unreadable: true, reason: "the ledger answered " + res.status + " when this page asked whether the destination account exists, so " + cannot + " Try again in a moment." };
  }
  let acct = null;
  try { acct = await res.json(); } catch (e) {
    return { unreadable: true, reason: "the ledger's answer about the destination account could not be read, so " + cannot + " Try again in a moment." };
  }
  const holds = (acct.balances || []).some((b) => (b.asset_code || "XLM") === code);
  if (!holds) {
    return { reason: "the destination address " + short(dest) + " exists but holds no " + code + " trustline, so it cannot receive " + code + ". " + cannotCap + " Add the " + code + " trustline in that wallet, then lock again." };
  }
  return null;
}

/* A lock is the one call whose footprint cannot be known in advance.
 *
 * The escrow numbers a payment from a counter it keeps in its own instance storage, so `lock` writes
 * `Escrow(counter + 1)` as the counter stands when the transaction executes, not when it was
 * simulated. A footprint is a promise about exactly that key. When another lock lands in the gap
 * between the simulation and this transaction's turn, the counter has moved, the promise is wrong,
 * and the host refuses the write: "trying to access contract data key outside of the footprint",
 * escalated to a trap. The contract is right and the network is right; the page simulated too early.
 *
 * So the simulation that decides the footprint runs last. The auth entries are placed first (they
 * touch no storage of their own beyond their signature nonce), then the envelope that will be signed
 * is simulated, and the signature and the send follow straight after. Nothing pads the footprint with
 * the next few payment keys: that would hide the reason instead of removing it, and nothing is resent
 * automatically when the race is lost: the reader is told, and the second attempt is theirs to press. */
async function lockAttempt({ args, recipientEntry, senderKeypair, recipientAddress, meta }) {
  const S = sdkSync();
  const server = rpcServer();
  const contract = new S.Contract(CFG.escrow);
  const source = await server.getAccount(senderKeypair.publicKey());
  const tx = new S.TransactionBuilder(source, { fee: S.BASE_FEE, networkPassphrase: CFG.passphrase })
    .addOperation(contract.call("lock", ...args)).setTimeout(180).build();

  // 1. the entries. A simulation is how the SDK learns which auth entries the call asks for; it is
  //    read for that list alone, and the footprint it returns is thrown away.
  const skeleton = await server.simulateTransaction(tx);
  // this call is the escrow's, so its refusal is the escrow's whatever the text carries
  if (S.rpc.Api.isSimulationError(skeleton)) throw new Error(readableError(skeleton.error, lockRefusalOrigin(skeleton.error)));
  const head = await server.getLatestLedger();
  if (entryExpiry(recipientEntry) !== null && entryExpiry(recipientEntry) <= head.sequence) {
    throw new Error("the recipient's signature has expired; ask for a fresh answer from their page");
  }
  const op = tx.operations[0];
  op.auth = [];
  let placed = false;
  for (const wanted of ((skeleton.result && skeleton.result.auth) || [])) {
    const who = entryAddress(wanted);
    if (!who) { op.auth.push(wanted); continue; }               // source-account credentials
    if (who === recipientAddress) { op.auth.push(recipientEntry); placed = true; }
    else if (who === senderKeypair.publicKey()) {
      op.auth.push(await S.authorizeEntry(wanted, senderKeypair, head.sequence + CFG.signatureLedgers, CFG.passphrase));
    } else op.auth.push(wanted);
  }
  if (!placed) throw new Error("this lock does not ask for the recipient's signature, so that code cannot be used here");

  // 2. the footprint, from a simulation of this exact envelope, immediately before the signature.
  const final = await server.simulateTransaction(tx);
  if (S.rpc.Api.isSimulationError(final)) throw new Error(readableError(final.error, lockRefusalOrigin(final.error)));
  const built = S.rpc.assembleTransaction(tx, final);
  const prepared = typeof built.build === "function" ? built.build() : built;
  // assembling fills the entries from the simulation; the signed ones go back, so what is signed
  // carries the recipient's signature and not the entry the simulation invented
  prepared.operations[0].auth = op.auth;

  const covered = coverNonce(prepared, recipientAddress, entryNonce(recipientEntry));
  if (!covered) throw new Error("this transaction could not declare the recipient's signature nonce, so the network would refuse it");
  const attempt = recordAttempt({
    side: "lock", contract: CFG.escrow, network: CFG.passphrase,
    paymentId: null, quoteHash: meta && meta.quoteHash, amount: meta && meta.amount, prepared: covered,
  });
  covered.sign(senderKeypair);
  return sendSigned(covered, attempt, "escrow");
}

export async function submitLock({ args, recipientEntry, senderKeypair, meta }) {
  const recipientAddress = entryAddress(recipientEntry);
  if (!recipientAddress) throw new Error("that code carries no address signature");
  return lockAttempt({ args, recipientEntry, senderKeypair, recipientAddress, meta });
}

/* The reader's own second attempt.
 *
 * A lock that lost the race stops without sending anything: no second transaction is built, signed or
 * sent on the reader's behalf, because a signature and a send are theirs to approve. The page says
 * what happened, shows the transaction that failed, and offers this function behind a button. Nothing
 * runs until that button is pressed, and then it runs once. */
export async function signLockAgain({ args, recipientEntry, senderKeypair, meta }) {
  const recipientAddress = entryAddress(recipientEntry);
  if (!recipientAddress) throw new Error("that code carries no address signature");
  return lockAttempt({ args, recipientEntry, senderKeypair, recipientAddress, meta });
}

export async function claimPayment({ id, keypair }) {
  const p = await readPayment(id);
  const args = [
    u64(Number(p.id)),
    addr(p.dest),
    bytes32(bytesFromHex(p.quoteHash)),
    i128(p.net),
    i128(p.fee),
    u64(p.expiry),
    legsScVal(p.legs.map((l) => [l.to, l.bps, l.min_net])),
    addr(CFG.token),
    u64(p.payoutId),
  ];
  return submit("claim_to", args, [keypair], CFG.escrow, { side: "claim", paymentId: p.id, quoteHash: p.quoteHash });
}

export async function reclaimPayment({ id, keypair }) {
  return submit("reclaim", [u64(Number(id))], [keypair], CFG.escrow, { side: "reclaim", paymentId: id });
}

/* -------------------------------------------------------------- the request */

/* A payment request is the sender's half of the agreement, made before the recipient chooses
 * anything: who is paying, how much, which quote hash, and by when. It carries no secret. */
export function encodeRequest(req) {
  const json = JSON.stringify(req);
  const b64 = btoa(unescape(encodeURIComponent(json)));
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeRequest(code) {
  const req = decodeBase64Json(code, "payment request");
  if (!req || !req.sender || !req.net) throw new Error("that is not a payment request from this demo");
  return req;
}

/* The legs the recipient signs. `second` is a second destination they name for the minority
 * share: a split can pay two different addresses, not one address twice. Empty means the whole
 * payout goes to their own wallet, split or not. */
export function splitLegs(dest, split, second) {
  const other = String(second || "").trim() || dest;
  if (split === "60") return [[dest, 6000], [other, 4000]];
  if (split === "50") return [[dest, 5000], [other, 5000]];
  return [[dest, 10000]];
}

/* A Stellar account id, checked before it can become a payout destination: a typo here would pay
 * a stranger, so the page refuses anything that is not a valid public key. */
export function isAccountId(value) {
  try {
    sdkSync().StrKey.decodeEd25519PublicKey(String(value || "").trim());
    return true;
  } catch (e) { return false; }
}

/* The answer-versus-request comparison, in one place so the page and its test run the same code.
 *
 * The signed terms carry the quote hash, the sender, the net, the deadline and the token. Any of
 * them disagreeing with the request on screen means the answer is not an answer to this request.
 * The token is checked twice on purpose: once against the request, and once against the token this
 * build is configured for, so an answer signed over another asset cannot ride in on a request that
 * was itself built with that other asset.
 */
export function answerMismatches(terms, request, token) {
  const t = terms || {};
  const r = request || {};
  const mismatch = [];
  const note = (field) => { if (mismatch.indexOf(field) < 0) mismatch.push(field); };
  if (String(t.quoteHash) !== String(r.quote)) note("quote hash");
  if (String(t.sender) !== String(r.sender)) note("sender");
  if (Number(t.net) !== Number(r.net)) note("amount");
  if (Number(t.deadline) !== Number(r.deadline)) note("deadline");
  if (String(t.token) !== String(r.token)) note("token");
  if (String(t.token) !== String(token)) note("token");
  return mismatch;
}

/* Reads a code, or a link that carries one, out of whatever was pasted. */
export function codeFromPasted(text, param) {
  const raw = String(text || "").trim();
  if (!raw) return "";
  const hashAt = raw.indexOf("#");
  if (hashAt >= 0) {
    const frag = raw.slice(hashAt + 1);
    const params = new URLSearchParams(frag);
    const value = params.get(param);
    if (value) return value;
    if (!frag.includes("=")) return frag;
  }
  return raw;
}
