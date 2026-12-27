/* PayoutFirst - one place that turns a contract's error number into a sentence.
 *
 * The escrow and the account number their errors separately, and the token contract numbers its own
 * differently again, so a bare number means nothing until the contract that refused it is known.
 * This module owns the two maps and the one function that reads them; staging/pf-peer.js imports it,
 * and staging/payoutfirst-embed.js keeps a copy because it is a single drop-in file that cannot
 * import anything. scripts/error_checks.mjs fails the build if the copy and this module drift.
 */

/* The escrow's own error numbers, in the order the contract declares them. A number is only ever
 * read through the map of the contract that refused it. */
const ESCROW_ERRORS = {
  1: "the amount must be greater than zero",
  2: "the deadline must be in the future",
  3: "a payment needs at least one payout leg",
  4: "the legs must add up to exactly 10000 bps",
  5: "no payment with that id on this contract",
  6: "this payment was already claimed or already reclaimed",
  7: "the deadline has passed, so the recipient can no longer claim",
  8: "the deadline has not been reached, so the sender cannot reclaim yet",
  9: "the caller is not the recipient recorded at lock time",
  10: "the caller is not the sender recorded at lock time",
  11: "the quoted net is larger than the amount being locked",
  12: "the fee is above the ceiling the contract allows",
  13: "the claim asked to pay somewhere other than the destination locked at lock time",
  14: "the claim's quote hash, net, fee or expiry does not match what was locked",
  15: "an amount calculation overflowed",
  16: "that payout channel is not one the contract knows, so it has no agreed fee",
  17: "the legs carried by the settlement are not the legs agreed at lock time",
  18: "the net would be below the floor the recipient set, so the contract refused the lock with BelowFloor",
  19: "one leg would receive less than the floor that leg was given, so the contract refused the lock with LegBelowFloor",
  20: "the token in the lock is not the token this contract pays in",
  21: "the payout id in the claim is not the one recorded at lock time",
  22: "that payout id was already used by an earlier payment",
  23: "the floor cannot be negative",
  24: "the payout id is not a valid id",
  25: "the deadline is further out than the contract allows",
};

const ACCOUNT_ERRORS = {
  3: "the destination is not one this account allows",
  4: "the account's limit for this period would be exceeded",
  9: "the account does not allow this operation in this context",
};

/* The token contract's own numbers, and only the ones this build has evidence for. A lock moves the
 * token inside the escrow's call, so a token refusal arrives on the lock path carrying a number of
 * its own: 10 is a transfer the wallet cannot cover. A number that is not here is reported as an
 * unnamed token refusal, never borrowed from another contract's table. */
const TOKEN_ERRORS = {
  10: "the wallet does not hold enough PFT to cover this amount and the fee",
};


export function explainContractError(text, opts) {
  const o = opts || {};
  const knownOrigin = o.knownOrigin || null;
  const account = o.account || null;
  const escrow = o.escrow || null;
  const raw = String(text == null ? "" : text);
  const m = raw.match(/(?:Error\()?Contract,?\s*#(\d+)/i);
  if (!m) return raw;
  const n = Number(m[1]);
  const origin = knownOrigin
    || (account && raw.includes(account) ? "account" : escrow && raw.includes(escrow) ? "escrow" : null);
  const named = origin ? { escrow: ESCROW_ERRORS, account: ACCOUNT_ERRORS, token: TOKEN_ERRORS }[origin] : null;
  // the sentence has to end: callers put their own sentence after it ("Nothing was sent by this
  // click."), and without the full stop the two ran together
  if (named && named[n]) return named[n] + " (" + origin + " contract error " + n + ").";
  if (named) return "the " + origin + " contract refused with error " + n + ", and this page has no sentence for that number (contract error " + n + ")";
  // The number on its own does not say which contract refused it, and a sentence borrowed from the
  // wrong one is worse than none: a failed balance transfer read as "not the sender" sends a reader
  // looking for the wrong problem. Name the number, say the origin is unknown, point at the balance.
  return "a contract refused with error " + n + ", and this page cannot tell which contract refused it, so it will not guess at a meaning. Check the wallet balance first, then try again (contract error " + n + ").";
}
