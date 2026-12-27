/* Jalur B - the seven testnet proofs, driven with the same authorization-entry path the pages use.
 *
 * A lock is signed by both parties, so the transaction is prepared (simulated) first and then each
 * auth entry the holder has a key for is signed before the envelope is signed and sent. Claim and
 * reclaim need one signer, and go through the same path.
 *
 *   node scripts/b_flows.mjs            run every flow that is not recorded yet
 */
import fs from "node:fs";
import crypto from "node:crypto";
import * as S from "@stellar/stellar-sdk";

const RPC = "https://soroban-testnet.stellar.org";
const HORIZON = "https://horizon-testnet.stellar.org";
const PASS = S.Networks.TESTNET;
const KEYS = process.env.PAYOUTFIRST_KEYS || "/downloads/payoutfirst-escrow-accounts-25dec2026.json";
const STATE = process.env.PAYOUTFIRST_B_STATE || "/tmp/payoutfirst-b-state.json";
const EVIDENCE = new URL("../evidence/b-net-floor.json", import.meta.url).pathname;
const server = new S.rpc.Server(RPC);

const keys = Object.fromEntries(JSON.parse(fs.readFileSync(KEYS)).accounts.map((a) => [a.name, a]));
const keypair = (name) => S.Keypair.fromSecret(keys[name].secret_key);
const state = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE)) : {};
const escrow = state.escrow;
const token = state.token;

const qhash = (seed) => crypto.createHash("sha256").update("payoutfirst-b/" + seed).digest("hex");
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

function entryAddress(entry) {
  const creds = entry && entry.credentials;
  const node = creds && (creds.address || creds.addressV2);
  if (!node || !node.address) return null;
  return S.Address.fromScAddress(node.address).toString();
}

async function waitTx(hash) {
  for (let i = 0; i < 40; i++) {
    const res = await server.getTransaction(hash);
    if (res.status !== "NOT_FOUND") return res;
    await new Promise((r) => setTimeout(r, 1000));
  }
  return null;
}

async function invoke(fn, args, { source, signers = [], send = true }) {
  const contract = new S.Contract(escrow);
  const account = await server.getAccount(source.publicKey());
  const tx = new S.TransactionBuilder(account, { fee: S.BASE_FEE, networkPassphrase: PASS })
    .addOperation(contract.call(fn, ...args))
    .setTimeout(180)
    .build();
  let prepared;
  try {
    prepared = await server.prepareTransaction(tx);
  } catch (e) {
    return { ok: false, stage: "simulation", error: String(e.message || e).slice(0, 400) };
  }
  const head = await server.getLatestLedger();
  const op = prepared.operations[0];
  const held = Object.fromEntries(signers.map((kp) => [kp.publicKey(), kp]));
  for (let i = 0; i < (op.auth || []).length; i++) {
    const who = entryAddress(op.auth[i]);
    if (who && held[who]) op.auth[i] = await S.authorizeEntry(op.auth[i], held[who], head.sequence + 720, PASS);
  }
  prepared.sign(source);
  let sent;
  try {
    sent = await server.sendTransaction(prepared);
  } catch (e) {
    return { ok: false, stage: "send", error: String(e.message || e).slice(0, 400) };
  }
  if (sent.status === "ERROR") return { ok: false, stage: "send", error: JSON.stringify(sent.errorResult || sent).slice(0, 400), hash: sent.hash };
  const done = await waitTx(sent.hash);
  return {
    ok: !!(done && done.status === "SUCCESS"),
    hash: sent.hash,
    ledger: done && done.ledger,
    status: done && done.status,
    error: done && done.status !== "SUCCESS" ? JSON.stringify(done.resultXdr || "").slice(0, 200) : undefined,
  };
}

async function txRecord(hash) {
  if (!hash) return null;
  const res = await fetch(`${HORIZON}/transactions/${hash}`);
  if (!res.ok) return { hash, note: "not on Horizon" };
  const r = await res.json();
  return { hash: r.hash, ledger: r.ledger, successful: r.successful, created_at: r.created_at,
           explorer: "https://stellar.expert/explorer/testnet/tx/" + r.hash };
}

const save = () => {
  fs.writeFileSync(STATE, JSON.stringify(state, null, 2));
  const evidence = JSON.parse(fs.readFileSync(EVIDENCE));
  evidence.flows = state.flows || {};
  fs.writeFileSync(EVIDENCE, JSON.stringify(evidence, null, 2));
};

