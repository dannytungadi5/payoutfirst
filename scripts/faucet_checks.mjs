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
import { onRequestPost } from "../functions/api/faucet.js";

const SEED = "SAAACAQDAQCQMBYIBEFAWDANBYHRAEISCMKBKFQXDAMRUGY4DUPB6NKI";
const DEST = "GAQCCIRDEQSSMJZIFEVCWLBNFYXTAMJSGM2DKNRXHA4TUOZ4HU7D6R3A";
const ISSUER = "GD6HDZQPEQOQZHOCALTMB5OIDESNW5HQHQQC3W6DIIZHMUI6FZA7SPJZ";

function fakeKV(seed) {
  const store = { ...seed };
  return {
    store,
    async get(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    async put(k, v) { store[k] = v; },
    async delete(k) { delete store[k]; },
  };
}

function fakeD1() {
  const calls = [];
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
          return { meta: { changes: 1 } };
        } }; },
      };
    },
  };
  return db;
}

function fakeFetch() {
  return async (url, options = {}) => {
    if (String(url).includes("/transactions") && options.method === "POST") {
      return { ok: true, json: async () => ({ hash: "deadbeef", ledger: 1 }) };
    }
    if (String(url).includes("/accounts/")) {
      return { ok: true, json: async () => ({ sequence: "1", balances: [{ asset_code: "PFT", asset_issuer: ISSUER }] }) };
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
} finally {
  globalThis.fetch = originalFetch;
}

console.log(failures === 0 ? "faucet checks: all passed" : `faucet checks: ${failures} failed`);
process.exit(failures === 0 ? 0 : 1);
