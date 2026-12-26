/* The four channel fees on this page are the contract's, read from the escrow when the page opens.
 * They are not typed into the markup: a number typed into a page keeps being shown after the
 * contract's rate has changed, and nothing on the page fails to say so. If the contract does not
 * answer, the row says it did not answer. There is no fallback number anywhere in this file. */
const ESCROW = "CDVNBGKX4VVTTS7YUVQ2DW5NEBKY352X2JB5AXDPLMSZ62WOKODHVEQ3";
const RPC = "https://soroban-testnet.stellar.org";
const SDK_URL = "./sdk-17.5.0.min.js";
const PASS = "Test SDF Network ; September 2015";
const READ_SOURCE = "GDZKRZQ72EB4R4TYXYTFHNKG56O7JCEQ54UTUYO75BB4STNIX6BWB7YK";
const ROUTES = ["bank", "ewallet", "cash", "usdc"];

function feeCell(route) {
  const row = document.querySelector('.flow-row[data-flow-route="' + route + '"]');
  return row ? row.querySelector(".flow-fee") : null;
}
function paint(route, state, text, title, bps) {
  const el = feeCell(route);
  if (!el) return;
  el.textContent = text;
  el.setAttribute("data-fee-state", state);
  el.setAttribute("title", title);
  if (bps !== undefined) el.setAttribute("data-bps", String(bps));
}
function loadSdk(url) {
  if (window.StellarSdk) return Promise.resolve(window.StellarSdk);
  return new Promise(function (resolve, reject) {
    const s = document.createElement("script");
    s.src = url;
    s.onload = function () { return window.StellarSdk ? resolve(window.StellarSdk) : reject(new Error("the Stellar SDK did not load")); };
    s.onerror = function () { return reject(new Error("the Stellar SDK could not be loaded")); };
    document.head.appendChild(s);
  });
}
async function channelBps(S, server, route) {
  const source = await server.getAccount(READ_SOURCE);
  const contract = new S.Contract(ESCROW);
  const tx = new S.TransactionBuilder(source, { fee: S.BASE_FEE, networkPassphrase: PASS })
    .addOperation(contract.call("channel_bps", S.nativeToScVal(route, { type: "symbol" }))).setTimeout(60).build();
  const sim = await server.simulateTransaction(tx);
  if (S.rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  return Number(S.scValToNative(sim.result.retval));
}

(async function () {
  for (const route of ROUTES) paint(route, "reading", "reading...", "reading the fee from the escrow contract");
  let S;
  try { S = await loadSdk(SDK_URL); }
  catch (e) { for (const route of ROUTES) paint(route, "failed", "not read", "the contract did not answer the fee: " + e.message); return; }
  const server = new S.rpc.Server(RPC);
  await Promise.all(ROUTES.map(async function (route) {
    try {
      const bps = await channelBps(S, server, route);
      paint(route, "read", (bps / 100).toFixed(2) + "%", "read from the escrow contract just now: " + bps + " bps", bps);
    } catch (e) {
      paint(route, "failed", "not read", "the contract did not answer the fee: " + (e && e.message ? e.message : e));
    }
  }));
})();
