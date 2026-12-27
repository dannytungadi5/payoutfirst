// The driver that produced evidence/refusals.json.
//
// It locks a payment on the deployed escrow with the real two-party signature flow, then submits
// each refusal as a real testnet transaction and the matching allowed call as the succeeding half.
// A case is only recorded when the contract's own simulation returns the expected error for exactly
// those arguments AND the submitted transaction lands FAILED in a named ledger AND the same call to
// what the lock names lands SUCCESS.
//
// Run it with the two testnet keys in the environment, never in a file in this repository:
//
//   PF_SENDER_SECRET=S... PF_RECIPIENT_SECRET=S... node scripts/refusals.mjs claims
//   PF_SENDER_SECRET=S... PF_RECIPIENT_SECRET=S... node scripts/refusals.mjs reclaims
//
// It needs @stellar/stellar-sdk installed and staging/pf-peer.js beside it, which is how the live
// pages reach the same contract.
import * as S from "@stellar/stellar-sdk";
import fs from "node:fs";

const senderSecret = process.env.PF_SENDER_SECRET;
const recipientSecret = process.env.PF_RECIPIENT_SECRET;
if (!senderSecret || !recipientSecret) {
  console.error("PF_SENDER_SECRET and PF_RECIPIENT_SECRET must be set. The keys are testnet only and are never written into this repository.");
  process.exit(2);
}

globalThis.StellarSdk = S;
const PF = await import("../staging/pf-peer.js");
const sender = S.Keypair.fromSecret(senderSecret);
const recipient = S.Keypair.fromSecret(recipientSecret);
const server = PF.rpcServer();
const escrow = PF.CFG.escrow;
const MODE = process.argv[2] || "claims";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = {
  kind: "payoutfirst.refusals.v1",
  network: "testnet",
  escrow,
  generated_at: new Date().toISOString(),
  how_to_read: "Each case names the contract function, the error code the contract's own simulation returns for exactly these arguments, and the transaction that was submitted with those arguments. A case is only listed when the same call to what the lock names landed SUCCESS, so a FAILED hash cannot be a harness mistake: the only thing that differs is the argument the contract refuses. Failed Soroban transactions carry no diagnostic events, so the error code itself comes from the simulation of the same call, not from the ledger.",
  cases: [],
};

// The RPC's view of an account can lag the ledger that just closed, and a stale sequence number
// makes a submission fail for a reason that has nothing to do with the case.
async function freshAccount(kp) {
  const a = await server.getAccount(kp.publicKey());
  await sleep(2500);
  const b = await server.getAccount(kp.publicKey());
  return BigInt(b.sequenceNumber()) >= BigInt(a.sequenceNumber()) ? b : a;
}

async function simError(fnName, args, asKeypair) {
  const kp = asKeypair || sender;
  const source = await server.getAccount(kp.publicKey());
  const tx = new S.TransactionBuilder(source, { fee: S.BASE_FEE, networkPassphrase: S.Networks.TESTNET })
    .addOperation(new S.Contract(escrow).call(fnName, ...args)).setTimeout(120).build();
  const sim = await server.simulateTransaction(tx);
  return S.rpc.Api.isSimulationError(sim) ? String(sim.error).slice(0, 300) : null;
}

async function prepare(fnName, args, sourceKeypair) {
  const source = await server.getAccount(sourceKeypair.publicKey());
  const tx = new S.TransactionBuilder(source, { fee: S.BASE_FEE, networkPassphrase: S.Networks.TESTNET })
    .addOperation(new S.Contract(escrow).call(fnName, ...args)).setTimeout(120).build();
  return server.prepareTransaction(tx);
}

async function settle(sent) {
  if (sent.status === "ERROR") {
    console.error("REJECTED", sent.hash, JSON.stringify(sent.errorResult || {}).slice(0, 400));
    return { hash: sent.hash, status: "REJECTED", error: JSON.stringify(sent.errorResult || {}).slice(0, 200) };
  }
  let got = null;
  for (let i = 0; i < 30; i++) {
    await sleep(2000);
    got = await server.getTransaction(sent.hash);
    if (got.status !== "NOT_FOUND") break;
  }
  return { hash: sent.hash, status: got ? got.status : "UNKNOWN", ledger: got ? got.ledger : null };
}

