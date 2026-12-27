#!/usr/bin/env node
/* What the receipt's verdict says the money did, for a claim and for a reclaim.
 *
 * The sentence used to say "paid X to <payout address>" for every settlement, which for a reclaim
 * describes a payment that never happened: a reclaim returns the net and the fee to the sender. The
 * function is lifted out of the page and driven with both kinds, so the wording is checked rather
 * than eyeballed.
 */
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../staging/receipt.js", import.meta.url), "utf8");
let failed = 0;
const check = (name, ok, detail) => {
  if (ok) { console.log("ok    " + name); return; }
  failed += 1;
  console.log("FAIL  " + name + (detail ? ": " + detail : ""));
};

const dStart = src.indexOf("function destinationPhrase(");
const dEnd = src.indexOf("\nconst verdict", dStart);
check("the page has one destination phrase builder", dStart > 0 && dEnd > dStart);
const destinationPhrase = new Function("return " + src.slice(dStart, dEnd))();

const start = src.indexOf("function settlementSentence(");
const end = src.indexOf("\nconst verdict", start);
check("the page has one sentence builder", start > 0 && end > start);
const fnText = src.slice(start, end);
const settlementSentence = new Function("return " + fnText)();

const recipient = "GDKZDBNC2MPZLM76VTRI3HOJ6Q4LWXI52ZMCXPTEJH3Z5NFSL7WY52CH";
const sender = "GAXZ4AOZT3CIWTHMU22C7HZVHZ2OTKVJENBVXRNSK27YLAELSFDCWLRM";
const base = { payment_id: 84, net: "980000", fee: "12250", payout_address: recipient, asset: "PFT:GISSUER", settlement_kind: "claim" };

const claimed = settlementSentence(base, { fee: 12250, sender });
check("a claim says the legs were paid", /paid 0\.098 PFT to the legs/.test(claimed), claimed);
check("a claim does not mention a return", !/returned/.test(claimed), claimed);

const reclaimed = settlementSentence(Object.assign({}, base, { settlement_kind: "reclaim" }), { fee: 12250, sender });
check("a reclaim says the money went back to the sender", /returned 0\.098 PFT and the 0\.001225 PFT channel fee to the sender/.test(reclaimed), reclaimed);
check("a reclaim names the sender, not the payout address", reclaimed.includes(sender.slice(0, 8)) && !reclaimed.includes(recipient.slice(0, 8)), reclaimed);
check("a reclaim never says the recipient was paid", !/paid 0\.098 PFT to the legs/.test(reclaimed), reclaimed);

const noFee = settlementSentence(Object.assign({}, base, { settlement_kind: "reclaim", fee: undefined }), { sender });
check("a reclaim with no readable fee does not print NaN", !/NaN/.test(noFee), noFee);

/* A two-leg claim pays each leg to its own address. A sentence that names one address for the whole
 * net is wrong the moment the two legs differ, and the receipt already lists both. */
const legA = "GDKZDBNC2MPZLM76VTRI3HOJ6Q4LWXI52ZMCXPTEJH3Z5NFSL7WY52CH";
const legB = "GBWTP26TS3CBF7D7QLQNXAQQUHMVOTDDCLRSLCGESLR57SKG7T7YBBN5";
const twoLeg = settlementSentence(Object.assign({}, base, { payout_address: legA }), { fee: 12250, sender });
check("a two-leg claim does not name one address for the whole net",
  !twoLeg.includes(legA.slice(0, 8)) && !twoLeg.includes(legB.slice(0, 8)), twoLeg);
const claimFull = twoLeg + destinationPhrase(Object.assign({}, base, { payout_address: legA }));
check("the claim sentence names the destination exactly once",
  claimFull.split(legA.slice(0, 8)).length - 1 === 1, claimFull);
const reclaimFull = reclaimed + destinationPhrase(Object.assign({}, base, { settlement_kind: "reclaim", payout_address: recipient }));
check("the reclaim sentence names the sender, and labels the receipt's destination as one it does not pay",
  reclaimFull.includes(sender.slice(0, 8)) && /which a reclaim does not pay/.test(reclaimFull), reclaimFull);
