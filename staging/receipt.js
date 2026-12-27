// The receipt the judge page walks: payment 9, the one this build locked and claimed through the
// page itself, copied from the link that page prints, which the
// page itself builds by reading the escrow contract and both transactions. It is the default here so
// a reader who opens this page with no receipt in the URL starts from the payment the route names.
/* The channel ids the escrow stores against the names the pages offer. Same four names the
 * recipient picks from, so a reader never sees "usdc" for the route they chose as "Keep as PFT". */
const ROUTE_NAMES = { bank: "Bank transfer", ewallet: "E-wallet", cash: "Cash pickup", usdc: "Keep as PFT" };
const routeName = (id) => ROUTE_NAMES[String(id)] || String(id || "\u2014");

const JUDGE_RECEIPT = {
  "kind": "payoutfirst.receipt.chain.v1",
  "network": "testnet",
  "escrow": "CA7HPFOADHANYKL2W5KWGRD57VMRAATDMWA4SNM77UCS6R54ZTUMQWMP",
  "payment_id": 9,
  "quote_hash": "fb584b25f42235b8f4191589b72a1828d792b45753f274553168641581f6daf6",
  "sender": "GA5NK63CNWWKTJVFHQ4GXYCG24SXJPAFSJKTTQCNVH3IUSMPOOUVQ67R",
  "recipient": "GBZUWEKVKWQ5WBLIZT3ZNUJ4JQZ7QKDBF2ZQMOYT7S3BDTTGL3LSF35P",
  "account": "GBZUWEKVKWQ5WBLIZT3ZNUJ4JQZ7QKDBF2ZQMOYT7S3BDTTGL3LSF35P",
  "net": "50000",
  "fee": "625",
  "deadline": "1798348760",
  "payout_address": "GBZUWEKVKWQ5WBLIZT3ZNUJ4JQZ7QKDBF2ZQMOYT7S3BDTTGL3LSF35P",
  "legs": [
    {
      "to": "GBZUWEKVKWQ5WBLIZT3ZNUJ4JQZ7QKDBF2ZQMOYT7S3BDTTGL3LSF35P",
      "bps": 10000
    }
  ],
  "channel": "bank",
  "asset": "PFT:GAXV423REMYNXMMT4RAZYRPE3MRBALCPOL24SHBDNXW2POCPXINMR7ZC",
  "token": "CBON6ENOEJVAR57UDUDMRWR5VMP6V5CYPXAC2SZ7HBPMTWAXX3ASLK6C",
  "settlement_kind": "claim",
  "settlement_tx": "22dd90aad04e8e03cc6df418cd9aeb2670d8da27ac3a596a7c4918b6e5bb24bf",
  "settlement_ledger": 6464673,
  "claim_closed_at": "2026-12-27T04:50:25Z",
  "lock_tx": "028a5eb23d9b486db780edc667e2aea3f32f6d06c9dc4574196aedaa07150d95",
  "lock_ledger": 6464667
};

const V1_RECEIPT = {
  "payload": {
    "kind": "payoutfirst.receipt.v1",
    "network": "testnet",
    "escrow": "CA7HPFOADHANYKL2W5KWGRD57VMRAATDMWA4SNM77UCS6R54ZTUMQWMP",
    "account": "CCPMCXKHUK2ZEO34S4RVVJDPLAVRHWLEI7CTF6ZR2ZCUY74VEI7VALSU",
    "payment_id": 8,
    "quote_hash": "31fa2d4f94557dce25b2b844d50ac6719b55f98952ca5f9b659b2dcfb8e0c698",
    "net": "30000000",
    "fee": "375000",
    "payout_address": "GBI3BKGIA53KOOS7HZZHM2VWMEF5QAEKXA2WNZGO3GM4AGOR7ZPZHRC7",
    "payout_id": null,
    "legs": [
      {
        "to": "GBI3BKGIA53KOOS7HZZHM2VWMEF5QAEKXA2WNZGO3GM4AGOR7ZPZHRC7",
        "bps": 10000
      }
    ],
    "channel": "bank",
    "claim_tx": "4e3d8b5950a627bbfdeb28b13fc401b83204688abce4b6258fd5f846567da43a",
    "claim_ledger": 6431727,
    "claim_closed_at": "2026-12-25T07:04:54Z"
  },
  "signature": "b7bca1b173c6bc007d318a425efc03a04d4c2cad27ff389a926fefe0549d8e7c41e445be65f26a15f46636e26217a23844abdb7e0b53c12c2fe8b3c73e766a00",
  "signer_public_key": "045b76e5a7d8f7725849488ed37c37218099bc7f4cc6fbe9d9ecd848ead750f04e444ac2ae462157f277ef675f654ff9ade829f9adff574283df2f9ac557f82d87",
  "signer_kind": "passkey P-256 (secp256r1), ECDSA over sha256 of the canonical payload",
  "canonicalization": "json.dumps(payload, sort_keys=True, separators=(',', ':'))"
};
// payoutfirst.receipt.v2 for payment 12, signed by the passkey of the policy account this build
// replaced, and kept here as a sample: it names the asset,
// the token contract and the settlement that closed the payment. This is evidence/receipt-12-v2.json,
// the receipt the verifier reads as VALID, so the button that loads it shows a verdict that holds.
const VALID_RECEIPT = {
  "payload": {
    "kind": "payoutfirst.receipt.v2",
    "network": "testnet",
    "escrow": "CA7HPFOADHANYKL2W5KWGRD57VMRAATDMWA4SNM77UCS6R54ZTUMQWMP",
    "account": "CCPMCXKHUK2ZEO34S4RVVJDPLAVRHWLEI7CTF6ZR2ZCUY74VEI7VALSU",
    "payment_id": 12,
    "quote_hash": "70987d2af8054405d864daa5599b328b1f5efa20e02c93938c12d1cd31f54c9e",
    "net": "20000000",
    "fee": "250000",
    "payout_address": "GDS7PPH7GYFT5V4L42E52TPTPMXPNUZSN6VVQWY3YHSHTREVQJG7YSAW",
    "payout_id": "6380568563804616564",
    "legs": [
      {
        "to": "GDS7PPH7GYFT5V4L42E52TPTPMXPNUZSN6VVQWY3YHSHTREVQJG7YSAW",
        "bps": 10000,
        "min_net": "0"
      }
    ],
    "channel": "bank",
    "asset": "PFT:GAXV423REMYNXMMT4RAZYRPE3MRBALCPOL24SHBDNXW2POCPXINMR7ZC",
    "token": "CBON6ENOEJVAR57UDUDMRWR5VMP6V5CYPXAC2SZ7HBPMTWAXX3ASLK6C",
    "settlement_kind": "claim",
    "settlement_tx": "8fde7c3a70888d514f1379db9c14562fb484bc28ae092488cc573890ff2d5f0a",
    "settlement_ledger": 6464971,
    "claim_closed_at": "2026-12-27T05:15:15Z",
    "lock_tx": "ac4bfc2caadf1faab48d898ff486f108f1ff1d869bc9bcc4198ce77b3bf353fc",
    "lock_ledger": 6464970
  },
  "signature": "932fe3e77b4678b8eb9dc57eaea42947b299772b9ca4b6ec38d9fe5564ed0f4c686b3dc09a7af887354045fc8ad6d5464d7599ca4f2aa73fea05fe461d610a62",
  "signer_public_key": "0410d14f3bf77c709ac7f76aa4b0c4c8482a56cf96bc1543b90fa154981a486ff30b4c87d0661758e75a14fe4b8e8151d817e9a59b1534c546fd481000bccefcaa",
  "signer_kind": "passkey P-256 (secp256r1), ECDSA over sha256 of the canonical payload",
  "canonicalization": "json.dumps(payload, sort_keys=True, separators=(',', ':'))"
};