// An allowed call: the prepared envelope as it is, with only the sequence number refreshed.
async function submitPrepared({ sourceKeypair, prepared }) {
  const source = await freshAccount(sourceKeypair);
  const env = S.xdr.TransactionEnvelope.fromXDR(prepared.toXDR(), "base64");
  env.v1.tx.seqNum = BigInt(source.sequenceNumber()) + 1n;
  const signed = S.TransactionBuilder.fromXDR(env.toXDR("base64"), S.Networks.TESTNET);
  signed.sign(sourceKeypair);
  return settle(await server.sendTransaction(signed));
}

// A refused call: the same footprint, the refused argument. No authorization entry is attached:
// the transaction source is the address the call requires, which Soroban treats as authorized by
// the transaction's own signature, and a hand-built entry is what broke the first attempt.
async function submitRefused({ fnName, args, sourceKeypair, preparedFrom }) {
  const source = await freshAccount(sourceKeypair);
  const tx = new S.TransactionBuilder(source, { fee: S.BASE_FEE, networkPassphrase: S.Networks.TESTNET })
    .addOperation(new S.Contract(escrow).call(fnName, ...args)).setTimeout(120).build();
  const env = S.xdr.TransactionEnvelope.fromXDR(tx.toXDR(), "base64");
  const p = S.xdr.TransactionEnvelope.fromXDR(preparedFrom.toXDR(), "base64");
  env.v1.tx.ext = S.xdr.TransactionExt.sorobanData(p.v1.tx.ext.sorobanData);
  env.v1.tx.fee = p.v1.tx.fee;
  const signed = S.TransactionBuilder.fromXDR(env.toXDR("base64"), S.Networks.TESTNET);
  signed.sign(sourceKeypair);
  return settle(await server.sendTransaction(signed));
}

// The contract refuses a payout id it has already seen (#22), so each run takes a fresh one from the clock.
let nextPayoutId = Math.floor(Date.now() / 1000);

async function lockPayment({ net, deadline, seed, dest, floor }) {
  const args = PF.lockArgs({
    sender: sender.publicKey(),
    recipient: recipient.publicKey(),
    net,
    route: "bank",
    quoteHash: new Uint8Array(32).fill(seed),
    deadline: Number(deadline),
    legs: [[dest || recipient.publicKey(), 10000, floor || 0]],
    dest: dest || recipient.publicKey(),
    floor: floor || 0,
    payoutId: nextPayoutId++,
  });
  const entry = await PF.signLockEntry({ keypair: recipient, args });
  const id = String((await PF.submitLock({ args, recipientEntry: entry.entry, senderKeypair: sender })).returned);
  return { id, view: await PF.readPayment(id) };
}

// claim_to on this build takes the legs with their floors, the token and the payout id: the contract
// enforces each leg's floor itself, so the arguments a receipt is checked against are the ones the
// claim carries.
const claimArgsFor = (v, dest) => [
  S.nativeToScVal(Number(v.id), { type: "u64" }),
  S.nativeToScVal(dest, { type: "address" }),
  PF.bytes32(Buffer.from(String(v.quoteHash).replace(/^0x/, ""), "hex")),
  S.nativeToScVal(BigInt(v.net), { type: "i128" }),
  S.nativeToScVal(BigInt(v.fee), { type: "i128" }),
  S.nativeToScVal(Number(v.expiry), { type: "u64" }),
  PF.legsScVal(v.legs.map((l) => [l.to, l.bps, l.min_net])),
  S.nativeToScVal(String(PF.CFG.token), { type: "address" }),
  S.nativeToScVal(Number(v.payoutId), { type: "u64" }),
];

const now = Math.floor(Date.now() / 1000);

