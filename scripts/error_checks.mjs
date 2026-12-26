#!/usr/bin/env node
/* The two copies of the contract-error wording must not drift.
 *
 * staging/pf-errors.js is the module staging/pf-peer.js imports. staging/payoutfirst-embed.js is a
 * single drop-in file that cannot import anything, so it carries its own copy. A copy that quietly
 * drifts is how a failed balance transfer gets read as "not the sender" again, so this script
 * compares the two maps and the sentence for an error nobody has a meaning for, and checks that the
 * sender page still refuses a lock it cannot pay for before it sends one.
 */
import { readFileSync } from "node:fs";

const moduleSrc = readFileSync(new URL("../staging/pf-errors.js", import.meta.url), "utf8");
const embedSrc = readFileSync(new URL("../staging/payoutfirst-embed.js", import.meta.url), "utf8");
const sendSrc = readFileSync(new URL("../staging/send.js", import.meta.url), "utf8");

let failed = 0;
function check(name, ok, detail) {
  if (ok) { console.log("ok    " + name); return; }
  failed += 1;
  console.log("FAIL  " + name + (detail ? ": " + detail : ""));
}

function mapOf(src, name) {
  const i = src.indexOf("const " + name + " = {");
  if (i < 0) return null;
  const j = src.indexOf("};", i);
  return src.slice(i, j + 2);
}
function normalise(text) {
  return String(text || "").replace(/\s+/g, " ").trim();
}

const modEscrow = mapOf(moduleSrc, "ESCROW_ERRORS");
const modAccount = mapOf(moduleSrc, "ACCOUNT_ERRORS");
const embedEscrow = mapOf(embedSrc, "ESCROW_ERRORS");
const embedAccount = mapOf(embedSrc, "ACCOUNT_ERRORS");

check("the module declares both maps", !!modEscrow && !!modAccount);
check("the embed declares both maps", !!embedEscrow && !!embedAccount);
check("escrow map: module and embed agree", normalise(modEscrow) === normalise(embedEscrow));
check("account map: module and embed agree", normalise(modAccount) === normalise(embedAccount));

const mod = await import("data:text/javascript," + encodeURIComponent(moduleSrc));
const unknown = mod.explainContractError("HostError: Error(Contract, #10)", {});
check("an unattributed error names no other contract's meaning",
  !/sender recorded at lock time|recipient recorded at lock time|account does not allow/.test(unknown), unknown);
check("an unattributed error keeps the number", /error 10/.test(unknown), unknown);
check("an unattributed error points at the balance", /balance/i.test(unknown), unknown);
// the embed builds the same sentence by concatenation, so it is compared in its two halves
const halves = [
  "cannot tell which contract refused it, so it will not guess at a meaning",
  "Check the wallet balance first, then try again (contract error ",
];
check("the embed carries the same sentence", halves.every((h) => embedSrc.includes(h)), unknown);
check("the embed does not borrow a named meaning for an unattributed error",
  !/this message does not say which refused/.test(embedSrc));

const escrowRefusal = mod.explainContractError("Error(Contract, #6)", { knownOrigin: "escrow" });
check("a named escrow refusal still gets its sentence",
  /already claimed or already reclaimed/.test(escrowRefusal) && /escrow contract error 6/.test(escrowRefusal), escrowRefusal);
const accountRefusal = mod.explainContractError("Error(Contract, #4)", { knownOrigin: "account" });
check("a named account refusal still gets its sentence",
  /limit for this period/.test(accountRefusal) && /account contract error 4/.test(accountRefusal), accountRefusal);
const notContract = mod.explainContractError("the faucet answered 503", {});
check("text with no contract error passes through", notContract === "the faucet answered 503", notContract);

// The balance guard is run, not matched. These call the rule the page imports, so a rule that
// stops refusing a short balance goes red here even if every line of send.js still reads right.
import { shortfall } from "../staging/pf-guard.js";
check("the rule refuses a lock one stroop short", !!shortfall({ held: 0.0999999, total: 0.1 }));
check("the rule allows a lock the balance covers exactly", !shortfall({ held: 0.1, total: 0.1 }));
check("the rule allows a lock the balance covers with room", !shortfall({ held: 0.15, total: 0.1 }));
check("an unreadable balance holds the lock instead of allowing it", !!shortfall({ held: null, missing: true, total: 0.1 }).unreadable);
check("the sender page imports the rule rather than carrying its own copy",
  /from "\.\/pf-guard\.js"/.test(sendSrc));
check("the sender page asks the rule before it locks",
  /shortfall\(\{/.test(sendSrc));

check("the sender page reads the balance before it locks",
  /const held = await PF\.balanceOf\(state\.wallet\.publicKey\);/.test(sendSrc));
check("the sender page refuses a lock it cannot pay for",
  /shortfall\(\{ held: heldPft, missing: heldPft === null, total: PF\.units\(totalNow\) \}\)/.test(sendSrc));
check("the refusal says nothing was sent",
  /Nothing was sent and nothing was spent/.test(sendSrc));
check("the sender page also says a shortfall before the press",
  /this lock needs .* and this wallet holds/.test(sendSrc) && /Nothing has been sent/.test(sendSrc));

console.log(failed ? failed + " check(s) failed" : "all checks passed");
process.exit(failed ? 1 : 0);