// The same receipt with one value changed after it was signed (the net, by one unit). The signature
// covers the payload, so it no longer matches: this is what a receipt edited in transit looks like.
const TAMPERED_RECEIPT = {
  "payload": {
    "kind": "payoutfirst.receipt.v2",
    "network": "testnet",
    "escrow": "CA7HPFOADHANYKL2W5KWGRD57VMRAATDMWA4SNM77UCS6R54ZTUMQWMP",
    "account": "CCPMCXKHUK2ZEO34S4RVVJDPLAVRHWLEI7CTF6ZR2ZCUY74VEI7VALSU",
    "payment_id": 12,
    "quote_hash": "70987d2af8054405d864daa5599b328b1f5efa20e02c93938c12d1cd31f54c9e",
    "net": "20000001",
    "fee": "250000",
    "payout_address": "GDS7PPH7GYFT5V4L42E52TPTPMXPNUZSN6VVQWY3YHSHTREVQJG7YSAW",
    "payout_id": "6380568563804616564",
    "legs": [
      {
        "to": "GDS7PPH7GYFT5V4L42E52TPTPMXPNUZSN6VVQWY3YHSHTREVQJG7YSAW",
        "bps": 10000,
        "min_net": "0"
      }
    ],
    "channel": "bank",
    "asset": "PFT:GAXV423REMYNXMMT4RAZYRPE3MRBALCPOL24SHBDNXW2POCPXINMR7ZC",
    "token": "CBON6ENOEJVAR57UDUDMRWR5VMP6V5CYPXAC2SZ7HBPMTWAXX3ASLK6C",
    "settlement_kind": "claim",
    "settlement_tx": "8fde7c3a70888d514f1379db9c14562fb484bc28ae092488cc573890ff2d5f0a",
    "settlement_ledger": 6464971,
    "claim_closed_at": "2026-12-27T05:15:15Z",
    "lock_tx": "ac4bfc2caadf1faab48d898ff486f108f1ff1d869bc9bcc4198ce77b3bf353fc",
    "lock_ledger": 6464970
  },
  "signature": "932fe3e77b4678b8eb9dc57eaea42947b299772b9ca4b6ec38d9fe5564ed0f4c686b3dc09a7af887354045fc8ad6d5464d7599ca4f2aa73fea05fe461d610a62",
  "signer_public_key": "0410d14f3bf77c709ac7f76aa4b0c4c8482a56cf96bc1543b90fa154981a486ff30b4c87d0661758e75a14fe4b8e8151d817e9a59b1534c546fd481000bccefcaa",
  "signer_kind": "passkey P-256 (secp256r1), ECDSA over sha256 of the canonical payload",
  "canonicalization": "json.dumps(payload, sort_keys=True, separators=(',', ':'))"
};

const RPC = "https://soroban-testnet.stellar.org";
const HORIZON = "https://horizon-testnet.stellar.org";
const KNOWN_ESCROW = "CA7HPFOADHANYKL2W5KWGRD57VMRAATDMWA4SNM77UCS6R54ZTUMQWMP";
const CHAIN_KIND = "payoutfirst.receipt.chain.v1";

const $ = (id) => document.getElementById(id);
const hexToBytes = (h) => Uint8Array.from(h.match(/.{1,2}/g).map((b) => parseInt(b, 16)));
const bytesToHex = (u8) => [...u8].map((b) => b.toString(16).padStart(2, "0")).join("");

// canonical JSON: keys sorted, no whitespace - the same shape the signer hashed
function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map((k) => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
  }
  return JSON.stringify(value);
}

// WebCrypto wants DER; receipts carry raw r||s (64 bytes)
function rawToDer(raw) {
  const r = raw.subarray(0, 32), s = raw.subarray(32);
  const trim = (b) => { let i = 0; while (i < b.length - 1 && b[i] === 0) i++; let v = b.subarray(i); if (v[0] & 0x80) v = Uint8Array.from([0, ...v]); return v; };
  const R = trim(r), S = trim(s);
  const body = Uint8Array.from([0x02, R.length, ...R, 0x02, S.length, ...S]);
  return Uint8Array.from([0x30, body.length, ...body]);
}

// Horizon returns a contract call's arguments as base64 SCVal, already tagged with their type.
// Only the few types the escrow's settlement functions use are decoded here: a symbol (the
// function name), a u64 (the payment id) and an address (the contract that was called).
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function base32Decode(text) {
  let bits = 0, value = 0;
  const out = [];
  for (const ch of String(text).replace(/=+$/, "")) {
    const idx = B32.indexOf(ch);
    if (idx < 0) continue;
    value = (value << 5) | idx; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 0xff); bits -= 8; }
  }
  return Uint8Array.from(out);
}
// a strkey C… address carries one version byte, the 32-byte contract id, then a checksum
const contractHex = (strkey) => bytesToHex(base32Decode(String(strkey)).slice(1, 33));

