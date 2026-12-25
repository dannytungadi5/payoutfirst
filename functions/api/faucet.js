/* POST /api/faucet - send a fixed amount of the test token to a session wallet.
 *
 * Body: {"address":"G..."}  (the session wallet's public key)
 *
 * Limits: one send per address, plus a per-IP hourly cap, both kept in the USED KV binding.
 */

import { Horizon, Keypair, TransactionBuilder, Networks, Asset, Operation, StrKey } from "@stellar/stellar-sdk";

const HORIZON = "https://horizon-testnet.stellar.org";
// The escrow contract locks whatever token the caller passes, so the faucet must hand out exactly
// the asset the contract is being used with. That asset comes from env.ASSET; if it is missing or
// does not match CONTRACT_ASSET, the faucet refuses instead of sending the wrong thing.
const CONTRACT_ASSET = "USDC:GAXV423REMYNXMMT4RAZYRPE3MRBALCPOL24SHBDNXW2POCPXINMR7ZC";
const AMOUNT = "5.0000000";      // fixed, small, refillable
const PER_IP_PER_HOUR = 5;
const ADDRESS_TTL_SECONDS = 60 * 60 * 24 * 365;
const IP_TTL_SECONDS = 60 * 60;

const json = (body, status) => new Response(JSON.stringify(body, null, 2), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});

export async function onRequestPost({ request, env }) {
  const configured = String(env.ASSET || "").trim();
  if (!configured) {
    return json({ error: "faucet not configured", detail: "ASSET is not set; it must name the same asset the escrow contract uses" }, 503);
  }
  if (configured !== CONTRACT_ASSET) {
    return json({ error: "asset mismatch",
      detail: `ASSET is ${configured} but the escrow contract uses ${CONTRACT_ASSET}; refusing to send a different asset` }, 503);
  }
  const [code, issuer] = configured.split(":");
  const ASSET = new Asset(code, issuer);
  if (!env.FAUCET_SECRET) {
    return json({ error: "faucet not configured", detail: "the operator has not set FAUCET_SECRET yet" }, 503);
  }
  if (!env.USED) {
    return json({ error: "faucet not configured", detail: "the USED KV binding is missing, so limits cannot be enforced" }, 503);
  }

  let body;
  try { body = await request.json(); } catch (e) { return json({ error: "bad request", detail: "body must be JSON: {\"address\":\"G...\"}" }, 400); }
  const address = String(body && body.address || "").trim().toUpperCase();
  if (!StrKey.isValidEd25519PublicKey(address)) {
    return json({ error: "bad address", detail: "that is not a valid Stellar public key (G..., 56 characters)" }, 400);
  }

  // one send per address
  const addrKey = `faucet:addr:${address}`;
  if (await env.USED.get(addrKey)) {
    return json({ error: "already sent", detail: "this address already received its test tokens" }, 429);
  }

  // per-IP hourly cap
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  const hour = Math.floor(Date.now() / 3600000);
  const ipKey = `faucet:ip:${ip}:${hour}`;
  const used = Number(await env.USED.get(ipKey) || "0");
  if (used >= PER_IP_PER_HOUR) {
    return json({ error: "rate limited", detail: `at most ${PER_IP_PER_HOUR} requests per IP per hour` }, 429);
  }

  const server = new Horizon.Server(HORIZON);
  const kp = Keypair.fromSecret(env.FAUCET_SECRET);

  // the destination must already trust the asset, otherwise the payment fails on chain
  let dest;
  try { dest = await server.loadAccount(address); }
  catch (e) { return json({ error: "wallet not found", detail: "that account is not on testnet yet; the page funds it with friendbot first" }, 409); }
  const line = dest.balances.find((b) => b.asset_code === ASSET.code && b.asset_issuer === ASSET.issuer);
  if (!line) {
    return json({ error: "no trustline", detail: `add the trustline for ${configured} from the wallet first, then ask again` }, 409);
  }

  // reserve the slot before sending, so two parallel requests cannot both spend it
  await env.USED.put(addrKey, new Date().toISOString(), { expirationTtl: ADDRESS_TTL_SECONDS });
  await env.USED.put(ipKey, String(used + 1), { expirationTtl: IP_TTL_SECONDS });

  try {
    const src = await server.loadAccount(kp.publicKey());
    const tx = new TransactionBuilder(src, { fee: "100000", networkPassphrase: Networks.TESTNET })
      .addOperation(Operation.payment({ destination: address, asset: ASSET, amount: AMOUNT }))
      .setTimeout(60)
      .build();
    tx.sign(kp);
    const res = await server.submitTransaction(tx);
    return json({ sent: AMOUNT, asset: configured, to: address, hash: res.hash,
      explorer: `https://stellar.expert/explorer/testnet/tx/${res.hash}`, ledger: res.ledger }, 200);
  } catch (e) {
    // the send failed: give the slot back so the person can retry
    await env.USED.delete(addrKey);
    await env.USED.put(ipKey, String(used), { expirationTtl: IP_TTL_SECONDS });
    const detail = e && e.response && e.response.data ? JSON.stringify(e.response.data).slice(0, 400) : String(e && e.message || e);
    return json({ error: "send failed", detail }, 502);
  }
}

export async function onRequestGet() {
  return json({ error: "method not allowed", detail: "POST {\"address\":\"G...\"} to this endpoint" }, 405);
}