async function lockFlow(name, { channel, net, bps, floor, payoutId, legs, deadline, claimIt = true }) {
  if (state.flows && state.flows[name]) return state.flows[name];
  const sender = keypair("sender"), recipient = keypair("recipient");
  const dest = keys["payout-destination"].public_key;
  const deadlineAt = deadline || Math.floor(Date.now() / 1000) + 3600;
  const seed = name + "-lock";
  const res = await invoke(
    "lock",
    [addr(sender.publicKey()), addr(recipient.publicKey()), addr(token), i128(net), sym(channel), b32(qhash(seed)),
     u64(deadlineAt), legsVal(legs), addr(dest), i128(floor), u64(payoutId)],
    { source: sender, signers: [sender, recipient] }
  );
  const entry = { channel, net, floor, payout_id: payoutId,
    legs: legs.map(([to, b, m]) => ({ to, bps: b, min_net: m })), quote_hash: qhash(seed), deadline: deadlineAt,
    lock: await txRecord(res.hash), lock_ok: res.ok, lock_error: res.error };
  state.flows = state.flows || {};
  state.flows[name] = entry;
  save();
  if (!res.ok) { console.log(name, "lock failed:", res.error); return entry; }
  const count = await server.getContractData(escrow, S.xdr.ScVal.scvLedgerKeyContractInstance());
  entry.payment_id = Number((await readCount()));
  if (claimIt) {
    const fee = (BigInt(net) * BigInt(bps)) / 10000n;
    const claim = await invoke(
      "claim_to",
      [u64(entry.payment_id), addr(dest), b32(qhash(seed)), i128(net), i128(fee), u64(deadlineAt),
       legsVal(legs), addr(token), u64(payoutId)],
      { source: recipient, signers: [recipient] }
    );
    entry.fee = Number(fee);
    entry.claim = await txRecord(claim.hash);
    entry.claim_ok = claim.ok;
    entry.claim_error = claim.error;
  }
  save();
  console.log(name, "lock", res.ok, "claim", entry.claim_ok ?? "-", entry.lock && entry.lock.hash, entry.claim && entry.claim.hash);
  return entry;
}

async function readCount() {
  const contract = new S.Contract(escrow);
  const account = await server.getAccount(keys.sender.public_key);
  const tx = new S.TransactionBuilder(account, { fee: S.BASE_FEE, networkPassphrase: PASS })
    .addOperation(contract.call("count")).setTimeout(60).build();
  const sim = await server.simulateTransaction(tx);
  return S.scValToNative(sim.result.retval);
}

async function claimExisting() {
  const recipient = keypair("recipient");
  const dest = keys["payout-destination"].public_key;
  for (const [name, entry] of Object.entries(state.flows || {})) {
    if (entry.claim || !entry.lock_ok || !entry.payment_id) continue;
    const bps = { bank: 125, cash: 225, usdc: 25 }[entry.channel];
    const fee = (BigInt(entry.net) * BigInt(bps)) / 10000n;
    const res = await invoke(
      "claim_to",
      [u64(entry.payment_id), addr(dest), b32(entry.quote_hash), i128(entry.net), i128(fee),
       u64(entry.deadline), legsVal(entry.legs.map((l) => [l.to, l.bps, l.min_net])), addr(token), u64(entry.payout_id)],
      { source: recipient, signers: [recipient] }
    );
    entry.fee = Number(fee);
    entry.claim = await txRecord(res.hash);
    entry.claim_ok = res.ok;
    entry.claim_error = res.error;
    save();
    console.log("claim", name, res.ok, entry.claim && entry.claim.hash, res.error || "");
  }
}

async function refusalFloor() {
  if (state.flows.floor_refusal) return;
  const sender = keypair("sender"), recipient = keypair("recipient");
  const dest = keys["payout-destination"].public_key;
  const deadlineAt = Math.floor(Date.now() / 1000) + 3600;
  const res = await invoke("lock",
    [addr(sender.publicKey()), addr(recipient.publicKey()), addr(token), i128(100_000_000), sym("bank"),
     b32(qhash("floor-refusal")), u64(deadlineAt), legsVal([[dest, 10000, 0]]), addr(dest),
     i128(150_000_000), u64(106)],
    { source: sender, signers: [sender, recipient] });
  state.flows.floor_refusal = {
    net: 100_000_000, floor: 150_000_000, payout_id: 106, quote_hash: qhash("floor-refusal"),
    accepted: res.ok, contract_error: res.error || null,
    note: "a lock whose net is below the floor the recipient set; refused before any money moves, so no transaction was submitted",
  };
  save();
  console.log("floor_refusal accepted=", res.ok, res.error || "");
}

