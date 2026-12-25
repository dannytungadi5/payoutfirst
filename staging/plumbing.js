/* PayoutFirst try-it plumbing.
 *
 * Everything a judge needs to go from "no wallet" to "a signed transaction on
 * Stellar testnet", with no extension, no faucet, no account and no real money.
 *
 * The escrow calls sit behind an adapter at the bottom of this file. With no
 * adapter injected, `escrow.lock` refuses to run instead of quietly doing
 * something else. Nothing here fakes a payment.
 */

const HORIZON = "https://horizon-testnet.stellar.org";
const FRIENDBOT = "https://friendbot.stellar.org";
const RPC = "https://soroban-testnet.stellar.org";
const PASSPHRASE = "Test SDF Network ; September 2015";
const WALLET_KEY = "payoutfirst.wallet";
const DRIP_KEY = "payoutfirst.dripped";

const SDK = window.StellarSdk;

export function sdk() {
  if (!SDK) throw new Error("stellar-sdk bundle not loaded");
  return SDK;
}

function server() {
  return new (sdk().Horizon.Server)(HORIZON, { allowHttp: false });
}

/* ---------------------------------------------------------------- wallet */

export function loadWallet() {
  const raw = localStorage.getItem(WALLET_KEY);
  if (!raw) return null;
  try {
    const w = JSON.parse(raw);
    return { publicKey: w.publicKey, secret: w.secret };
  } catch {
    return null;
  }
}

export function createWallet() {
  const existing = loadWallet();
  if (existing) return existing;
  const pair = sdk().Keypair.random();
  const wallet = { publicKey: pair.publicKey(), secret: pair.secret() };
  localStorage.setItem(WALLET_KEY, JSON.stringify(wallet));
  return wallet;
}

export function forgotWallet() {
  localStorage.removeItem(WALLET_KEY);
  localStorage.removeItem(DRIP_KEY);
}

/* ------------------------------------------------------------------ drip */

export function hasDripped() {
  return localStorage.getItem(DRIP_KEY) === "1";
}

/* One drip per browser. The guard is local and honest about what it is: it stops
   a judge from draining the faucet by reloading, it is not a security boundary. */
export async function dripOnce(publicKey) {
  if (hasDripped()) {
    return { skipped: true, reason: "this browser already took its testnet drip" };
  }
  const res = await fetch(`${FRIENDBOT}?addr=${encodeURIComponent(publicKey)}`);
  const body = await res.json().catch(() => ({}));
  if (!res.ok && !/already/i.test(JSON.stringify(body))) {
    throw new Error(`friendbot failed: ${res.status} ${JSON.stringify(body).slice(0, 160)}`);
  }
  localStorage.setItem(DRIP_KEY, "1");
  return { skipped: false, funded: true, hash: body.hash || null };
}

export async function balance(publicKey) {
  const account = await server().loadAccount(publicKey);
  const native = account.balances.find((b) => b.asset_type === "native");
  return { xlm: native ? native.balance : "0", sequence: account.sequenceNumber() };
}

/* --------------------------------------------------------- sign and send */

export async function signAndSubmit(secret, operations, { memoText, memoHash, timeout = 180 } = {}) {
  const keypair = sdk().Keypair.fromSecret(secret);
  const account = await server().loadAccount(keypair.publicKey());
  const builder = new (sdk().TransactionBuilder)(account, {
    fee: sdk().BASE_FEE,
    networkPassphrase: PASSPHRASE,
  }).setTimeout(timeout);
  for (const op of operations) builder.addOperation(op);
  if (memoHash) builder.addMemo(sdk().Memo.hash(memoHash));
  else if (memoText) builder.addMemo(sdk().Memo.text(memoText));
  const tx = builder.build();
  tx.sign(keypair);
  const result = await server().submitTransaction(tx);
  return {
    hash: result.hash,
    explorer: `https://stellar.expert/explorer/testnet/tx/${result.hash}`,
    ledger: result.ledger,
  };
}