check("the reclaim sentence does not call the payout address the recipient of the money",
  !/paid .* to the legs/.test(reclaimFull), reclaimFull);

check("the verdict no longer offers a claim after the payment settled",
  !/a payment can be claimed after this check/.test(src));
check("the verdict says a settled payment has nothing left to claim",
  /nothing left to claim or reclaim/.test(src));
const html = readFileSync(new URL("../staging/receipt.html", import.meta.url), "utf8").replace(/\s+/g, " ");
check("the page's own lede describes both settlements, not only a claim",
  /a claim pays each payout leg separately/.test(html) && /a reclaim returns the net and the channel fee to the sender/.test(html));
check("the embed carries no second copy of the receipt wording",
  !/paid .*to the legs|can be claimed after this check/.test(readFileSync(new URL("../staging/payoutfirst-embed.js", import.meta.url), "utf8")));

/* The receipt link belongs to the payment on screen.
 *
 * It used to survive a move to another payment, so a payment the escrow still held could be shown
 * under "The receipt for this payment" while the link opened a different, already settled payment's
 * receipt, which read CHAIN-VERIFIED. The rule and the words are functions in staging/pf-view.js, so
 * they are driven here rather than matched as text, and the page's own wiring is checked separately.
 */
const view = await import(new URL("../staging/pf-view.js", import.meta.url).href);
const receiveSrc = readFileSync(new URL("../staging/receive.js", import.meta.url), "utf8");

check("a payment the escrow still holds offers no receipt, whatever was built before",
  view.receiptOffer({ status: "LOCKED", viewingId: 88, receiptId: 9 }) === "none");
check("a settled payment with no receipt built yet points at Track",
  view.receiptOffer({ status: "CLAIMED", viewingId: 9, receiptId: null }) === "track");
check("a settled payment with its own receipt offers it",
  view.receiptOffer({ status: "CLAIMED", viewingId: 9, receiptId: 9 }) === "receipt");
check("a receipt built for another payment is not offered",
  view.receiptOffer({ status: "CLAIMED", viewingId: 88, receiptId: 9 }) === "none");
check("a reclaim follows the same rule",
  view.receiptOffer({ status: "RECLAIMED", viewingId: 12, receiptId: 12 }) === "receipt");
check("the same id as a number and as a string is the same payment",
  view.receiptOffer({ status: "CLAIMED", viewingId: "9", receiptId: 9 }) === "receipt");
check("with no payment on screen there is no offer",
  view.receiptOffer({ status: "CLAIMED", viewingId: null, receiptId: 9 }) === "none");
const hiddenView = view.receiptLinkView({ offer: "none", id: 88, href: "./receipt.html#r=x" });
check("the link is hidden, not relabelled, when there is no offer",
  hiddenView.hidden === true && hiddenView.href === null);
const shownView = view.receiptLinkView({ offer: "receipt", id: 9, href: "./receipt.html#r=x" });
check("the offered receipt keeps its own href",
  shownView.hidden === false && shownView.href === "./receipt.html#r=x" && shownView.text === "The receipt for this payment");
const trackView = view.receiptLinkView({ offer: "track", id: 9, href: null });
check("track names the payment on screen", trackView.href === "./track.html?id=9" && /payment 9/.test(trackView.text));
check("the page drops a receipt built for another payment",
  /if \(state\.receipt && String\(state\.receipt\.id\) !== String\(p\.id\)\) state\.receipt = null;/.test(receiveSrc));
check("the page clears it before it reads a new id",
  /state\.claim = null;\n  state\.receipt = null;\n  paintReceiptLink\(null\);/.test(receiveSrc));
check("the receipt link is written in one place",
  (receiveSrc.match(/\$\("l-receipt"\)/g) || []).length === 1);

console.log(failed ? failed + " check(s) failed" : "all receipt checks passed");
process.exit(failed ? 1 : 0);
