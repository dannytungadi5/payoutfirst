// Checks the decimal-to-stroop conversion the pages use, offline and without a browser.
//
// The floor field was read with Number() and multiplied by 1e7. For "0.0000003" that is
// 2.9999999999999996, and the rounding then signed a floor one stroop below the number on screen: the
// page showed one amount and the signature covered another. This checks the conversion against the
// digits, including the round trip back to what the page prints, for every place a seven-decimal
// amount can go wrong.
import { stroopsFromDecimal, decimalFromStroops } from "../staging/pf-units.js";

let failures = 0;
function check(ok, what, detail) {
  if (ok) { console.log("PASS", what); return; }
  failures += 1;
  console.log("FAIL", what, detail === undefined ? "" : "— " + detail);
}

const cases = [
  ["0", 0],
  ["0.0000001", 1],
  ["0.0000003", 3],
  ["0.000001", 10],
  ["0.1", 1000000],
  ["0.15", 1500000],
  ["1", 10000000],
  ["1.2345678", 12345678],
  ["99999999.9999999", 999999999999999],
  ["00012.5", 125000000],
  ["7.0000000", 70000000],
];

for (const [text, expected] of cases) {
  let got = null;
  try { got = stroopsFromDecimal(text); } catch (e) { got = "threw: " + e.message; }
  check(got === expected, `${text} reads as ${expected} stroops`, String(got));
}

// the round trip: what the page prints for a stroop count has to read back as the same count
for (const stroops of [0, 1, 3, 10, 1000000, 1500000, 12345678, 999999999999999]) {
  const text = decimalFromStroops(stroops);
  let back = null;
  try { back = stroopsFromDecimal(text); } catch (e) { back = "threw: " + e.message; }
  check(back === stroops, `${stroops} prints as ${text} and reads back the same`, String(back));
  check(!/\.\d*0$/.test(text), `${text} carries no trailing zero`, text);
}

// seven decimals is the limit: eight is refused rather than rounded, and non-decimals are refused
for (const bad of ["0.00000001", "1.23456789", "abc", "", "1e7", "-1", "1,5", "1.2.3", "  "]) {
  let threw = false;
  try { stroopsFromDecimal(bad); } catch (e) { threw = true; }
  check(threw, `"${bad}" is refused, not rounded`);
}

if (failures) {
  console.log(`amount checks: ${failures} failed`);
  process.exit(1);
}
console.log("amount checks: all passed");
