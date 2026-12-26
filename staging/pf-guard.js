/* The shortfall rule, in one place so a test can run it instead of matching text.
 *
 * A lock may only be signed when the wallet can pay for it. The rule takes the balance the page
 * read and the total the lock needs, both in the token's smallest unit, and answers with the
 * balance when it is short, or null when the lock can go ahead. A balance that could not be read
 * is not a shortfall: the page says it could not read it instead of pretending the wallet is empty.
 */
export function shortfall({ held, missing, total }) {
  // a balance that could not be read is not a licence to send: the page cannot say what the wallet
  // holds, so it says that and holds, instead of letting the contract refuse it later.
  if (missing) return { unreadable: true };
  if (held === null || held === undefined) return null;
  if (!(Number(total) > 0)) return null;
  return Number(held) + 1e-9 < Number(total) ? { held: Number(held) } : null;
}

/* The sentence the page shows when the rule says no. Kept next to the rule so the two cannot drift. */
export function shortfallLine({ held, total, code, pft }) {
  return "this lock needs " + pft(total) + " " + code + " and this wallet holds " + pft(Math.round(held * 1e7)) + " " + code + ". Nothing has been sent. A new payment has to be smaller than that, or start a new round for a fresh wallet.";
}
