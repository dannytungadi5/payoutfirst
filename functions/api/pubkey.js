/* GET /api/pubkey - the Ed25519 key that signs paid quotes.
 *
 * A judge can verify any quote without trusting this server: take the `canonical` field from a
 * paid response and check `hash` against this key. Verification snippet is on /paid-quote.
 *
 * The key is read from QUOTE_PUBLIC_KEY when it is set. When it is not, the matching public key is
 * derived here from the signing key the server already holds, so this endpoint can never answer
 * null while quotes are being signed. The private key itself is never returned or logged.
 */
const b64urlToB64 = (s) => String(s).replace(/-/g, "+").replace(/_/g, "/") + "===".slice((String(s).length + 3) % 4);

async function derivePublicKey(env) {
  if (!env.QUOTE_PRIVATE_KEY) return { key: null, why: "QUOTE_PRIVATE_KEY is not set, so no quote can be signed" };
  let der;
  try { der = Uint8Array.from(atob(env.QUOTE_PRIVATE_KEY), (c) => c.charCodeAt(0)); }
  catch { return { key: null, why: "QUOTE_PRIVATE_KEY is not valid base64" }; }
  let jwk;
  try {
    const key = await crypto.subtle.importKey("pkcs8", der, { name: "Ed25519" }, true, ["sign"]);
    jwk = await crypto.subtle.exportKey("jwk", key);
  } catch {
    return { key: null, why: "QUOTE_PRIVATE_KEY is not a PKCS8 Ed25519 key" };
  }
  if (!jwk || !jwk.x) return { key: null, why: "the public key could not be exported from the signing key" };
  return { key: b64urlToB64(jwk.x), why: null };
}

export async function onRequestGet({ env }) {
  let publicKey = env.QUOTE_PUBLIC_KEY || null;
  let derived = false;
  let why = null;
  if (!publicKey) {
    const d = await derivePublicKey(env);
    publicKey = d.key;
    why = d.why;
    derived = !!publicKey;
  }
  return new Response(JSON.stringify({
    algorithm: "ed25519",
    publicKey,
    keyFormat: "raw 32-byte key, base64",
    source: publicKey ? (derived ? "derived from the signing key on this deployment" : "QUOTE_PUBLIC_KEY") : null,
    problem: why,
    verifies: "the `hash` field of a paid quote, over the `canonical` string",
  }), { headers: { "content-type": "application/json", "cache-control": "no-store" } });
}
