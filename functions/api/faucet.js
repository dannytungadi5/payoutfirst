/* POST /api/faucet - send a fixed amount of the test token to a session wallet.
 *
 * Body: {"address":"G..."}
 *
 * No dependencies: the payment transaction is built and signed here with WebCrypto, then submitted
 * straight to Horizon. Limits: one send per address, plus a per-IP hourly cap, kept in the USED KV.
 */

const HORIZON = "https://horizon-testnet.stellar.org";
const CONTRACT_ASSET = "PFT:GAXV423REMYNXMMT4RAZYRPE3MRBALCPOL24SHBDNXW2POCPXINMR7ZC";
const NETWORK_PASSPHRASE = "Test SDF Network ; September 2015";
const FAUCET_PUBLIC = "GDG6VC3VFKK47JZKEK5RSU5FTIP2VVKJ7XCOQ4QUETAKJCXW56RURHMB";
const AMOUNT = "0.5000000";  // PFT, per address, once. One 0.1 PFT payment costs 0.10125 with the fee, so a
                             // 0.15 drip left 0.04875 behind after a single run and could not fund a second;
                             // 0.5 runs the demo about four times from the same wallet.
const PER_IP_PER_HOUR = 20;  // A demo round funds two wallets, so a limit of 5 cut a reader off on their
                             // third round, which is what a jury session does.
const ADDRESS_TTL = 60 * 60 * 24 * 365;
const IP_TTL = 60 * 60;

// The per-IP window is a fixed clock hour, so a refusal can say when the next attempt can win.
const hourReset = (hour) => new Date((hour + 1) * 3600000).toISOString().slice(11, 16) + " UTC";

const json = (body, status) => new Response(JSON.stringify(body, null, 2), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});

/* ---------------------------------------------------------------- encoding */

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function base32Decode(s) {
  let bits = 0, value = 0;
  const out = [];
  for (const ch of s) {
    const idx = B32.indexOf(ch);
    if (idx < 0) throw new Error("bad base32");
    value = (value << 5) | idx; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 0xff); bits -= 8; }
  }
  return Uint8Array.from(out);
}
function crc16xmodem(bytes) {
  let crc = 0;
  for (const b of bytes) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc & 0xffff;
}
// "S..." -> 32-byte ed25519 seed, with the version byte and checksum checked
export function seedFromSecret(secret) {
  const raw = base32Decode(secret);
  if (raw.length !== 35 || raw[0] !== 0x90) throw new Error("that is not a Stellar secret key");
  const body = raw.subarray(0, 33);
  const sum = raw[33] | (raw[34] << 8);
  if (crc16xmodem(body) !== sum) throw new Error("secret key checksum failed");
  return raw.subarray(1, 33);
}
const hex = (u8) => [...u8].map((b) => b.toString(16).padStart(2, "0")).join("");
function strKeyToRaw(address) {
  const raw = base32Decode(address);
  if (raw.length !== 35 || raw[0] !== 0x30) throw new Error("not a Stellar public key");
  const body = raw.subarray(0, 33);
  const sum = raw[33] | (raw[34] << 8);
  if (crc16xmodem(body) !== sum) throw new Error("public key checksum failed");
  return raw.subarray(1, 33);
}

class Xdr {
  constructor() { this.parts = []; }
  u32(n) { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n >>> 0); this.parts.push(b); return this; }
  i64(v) { const b = new Uint8Array(8); new DataView(b.buffer).setBigInt64(0, BigInt(v)); this.parts.push(b); return this; }
  fixed(bytes) { this.parts.push(bytes); return this; }
  opaque(bytes) {                       // variable opaque: length + bytes + padding
    this.u32(bytes.length);
    this.parts.push(bytes);
    const pad = (4 - (bytes.length % 4)) % 4;
    if (pad) this.parts.push(new Uint8Array(pad));
    return this;
  }
  bytes() {
    const len = this.parts.reduce((n, p) => n + p.length, 0);
    const out = new Uint8Array(len);
    let at = 0;
    for (const p of this.parts) { out.set(p, at); at += p.length; }
    return out;
  }
}

