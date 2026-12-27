/* The rows above come from cost-model.json, which is written once and shipped with the page. The
 * contract's rate can change after that, so the number in the file is a snapshot and the contract
 * is the price. This reads channel_bps from the escrow when the page opens and replaces the bps and
 * rate cells with what the contract says. If the contract does not answer, the cells say so: a
 * stale price is not a price. */
const ESCROW = "CA7HPFOADHANYKL2W5KWGRD57VMRAATDMWA4SNM77UCS6R54ZTUMQWMP";
const RPC = "https://soroban-testnet.stellar.org";
const SDK_URL = "./sdk-17.5.0.min.js";
const PASS = "Test SDF Network ; September 2015";
const READ_SOURCE = "GAZ5HYD6KNJENLJXG5FAMHCHMB6GQ6IFINEJ7PWJZYL7A6OZZHHADZLN";
const ROUTES = [["bank", "Bank transfer"], ["ewallet", "E-wallet"], ["cash", "Cash pickup"], ["usdc", "Keep as PFT"]];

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
function rowFor(label) {
  for (const tr of document.querySelectorAll("#fee-rows tr")) {
    const first = tr.querySelector("td");
    if (first && first.textContent.indexOf(label) === 0) return tr;
  }
  return null;
}
function mark(label, state, text) {
  const tr = rowFor(label);
  if (!tr) return;
  const cells = tr.querySelectorAll("td");
  if (cells[1]) cells[1].textContent = text;
  if (cells[2]) cells[2].textContent = state === "read" ? text : "not read";
  if (cells[1]) cells[1].setAttribute("data-fee-state", state);
}
async function bps(S, server, route) {
  const source = await server.getAccount(READ_SOURCE);
  const contract = new S.Contract(ESCROW);
  const tx = new S.TransactionBuilder(source, { fee: S.BASE_FEE, networkPassphrase: PASS })
    .addOperation(contract.call("channel_bps", S.nativeToScVal(route, { type: "symbol" }))).setTimeout(60).build();
  const sim = await server.simulateTransaction(tx);
  if (S.rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  return Number(S.scValToNative(sim.result.retval));
}
(async function () {
  const note = document.getElementById("fee-note");
  let S;
  try { S = await loadSdk(SDK_URL); }
  catch (e) {
    for (const [route, label] of ROUTES) mark(label, "failed", "not read");
    if (note) note.textContent = "The contract could not be reached from this browser, so the rates in this table are not read from it and are shown as not read. Reload, or read channel_bps on the contract yourself.";
    return;
  }
  const server = new S.rpc.Server(RPC);
  let failed = 0;
  await Promise.all(ROUTES.map(async function ([route, label]) {
    try {
      const v = await bps(S, server, route);
      mark(label, "read", String(v));
      const tr = rowFor(label);
      const cells = tr ? tr.querySelectorAll("td") : [];
      if (cells[2]) cells[2].textContent = (v / 100).toFixed(2) + "%";
    } catch (e) { failed += 1; mark(label, "failed", "not read"); }
  }));
  window.__pfLiveNote = true;
  if (note) {
    note.textContent = failed
      ? failed + " of the four channels could not be read from the contract just now, and those cells say so rather than showing the file's older number. The rest were read from channel_bps on the escrow contract when this page opened."
      : "The bps and rate columns were read from channel_bps on the escrow contract when this page opened, so they follow the contract even after cost-model.json was written. The fee and total columns come from that file, written by scripts/cost_model.mjs. The treasury can change a channel rate, but only with the treasury's authorisation and never above 250 bps.";
  }
})();
