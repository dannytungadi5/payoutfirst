// Checks the decimal-to-stroop conversion the pages use, offline and without a browser.
//
// The floor field was read with Number() and multiplied by 1e7. For "0.0000021" that is
// 20.999999999999996, and the rounding then signed 20 stroops for an amount of 21: the page showed one
// number and the signature covered another. Only some amounts do this (0.0000003 survives), so the
// check below runs the values that do as well as the round trip back to what the page prints.
import fs from "node:fs";
import { stroopsFromDecimal, stroopsFromAmount, decimalFromStroops } from "../staging/pf-units.js";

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
  [".5", 5000000],
  [".0000003", 3],
  ["5.", 50000000],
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
for (const bad of ["0.00000001", "1.23456789", "abc", "", "1e7", "-1", "1.2.3", "1.234,5", "1,234.5", "  "]) {
  let threw = false;
  try { stroopsFromDecimal(bad); } catch (e) { threw = true; }
  check(threw, `"${bad}" is refused, not rounded`);
}

// a comma is a decimal separator, and both entry points have to agree about it: the two pages used
// to differ, one accepting "0,1" and the other refusing it, because the rewrite lived in one of them
for (const typed of ["1,5", "0,1", "1.234,5", "1,234.5"]) {
  const results = [];
  for (const fn of [stroopsFromDecimal, stroopsFromAmount]) {
    try { results.push(fn(typed)); } catch (e) { results.push("threw"); }
  }
  const accepted = results[0] === results[1];
  const correct = typed === "1,5" ? 15000000 : typed === "0,1" ? 1000000 : null;
  check(accepted && (correct === null ? results[0] === "threw" : results[0] === correct),
    `"${typed}" reads the same through both entry points (${results.join(" / ")})`);
}

// the parser the pages use takes what a field holds: a string someone typed, or a number the page
// already read back. A number goes through its own shortest decimal form, so 0.04 is 400000 and not
// 399999.99999999994, which is what the float multiply produced.
for (const [value, expected] of [[0.04, 400000], [0.1, 1000000], [1.2345678, 12345678], [".5", 5000000], ["1,5", 15000000], ["0.0000003", 3], [3e-7, 3], [1e-6, 10], [0.10125, 1012500]]) {
  let got = null;
  try { got = stroopsFromAmount(value); } catch (e) { got = "threw: " + e.message; }
  check(got === expected, `${JSON.stringify(value)} reads as ${expected} stroops through stroopsFromAmount`, String(got));
}

// and the round trip for the amounts a payment actually uses
for (const stroops of [400000, 1000000, 1012500, 12345678, 70000001]) {
  const text = decimalFromStroops(stroops);
  let back = null;
  try { back = stroopsFromAmount(text); } catch (e) { back = "threw: " + e.message; }
  check(back === stroops, `${stroops} prints as ${text} and reads back the same through stroopsFromAmount`, String(back));
  check(stroopsFromAmount(Number(text)) === stroops, `${text} as a number reads back the same too`, String(stroopsFromAmount(Number(text))));
}

// a number that is not already on seven decimals is refused, not rounded: 0.00000035 is 3.5e-7, and
// rounding it to seven decimals signed 0.0000003 for a field that said 0.00000035
for (const bad of [0.00000035, 3.5e-7, 0.10000005, 1.23456789]) {
  let threw = false;
  try { stroopsFromAmount(bad); } catch (e) { threw = true; }
  check(threw, `${bad} is refused as a number, not rounded to seven decimals`);
}

for (const bad of ["", ".", "abc", "-1", 1e14, -0.5]) {
  let threw = false;
  try { stroopsFromAmount(bad); } catch (e) { threw = true; }
  check(threw, `stroopsFromAmount refuses "${bad}"`);
}

/* Every surface that can start a lock or a request has to read the amount through this one function.
 * A path that read it with a lenient helper would turn an eight-decimal amount into NaN, refuse it
 * with "the amount must be greater than zero", and never say what was actually wrong. These two
 * checks read the pages themselves, so a new path that skips the gate fails here. */
for (const [file, what] of [["staging/send.js", "the request path"], ["staging/payoutfirst-embed.js", "the embed's lock"]]) {
  const source = fs.readFileSync(new URL("../" + file, import.meta.url).pathname, "utf8");
  check(source.includes("stroopsFromAmount"), `${what} reads its amount through stroopsFromAmount (${file})`);
  check(!/PF\.stroops\(/.test(source), `${what} no longer reads an amount through the lenient PF.stroops (${file})`);
}

if (failures) {
  console.log(`amount checks: ${failures} failed`);
  process.exit(1);
}
console.log("amount checks: all passed");