function assetXdr(x, code, issuer) {
  if (code.length <= 4) {
    x.u32(1);                                        // ASSET_TYPE_CREDIT_ALPHANUM4
    const c = new Uint8Array(4);
    c.set(new TextEncoder().encode(code));
    x.fixed(c);
  } else {
    x.u32(2);                                        // ASSET_TYPE_CREDIT_ALPHANUM12
    const c = new Uint8Array(12);
    c.set(new TextEncoder().encode(code));
    x.fixed(c);
  }
  x.u32(0);                                          // KEY_TYPE_ED25519
  x.fixed(strKeyToRaw(issuer));
  return x;
}

export function buildEnvelope({ source, sequence, destination, code, issuer, amountStroops, fee }) {
  const tx = new Xdr();
  tx.u32(0); tx.fixed(strKeyToRaw(source));          // sourceAccount
  tx.u32(fee);                                       // fee
  tx.i64(sequence + 1n);                             // seqNum
  tx.u32(0);                                         // preconditions: none
  tx.u32(0);                                         // memo: none
  tx.u32(1);                                         // one operation
  tx.u32(0);                                         // operation source: none
  tx.u32(1);                                         // PAYMENT
  tx.u32(0); tx.fixed(strKeyToRaw(destination));     // destination
  assetXdr(tx, code, issuer);                        // asset
  tx.i64(amountStroops);                             // amount
  tx.u32(0);                                         // ext: none
  return tx.bytes();
}

export async function signEnvelope(envelopeBytes, seed, publicKey) {
  const networkId = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(NETWORK_PASSPHRASE)));
  const typePrefix = new Uint8Array([0, 0, 0, 2]);   // ENVELOPE_TYPE_TX
  const preimage = new Uint8Array(networkId.length + typePrefix.length + envelopeBytes.length);
  preimage.set(networkId, 0); preimage.set(typePrefix, 32); preimage.set(envelopeBytes, 36);
  // Stellar signs the 32-byte transaction hash, not the preimage itself
  const body = new Uint8Array(await crypto.subtle.digest("SHA-256", preimage));

  const pkcs8 = new Uint8Array(16 + seed.length);
  pkcs8.set([0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20]);
  pkcs8.set(seed, 16);
  const key = await crypto.subtle.importKey("pkcs8", pkcs8, { name: "Ed25519" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, key, body));

  const pub = strKeyToRaw(publicKey);
  const hint = pub.slice(28, 32);
  const out = new Xdr();
  out.u32(2);                                        // ENVELOPE_TYPE_TX
  out.fixed(envelopeBytes);
  out.u32(1);                                        // one signature
  out.fixed(hint);
  out.opaque(sig);
  return out.bytes();
}

const toBase64 = (u8) => btoa(String.fromCharCode(...u8));

/* ------------------------------------------------------------------ faucet */

