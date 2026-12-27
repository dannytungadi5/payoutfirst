/* Decimal amounts to the token's smallest unit, exactly.
 *
 * An amount typed as "0.0000021" is 21 stroops. Reading it with Number() and multiplying by 1e7 gives
 * 20.999999999999996, and Math.floor then takes a stroop off: the page shows the right number and
 * signs a different one. Not every amount does this - 0.0000003 survives the multiply - which is what
 * makes it worth fixing rather than noting: it bites some values and not others. Everything here works
 * on the digits of the string, so what is shown and what is signed are the same number.
 *
 * Seven decimals is the token's precision. More than that is refused rather than rounded, because a
 * number the token cannot hold is not a number this page should quietly change.
 */

const SCALE = 7;

/* One reader for the decimal separator.
 *
 * A comma is how most of the world writes 0,1, and this token has no thousands separator to confuse
 * it with: "1,5" is one and a half and "1.234,5" is refused rather than guessed at. Every parse in
 * this build goes through here, so the two pages cannot disagree about what a comma means.
 */
export function normalizeDecimal(text) {
  const raw = String(text == null ? "" : text).trim().replace(/\s+/g, "");
  if (raw.includes(",") && raw.includes(".")) {
    throw new Error("this amount uses both a comma and a dot as a separator: write it with one of them, like 0.1 or 0,1");
  }
  return raw.replace(",", ".");
}

export function stroopsFromDecimal(text) {
  const raw = normalizeDecimal(text);
  if (!raw) throw new Error("no amount was given");
  // ".5" is 0.5: a dot with no digit in front of it is a normal way to type a fraction, and refusing
  // it was a rule this page made up rather than one the token has. A bare "." or an empty string is
  // still refused, because there is no number in it.
  const match = /^([0-9]*)(?:\.([0-9]*))?$/.exec(raw);
  if (!match || (!match[1] && !match[2])) throw new Error("this is not a plain decimal amount: use digits and at most one decimal separator, with no sign and no exponent");
  const whole = match[1] || "0";
  const fraction = match[2] || "";
  if (fraction.length > SCALE) {
    throw new Error("this amount has more than " + SCALE + " decimals, which is finer than the token can hold: give it with at most " + SCALE + " digits after the dot");
  }
  const scaled = whole + fraction.padEnd(SCALE, "0");
  const trimmed = scaled.replace(/^0+(?=\d)/, "");
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value)) throw new Error("this amount is larger than the token can count");
  return value;
}

/* An amount as a page holds it: a number from a parsed field, or the string someone typed. A number
 * goes through its own shortest decimal form, which is the one the page printed, so nothing is
 * rounded twice. Junk throws here; the pages that used to get NaN from a float multiply keep their
 * own handling by wrapping this.
 */
export function stroopsFromAmount(value) {
  if (typeof value === "number") {
    // A number carries no digits of its own: 3e-7 is how JavaScript writes 0.0000003, and a decimal
    // regex would refuse it. Seven decimals is what the token holds, so a number is read at that
    // precision - but only if it already sits on it. Rounding here would sign an amount the field did
    // not say: 0.00000035 is not a number this token can hold, and it is refused, not turned into
    // 0.0000003.
    if (!Number.isFinite(value) || value < 0 || value >= 1e14) throw new Error("this is not an amount");
    const rounded = value.toFixed(7);
    if (Number(rounded) !== value) {
      throw new Error("this amount has more than 7 decimals, which is finer than the token can hold");
    }
    return stroopsFromDecimal(rounded);
  }
  return stroopsFromDecimal(value);
}

export function decimalFromStroops(stroops) {
  const value = Number(stroops);
  if (!Number.isSafeInteger(value) || value < 0) throw new Error("a stroop count is a whole number, zero or more");
  const text = String(value).padStart(SCALE + 1, "0");
  const whole = text.slice(0, -SCALE).replace(/^0+(?=\d)/, "");
  const fraction = text.slice(-SCALE).replace(/0+$/, "");
  return fraction ? whole + "." + fraction : whole;
}
