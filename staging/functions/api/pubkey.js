/* GET /api/pubkey - the Ed25519 key that signs paid quotes.
 *
 * A judge can verify any quote without trusting this server: take the `canonical` field from a
 * paid response and check `hash` against this key. Verification snippet is on /paid-quote.
 */
// Testnet configuration, not a secret: the public key is meant to be published.
const DEFAULT_PUBLIC_KEY = "JVmpeCxbmSWxO9+Fx+yBA3SOGDKhPnVK/qmAi1ZTW84=";

export async function onRequestGet({ env }) {
  return new Response(JSON.stringify({
    algorithm: "ed25519",
    publicKey: env.QUOTE_PUBLIC_KEY || DEFAULT_PUBLIC_KEY,
    keyFormat: "raw 32-byte key, base64",
    verifies: "the `hash` field of a paid quote, over the `canonical` string",
  }), { headers: { "content-type": "application/json" } });
}