function scvalOf(b64) {
  const raw = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const view = (start, len) => new DataView(raw.buffer, raw.byteOffset + start, len);
  const type = view(0, 4).getUint32(0);
  const at = 4;
  if (type === 15) {                                   // symbol
    const n = view(at, 4).getUint32(0);
    return { t: "sym", v: new TextDecoder().decode(raw.subarray(at + 4, at + 4 + n)) };
  }
  if (type === 5) return { t: "u64", v: Number(view(at, 8).getBigUint64(0)) };
  if (type === 10) {                                   // i128, high half then low half
    const hi = view(at, 8).getBigInt64(0), lo = view(at + 8, 8).getBigUint64(0);
    return { t: "i128", v: (hi << 64n) + lo };
  }
  if (type === 18) {                                   // address
    const kind = view(at, 4).getUint32(0);
    const id = raw.subarray(at + 4, at + 36);
    return { t: kind === 1 ? "contract" : "account", v: bytesToHex(id) };
  }
  return { t: "type" + type, v: null };
}

async function verifySignature(receipt) {
  const point = hexToBytes(receipt.signer_public_key);          // 04 || X || Y
  const key = await crypto.subtle.importKey("raw", point, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  const data = new TextEncoder().encode(canonical(receipt.payload));
  const digest = await crypto.subtle.digest("SHA-256", data);
  const raw = hexToBytes(receipt.signature);
  // receipts carry raw r||s. Some browsers take that form directly, older ones want DER,
  // so the page tries both and accepts the receipt only if one of them verifies.
  let ok = false;
  try { ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, raw, data); } catch (e) { ok = false; }
  if (!ok) {
    try { ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, rawToDer(raw), data); } catch (e) { ok = false; }
  }
  return { ok, digest: bytesToHex(new Uint8Array(digest)) };
}

// read-only contract call: simulate the method, take the contract's own answer
// A read that fails because the endpoint is busy is not a wrong receipt: it is tried again before
// the page says the check could not finish. The text is the only signal a busy RPC leaves behind.
const TRANSIENT_READ = /preflight queue full|queue (is )?full|retry later|try again|timed out|timeout|overloaded|rate limit|too many requests|temporarily unavailable|internal error|bad gateway|service unavailable|failed to fetch|network ?error|\b(408|429|500|502|503|504|520|521|522|523|524)\b/i;
async function withRetry(read, attempts, waitMs) {
  attempts = attempts || 3;
  waitMs = waitMs || 700;
  let last = null;
  for (let i = 0; i < attempts; i += 1) {
    try { return await read(); }
    catch (e) {
      last = e;
      const text = String((e && (e.message || e)) || "");
      if (i + 1 >= attempts || !TRANSIENT_READ.test(text)) throw e;
      await new Promise((r) => setTimeout(r, waitMs * (i + 1)));
    }
  }
  throw last;
}

