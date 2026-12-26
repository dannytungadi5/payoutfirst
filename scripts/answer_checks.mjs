// Checks the answer-versus-request comparison the sender page runs, using the same function the
// page imports. This is a code-level proof: it feeds the function the cases, including an answer
// signed over a different token, and prints what the page would refuse and why.
import { answerMismatches } from "../staging/pf-peer.js";

const TOKEN = "CCBT565O7Y2CBPCE7W6AWOMR2KNMM3LY2KTDEHGEGXDFCWZSPSCLRHMN";
const OTHER_TOKEN = "CDVNBGKX4VVTTS7YUVQ2DW5NEBKY352X2JB5AXDPLMSZ62WOKODHVEQ3";
const request = {
  quote: "7dca4f820ba9350e5f73716b9fe30515fc78446fcf1f2f96ec40aecd18f3dd2f",
  sender: "GCSJF2BBGEU6TBFHUG4TGW7PBNKEHZOSCCXTFD4YUSQDJB5RHF2SK3DR",
  net: "100000",
  deadline: 1798276450,
  token: TOKEN,
};
const answer = {
  quoteHash: request.quote,
  sender: request.sender,
  net: 100000,
  deadline: request.deadline,
  token: TOKEN,
};

let failed = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed += 1;
  console.log((ok ? "PASS " : "FAIL ") + name + " -> " + JSON.stringify(got));
}

check("an answer for this request is accepted", answerMismatches(answer, request, TOKEN), []);
check(
  "an answer signed over another token is refused, naming the token",
  answerMismatches({ ...answer, token: OTHER_TOKEN }, request, TOKEN),
  ["token"],
);
check(
  "an answer for another quote hash is refused",
  answerMismatches({ ...answer, quoteHash: "00" }, request, TOKEN),
  ["quote hash"],
);
check("an answer for another amount is refused", answerMismatches({ ...answer, net: 1 }, request, TOKEN), ["amount"]);
check(
  "an answer for another deadline is refused",
  answerMismatches({ ...answer, deadline: 1 }, request, TOKEN),
  ["deadline"],
);
check("an answer from another sender is refused", answerMismatches({ ...answer, sender: "GAAA" }, request, TOKEN), ["sender"]);
check(
  "a request built with another token and an answer to match is still refused by this build",
  answerMismatches({ ...answer, token: OTHER_TOKEN }, { ...request, token: OTHER_TOKEN }, TOKEN),
  ["token"],
);

if (failed) {
  console.log(failed + " check(s) failed");
  process.exit(1);
}
console.log("all checks passed");
