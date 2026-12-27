/* The faucet's limits, checked with stand-in bindings.
 *
 * The live proof this replaces is impossible from here: it needs one address that is in the old KV
 * namespace and not in the new D1 table, and the KV key list is not readable from this environment.
 * So the two cases are driven directly against the handler with a fake KV, a fake D1 and a fake
 * Horizon, and the assertion is on the order the handler does things in:
 *
 *   1. KV says the address was paid  -> 429, and D1 is never asked to claim anything.
 *   2. KV is empty, D1 is empty      -> 200, and the address slot is claimed in D1.
 *
 * This is a code-level proof of the ordering, not a live one.
 */
import { randomBytes } from "node:crypto";
import { onRequestPost } from "../functions/api/faucet.js";

/* A seed made for this run, not a key kept in the repository.
 *
 * The handler only has to sign a transaction the fake Horizon accepts, so nothing here needs a fixed
 * key, and a private key committed to a public repository is a finding even when it is a throwaway.
 * The encoding is written out rather than imported: this check runs in the lint job, which installs
 * no packages, and a check that needs one is a check that fails for a reason of its own making.
 * A Stellar secret seed is strkey: version byte 18 << 3, the 32-byte seed, and a CRC16-XModem
 * checksum, all in RFC 4648 base32 without padding. */
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function base32(buf) {
  let bits = 0, value = 0, out = "";
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += BASE32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}
function crc16xmodem(buf) {
  let crc = 0;
  for (const byte of buf) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i += 1) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}
function randomSeed() {
  const payload = Buffer.concat([Buffer.from([18 << 3]), randomBytes(32)]);
  const crc = crc16xmodem(payload);
  return base32(Buffer.concat([payload, Buffer.from([crc & 0xff, (crc >> 8) & 0xff])]));
}
const SEED = randomSeed();
const DEST = "GAQCCIRDEQSSMJZIFEVCWLBNFYXTAMJSGM2DKNRXHA4TUOZ4HU7D6R3A";
const ISSUER = "GAXV423REMYNXMMT4RAZYRPE3MRBALCPOL24SHBDNXW2POCPXINMR7ZC";
// The faucet the handler pays from, copied from functions/api/faucet.js: the fake Horizon has to
// answer for the account the handler actually asks about, or every case reads "faucet empty".
const FAUCET = "GDG6VC3VFKK47JZKEK5RSU5FTIP2VVKJ7XCOQ4QUETAKJCXW56RURHMB";