async function readPayment(escrow, id) {
  const S = window.StellarSdk;                       // loaded by the script tag above
  if (!S || !S.rpc) throw new Error("the Stellar SDK did not load, so the contract cannot be read");
  const { Contract, TransactionBuilder, Account, Networks, BASE_FEE, nativeToScVal, scValToNative, rpc } = S;
  const server = new rpc.Server(RPC);
  const c = new Contract(escrow);
  const tx = new TransactionBuilder(new Account("GAZ5HYD6KNJENLJXG5FAMHCHMB6GQ6IFINEJ7PWJZYL7A6OZZHHADZLN", "1"), { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(c.call("payment_view", nativeToScVal(BigInt(id), { type: "u64" }))).setTimeout(30).build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  return scValToNative(sim.result.retval);
}

// the escrow's own record of the payment: it names the token contract the payment was made in
async function readEscrowRecord(escrow, id) {
  const S = window.StellarSdk;
  if (!S || !S.rpc) throw new Error("the Stellar SDK did not load, so the contract cannot be read");
  const { Contract, TransactionBuilder, Account, Networks, BASE_FEE, nativeToScVal, scValToNative, rpc } = S;
  const server = new rpc.Server(RPC);
  const c = new Contract(escrow);
  const tx = new TransactionBuilder(new Account("GAZ5HYD6KNJENLJXG5FAMHCHMB6GQ6IFINEJ7PWJZYL7A6OZZHHADZLN", "1"), { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(c.call("read_payment", nativeToScVal(BigInt(id), { type: "u64" }))).setTimeout(30).build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  return scValToNative(sim.result.retval);
}

// what the token contract calls itself: the asset code a receipt names has to be this one
async function readTokenName(token) {
  const S = window.StellarSdk;
  if (!S || !S.rpc) throw new Error("the Stellar SDK did not load");
  const { Contract, TransactionBuilder, Account, Networks, BASE_FEE, scValToNative, rpc } = S;
  const server = new rpc.Server(RPC);
  const c = new Contract(token);
  const tx = new TransactionBuilder(new Account("GAZ5HYD6KNJENLJXG5FAMHCHMB6GQ6IFINEJ7PWJZYL7A6OZZHHADZLN", "1"), { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(c.call("name")).setTimeout(30).build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  return scValToNative(sim.result.retval);
}

// the signer the account contract itself records: the key a receipt must have been signed with
async function readSigner(account) {
  const S = window.StellarSdk;
  if (!S || !S.rpc) throw new Error("the Stellar SDK did not load, so the account cannot be read");
  const { Contract, TransactionBuilder, Account, Networks, BASE_FEE, rpc } = S;
  const server = new rpc.Server(RPC);
  const c = new Contract(account);
  const tx = new TransactionBuilder(new Account("GAZ5HYD6KNJENLJXG5FAMHCHMB6GQ6IFINEJ7PWJZYL7A6OZZHHADZLN", "1"), { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(c.call("signer")).setTimeout(30).build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  return S.scValToNative(sim.result.retval);
}

// A contract error code on its own tells a reader nothing. The escrow's codes are fixed, so they can
// be read out in a sentence with the code kept in parentheses for anyone matching it to the source.
const CONTRACT_ERRORS = {
  1: "the amount must be greater than zero",
  2: "the deadline must be in the future",
  3: "a payment needs at least one payout leg",
  4: "the payout legs must add up to exactly 10000 bps",
  5: "there is no payment with that id",
  6: "this payment was already claimed or already reclaimed",
  7: "the deadline has passed, so the recipient can no longer claim",
  8: "the deadline has not been reached, so the sender cannot reclaim yet",
  9: "the caller is not the recipient recorded at lock time",
  10: "the caller is not the sender recorded at lock time",
  11: "the net the recipient was quoted is larger than the amount being locked",
  12: "the channel fee is above the 250 bps ceiling",
  13: "the claim asked to pay somewhere other than the destination recorded at lock time",
  14: "the claim's quote hash, net, fee or expiry does not match what was locked",
  15: "an amount calculation would have overflowed",
  16: "the contract does not know that payout channel",
  17: "the legs carried by the settlement are not the legs agreed at lock time",
};

function readableContractError(text) {
  return String(text).replace(/Error\(Contract, #(\d+)\)/g, (whole, code) => {
    const meaning = CONTRACT_ERRORS[Number(code)];
    return meaning ? meaning + " (contract error #" + code + ")" : whole;
  });
}

// Every value here can come out of a receipt someone sent in, so nothing is built as HTML: the
// tag, the label and the detail are set as text. innerHTML here would let a crafted receipt run
// script in the reader's browser, on the same origin that holds the demo wallet's key.
function writeLine(state, label, detail) {
  const li = document.createElement("li");
  const tag = document.createElement("span");
  tag.className = "tag " + state;
  tag.textContent = state === "pass" ? "PASS" : state === "fail" ? "FAIL" : "INFO";
  const wrap = document.createElement("span");
  const strong = document.createElement("strong");
  strong.textContent = String(label);
  const br = document.createElement("br");
  const det = document.createElement("span");
  det.className = "mono";
  det.style.color = "var(--muted)";
  det.textContent = String(readableContractError(detail));
  wrap.appendChild(strong);
  wrap.appendChild(br);
  wrap.appendChild(det);
  li.appendChild(tag);
  li.appendChild(wrap);
  $("checks").appendChild(li);
}

function writeVerdict(ok, headline, why, tone) {
  const v = $("verdict");
  v.hidden = false;
  v.className = "verdict " + (tone || (ok ? "ok" : "bad"));
  $("headline").textContent = headline;
  $("why").textContent = why;
  // the answer is the point of the page, and on a phone it lands below the fold: show it
  v.scrollIntoView({ block: "start", behavior: "smooth" });
}

// Every verdict and check line belongs to the run that wrote it. A run that is overtaken - a
// tamper click or a second sample while the chain is still being read - must not land its answer on
// top of the newer one: the last click wins, not the last reply.
let runToken = 0;
/* Where the money actually went, which is not always the address the payment was aimed at. A claim
 * pays the legs the payment names; a reclaim sends the net and the fee back to the sender. A sentence
 * that says "paid X to <the payout address>" about a reclaim describes a payment that never happened. */
function settlementSentence(p, view) {
  const short = (a) => String(a || "").slice(0, 8) + "\u2026";
  const net = Number(p.net) / 1e7;
  const token = String(p.asset || "").split(":")[0];
  const feeRaw = view && view.fee !== undefined ? view.fee : p.fee;
  const fee = Number(feeRaw) / 1e7;
  const feeText = Number.isFinite(fee) && fee > 0 ? " and the " + fee + (token ? " " + token : "") + " channel fee" : "";
  const kind = String(p.settlement_kind || "claim");
  if (kind === "reclaim") {
    const sender = view && view.sender ? view.sender : p.sender;
    return "returned " + net + (token ? " " + token : "") + feeText
      + " to the sender " + short(sender) + ", so a reclaim sent the money back instead of paying the recipient";
  }
  // a claim pays each leg to the address that leg names, so naming one address for the whole net
  // would be wrong the moment a payment has two legs: the receipt lists them, and the verdict does
  // not repeat a single address for all of it
  return "paid " + net + (token ? " " + token : "") + " to the legs the payment names";
}

/* The destination the receipt records, said in a way that cannot be read as "this is who was paid".
 * A claim pays the legs; a reclaim pays nobody but the sender, so the address in the receipt is the
 * one the payment was aimed at and not the one the money reached. */
function destinationPhrase(p) {
  const short = String(p.payout_address || "").slice(0, 8) + "\u2026";
  const kind = String(p.settlement_kind || "claim");
  if (kind === "reclaim") {
    return ", and the destination this receipt records, which a reclaim does not pay, was " + short;
  }
  return ", and the destination address it records was " + short;
}

const verdict = (...a) => writeVerdict(...a);
const line = (...a) => writeLine(...a);

async function run() {
  const gen = ++runToken;
  const live = () => gen === runToken;
  const verdict = (...a) => { if (live()) writeVerdict(...a); };
  const line = (...a) => { if (live()) writeLine(...a); };
  $("checks").innerHTML = "";
  $("verdict").hidden = true;
  const raw = $("box").value.trim();
  if (!raw) { verdict(false, "INVALID", "There is no receipt in the box. Paste the JSON first."); return; }

  let receipt;
  try { receipt = JSON.parse(raw); }
  catch (e) { verdict(false, "INVALID", "That is not valid JSON, so it cannot be a receipt."); return; }

  // two shapes reach this page: a signed receipt (payload, signature, signer) and a chain receipt,
  // which carries no signature at all and is checked against the ledger instead
  const chain = !!(receipt && receipt.kind === CHAIN_KIND);
  if (!chain && (!receipt || !receipt.payload || !receipt.signature || !receipt.signer_public_key)) {
    verdict(false, "INVALID", "The receipt is missing its payload, its signature or the public key that should have signed it.");
    return;
  }
  const p = chain ? receipt : receipt.payload;
  const kind = String(p.kind || "");
  // A v1 receipt names neither the asset it paid nor the settlement that closed it, so nothing on
  // this page can tie it to the chain record. It is refused by name, with the same sentence the
  // verifier prints, instead of being run through checks whose real failure is its version.
  if (!chain && kind === "payoutfirst.receipt.v1") {
    line("info", "This is a v1 receipt",
      "v1 proves the payment, the signer and the claim transaction, but it does not name the asset it paid or the kind of settlement that closed it, so there is nothing here to tie it to the chain.");
    verdict(false, "INVALID",
      "This receipt says \"payoutfirst.receipt.v1\". This page reads payoutfirst.receipt.v2, which names the asset it paid and the settlement that closed it; a v1 receipt names neither, so it cannot be tied to the chain record. Ask for a v2 receipt.");
    $("verify").disabled = false;
    return;
  }
  if (!chain && kind !== "payoutfirst.receipt.v2") {
    verdict(false, "INVALID",
      "This receipt says " + (kind ? "\"" + kind + "\"" : "nothing about its version") + ", and this page reads payoutfirst.receipt.v2 and payoutfirst.receipt.chain.v1. Ask for a receipt in one of those versions.");
    return;
  }
  if (chain) {
    line("info", "Chain receipt, no attestor signature",
      "This receipt carries no signature by anyone. Every value in it is read again from the escrow contract and from the transactions it names, and the answer below says whether they agree. There is no attestor here to trust; the chain is the only source.");
  }
  $("verify").disabled = true;

  // a chain receipt has no signature to check, and this page never pretends otherwise
  if (!chain) {
  // 1. the signature, recomputed here
  let sig;
  try { sig = await verifySignature(receipt); }
  catch (e) { verdict(false, "INVALID", "The signature could not even be checked: " + e.message); $("verify").disabled = false; return; }

  line(sig.ok ? "pass" : "fail", "Signature over the receipt's own payload",
    `sha256 of the canonical payload: ${sig.digest.slice(0, 32)}…`);
  if (!sig.ok) {
    verdict(false, "INVALID",
      "The signature does not match this payload. Some value in the receipt was changed after it was signed, so nothing else in it can be trusted.");
    $("verify").disabled = false;
    return;
  }
  // 1b. the key that signed must be the key the account contract records, not just a key the
  // receipt carries: a receipt cannot vouch for its own signer.
  let chainSigner = null;
  try {
    chainSigner = await withRetry(() => readSigner(p.account));
    const same = bytesToHex(chainSigner) === String(receipt.signer_public_key).toLowerCase();
    line(same ? "pass" : "fail", "Signer recorded by the account contract",
      `account ${String(p.account).slice(0, 12)}… says ${bytesToHex(chainSigner).slice(0, 24)}… · receipt carries ${String(receipt.signer_public_key).slice(0, 24)}…`);
    if (!same) {
      verdict(false, "INVALID", "The signature is genuine, but it was not made by the key the account contract records. A receipt cannot name its own signer.");
      $("verify").disabled = false;
      return;
    }
  } catch (e) {
    // a receipt is only worth something if the key that signed it is the key the account records,
    // but a read that did not answer is not a wrong receipt: this is the same no-verdict path the
    // escrow and transaction reads take, and it says what could not be established instead.
    const detail = String((e && (e.message || e.error || e.name)) || e || "the RPC call returned nothing").slice(0, 200);
    line("fail", "Account signer could not be read", detail || "the RPC call returned nothing");
    verdict(false, "COULD NOT FINISH",
      "The signature is genuine, but the signer recorded by the account contract could not be read, so nothing ties this receipt to the account it names. Treat it as unproven. Nothing here says the receipt is wrong - it says the check could not finish; try again in a moment.", "unknown");
    $("verify").disabled = false;
    return;
  }
  }

  // 2. the contract's own record. A source this page cannot read is not a wrong receipt, so it is
  // tracked apart from a value that does not match.
  let unreadable = false;
  // The escrow and the network are checked before anything is read: this page can only verify the
  // escrow it knows on the network it reads, so a receipt naming another contract is refused here
  // rather than reported as a note beside a verdict it did not earn.
  if (p.escrow !== KNOWN_ESCROW) {
    line("fail", "Different escrow contract", String(p.escrow) + " · this page only verifies " + KNOWN_ESCROW + ", so nothing in this receipt has been checked against the chain.");
    verdict(false, "INVALID", "This receipt names escrow " + String(p.escrow) + ", which is not the escrow this page verifies. It fails closed: nothing here is checked against the chain, so the receipt is not verified.");
    $("verify").disabled = false;
    return;
  }
  if (p.network !== undefined && p.network !== "testnet") {
    line("fail", "Network", String(p.network) + " · this page only reads Stellar testnet");
    verdict(false, "INVALID", "This receipt names the " + String(p.network) + " network. This page reads Stellar testnet only, so the receipt cannot be verified here.");
    $("verify").disabled = false;
    return;
  }

  let view = null;
  try {
    view = await withRetry(() => readPayment(p.escrow, p.payment_id));
    line("pass", "Contract answered", `payment ${p.payment_id} on ${p.escrow.slice(0, 12)}…`);
  } catch (e) {
    unreadable = true;
    line("fail", "Contract could not be read", String((e && (e.stack || e.message)) || e).slice(0, 300));
  }

  const normal = (v) => (v instanceof Uint8Array ? bytesToHex(v) : (v && typeof v === "object" ? JSON.stringify(v) : String(v)));
  // the label of every value that disagrees, so the verdict can name them instead of pointing at a
  // list the reader has to scan
  const badFields = [];
  const compare = (label, receiptValue, chainValue, show) => {
    const same = normal(receiptValue) === normal(chainValue);
    // the comparison is on the stored ids; only what is printed goes through the display name
    const f = show || ((v) => v);
    line(same ? "pass" : "fail", label, `receipt ${f(normal(receiptValue))} · chain ${f(normal(chainValue))}`);
    if (!same) badFields.push(label);
    return same;
  };
  let matches = true;
  if (view) {
    // the stored values are stroops and basis points, and a bare number next to a bare number is a
    // reading error waiting to happen: each row prints the unit the value is in
    const stroops = (v) => String(v) + " stroops";
    matches = compare("Net amount", p.net, view.net_amount, stroops) && matches;
    matches = compare("Fee", p.fee, view.fee, stroops) && matches;
    matches = compare("Channel", p.channel, view.route, routeName) && matches;
    matches = compare("Quote hash", p.quote_hash, view.quote_hash) && matches;
    matches = compare("Payout address (the destination the lock records, and the field the verdict keys on)", p.payout_address, view.dest) && matches;
    // This escrow records the payout id as its own field; an older build folded it into the
    // destination's muxed id. Read whichever the contract answers, and treat zero or absent as
    // "this payment carries no payout id", so a receipt that names none is not failed by a 0.
    const noId = (v) => v === undefined || v === null || String(v) === "0";
    const chainPayoutId = noId(view.payout_id) ? (noId(view.dest_muxed_id) ? null : view.dest_muxed_id) : view.payout_id;
    const receiptPayoutId = noId(p.payout_id) ? null : p.payout_id;
    if (receiptPayoutId === null && chain) {
      // a chain receipt is built from the contract and carries only the fields it shows, so one
      // that names no payout id is not claiming one. A signed receipt has to carry it: there the
      // payout id is part of what was signed, and its absence is a disagreement.
      line("info", "Payout id", "this chain receipt names none; the contract records " + (chainPayoutId === null ? "none" : chainPayoutId));
    } else {
      matches = compare("Payout id (or the muxed id an older build folded into the destination)", receiptPayoutId, chainPayoutId) && matches;
    }
    const legsKey = (legs) => (legs || []).map((l) => Number(l.bps) + " bps to " + String(l.to)).join("; ");
    matches = compare("Payout legs (the whole split, compared as a list; the destination above is the separate top-level field)", legsKey(p.legs), legsKey(view.legs)) && matches;
    matches = compare("Recipient account", p.account, view.recipient) && matches;
    // the settlement kind the receipt claims has to be the state the contract records
    const kindState = p.settlement_kind === "claim" ? "CLAIMED" : p.settlement_kind === "reclaim" ? "RECLAIMED" : "unknown";
    matches = compare("Status", kindState, view.status) && matches;


    // the asset: the token contract the escrow recorded is the chain fact, and the code the
    // receipt names has to be the name that token contract answers with
    try {
      const record = await withRetry(() => readEscrowRecord(p.escrow, p.payment_id));
      const token = record && record.token ? String(record.token) : null;
      if (!token) {
        line("fail", "Asset contract", "the escrow record did not name a token contract");
        matches = false;
      } else {
        matches = compare("Asset contract (token)", p.token, token) && matches;
        const assetFull = String(p.asset || "");
        const parts = (v) => { const [code, issuer] = String(v).split(":"); return { code, issuer: issuer || null }; };
        try {
          const onChainName = String(await withRetry(() => readTokenName(token)));
          const a = parts(assetFull), b = parts(onChainName);
          // a token contract may answer with the bare code or with code:issuer; both are the same
          // asset only when the codes match and any issuer either side names matches too
          const sameAsset = a.code === b.code && (!a.issuer || !b.issuer || a.issuer === b.issuer);
          line(sameAsset ? "pass" : "fail", "Asset",
            `receipt ${assetFull} · the token contract answers ${onChainName}`);
          if (!sameAsset) matches = false;
        } catch (e) {
          // the token contract did not answer its name: the address is still checked, and the page
          // says plainly that the code itself was not read from the chain
          // the token contract did not answer: the code cannot be confirmed, so this is not a pass
          line("fail", "Asset code not read from the chain", `${assetFull} · the token contract did not answer name(): ${String(e.message || e).slice(0, 120)}`);
          matches = false;
        }
      }
    } catch (e) {
      line("fail", "Asset contract could not be read", String((e && (e.message || e.name)) || e).slice(0, 200));
      matches = false;
    }
  }

  // 3. the settlement transaction on Horizon: the one that closed this payment, claim or reclaim
  const txHash = p.settlement_tx;
  const txLedger = p.settlement_ledger;
  let txOk = false;
  try {
    const res = await withRetry(() => fetch(`${HORIZON}/transactions/${txHash}`));
    if (!res.ok) throw new Error("Horizon answered " + res.status);
    const tx = await res.json();
    txOk = tx.successful === true && Number(tx.ledger) === Number(txLedger);
    line(txOk ? "pass" : "fail", "Settlement transaction (" + String(p.settlement_kind || "unknown") + ")",
      `tx ${String(txHash).slice(0, 16)}… · ledger ${tx.ledger} · successful ${tx.successful} · receipt says ledger ${txLedger}`);
  } catch (e) {
    unreadable = true;
    line("fail", "Settlement transaction could not be read", String(e.message || e).slice(0, 200));
  }

  // 3b. a settlement is only this payment's settlement if the transaction itself settled this
  // payment. A real settlement of some other payment is still not this one, so the transaction's
  // own arguments have to name the payment id the receipt names.
  const SETTLEMENT_FUNCTIONS = ["claim_to", "claim", "reclaim"];
  let bindOk = false;
  if (txOk) {
    try {
      const res = await withRetry(() => fetch(`${HORIZON}/transactions/${txHash}/operations?limit=50`));
      if (!res.ok) throw new Error("Horizon answered " + res.status);
      const ops = await res.json();
      const want = String(p.payment_id);
      const escrowHex = contractHex(p.escrow);
      const seen = [];
      let hit = null;
      for (const op of (ops._embedded && ops._embedded.records) || []) {
        if (op.type !== "invoke_host_function" || !Array.isArray(op.parameters)) continue;
        const vals = op.parameters.map((q) => { try { return scvalOf(q.value); } catch (e) { return null; } });
        const fn = vals.find((v) => v && v.t === "sym");
        if (!fn || !SETTLEMENT_FUNCTIONS.includes(fn.v)) continue;
        const id = vals.find((v) => v && v.t === "u64");
        const ctr = vals.find((v) => v && v.t === "contract");
        seen.push(fn.v + "(" + (id ? id.v : "no id") + ")");
        // fail closed: a settlement only counts as this payment settlement when the call also
        // names the escrow contract. An unreadable contract is not a match.
        if (id && String(id.v) === want && ctr && ctr.v === escrowHex) { hit = { fn: fn.v, id: id.v }; break; }
      }
      bindOk = !!hit;
      line(bindOk ? "pass" : "fail", "Settlement binds this payment",
        bindOk
          ? `${hit.fn} on escrow ${String(p.escrow).slice(0, 8)}… carrying payment id ${want} · read from the transaction's own arguments`
          : `transaction ${String(txHash).slice(0, 16)}… carries ${seen.length ? seen.join(", ") : "no escrow settlement call"}; this receipt names payment ${want} on escrow ${String(p.escrow).slice(0, 8)}…, so the transaction did not settle this payment`);
    } catch (e) {
      unreadable = true;
      line("fail", "Settlement binding could not be read", String(e.message || e).slice(0, 200));
    }
  }

  // 4. the lock: a chain receipt names the transaction that locked the money, and that transaction's
  // own arguments have to carry the terms the receipt shows
  let lockOk = !chain;
  if (chain) {
    if (!p.lock_tx) {
      line("fail", "Lock transaction", "this receipt does not name the lock transaction, so its terms cannot be checked against the chain");
      matches = false;
    } else {
      try {
        const res = await withRetry(() => fetch(`${HORIZON}/transactions/${p.lock_tx}`));
        if (!res.ok) throw new Error("Horizon answered " + res.status);
        const tx = await res.json();
        const okLedger = p.lock_ledger === undefined || Number(tx.ledger) === Number(p.lock_ledger);
        line(tx.successful === true && okLedger ? "pass" : "fail", "Lock transaction",
          `tx ${String(p.lock_tx).slice(0, 16)}… · ledger ${tx.ledger} · successful ${tx.successful} · receipt says ledger ${p.lock_ledger}`);
        if (tx.successful !== true || !okLedger) matches = false;
        else {
          const opsRes = await withRetry(() => fetch(`${HORIZON}/transactions/${p.lock_tx}/operations?limit=50`));
          if (!opsRes.ok) throw new Error("Horizon answered " + opsRes.status);
          const ops = await opsRes.json();
          const S = window.StellarSdk;
          if (!S || !S.scValToNative) throw new Error("the Stellar SDK did not load, so the lock's arguments cannot be read");
          let lockArgs = null;
          for (const op of (ops._embedded && ops._embedded.records) || []) {
            if (op.type !== "invoke_host_function" || !Array.isArray(op.parameters)) continue;
            let vals;
            try { vals = op.parameters.map((q) => S.scValToNative(S.xdr.ScVal.fromXDR(q.value, "base64"))); } catch (e) { continue; }
            // the parameters are the contract, the function name, then its arguments
            if (String(vals[0]) !== String(p.escrow)) continue;
            if (String(vals[1]) !== "lock") continue;
            lockArgs = vals.slice(2);
            break;
          }
          if (!lockArgs || lockArgs.length < 9) {
            line("fail", "Lock arguments", `transaction ${String(p.lock_tx).slice(0, 16)}… carries no lock call on this escrow`);
            matches = false;
          } else {
            const hexOf = (v) => (v instanceof Uint8Array ? bytesToHex(v) : String(v));
            const legsKey = (legs) => (legs || []).map((l) => {
              const to = l && l.to !== undefined ? l.to : (Array.isArray(l) ? l[0] : "");
              const bps = l && l.bps !== undefined ? l.bps : (Array.isArray(l) ? l[1] : -1);
              return String(to) + ":" + Number(bps);
            }).sort().join(",");
            const want = {
              sender: String(p.sender), recipient: String(p.recipient), token: String(p.token),
              net: String(p.net), channel: String(p.channel), quoteHash: String(p.quote_hash), deadline: String(p.deadline),
              legs: legsKey(p.legs), dest: String(p.payout_address),
            };
            const got = {
              sender: String(lockArgs[0]), recipient: String(lockArgs[1]), token: String(lockArgs[2]),
              net: String(lockArgs[3]), channel: String(lockArgs[4]), quoteHash: hexOf(lockArgs[5]),
              deadline: String(lockArgs[6]), legs: legsKey(lockArgs[7]), dest: String(lockArgs[8]),
            };
            const differ = Object.keys(want).filter((k) => String(want[k]) !== String(got[k]));
            line(differ.length ? "fail" : "pass", "Lock arguments match the receipt",
              differ.length
                ? differ.map((k) => k + ": receipt " + String(want[k]).slice(0, 18) + " · lock " + String(got[k]).slice(0, 18)).join("; ")
                : "sender, recipient, token, net, channel, quote hash, deadline, legs and destination, read from the lock transaction's own arguments");
            lockOk = differ.length === 0;
            if (!lockOk) matches = false;
          }
        }
      } catch (e) {
        unreadable = true;
        line("fail", "Lock transaction could not be read", String(e.message || e).slice(0, 200));
      }
    }
  }

  if (!view) {
    if (chain) {
      verdict(false, "COULD NOT FINISH",
        "The escrow contract could not be read from this browser, so none of the receipt's values could be compared with the chain. Nothing here says the receipt is wrong - it says the check could not finish. Try again in a moment.", "unknown");
    } else {
      verdict(false, "COULD NOT FINISH",
        "The signature is genuine, but the escrow contract could not be read from this browser, so the receipt cannot be confirmed. Nothing here says the receipt is wrong - it says the check could not finish. Try again in a moment.", "unknown");
    }
    $("verify").disabled = false;
    return;
  }
  if (chain) {
    if (matches && txOk && bindOk && lockOk) {
      // The page opens on its own sample receipt, so the verdict has to say so: a reader who
      // arrived with no link must not take payment 8 for the receipt they came to check, and
      // must be told how to check their own.
      const sample = fromSample
        ? `This is the page's own sample receipt, payment ${p.payment_id}, checked to show what a verdict looks like. It is not a receipt you opened. To check your own, open the receipt link you were sent, or paste its JSON into the box above and press Verify. `
        : "";
      verdict(true, "CHAIN-VERIFIED",
        sample + `Every value in this receipt was read again from the chain and agreed: payment ${p.payment_id} on the escrow contract ${settlementSentence(p, view)}${destinationPhrase(p)}, the lock transaction ${String(p.lock_tx).slice(0, 10)}… locked those terms in ledger ${p.lock_ledger}, and the ${String(p.settlement_kind || "claim")} transaction ${String(p.settlement_tx).slice(0, 10)}… settled it in ledger ${p.settlement_ledger}. This receipt is checked directly against the Stellar testnet ledger and the escrow contract. It carries no attestor signature, unlike the signed sample receipt. Read from the chain at ${new Date().toLocaleTimeString()}. This payment is settled, so there is nothing left to claim or reclaim.`);
    } else if (unreadable) {
      verdict(false, "COULD NOT FINISH",
        "Part of the chain could not be read from this browser, so the receipt could not be fully checked. Nothing here says the receipt is wrong - it says the check could not finish. The lines below name what could not be read.", "unknown");
    } else {
      verdict(false, "INVALID",
        badFields.length
          ? "This receipt does not agree with the chain. " + badFields.join(", ") + (badFields.length === 1 ? " is the value that disagrees" : " are the values that disagree") + ", and the lines above show the receipt's value against the chain's. The list names every disagreement this check found, and there can be more than one: the first one named is not the only one. Treat the receipt as wrong."
          : "This receipt does not agree with the chain, and the disagreement is in the transactions it names rather than in a value read from the contract. The lines above say which check failed. Treat the receipt as wrong.");
    }
    $("verify").disabled = false;
    return;
  }
  if (matches && txOk && bindOk) {
    verdict(true, "VALID",
      `This receipt is real. Payment ${p.payment_id} on the escrow contract ${settlementSentence(p, null)}${destinationPhrase(p)}, the contract records it as ${p.settlement_kind === "reclaim" ? "RECLAIMED" : "CLAIMED"}, and the ${p.settlement_kind} transaction ${String(p.settlement_tx).slice(0, 10)}… succeeded in ledger ${p.settlement_ledger}.`);
  } else {
    verdict(false, "INVALID",
      "The signature is genuine, but the receipt does not agree with the chain. One of the lines below shows where it differs, so treat the receipt as wrong.");
  }
  $("verify").disabled = false;
}

// the box starts with a real signed receipt, so the first click on Verify shows a result that
// holds, not a refusal: the v1 and tampered samples stay as separate buttons
$("box").value = JSON.stringify(JUDGE_RECEIPT, null, 2);
// where the receipt in the box came from: the page's own sample, or one this visitor opened. Only
// the verdict needs to know, and only to say which it is.
let fromSample = true;
$("verify").addEventListener("click", () => { fromSample = false; run(); });
// The box is already filled with a receipt, so the page checks it as it loads instead of leaving
// the verdict strip empty until someone presses Verify: an empty strip reads as "unchecked", and
// this page has no state in which a receipt is shown without a verdict.
// A receipt in the link is the thing to check. Running the sample first and the link's receipt
// second left two checks in flight, and the sample's answer could land last under the linked
// receipt: the page then showed "CHAIN-VERIFIED ... payment 8" beside payment 137's JSON.
if (fromHash() === "none") run();
$("sample-ok").addEventListener("click", () => { $("box").value = JSON.stringify(VALID_RECEIPT, null, 2); fromSample = true; run(); });
$("sample-v1").addEventListener("click", () => { $("box").value = JSON.stringify(V1_RECEIPT, null, 2); fromSample = true; run(); });
$("sample-bad").addEventListener("click", () => { $("box").value = JSON.stringify(TAMPERED_RECEIPT, null, 2); fromSample = true; run(); });
// the chain receipt this page can prove is payment 9 on this escrow: the one the judge page walks.
// The two-address sample that used to be here named payment 94 and a settlement in ledger 6438764,
// both from the earlier deployment, under this escrow's id, so the contract could not answer it.
$("sample-chain").addEventListener("click", () => { $("box").value = JSON.stringify(JUDGE_RECEIPT, null, 2); fromSample = true; run(); });

/* Change exactly one field of the receipt in the box and verify it again. A chain receipt is not
 * signed, so nothing here is forgery: it is the reader's own experiment, and the page reports which
 * field it changed so the result cannot be mistaken for a genuine receipt failing on its own. */
$("tamper-chain").addEventListener("click", () => {
  let r;
  try { r = JSON.parse($("box").value); } catch (e) { $("tamper-note").textContent = "There is no receipt in the box to change. Load the real chain receipt first."; return; }
  if (!r || r.kind !== CHAIN_KIND) { $("tamper-note").textContent = "The box does not hold a chain receipt, so there is nothing here this control can change. Press the real chain receipt button first."; return; }
  const field = $("tamper-field").value;
  const before = r[field];
  const other = (r.legs || []).map((l) => String(l.to)).find((to) => to !== r.payout_address);
  if (field === "net" || field === "fee" || field === "deadline") {
    r[field] = String(Number(r[field]) + 1);
  } else if (field === "payout_address") {
    r[field] = other || String(r.payout_address).slice(0, -1) + (String(r.payout_address).endsWith("A") ? "B" : "A");
  } else if (field === "quote_hash") {
    const h = String(r[field]);
    r[field] = h.slice(0, -1) + (h.endsWith("0") ? "1" : "0");
  } else if (field === "settlement_tx") {
    r[field] = String(r.lock_tx);
  } else if (field === "legs") {
    const legs = (r.legs || []).map((l) => ({ to: l.to, bps: Number(l.bps) }));
    if (legs.length < 2) { $("tamper-note").textContent = "This receipt has one leg, so there is no split to change without changing its total. Pick another field."; return; }
    legs[0].bps -= 1;
    legs[1].bps += 1;
    r[field] = legs;
  }
  const after = r[field];
  $("box").value = JSON.stringify(r, null, 2);
  fromSample = false;
  $("tamper-note").textContent = "Changed exactly one field: " + field + " from " + JSON.stringify(before) + " to " + JSON.stringify(after) + ". Every other value is the real receipt. The answer below is what the chain says about this version.";
  run();
});

// a receipt can arrive inside the link, so a shared receipt opens on its own answer instead of on
// the sample
// A receipt arrives inside the link, and a reader can be sent a second one without a reload: the
// first version of this only ran at load, so opening another #r= link in the same tab left the
// previous receipt's answer on screen. Both paths go through the same function now.
function fromHash() {
  const incoming = (location.hash || "").replace(/^#/, "");
  if (!incoming.startsWith("r=")) return "none";
  try {
    const receipt = JSON.parse(decodeURIComponent(incoming.slice(2)));
    $("box").value = JSON.stringify(receipt, null, 2);
    fromSample = false;
    run();
    return "ok";
  } catch (e) {
    // A link that cannot be read must not fall through to the sample: the visitor would get a
    // verdict for a receipt they never opened. The box is emptied and the page refuses instead.
    $("box").value = "";
    $("checks").innerHTML = "";
    line("fail", "That link is incomplete", "Nothing was loaded from it, and the sample receipt was not checked in its place.");
    verdict(false, "INVALID", "This link does not carry a readable receipt, so nothing was checked. The box is empty on purpose: a verdict for the sample receipt would not be about the link you opened. Paste the whole link, or paste the receipt JSON into the box.");
    return "broken";
  }
}

window.addEventListener("hashchange", fromHash);