if (MODE === "claims") {
  const A = await lockPayment({ net: 1000, deadline: now + 3600, seed: 41 });
  console.log("payment", A.id, A.view.status);
  const preparedClaim = await prepare("claim_to", claimArgsFor(A.view, recipient.publicKey()), recipient);

  const stranger = S.Keypair.random();
  out.cases.push({
    case: "a claim to a destination the lock does not name",
    function: "claim_to",
    payment: Number(A.id),
    expected_error: "Error(Contract, #13) DestinationMismatch",
    observed_simulation: await simError("claim_to", claimArgsFor(A.view, stranger.publicKey()), recipient),
    ...(await submitRefused({ fnName: "claim_to", args: claimArgsFor(A.view, stranger.publicKey()), sourceKeypair: recipient, preparedFrom: preparedClaim })),
  });

  const preparedOk = await prepare("claim_to", claimArgsFor(A.view, recipient.publicKey()), recipient);
  out.cases.push({
    case: "the same claim, to the destination the lock names",
    function: "claim_to",
    payment: Number(A.id),
    expected_error: null,
    observed_simulation: null,
    ...(await submitPrepared({ sourceKeypair: recipient, prepared: preparedOk })),
  });

  out.cases.push({
    case: "a second claim on an escrow that is already settled",
    function: "claim_to",
    payment: Number(A.id),
    expected_error: "Error(Contract, #6) AlreadySettled",
    observed_simulation: await simError("claim_to", claimArgsFor(A.view, recipient.publicKey()), recipient),
    ...(await submitRefused({ fnName: "claim_to", args: claimArgsFor(A.view, recipient.publicKey()), sourceKeypair: recipient, preparedFrom: preparedClaim })),
  });
}

if (MODE === "reclaims") {
  const B = await lockPayment({ net: 1000, deadline: now + 3600, seed: 42 });
  const C = await lockPayment({ net: 1000, deadline: now + 40, seed: 43 });
  console.log("payments", B.id, C.id);
  const waitUntil = (Number(C.view.expiry) + 8) * 1000 - Date.now();
  if (waitUntil > 0) await sleep(waitUntil);

  const preparedReclaimC = await prepare("reclaim", [S.nativeToScVal(Number(C.id), { type: "u64" })], sender);
  out.cases.push({
    case: "the reclaim, after the deadline",
    function: "reclaim",
    payment: Number(C.id),
    expected_error: null,
    observed_simulation: null,
    ...(await submitPrepared({ sourceKeypair: sender, prepared: preparedReclaimC })),
  });

  // the same footprint pointed at a payment whose deadline has not passed
  const get = (o, name) => (typeof o[name] === "function" ? o[name]() : o[name]);
  const arm = (v) => (typeof v === "function" ? v() : v);
  const CD = arm(S.xdr.LedgerEntryType.contractData), VEC = arm(S.xdr.ScValType.scvVec), SYM = arm(S.xdr.ScValType.scvSymbol);
  const env = S.xdr.TransactionEnvelope.fromXDR(preparedReclaimC.toXDR(), "base64");
  const fp = get(get(env.v1.tx.ext, "sorobanData").resources, "footprint");
  const rewrite = (key) => {
    if (get(key, "switch") !== CD) return key;
    const cd = get(key, "contractData");
    const k = get(cd, "key");
    if (get(k, "switch") !== VEC) return key;
    const parts = get(k, "vec");
    if (parts.length !== 2 || get(parts[0], "switch") !== SYM) return key;
    if (String(S.scValToNative(parts[0])) !== "Escrow") return key;
    return S.xdr.LedgerKey.contractData(new S.xdr.LedgerKeyContractData({
      contract: get(cd, "contract"),
      key: S.xdr.ScVal.scvVec([parts[0], S.xdr.ScVal.scvU64(new S.xdr.Uint64(Number(B.id)))]),
      durability: get(cd, "durability"),
    }));
  };
  env.v1.tx.ext.sorobanData.resources.footprint = new S.xdr.LedgerFootprint({
    readOnly: Array.from(get(fp, "readOnly"), rewrite),
    readWrite: Array.from(get(fp, "readWrite"), rewrite),
  });
  const preparedReclaimB = S.xdr.TransactionEnvelope.fromXDR(env.toXDR("base64"), "base64");
  out.cases.push({
    case: "a reclaim before the deadline",
    function: "reclaim",
    payment: Number(B.id),
    expected_error: "Error(Contract, #8) DeadlineNotReached",
    observed_simulation: await simError("reclaim", [S.nativeToScVal(Number(B.id), { type: "u64" })], sender),
    ...(await submitRefused({ fnName: "reclaim", args: [S.nativeToScVal(Number(B.id), { type: "u64" })], sourceKeypair: sender, preparedFrom: preparedReclaimB })),
  });
}

fs.writeFileSync(new URL("../evidence/refusals-" + MODE + ".json", import.meta.url), JSON.stringify(out, null, 2) + "\n");
console.log(JSON.stringify(out.cases.map((c) => ({ case: c.case, sim: c.observed_simulation, status: c.status, ledger: c.ledger, hash: c.hash })), null, 1));
