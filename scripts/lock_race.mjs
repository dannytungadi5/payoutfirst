/* Jalur B - the lock race, made on purpose.
 *
 * The escrow numbers a payment from a counter in its own instance storage, so `lock` writes
 * `Escrow(counter + 1)` as the counter stands when the transaction executes. A footprint is a
 * promise about that key, and a simulation only sees the counter it ran against. Two locks
 * simulated against the same counter, sent one after the other, therefore disagree with the ledger
 * on the second one, and the host refuses the write.
 *
 * This script does that twice:
 *
 *   1. the sequence staging/pf-peer.js used before this round - prepare (simulate) both, send one,
 *      then finish and send the other. The second one is expected to trap, and the trap is printed.
 *   2. the sequence the page uses now, through staging/pf-peer.js's own submitLock: the entries are
 *      placed first, the footprint comes from a simulation of the envelope that will be signed, and
 *      a lock that still loses the race is simulated again once and reported.
 *
 * Both phases run against the deployed testnet escrow with real transactions and real fees.
 *
 *   node scripts/lock_race.mjs
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import * as S from "@stellar/stellar-sdk";

const RPC = "https://soroban-testnet.stellar.org";
const HORIZON = "https://horizon-testnet.stellar.org";
const PASS = S.Networks.TESTNET;
const SITE = process.env.PAYOUTFIRST_SITE || "https://payoutfirst.pages.dev";
const WALLETS = process.env.PAYOUTFIRST_RACE_WALLETS || path.join(os.tmpdir(), "lock-race-wallets.json");
const server = new S.rpc.Server(RPC);

/* This script needs no account file, so it runs in a clean clone: it makes three wallets of its own
 * (two senders and one recipient) and funds each one the way the pages fund a wallet - friendbot for
 * XLM, a trustline for the token, then this build's own faucet for the token itself. The wallets are
 * kept in /tmp so a second run reuses them instead of asking the faucet again, which pays each address
 * once. Nothing here holds a secret that matters: they are testnet demo keys. */
const manifest = JSON.parse(fs.readFileSync(new URL("../evidence/testnet-state-manifest.json", import.meta.url).pathname));
const escrow = manifest.escrow_contract.id;
const token = manifest.token_contract.id;
const issuerPublic = (manifest.token_contract && manifest.token_contract.issuer)
  || "GAXV423REMYNXMMT4RAZYRPE3MRBALCPOL24SHBDNXW2POCPXINMR7ZC";
const PFT = new S.Asset("PFT", issuerPublic);

const made = {};
const keypair = (name) => {
  if (!made[name]) throw new Error("no wallet named " + name + " yet: run ensureWallets() first");
  return made[name];
};

const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
async function horizonAccount(pk) {
  for (let i = 0; i < 20; i++) {
    const res = await fetch(`${HORIZON}/accounts/${pk}`);
    if (res.ok) return res.json();
    if (i === 19) return null;
    await sleepMs(1500);
  }
  return null;
}

async function submitClassic(tx, signer) {
  tx.sign(signer);
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR") throw new Error("the network refused a funding transaction: " + JSON.stringify(sent.errorResult || {}));
  for (let i = 0; i < 30; i++) {
    const got = await server.getTransaction(sent.hash);
    if (got.status !== "NOT_FOUND") {
      if (got.status !== "SUCCESS") throw new Error("a funding transaction failed: " + sent.hash);
      return sent.hash;
    }
    await sleepMs(1000);
  }
  throw new Error("a funding transaction never came back: " + sent.hash);
}

async function fundWallet(kp) {
  const pk = kp.publicKey();
  let acct = await horizonAccount(pk);
  if (!acct) {
    await fetch(`https://friendbot.stellar.org/?addr=${pk}`);
    acct = await horizonAccount(pk);
    if (!acct) throw new Error("friendbot did not fund " + pk);
  }
  if (!(acct.balances || []).some((b) => b.asset_code === "PFT")) {
    const source = await server.getAccount(pk);
    const tx = new S.TransactionBuilder(source, { fee: S.BASE_FEE, networkPassphrase: PASS })
      .addOperation(S.Operation.changeTrust({ asset: PFT, limit: "1000000" })).setTimeout(180).build();
    await submitClassic(tx, kp);
  }
  const held = (await horizonAccount(pk)).balances.find((b) => b.asset_code === "PFT");
  if (!held || Number(held.balance) < 0.2) {
    // the site's own faucet: one drip per address, so a wallet that already had one is not asked again
    const res = await fetch(`${SITE}/api/faucet`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ address: pk }),
    });
    const body = await res.text();
    if (!res.ok) throw new Error(`the faucet refused ${pk}: ${res.status} ${body.slice(0, 200)}`);
    await sleepMs(4000);
  }
  const after = (await horizonAccount(pk)).balances.find((b) => b.asset_code === "PFT");
  if (!after || Number(after.balance) < 0.15) throw new Error("wallet " + pk + " holds no token after funding");
  return kp;
}