/* Plumbing self-test: a real signed transaction that is not a payment to anyone.
   It proves keypair, signing and submission work in this browser. */
export async function plumbingSelfTest(wallet) {
  const op = sdk().Operation.manageData({ name: "payoutfirst_plumbing", value: "ok" });
  return signAndSubmit(wallet.secret, [op], { memoText: "pf-plumbing" });
}

/* ------------------------------------------------------------------- rpc */

export function rpcServer() {
  return new (sdk().rpc.Server)(RPC, { allowHttp: false });
}

/* Proves the browser can reach Soroban RPC at all. Contract calls go through the
   same endpoint, so this is the cheapest honest check that the seam will work. */
export async function rpcHealth() {
  const latest = await rpcServer().getLatestLedger();
  return { endpoint: RPC, sequence: latest.sequence, protocolVersion: latest.protocolVersion };
}

/* ------------------------------------------------------------ escrow seam */

let adapter = null;

export function setEscrowAdapter(next) {
  adapter = next;
}

function requireAdapter() {
  if (!adapter) {
    throw new Error(
      "escrow contract is not wired into this page: no adapter was injected"
    );
  }
  return adapter;
}

/* ----------------------------------------------------------------- escrow */

export const escrow = {
  /* Escrow calls run through the adapter the page injects. With no adapter this
     refuses, and it never falls back to a different payment primitive: that would
     read as a second product. */
  async lock(params) {
    return requireAdapter().lock(params);
  },
  async claim(params) {
    return requireAdapter().claim(params);
  },
  async reclaim(params) {
    return requireAdapter().reclaim(params);
  },
};

/* A contract adapter is built from these three pieces; the contract interface
   decides the argument shapes. Kept here so the page never talks to RPC itself. */
