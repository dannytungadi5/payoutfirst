// Checks the receipts the receipt page plants in itself, offline and without a browser.
//
// The page carries four samples and one button each. A sample is only worth having if it does what
// its button says: the "valid v2" one has to verify, the "tampered" one has to fail for the reason
// the page gives, and the v1 one has to be refused for its version rather than for its signature.
// One of these was wrong for two releases - a v2 sample whose escrow field had been rewritten
// without re-signing, so the button promising a valid receipt showed INVALID - and nothing caught
// it, because nothing checked the samples themselves.
//
// Reads staging/receipt.js, takes the canonicalization and the signature check the page uses, and
// reports. No network, no browser.
import { readFileSync } from "node:fs";
import { createPublicKey, verify as cryptoVerify } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = readFileSync(join(ROOT, "staging", "receipt.js"), "utf8");
const CANONICAL_ESCROW = "CA7HPFOADHANYKL2W5KWGRD57VMRAATDMWA4SNM77UCS6R54ZTUMQWMP";

let failures = 0;
const check = (ok, label, detail) => {
  console.log((ok ? "PASS " : "FAIL ") + label + (detail ? " — " + detail : ""));
  if (!ok) failures += 1;
};

// the page's own canonicalization: keys sorted, no whitespace
function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map((k) => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
  }
  return JSON.stringify(value);
}

// one sample out of the page: `const NAME = { ... };` where the body is plain JSON
function sample(name) {
  const start = SOURCE.indexOf(`const ${name} = `);
  if (start < 0) throw new Error(`${name} is not in staging/receipt.js`);
  let i = SOURCE.indexOf("{", start);
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let j = i; j < SOURCE.length; j += 1) {
    const ch = SOURCE[j];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return JSON.parse(SOURCE.slice(i, j + 1));
    }
  }
  throw new Error(`${name} does not close`);
}

function signatureVerifies(receipt) {
  const keyBytes = Buffer.from(receipt.signer_public_key, "hex");
  const key = createPublicKey({ key: { kty: "EC", crv: "P-256", x: keyBytes.subarray(1, 33).toString("base64url"), y: keyBytes.subarray(33, 65).toString("base64url") }, format: "jwk" });
  const data = Buffer.from(canonical(receipt.payload), "utf8");
  const signature = Buffer.from(receipt.signature, "hex");
  try {
    return cryptoVerify("sha256", data, { key, dsaEncoding: "ieee-p1363" }, signature);
  } catch (e) {
    return false;
  }
}

const valid = sample("VALID_RECEIPT");
const tampered = sample("TAMPERED_RECEIPT");
const v1 = sample("V1_RECEIPT");
const judge = sample("JUDGE_RECEIPT");

// 1. the button that promises a valid v2 receipt
check(valid.payload && valid.payload.kind === "payoutfirst.receipt.v2",
  "the valid sample is a v2 receipt", valid.payload && valid.payload.kind);
check(valid.payload && valid.payload.escrow === CANONICAL_ESCROW,
  "the valid sample names this build's escrow", valid.payload && valid.payload.escrow);
check(signatureVerifies(valid),
  "the valid sample's signature verifies over its payload",
  "button: Try a valid v2 receipt");
check(!!(valid.payload && valid.payload.asset && valid.payload.token && valid.payload.settlement_kind && valid.payload.settlement_tx),
  "the valid sample binds the asset, the token and the settlement");
check(!!(valid.payload && valid.payload.payout_id), "the valid sample carries the payout id it was signed over");

// 2. the button that promises a tampered receipt
const changed = Object.keys(valid.payload).filter((k) => canonical(valid.payload[k]) !== canonical(tampered.payload && tampered.payload[k]));
check(changed.length === 1, "the tampered sample differs from the valid one in exactly one field", changed.join(","));
check(!signatureVerifies(tampered), "the tampered sample's signature does not verify", "button: Try a tampered one");
check(tampered.signature === valid.signature,
  "the tampered sample keeps the original signature, so the failure is the edit and not a new key");

// 3. the button that loads a v1 receipt: it has to be refused for its version, not its signature
check(v1.payload && v1.payload.kind === "payoutfirst.receipt.v1", "the v1 sample is a v1 receipt");
check(!v1.payload.asset && !v1.payload.settlement_kind && !v1.payload.settlement_tx,
  "the v1 sample names neither the asset nor the settlement, which is why it cannot be tied to the chain");
check(/payoutfirst\.receipt\.v1\\?"\. This page reads payoutfirst\.receipt\.v2/.test(SOURCE),
  "the page refuses a v1 receipt by name, with the verifier's sentence");

// 4. the chain receipt carries no signature and is a payment this escrow can answer
check(judge.kind === "payoutfirst.receipt.chain.v1" && !judge.signature,
  "JUDGE_RECEIPT is a chain receipt with no signature", judge.kind);
check(judge.escrow === CANONICAL_ESCROW, "JUDGE_RECEIPT names this build's escrow");

// 5. a sample's ledger has to be one this escrow could have written. Both broken samples found on
// this page were earlier-deployment records with the escrow field rewritten: their signatures and
// their ledgers gave them away, and this is the ledger half of that check.
// The cutoff is the earliest ledger this build's own evidence names, read from the manifest instead of
// typed here: a fixed number drifts away from the evidence it is meant to describe, and the whole point
// of the check is that a sample cannot settle before this escrow's own transactions do.
const MANIFEST = JSON.parse(readFileSync(join(ROOT, "evidence", "testnet-state-manifest.json"), "utf8"));
const ESCROW_FIRST_LEDGER = Math.min(...MANIFEST.transactions.map((t) => Number(t.ledger)));
check(Number(judge.settlement_ledger) >= ESCROW_FIRST_LEDGER,
  "the chain sample settles after this escrow existed", "ledger " + judge.settlement_ledger);
check(Number(valid.payload.settlement_ledger) >= ESCROW_FIRST_LEDGER,
  "the valid sample settles after this escrow existed", "ledger " + valid.payload.settlement_ledger);

if (failures) {
  console.log(`samples checks: ${failures} failed`);
  process.exit(1);
}
console.log("samples checks: all passed");
