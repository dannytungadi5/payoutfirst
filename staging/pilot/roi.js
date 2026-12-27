const rows = document.getElementById("roi-rows");
const note = document.getElementById("roi-note");
const money = (v) => v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const AMOUNTS = [200, 2000, 20000];

try {
  const response = await fetch("../cost-model.json", { cache: "no-store" });
  if (!response.ok) throw new Error("cost-model.json answered " + response.status);
  const model = await response.json();
  rows.textContent = "";
  model.channels.forEach((c) => {
    const tr = document.createElement("tr");
    const name = document.createElement("td");
    name.textContent = c.label;
    const bps = document.createElement("td");
    bps.textContent = c.bps + " bps";
    tr.appendChild(name);
    tr.appendChild(bps);
    AMOUNTS.forEach((amount) => {
      const td = document.createElement("td");
      td.className = "num";
      td.textContent = money(amount * c.bps / 10000);
      tr.appendChild(td);
    });
    rows.appendChild(tr);
  });
  note.textContent = "Computed from the contract's own bps, read at ledger " + model.read_at_ledger + " (" + model.read_at_utc + "). Units are the token's, used as the unit of account for this table; the fee is charged on the net, and the sender pays it on top. Recompute it yourself: " + model.how_to_recompute + ".";
} catch (e) {
  rows.textContent = "";
  const tr = document.createElement("tr");
  const td = document.createElement("td");
  td.colSpan = 5;
  td.textContent = "The contract's price file could not be read just now (" + e.message + "), so no fee is shown. A stale number is not a price: reload, or read channel_bps on the contract yourself.";
  tr.appendChild(td);
  rows.appendChild(tr);
  note.textContent = "";
}