async function ensureWallets() {
  let held = null;
  try { held = JSON.parse(fs.readFileSync(WALLETS, "utf8")); } catch (e) { held = null; }
  for (const name of ["sender", "second", "recipient"]) {
    const secret = held && held[name];
    made[name] = secret ? S.Keypair.fromSecret(secret) : S.Keypair.random();
  }
  fs.writeFileSync(WALLETS, JSON.stringify(Object.fromEntries(Object.entries(made).map(([k, v]) => [k, v.secret()])), null, 2), { mode: 0o600 });
  for (const name of ["sender", "second", "recipient"]) await fundWallet(made[name]);
  return made;
}

const recipient = () => made.recipient;
const dest = () => made.recipient.publicKey();

const addr = (a) => S.nativeToScVal(String(a), { type: "address" });
const i128 = (v) => S.nativeToScVal(BigInt(v), { type: "i128" });
const u64 = (v) => S.nativeToScVal(BigInt(v), { type: "u64" });
const sym = (s) => S.nativeToScVal(String(s), { type: "symbol" });
const b32 = (hex) => S.xdr.ScVal.scvBytes(Buffer.from(hex, "hex"));
const legsVal = (legs) =>
  S.xdr.ScVal.scvVec(
    legs.map(([to, bps, min]) =>
      S.xdr.ScVal.scvMap([
        new S.xdr.ScMapEntry({ key: sym("bps"), val: S.nativeToScVal(Number(bps), { type: "u32" }) }),
        new S.xdr.ScMapEntry({ key: sym("min_net"), val: i128(min) }),
        new S.xdr.ScMapEntry({ key: sym("to"), val: addr(to) }),
      ])
    )
  );

