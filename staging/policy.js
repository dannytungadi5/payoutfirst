const UNITS = 1e7;
const money = (v) => (Number(v) / UNITS).toFixed(7).replace(/0+$/, "").replace(/\.$/, "");
const short = (a) => (a ? a.slice(0, 6) + "..." + a.slice(-4) : "-");
const rows = document.getElementById("policy-rows");
const note = document.getElementById("policy-note");

function add(label, value, mono) {
  const tr = document.createElement("tr");
  const th = document.createElement("th");
  th.textContent = label;
  const td = document.createElement("td");
  td.textContent = value;
  if (mono) td.className = "mono";
  tr.appendChild(th);
  tr.appendChild(td);
  rows.appendChild(tr);
}

try {
  const response = await fetch("./policy.json", { cache: "no-store" });
  if (!response.ok) throw new Error("policy.json answered " + response.status);
  const p = await response.json();
  rows.textContent = "";
  add("account", p.account, true);
  add("escrow it may call", p.escrow, true);
  add("passkey signer", p.signer, true);
  add("relying party hash", p.rp_id_hash, true);
  add("origin", p.origin, true);
  add("origin, explained", "the WebAuthn origin this account's passkey was registered for, and the value the account contract requires in clientDataJSON. It is the demo account's configuration, not the address of this page. The registration is bound to that origin: the account checks the hash of it, so a passkey created on a preview host cannot satisfy this account.", false);
  add("allowlist", p.allowlist.length ? p.allowlist.join(", ") : "(empty, so nothing is allowed)", true);
  add("limit per period", money(p.limit) + " PFT");
  add("period length", p.period_len + " seconds");
  add("spent this period", money(p.period.spent) + " PFT");
  const started = new Date(p.period.started_at * 1000).toISOString().replace(".000Z", "Z");
  add("period started", started);
  if (p.last_receipt) {
    const r = p.last_receipt;
    add("last settlement it authorised", "payment " + r.payment_id + ", " + money(r.net) + " PFT to " + short(r.destination) + ", fee " + (r.fee === undefined || r.fee === null ? "not recorded" : money(r.fee) + " PFT"));
  } else {
    add("last settlement it authorised", "none yet");
  }
  note.textContent = "Snapshot, not live. Read from the account contract at ledger " + p.read_at_ledger + " (" + p.read_at_utc + "). These rows are rendered from policy.json, a snapshot of nine read-only simulations of the account contract; no value here is typed by hand. Read them again yourself: " + p.how_to_recompute + ". The spent figure only moves when a claim settles, and the limit is fixed at deploy time.";
} catch (e) {
  rows.textContent = "";
  const tr = document.createElement("tr");
  const td = document.createElement("td");
  td.colSpan = 2;
  td.textContent = "The policy file could not be read just now (" + e.message + "), so no value is shown. A stale number is not the policy: reload, or read the contract yourself with python3 scripts/policy_read.py CDIOWU4LNFWTV7GT5VNUKADH47NKQYOLZEPORPDZKGX6IAQ2ZWVIJS3M.";
  tr.appendChild(td);
  rows.appendChild(tr);
  note.textContent = "";
}