function fakeKV(seed) {
  const store = { ...seed };
  return {
    store,
    async get(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    async put(k, v) { store[k] = v; },
    async delete(k) { delete store[k]; },
  };
}

function fakeD1(opts = {}) {
  const calls = [];
  let ipCount = opts.ipUsed || 0;
  const db = {
    calls,
    prepare(sql) {
      const statement = { sql, args: [] };
      return {
        bind(...args) { statement.args = args; return { run: async () => {
          calls.push(statement);
          if (/INSERT INTO faucet_address/i.test(sql)) {
            const seen = calls.filter((c) => /INSERT INTO faucet_address/i.test(c.sql));
            // the second insert of the same address changes nothing, like the real constraint
            return { meta: { changes: seen.length === 1 ? 1 : 0 } };
          }
          if (/INSERT INTO faucet_ip/i.test(sql)) {
            // the conditional insert: it only counts while the hour is under the limit
            const limit = Number(args[1]);
            if (ipCount >= limit) return { meta: { changes: 0 } };
            ipCount += 1;
            return { meta: { changes: 1 } };
          }
          return { meta: { changes: 1 } };
        } }; },
      };
    },
  };
  return db;
}

function fakeFetch(faucetBalance = "100.0000000") {
  return async (url, options = {}) => {
    if (String(url).includes("/transactions") && options.method === "POST") {
      return { ok: true, json: async () => ({ hash: "deadbeef", ledger: 1 }) };
    }
    if (String(url).includes("/accounts/")) {
      // the destination has a trustline; the faucet's own account holds whatever this test says
      const isFaucet = String(url).includes(FAUCET);
      return { ok: true, json: async () => ({ sequence: "1", balances: [
        { asset_code: "PFT", asset_issuer: ISSUER, balance: isFaucet ? faucetBalance : "0.0000000", limit: "1000000.0000000" },
      ] }) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
}

function request(address) {
  return { json: async () => ({ address }), headers: { get: () => "203.0.113.7" } };
}

const env = (kv, db) => ({
  ASSET: `PFT:${ISSUER}`,
  PFT_FAUCET_SECRET: SEED,
  USED: kv,
  DB: db,
});

let failures = 0;
const check = (ok, label, detail) => {
  console.log((ok ? "PASS " : "FAIL ") + label + (detail ? " — " + detail : ""));
  if (!ok) failures += 1;
};

const originalFetch = globalThis.fetch;
globalThis.fetch = fakeFetch();

try {
  // 1. the address is in the old KV namespace: refuse, and do not touch D1
  {
    const kv = fakeKV({ [`faucet:addr:${DEST}`]: "2026-12-26T10:20:00.000Z" });
    const db = fakeD1();
    const res = await onRequestPost({ request: request(DEST), env: env(kv, db) });
    const body = await res.json();
    check(res.status === 429, "KV says this address was paid: 429", `status ${res.status} ${body.error || ""}`);
    check(db.calls.length === 0, "and D1 was never asked to claim the slot", `${db.calls.length} statement(s)`);
  }

  // 2. neither store knows the address: claim the slot in D1 and send
  {
    const kv = fakeKV({});
    const db = fakeD1();
    const res = await onRequestPost({ request: request(DEST), env: env(kv, db) });
    const body = await res.json();
    check(res.status === 200, "KV empty and D1 empty: 200", `status ${res.status} ${body.error || ""}`);
    check(db.calls.some((c) => /INSERT INTO faucet_address/i.test(c.sql)), "and the address slot was claimed in D1");
    check(body.limits === "claimed atomically in D1", "and the response says which store answered", String(body.limits));
  }
  // 3. the faucet's own account cannot cover a drip: say so, and do not spend the address's slot
  {
    const kv = fakeKV({});
    const db = fakeD1();
    globalThis.fetch = fakeFetch("0.0500000");
    const res = await onRequestPost({ request: request(DEST), env: env(kv, db) });
    const body = await res.json();
    check(res.status === 503, "the faucet holds less than one drip: 503", `status ${res.status} ${body.error || ""}`);
    check(body.error === "faucet empty", "and the error names the faucet, not the wallet", String(body.error));
    check(/holds 0\.0500000 PFT and pays 0\.5000000 PFT/.test(String(body.detail)), "and says how much it holds and how much it pays");
    check(db.calls.length === 0, "and no address slot was claimed", `${db.calls.length} statement(s)`);
  }
  // 4. this IP has already had its hourly allowance: refuse, give the address slot back, send nothing
  {
    const kv = fakeKV({});
    const db = fakeD1({ ipUsed: 20 });
    let sent = 0;
    const inner = fakeFetch();
    globalThis.fetch = async (url, options = {}) => {
      if (String(url).includes("/transactions") && options.method === "POST") sent += 1;
      return inner(url, options);
    };
    const res = await onRequestPost({ request: request(DEST), env: env(kv, db) });
    const body = await res.json();
    check(res.status === 429, "the IP is at its hourly limit: 429", `status ${res.status} ${body.error || ""}`);
    check(body.error === "rate limited", "and the error names the limit, not the wallet", String(body.error));
    check(/at most 20 requests per IP per hour/.test(String(body.detail)), "and says the limit in words", String(body.detail));
    check(db.calls.some((c) => /DELETE FROM faucet_address/i.test(c.sql)), "and the address slot it took is given back");
    check(sent === 0, "and nothing was sent", `${sent} transaction(s)`);
  }
} finally {
  globalThis.fetch = originalFetch;
}

console.log(failures === 0 ? "faucet checks: all passed" : `faucet checks: ${failures} failed`);
process.exit(failures === 0 ? 0 : 1);