const qhash = (seed) => crypto.createHash("sha256").update("payoutfirst-race/" + seed).digest("hex");
const entryAddress = (entry) => {
  const creds = entry && entry.credentials;
  const node = creds && (creds.address || creds.addressV2);
  if (!node || !node.address) return null;
  return S.Address.fromScAddress(node.address).toString();
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitTx(hash) {
  for (let i = 0; i < 40; i++) {
    const res = await server.getTransaction(hash);
    if (res.status !== "NOT_FOUND") return res;
    await sleep(1000);
  }
  return null;
}

/* The host's own words, read out of the diagnostic events: the strings sit in those bytes verbatim. */
const diagText = (list) => (list || []).map((b) => Buffer.from(String(b), "base64").toString("binary")).join(" ");
const trapSentence = (text) => {
  const m = /trying to access contract data key outside of the footprint/.exec(text);
  if (m) return m[0];
  const p = /escalating error to VM trap from failed host function call: \w+/.exec(text);
  return p ? p[0] : null;
};

async function sendAndRead(tx) {
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR") return { hash: sent.hash, status: "REJECTED", error: JSON.stringify(sent.errorResult || {}) };
  const done = await waitTx(sent.hash);
  const text = diagText(done && done.diagnosticEventsXdr);
  return { hash: sent.hash, status: done && done.status, ledger: done && done.ledger, trap: trapSentence(text) };
}

async function nextId() {
  const contract = new S.Contract(escrow);
  const account = await server.getAccount(keypair("sender").publicKey());
  const tx = new S.TransactionBuilder(account, { fee: S.BASE_FEE, networkPassphrase: PASS })
    .addOperation(contract.call("count")).setTimeout(60).build();
  const sim = await server.simulateTransaction(tx);
  return Number(S.scValToNative(sim.result.retval));
}

/* ------------------------------------------------------------------- the locks */

function lockArgs({ senderPk, net, payoutId, seed }) {
  return [
    addr(senderPk), addr(recipient().publicKey()), addr(token), i128(net), sym("bank"), b32(qhash(seed)),
    u64(Math.floor(Date.now() / 1000) + 1800), legsVal([[dest(), 10000, 0]]), addr(dest()), i128(0), u64(payoutId),
  ];
}

/* The recipient's own authorization entry for this lock, signed by the recipient key: the same thing
 * the receive page hands the sender. */
async function recipientEntryFor(args, senderKp) {
  const contract = new S.Contract(escrow);
  const source = await server.getAccount(senderKp.publicKey());
  const tx = new S.TransactionBuilder(source, { fee: S.BASE_FEE, networkPassphrase: PASS })
    .addOperation(contract.call("lock", ...args)).setTimeout(180).build();
  const sim = await server.simulateTransaction(tx);
  const wanted = (sim.result && sim.result.auth) || [];
  const mine = wanted.find((e) => entryAddress(e) === recipient().publicKey());
  if (!mine) throw new Error("the simulation did not ask for the recipient's signature: " + String(sim.error || "no error given").slice(0, 200));
  const head = await server.getLatestLedger();
  return S.authorizeEntry(mine, recipient(), head.sequence + 720, PASS);
}

/* Exactly the sequence the page used before this round: prepare (simulate) first, sign afterwards. */
async function prepareOld(args, senderKp) {
  const contract = new S.Contract(escrow);
  const source = await server.getAccount(senderKp.publicKey());
  const tx = new S.TransactionBuilder(source, { fee: S.BASE_FEE, networkPassphrase: PASS })
    .addOperation(contract.call("lock", ...args)).setTimeout(180).build();
  return server.prepareTransaction(tx);
}

/* The old code's own last step before signing: the recipient's signature carries a nonce, and the
 * host only lets a transaction touch nonce keys its footprint declares. Copied from the sequence this
 * page used before the fix, so phase 1 reproduces that sequence and not a different one. */
function coverNonce(prepared, address, nonce) {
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
  if (!list.some((k) => { try { return enc(k) === wanted; } catch (e) { return false; } })) list.push(key);
  return S.TransactionBuilder.fromXDR(envelope.toXDR("base64"), PASS);
}

function entryNonce(entry) {
  const node = entry && entry.credentials && (entry.credentials.address || entry.credentials.addressV2);
  return node && node.nonce !== undefined ? node.nonce : null;
}

async function finishOld(prepared, senderKp, recipientEntry) {
  const head = await server.getLatestLedger();
  const op = prepared.operations[0];
  for (let i = 0; i < (op.auth || []).length; i++) {
    const who = entryAddress(op.auth[i]);
    if (who === recipient().publicKey()) op.auth[i] = recipientEntry;
    else if (who === senderKp.publicKey()) op.auth[i] = await S.authorizeEntry(op.auth[i], senderKp, head.sequence + 720, PASS);
  }
  const covered = coverNonce(prepared, recipient().publicKey(), entryNonce(recipientEntry));
  const out = covered || prepared;
  out.sign(senderKp);
  return sendAndRead(out);
}

/* The page's own function, imported from staging/pf-peer.js so this is the shipped code and not a
 * second copy of it. */
async function loadPageModule() {
  // the modules are copied into a temporary directory of this machine's own, not into a fixed /tmp
  // path: a checkout on any machine, and any OS, can run this without a directory that already exists
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pf-race-"));
  const rewrite = (from, to) => {
    // the staging files come from this checkout, wherever it is: a fixed /tmp path only works on
    // the machine that wrote it
    let src = fs.readFileSync(new URL(`../staging/${from}`, import.meta.url), "utf8");
    src = src.replace(/from "\.\/pf-errors\.js"/g, 'from "./pf-errors.mjs"')
             .replace(/from "\.\/pf-units\.js"/g, 'from "./pf-units.mjs"');
    fs.writeFileSync(`${dir}/${to}`, src);
  };
  rewrite("pf-errors.js", "pf-errors.mjs");
  rewrite("pf-units.js", "pf-units.mjs");
  rewrite("pf-peer.js", "pf-peer.mjs");
  globalThis.StellarSdk = S;
  return import(`${dir}/pf-peer.mjs`);
}

/* ------------------------------------------------------------------------ run */

const NET = 1_000_000;          // 0.1 PFT, the demo's own amount
const results = [];

async function phaseOld(secondKp) {
  console.log("\n== phase 1: the sequence this page used before the fix");
  const before = await nextId();
  const a = lockArgs({ senderPk: keypair("sender").publicKey(), net: NET, payoutId: 9_100_000 + (Date.now() % 100_000), seed: "old-a-" + Date.now() });
  const b = lockArgs({ senderPk: secondKp.publicKey(), net: NET, payoutId: 9_100_000 + (Date.now() % 100_000) + 1, seed: "old-b-" + Date.now() });
  const [entryA, entryB] = await Promise.all([recipientEntryFor(a, keypair("sender")), recipientEntryFor(b, secondKp)]);
  // both footprints are built against the same counter, before either is sent
  const [prepA, prepB] = await Promise.all([prepareOld(a, keypair("sender")), prepareOld(b, secondKp)]);
  console.log(`   counter before either lock: ${before}`);
  const first = await finishOld(prepA, keypair("sender"), entryA);
  console.log(`   first  lock: ${first.status} ledger ${first.ledger || "-"} ${first.hash}`);
  const second = await finishOld(prepB, secondKp, entryB);
  console.log(`   second lock: ${second.status} ledger ${second.ledger || "-"} ${second.hash}`);
  if (second.trap) console.log(`   second lock's trap: "${second.trap}"`);
  console.log(`   counter after: ${await nextId()}`);
  results.push({ phase: "before fix", first: first.status, second: second.status, trap: second.trap || null });
}

async function phaseNew(secondKp, rounds) {
  console.log("\n== phase 2: the same two locks through the page's submitLock");
  const PF = await loadPageModule();
  for (let round = 1; round <= rounds; round++) {
    const senders = [keypair("sender"), secondKp];
    const locks = senders.map((kp, i) => {
      const args = lockArgs({ senderPk: kp.publicKey(), net: NET, payoutId: 9_300_000 + (Date.now() % 100_000) + round * 10 + i, seed: `new-${round}-${i}-` + Date.now() });
      return (async () => {
        const entry = await recipientEntryFor(args, kp);
        const first = await PF.submitLock({ args, recipientEntry: entry, senderKeypair: kp })
          .then((res) => ({ ok: true, hash: res.hash }))
          .catch((e) => ({ ok: false, race: !!e.footprintRace, error: String(e.message || e).slice(0, 200), hash: e.hash || null }));
        if (first.ok) return { landed: "first attempt", hash: first.hash };
        if (!first.race) return { landed: null, stopped: "failed, not a race", error: first.error };
        // the reader presses "simulate and sign again": nothing above sent a second transaction
        const second = await PF.signLockAgain({ args, recipientEntry: entry, senderKeypair: kp })
          .then((res) => ({ ok: true, hash: res.hash }))
          .catch((e) => ({ ok: false, error: String(e.message || e).slice(0, 200) }));
        return second.ok
          ? { landed: "after the button", hash: second.hash, stopped: "stopped with the race message and sent nothing", failedTx: first.hash }
          : { landed: null, stopped: "stopped, and the button press also failed", error: second.error };
      })();
    });
    const out = await Promise.all(locks);
    for (const [i, o] of out.entries()) {
      if (o.landed) console.log(`   round ${round} lock ${i + 1}: SUCCESS ${o.hash} (${o.landed})${o.stopped ? " · " + o.stopped : ""}`);
      else console.log(`   round ${round} lock ${i + 1}: NOT LANDED · ${o.stopped}${o.error ? " · " + o.error : ""}`);
    }
    results.push({ phase: "after fix", round, locks: out });
  }
}

await ensureWallets();
const secondKp = made.second;
console.log("escrow", escrow, "· token", token);
console.log("second sender", secondKp.publicKey(), "(funded, PFT held)");
const phases = (process.env.RACE_PHASES || "old,new").split(",");
if (phases.includes("old")) await phaseOld(secondKp);
if (phases.includes("new")) await phaseNew(secondKp, Number(process.env.RACE_ROUNDS || 2));
fs.writeFileSync("/tmp/lock-race-results.json", JSON.stringify(results, null, 2));
console.log("\nwritten /tmp/lock-race-results.json");
