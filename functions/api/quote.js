/* POST /api/quote - a quote sold per call, paid on Stellar testnet (x402 "exact" scheme).
 *
 * Flow: no payment -> 402 with the payment requirements. Payment -> the server reads the
 * transaction from Horizon itself, checks asset, amount, payTo and nonce, refuses a transaction
 * it has already accepted, then answers with the quote plus a server signature over it.
 *
 * Env: PAY_TO, ASSET (CODE:ISSUER), PRICE, QUOTE_TTL_SECONDS, QUOTE_PRIVATE_KEY,
 *      QUOTE_PUBLIC_KEY, USED (KV binding, required: no anti-replay, no quote)
 */

const HORIZON = "https://horizon-testnet.stellar.org";
const NETWORK = "stellar:testnet";

function requirements(env, url) {
  return {
    scheme: "exact",
    network: NETWORK,
    asset: env.ASSET,
    amount: env.PRICE || "0.0100000",
    payTo: env.PAY_TO,
    resource: url,
    description: "One signed FX quote",
    expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
  };
}

async function readPayment(txHash) {
  const res = await fetch(`${HORIZON}/transactions/${txHash}`);
  if (!res.ok) return null;
  const tx = await res.json();
  const ops = await (await fetch(`${HORIZON}/transactions/${txHash}/operations`)).json();
  return { tx, ops: (ops._embedded || {}).records || [] };
}

async function verify(env, txHash, nonce) {
  /* No silent fallback: without the KV binding there is no anti-replay, so the endpoint refuses
     to sell a quote at all rather than accept the same payment twice after a cold start. */
  if (!env.USED) {
    return { ok: false, reason: "server misconfigured: the USED KV binding is missing, so payments cannot be checked for replay", config: true };
  }
  const seen = await env.USED.get(txHash);
  if (seen) return { ok: false, reason: "replay: this transaction was already used" };
  const data = await readPayment(txHash);
  if (!data) return { ok: false, reason: "transaction not found on the network" };
  const { tx, ops } = data;
  if (!tx.successful) return { ok: false, reason: "transaction failed on chain" };
  if ((tx.memo || "") !== nonce) return { ok: false, reason: "nonce does not match the quote request" };
  const [code, issuer] = (env.ASSET || "").split(":");
  for (const op of ops) {
    if (op.type !== "payment" || op.to !== env.PAY_TO) continue;
    if (op.asset_type === "native") continue;
    if (op.asset_code !== code || op.asset_issuer !== issuer) return { ok: false, reason: "wrong asset" };
    if (op.amount !== (env.PRICE || "0.0100000")) return { ok: false, reason: "wrong amount: " + op.amount };
    await env.USED.put(txHash, nonce, { expirationTtl: 86400 });
    return { ok: true, amount: op.amount, asset: `${op.asset_code}:${op.asset_issuer}`, from: op.from, ledger: tx.ledger };
  }
  return { ok: false, reason: "no payment to payTo in this transaction" };
}

/* Ed25519 over the canonical quote, so anyone holding the public key can verify a quote
   without asking this server. QUOTE_PRIVATE_KEY is a base64 PKCS8 key; the matching public
   key is returned in every response and published on /paid-quote.
   Ed25519 is the only scheme. Without the key the endpoint refuses to sign: there is no
   fallback, because a quote nobody outside this server can verify is not a quote. */
async function sign(env, payload) {
  if (!env.QUOTE_PRIVATE_KEY) {
    return { config: "server misconfigured: QUOTE_PRIVATE_KEY is not set, so no quote can be signed with Ed25519" };
  }
  const bytes = new TextEncoder().encode(payload);
  let der, key;
  try { der = Uint8Array.from(atob(env.QUOTE_PRIVATE_KEY), (c) => c.charCodeAt(0)); }
  catch { return { config: "server misconfigured: QUOTE_PRIVATE_KEY is not valid base64" }; }
  try { key = await crypto.subtle.importKey("pkcs8", der, { name: "Ed25519" }, false, ["sign"]); }
  catch { return { config: "server misconfigured: QUOTE_PRIVATE_KEY is not a PKCS8 Ed25519 key" }; }
  const sig = await crypto.subtle.sign("Ed25519", key, bytes);
  return { scheme: "ed25519", hash: hex(sig), publicKey: env.QUOTE_PUBLIC_KEY || null };
}

function hex(buf) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function canonical(obj) {
  if (obj === null || typeof obj !== "object") return JSON.stringify(obj);
  if (Array.isArray(obj)) return "[" + obj.map(canonical).join(",") + "]";
  return "{" + Object.keys(obj).sort().map((k) => JSON.stringify(k) + ":" + canonical(obj[k])).join(",") + "}";
}

export async function onRequestPost({ request, env }) {
  const url = new URL(request.url);
  const body = await request.json().catch(() => ({}));
  const paid = request.headers.get("x-payment");
  if (!paid) {
    const req = requirements(env, url.toString());
    return new Response(JSON.stringify({ error: "payment required", accepts: [req] }), {
      status: 402, headers: { "content-type": "application/json", "x-payment-required": JSON.stringify(req) },
    });
  }
  let proof;
  try { proof = JSON.parse(atob(paid)); } catch { return json({ error: "x-payment header is not valid base64 JSON" }, 400); }
  if (!proof.tx || !proof.nonce) return json({ error: "x-payment needs tx and nonce" }, 400);

  const verdict = await verify(env, proof.tx, proof.nonce);
  if (verdict.config) return json({ error: verdict.reason }, 500);
  if (!verdict.ok) return json({ error: verdict.reason }, 402);

  const quote = {
    quoteId: proof.nonce,
    pair: body.pair || "USD/IDR",
    rate: body.rate || null,
    amount: body.amount || null,
    fee: body.fee || null,
    netAmount: body.netAmount || null,
    channel: body.channel || "bank",
    issuedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + Number(env.QUOTE_TTL_SECONDS || 3600) * 1000).toISOString(),
    payment: { tx: proof.tx, ledger: verdict.ledger, amount: verdict.amount, asset: verdict.asset },
  };
  const payload = canonical(quote);
  const sig = await sign(env, payload);
  if (sig.config) return json({ error: sig.config }, 500);
  return json({ quote, hash: sig.hash, signatureScheme: sig.scheme, publicKey: sig.publicKey, canonical: payload }, 200);
}

function json(obj, status) {
  return new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json" } });
}