export async function sendPayment({ secret, publicKey, destination, code, issuer, amount }) {
  const seed = seedFromSecret(secret);
  const account = await fetch(`${HORIZON}/accounts/${publicKey}`).then((r) => r.json());
  if (!account || !account.sequence) throw new Error("the faucet account could not be read from Horizon");
  const envelope = buildEnvelope({
    source: publicKey, sequence: BigInt(account.sequence), destination,
    code, issuer, amountStroops: BigInt(Math.round(Number(amount) * 1e7)), fee: 100000,
  });
  const signed = await signEnvelope(envelope, seed, publicKey);
  const res = await fetch(`${HORIZON}/transactions`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: "tx=" + encodeURIComponent(toBase64(signed)),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(JSON.stringify(body).slice(0, 400));
  return { hash: body.hash, ledger: body.ledger };
}

export async function onRequestPost({ request, env }) {
  const configured = String(env.ASSET || "").trim();
  if (!configured) {
    return json({ error: "faucet not configured", detail: "ASSET is not set; it must name the same asset the escrow contract uses" }, 503);
  }
  if (configured !== CONTRACT_ASSET) {
    return json({ error: "asset mismatch",
      detail: `ASSET is ${configured} but the escrow contract uses ${CONTRACT_ASSET}; refusing to send a different asset` }, 503);
  }
  if (!env.PFT_FAUCET_SECRET) {
    return json({ error: "faucet not configured", detail: "the operator has not set PFT_FAUCET_SECRET yet" }, 503);
  }
  if (!env.USED) {
    return json({ error: "faucet not configured", detail: "the USED KV binding is missing, so limits cannot be enforced" }, 503);
  }

  let body;
  try { body = await request.json(); } catch (e) { return json({ error: "bad request", detail: 'body must be JSON: {"address":"G..."}' }, 400); }
  const address = String((body && body.address) || "").trim().toUpperCase();
  let destRaw = null;
  try { destRaw = strKeyToRaw(address); } catch (e) { destRaw = null; }
  if (!destRaw || address.length !== 56 || !address.startsWith("G")) {
    return json({ error: "bad address", detail: "that is not a valid Stellar public key (G..., 56 characters)" }, 400);
  }


  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  const hour = Math.floor(Date.now() / 3600000);

  /* The wallet and its trustline are checked before any slot is claimed. A caller told "wallet not
   * found" is being asked to come back with a funded account, and that second request must not find
   * the address's one drip already spent by the first. */
  const dest = await fetch(`${HORIZON}/accounts/${address}`).then((r) => (r.ok ? r.json() : null));
  if (!dest) {
    return json({ error: "wallet not found", detail: "that account is not on testnet yet; the page funds it with friendbot first" }, 409);
  }
  const [code, issuer] = configured.split(":");
  const line = (dest.balances || []).find((b) => b.asset_code === code && b.asset_issuer === issuer);
  if (!line) {
    return json({ error: "no trustline", detail: `add the trustline for ${configured} from the wallet first, then ask again` }, 409);
  }

  /* The faucet pays from its own account. An account that cannot cover the payment fails at Horizon
   * with op_underfunded, and the caller is told "send failed" about a wallet that is perfectly fine.
   * The balance is read first and said plainly, before any slot is claimed, so a caller who comes
   * back later still gets their one drip. */
  const faucetAccount = await fetch(`${HORIZON}/accounts/${FAUCET_PUBLIC}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!faucetAccount) {
    return json({ error: "faucet unreadable",
      detail: "the faucet's own account could not be read from Horizon, so nothing was sent and no drip was used. This is not a problem with your wallet; try again in a moment." }, 503);
  }
  const faucetLine = (faucetAccount.balances || []).find((b) => b.asset_code === code && b.asset_issuer === issuer);
  const faucetHolds = faucetLine ? Number(faucetLine.balance) : 0;
  if (!(faucetHolds >= Number(AMOUNT))) {
    return json({ error: "faucet empty",
      detail: `the faucet account holds ${faucetHolds.toFixed(7)} ${code} and pays ${AMOUNT} ${code} per address, so it cannot fund a wallet right now. Nothing is wrong with your wallet, and no drip was used: the demo faucet has to be topped up. Try again later.` }, 503);
  }

  /* Two limits stand between a caller and a payment: one address may be paid once, and one IP may
   * ask PER_IP_PER_HOUR times an hour. KV can only read and then write, so under simultaneous
   * requests both of those are advice rather than limits. When the D1 binding is present the slot
   * is claimed with a conditional insert, which is atomic: exactly one caller can win it. Without
   * the binding the KV path is kept, and the response says which path answered so the difference is
   * visible instead of implied. */
  let atomic = false;
  const addrKey = `faucet:addr:${address}`;
  const ipKey = `faucet:ip:${ip}:${hour}`;
  let used = 0;
  if (env.DB) {
    try {
      // The KV record is the history of this faucet before the limits moved to D1. An address that
      // was paid then must not be paid again just because the new table started empty: "once per
      // address" is only true if both stores are consulted.
      if (await env.USED.get(addrKey)) {
        return json({ error: "already sent", detail: "this address already received its test tokens" }, 429);
      }
      const now = new Date().toISOString();
      const claim = await env.DB.prepare(
        "INSERT INTO faucet_address(address, at) VALUES(?, ?) ON CONFLICT(address) DO NOTHING"
      ).bind(address, now).run();
      if (!claim || !claim.meta || claim.meta.changes !== 1) {
        return json({ error: "already sent", detail: "this address already received its test tokens" }, 429);
      }
      const ipRow = await env.DB.prepare(
        `INSERT INTO faucet_ip(ip_hour, n) VALUES(?, 1)
         ON CONFLICT(ip_hour) DO UPDATE SET n = n + 1 WHERE n < ?`
      ).bind(`${ip}:${hour}`, PER_IP_PER_HOUR).run();
      if (!ipRow || !ipRow.meta || ipRow.meta.changes !== 1) {
        // the address slot was claimed but this request is over the IP limit: give the slot back, so
        // a caller who is rate limited does not burn the address for everyone behind it
        await env.DB.prepare("DELETE FROM faucet_address WHERE address = ? AND at = ?").bind(address, now).run();
        return json({ error: "rate limited",
          detail: `at most ${PER_IP_PER_HOUR} requests per IP per hour; this IP's window resets at ${hourReset(hour)}` }, 429);
      }
      atomic = true;
    } catch (e) {
      return json({ error: "faucet limits unavailable",
        detail: "the D1 limits table could not be read; nothing was sent. The binding is present but its schema is not: apply migrations/0001_faucet_limits.sql." }, 503);
    }
  } else {
    if (await env.USED.get(addrKey)) {
      return json({ error: "already sent", detail: "this address already received its test tokens" }, 429);
    }
    used = Number((await env.USED.get(ipKey)) || "0");
    if (used >= PER_IP_PER_HOUR) {
      return json({ error: "rate limited",
          detail: `at most ${PER_IP_PER_HOUR} requests per IP per hour; this IP's window resets at ${hourReset(hour)}` }, 429);
    }
    await env.USED.put(addrKey, new Date().toISOString(), { expirationTtl: ADDRESS_TTL });
    await env.USED.put(ipKey, String(used + 1), { expirationTtl: IP_TTL });
  }

  try {
    const sent = await sendPayment({ secret: env.PFT_FAUCET_SECRET, publicKey: FAUCET_PUBLIC, destination: address, code, issuer, amount: AMOUNT });
    return json({ sent: AMOUNT, asset: configured, to: address, hash: sent.hash, ledger: sent.ledger,
      limits: atomic ? "claimed atomically in D1" : "claimed in KV, which cannot enforce these limits under simultaneous requests",
      explorer: `https://stellar.expert/explorer/testnet/tx/${sent.hash}` }, 200);
  } catch (e) {
    // a send that failed must not cost the caller the drip: give the slot back in whichever store
    // took it, so the retry the message asks for can actually succeed
    if (atomic) {
      try {
        await env.DB.prepare("DELETE FROM faucet_address WHERE address = ?").bind(address).run();
        await env.DB.prepare("UPDATE faucet_ip SET n = n - 1 WHERE ip_hour = ? AND n > 0").bind(`${ip}:${hour}`).run();
      } catch (e2) { /* the next request will say "already sent"; the message below still says what happened */ }
    } else {
      await env.USED.delete(addrKey);
      await env.USED.put(ipKey, String(used), { expirationTtl: IP_TTL });
    }
    return json({ error: "send failed", detail: String((e && e.message) || e).slice(0, 400) }, 502);
  }
}

export async function onRequestGet() {
  return json({ error: "method not allowed", detail: 'POST {"address":"G..."} to this endpoint' }, 405);
}
