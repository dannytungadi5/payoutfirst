// The price table is not written into this page. It is read from cost-model.json, which the
// contract itself produced, so a stale hardcoded figure cannot survive here: if the file cannot be
// read, the table says so and shows no numbers rather than an old price.
const rows = document.getElementById("fee-rows");
const note = document.getElementById("fee-note");
const money = (v) => Number(v).toFixed(2);
try {
  const res = await fetch("./cost-model.json", { cache: "no-store" });
  if (!res.ok) throw new Error("cost-model.json answered " + res.status);
  const model = await res.json();
  if (!model || !Array.isArray(model.channels) || !model.channels.length) throw new Error("cost-model.json carries no channels");
  rows.textContent = "";
  for (const c of model.channels) {
    const tr = document.createElement("tr");
    const cells = [
      c.label + " (simulated)",
      String(c.bps),
      Number(c.rate_percent).toFixed(2) + "%",
      money(c.fee),
      money(c.total),
      money(c.net),
    ];
    cells.forEach((text, i) => {
      const td = document.createElement("td");
      td.textContent = text;
      if (i > 0) td.className = "num";
      tr.appendChild(td);
    });
    rows.appendChild(tr);
  }
  // The live read below owns the note once it has an answer. Writing it here unconditionally left
  // the snapshot sentence on screen next to cells the live read had already replaced.
  if (!window.__pfLiveNote) {
    note.textContent = "These rows are rendered from cost-model.json, written at ledger " + model.read_at_ledger + " (" + model.read_at_utc + "); the contract is being read again for the bps and rate columns, and each cell says whether it was read or not.";
  }
} catch (e) {
  rows.textContent = "";
  const tr = document.createElement("tr");
  const td = document.createElement("td");
  td.colSpan = 6;
  td.textContent = "The contract's price file could not be read just now, so no price is shown. A stale number is not a price: reload, or read channel_bps and fee_for on the contract yourself.";
  tr.appendChild(td);
  rows.appendChild(tr);
}
