// Read the price of each payout channel from the deployed escrow contract and write it out.
// The pilot page renders from the file this produces, so a number on that page cannot be typed by
// hand and cannot drift from the contract.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as S from "@stellar/stellar-sdk";
globalThis.StellarSdk = S;
const PF = await import("../staging/pf-peer.js");

const NET = 2000000000; // 200.00 at seven decimals, the worked case
const channels = [
  ["bank", "Bank transfer"],
  ["ewallet", "E-wallet"],
  ["cash", "Cash pickup"],
  ["usdc", "Keep as PFT"],
];

const ledger = await PF.rpcServer().getLatestLedger();
const rows = [];
for (const [channel, label] of channels) {
  const bps = Number(await PF.channelBps(channel));
  const fee = Number(await PF.feeFor(NET, channel));
  const total = Number(await PF.totalFor(NET, channel));
  rows.push({ channel, label, bps, rate_percent: bps / 100, fee_smallest: fee, fee: fee / 1e7, total_smallest: total, total: total / 1e7, net: NET / 1e7 });
}

const out = {
  kind: "payoutfirst.cost-model.v1",
  network: "testnet",
  escrow: PF.CFG.escrow,
  token: PF.CFG.token,
  token_code: PF.CFG.tokenCode,
  read_at_utc: new Date().toISOString(),
  read_at_ledger: ledger.sequence,
  worked_case_net: NET,
  worked_case_net_display: NET / 1e7,
  source: "channel_bps, fee_for and total_for on the escrow contract, called read-only from the same client the pages use",
  channels: rows,
  how_to_recompute: "fee_for(" + NET + ", \"" + rows[0].channel + "\") returns " + rows[0].fee_smallest + " in the token's smallest unit, which is " + rows[0].fee.toFixed(2) + " at seven decimals",
};
const text = JSON.stringify(out, null, 2) + "\n";
// the two copies live in this tree, wherever it is checked out: the script writes beside itself,
// not into a path from the machine it was first written on
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
fs.writeFileSync(path.join(ROOT, "evidence", "cost-model.json"), text);
fs.writeFileSync(path.join(ROOT, "staging", "cost-model.json"), text);
console.log(text);