async function refusalCosign() {
  if (state.flows.cosign_refusal) return;
  const sender = keypair("sender"), recipient = keypair("recipient");
  const dest = keys["payout-destination"].public_key;
  const deadlineAt = Math.floor(Date.now() / 1000) + 3600;
  const seed = "cosign";
  const legs = [[dest, 10000, 0]];
  const lockRes = await invoke("lock",
    [addr(sender.publicKey()), addr(recipient.publicKey()), addr(token), i128(300_000_000), sym("bank"),
     b32(qhash(seed)), u64(deadlineAt), legsVal(legs), addr(dest), i128(0), u64(108)],
    { source: sender, signers: [sender, recipient] });
  if (!lockRes.ok) { console.log("cosign lock failed", lockRes.error); return; }
  const count = await readCount();
  const fee = (300_000_000n * 125n) / 10000n;
  // The sender signs the settlement. The recipient never does, so there is no co-signature.
  const claimRes = await invoke("claim_to",
    [u64(count), addr(dest), b32(qhash(seed)), i128(300_000_000), i128(fee), u64(deadlineAt),
     legsVal(legs), addr(token), u64(108)],
    { source: sender, signers: [sender] });
  state.flows.cosign_refusal = {
    payment_id: Number(count), payout_id: 108, net: 300_000_000,
    lock: await txRecord(lockRes.hash),
    claim: await txRecord(claimRes.hash),
    accepted: claimRes.ok, contract_error: claimRes.error || null,
    note: "a claim sent by the sender with no signature from the recipient; refused, so no transaction was submitted",
  };
  save();
  console.log("cosign_refusal accepted=", claimRes.ok, claimRes.error || "");
}

async function reclaimFlow() {
  const entry = state.flows.reclaim2;
  if (!entry) {
    const sender = keypair("sender"), recipient = keypair("recipient");
    const dest = keys["payout-destination"].public_key;
    const deadlineAt = Math.floor(Date.now() / 1000) + 70;
    const seed = "reclaim2-lock";
    const res = await invoke("lock",
      [addr(sender.publicKey()), addr(recipient.publicKey()), addr(token), i128(400_000_000), sym("bank"),
       b32(qhash(seed)), u64(deadlineAt), legsVal([[dest, 10000, 0]]), addr(dest), i128(0), u64(114)],
      { source: sender, signers: [sender, recipient] });
    if (!res.ok) { console.log("reclaim lock failed", res.error); return; }
    state.flows.reclaim2 = {
      channel: "bank", net: 400_000_000, floor: 0, payout_id: 114, quote_hash: qhash(seed),
      deadline: deadlineAt, payment_id: Number(await readCount()),
      lock: await txRecord(res.hash), lock_ok: true,
    };
    save();
    console.log("reclaim2 locked, deadline", deadlineAt);
    return;
  }
  if (entry.reclaim) return;
  if (Math.floor(Date.now() / 1000) < entry.deadline + 5) { console.log("reclaim2 not due yet"); return; }
  const sender = keypair("sender");
  const res = await invoke("reclaim", [u64(entry.payment_id)], { source: sender, signers: [sender] });
  entry.reclaim = await txRecord(res.hash);
  entry.reclaim_ok = res.ok;
  entry.reclaim_error = res.error;
  save();
  console.log("reclaim2", res.ok, entry.reclaim && entry.reclaim.hash);
}

async function main() {
  if (process.argv[2] === "claims") { await claimExisting(); return; }
  if (process.argv[2] === "refusals") { await refusalFloor(); await refusalCosign(); return; }
  if (process.argv[2] === "reclaim") { await reclaimFlow(); return; }
  const dest = keys["payout-destination"].public_key;
  const recipient = keys.recipient.public_key;
  await lockFlow("bank", { channel: "bank", net: 2_000_000_000, bps: 125, floor: 1_500_000_000, payoutId: 101, legs: [[dest, 10000, 0]] });
  await lockFlow("split", { channel: "bank", net: 2_000_000_000, bps: 125, floor: 2_000_000_000, payoutId: 102,
    legs: [[dest, 9500, 1_900_000_000], [recipient, 500, 100_000_000]] });
  await lockFlow("cash", { channel: "cash", net: 500_000_000, bps: 225, floor: 400_000_000, payoutId: 103, legs: [[dest, 10000, 0]] });
  await lockFlow("keep", { channel: "usdc", net: 250_000_000, bps: 25, floor: 200_000_000, payoutId: 105, legs: [[dest, 10000, 0]] });
  await lockFlow("reclaim", { channel: "bank", net: 400_000_000, bps: 125, floor: 0, payoutId: 104, legs: [[dest, 10000, 0]],
    deadline: Math.floor(Date.now() / 1000) + 75, claimIt: false });
  console.log("flows:", Object.keys(state.flows || {}));
}

main().catch((e) => { console.error("FAILED", e); process.exit(1); });