export async function invokeContract(secret, contractId, method, args = []) {
  const S = sdk();
  const keypair = S.Keypair.fromSecret(secret);
  const server = rpcServer();
  const account = await server.getAccount(keypair.publicKey());
  const contract = new S.Contract(contractId);
  const tx = new S.TransactionBuilder(account, {
    fee: S.BASE_FEE,
    networkPassphrase: PASSPHRASE,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(180)
    .build();
  const prepared = await server.prepareTransaction(tx);
  prepared.sign(keypair);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === "ERROR") {
    throw new Error(`rpc rejected ${method}: ${JSON.stringify(sent.errorResult || sent.status)}`);
  }
  let got = await server.getTransaction(sent.hash);
  for (let i = 0; i < 30 && got.status === "NOT_FOUND"; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    got = await server.getTransaction(sent.hash);
  }
  let returned = null;
  try {
    if (got.returnValue) returned = S.scValToNative(got.returnValue);
  } catch { returned = null; }
  return {
    hash: sent.hash,
    status: got.status,
    returned,
    explorer: `https://stellar.expert/explorer/testnet/tx/${sent.hash}`,
  };
}

/* --------------------------------------------------- real contract adapter */

export const ESCROW = {
  contractId: "CDVNBGKX4VVTTS7YUVQ2DW5NEBKY352X2JB5AXDPLMSZ62WOKODHVEQ3",
  token: "CCBT565O7Y2CBPCE7W6AWOMR2KNMM3LY2KTDEHGEGXDFCWZSPSCLRHMN", // PFT:GD6HDZQ... asset contract
  networkPassphrase: PASSPHRASE,
};

function u64(n) { return sdk().nativeToScVal(BigInt(n), { type: "u64" }); }
function i128(n) { return sdk().nativeToScVal(BigInt(n), { type: "i128" }); }
function address(a) { return sdk().nativeToScVal(a, { type: "address" }); }
function symbol(s) { return sdk().nativeToScVal(s, { type: "symbol" }); }
function bytes32(hex) { return sdk().nativeToScVal(Buffer.from(hex, "hex"), { type: "bytes" }); }

/* Soroban struct maps must carry their keys in sorted order: bps before to. */
function legsVec(recipient, bps) {
  const S = sdk();
  const leg = S.xdr.ScVal.scvMap([
    new S.xdr.ScMapEntry({ key: S.xdr.ScVal.scvSymbol("bps"), val: S.nativeToScVal(bps, { type: "u32" }) }),
    new S.xdr.ScMapEntry({ key: S.xdr.ScVal.scvSymbol("to"), val: address(recipient) }),
  ]);
  return S.xdr.ScVal.scvVec([leg]);
}

/* Two legs, both to the recipient in this staging build, shares in bps summing to 10000. */
function legsVecPair(recipient, firstBps, secondBps) {
  const S = sdk();
  const mk = (bps) => S.xdr.ScVal.scvMap([
    new S.xdr.ScMapEntry({ key: S.xdr.ScVal.scvSymbol("bps"), val: S.nativeToScVal(bps, { type: "u32" }) }),
    new S.xdr.ScMapEntry({ key: S.xdr.ScVal.scvSymbol("to"), val: address(recipient) }),
  ]);
  return S.xdr.ScVal.scvVec([mk(firstBps), mk(secondBps)]);
}

async function readContract(publicKey, method, args) {
  const S = sdk();
  const server = rpcServer();
  const account = await server.getAccount(publicKey);
  const contract = new S.Contract(ESCROW.contractId);
  const tx = new S.TransactionBuilder(account, { fee: S.BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(contract.call(method, ...args))
    .setTimeout(60)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (S.rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  return S.scValToNative(sim.result.retval);
}

export function contractAdapter() {
  return {
    async lock({ secret, recipient, amountStroops, netStroops, route, quoteHashHex, deadlineUnix, splitBps }) {
      const sender = sdk().Keypair.fromSecret(secret).publicKey();
      return invokeContract(
        secret,
        ESCROW.contractId,
        "lock",
        [
          address(sender), address(recipient), address(ESCROW.token),
          i128(amountStroops), i128(netStroops), symbol(route),
          bytes32(quoteHashHex), u64(deadlineUnix),
          splitBps ? legsVecPair(recipient, splitBps, 10000 - splitBps) : legsVec(recipient, 10000),
        ],
      );
    },
    /* claim_to is the only settlement path in escrow v2: the caller carries the destination,
       the quote hash, the net, the fee, the expiry and the legs that were locked. */
    async claim({ secret, id }) {
      const publicKey = sdk().Keypair.fromSecret(secret).publicKey();
      const p = await this.read({ publicKey, id });
      const S = sdk();
      const legVal = S.xdr.ScVal.scvVec(p.legs.map((leg) => S.xdr.ScVal.scvMap([
        new S.xdr.ScMapEntry({ key: S.xdr.ScVal.scvSymbol("bps"), val: S.nativeToScVal(leg.bps, { type: "u32" }) }),
        new S.xdr.ScMapEntry({ key: S.xdr.ScVal.scvSymbol("to"), val: address(leg.to) }),
      ])));
      return invokeContract(secret, ESCROW.contractId, "claim_to", [
        u64(id), address(p.dest), bytes32(p.quoteHash), i128(p.netAmount), i128(p.fee), u64(p.expiry), legVal,
      ]);
    },
    async reclaim({ secret, id }) {
      return invokeContract(secret, ESCROW.contractId, "reclaim", [u64(id)]);
    },
    async read({ publicKey, id }) {
      const payment = await readContract(publicKey, "read_payment", [u64(id)]);
      const status = await readContract(publicKey, "status", [u64(id)]);
      return {
        id: String(payment.id),
        sender: payment.sender,
        recipient: payment.recipient,
        amount: String(payment.amount),
        netAmount: String(payment.net_amount),
        route: payment.route,
        deadline: String(payment.deadline),
        expiry: String(payment.deadline),
        dest: payment.dest,
        quoteHash: Buffer.from(payment.quote_hash).toString("hex"),
        legs: payment.legs.map((l) => ({ to: l.to, bps: l.bps })),
        status: String(status),
      };
    },
  };
}
