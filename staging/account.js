/* PayoutFirst - the policy account, run end to end from the page that describes it.
 *
 * Five steps, in the order the contract requires them: a passkey, a funded wallet, the account that
 * holds that passkey, a payment locked to the account, and a settlement the account authorises. Every
 * value shown comes from the chain, and every signature is made by the passkey in this browser: this
 * page holds no secret of its own.
 */
import * as PF from "./pf-peer.js";

const $ = (id) => document.getElementById(id);
const state = { credId: null, pub65: null, wallet: null, kp: null, account: null, payment: null, quote: null };
const ACCOUNT_WASM_HASH = "7de489dc9b3408c1dcb21c1ac75c4d020c4faa4031baf1f881c91e8f185813a6";
const LIMIT = 2000000000;      // 200.00 PFT per period, the same policy the build ships with
const PERIOD_LEN = 86400;

function say(id, text, tone) {
  const el = $(id);
  if (!el) return;
  el.textContent = text;
  if (tone) el.setAttribute("data-tone", tone); else el.removeAttribute("data-tone");
}
const done = (id) => { const s = $(id); if (s) s.setAttribute("data-state", "done"); };
const hex = (b) => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
const b64urlToBytes = (s) => Uint8Array.from(atob(String(s).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

/* DER ECDSA to the raw r||s pair the contract verifies, low-S as secp256r1_verify requires. */
function derToRaw(der) {
  const n = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551n;
  let i = 0;
  if (der[i++] !== 0x30) throw new Error("not a DER signature");
  let len = der[i++];
  if (len & 0x80) { const k = len & 0x7f; len = 0; for (let j = 0; j < k; j++) len = (len << 8) | der[i++]; }
  const readInt = () => {
    if (der[i++] !== 0x02) throw new Error("not a DER integer");
    let l = der[i++];
    if (l & 0x80) { const k = l & 0x7f; l = 0; for (let j = 0; j < k; j++) l = (l << 8) | der[i++]; }
    let v = 0n;
    for (let j = 0; j < l; j++) v = (v << 8n) | BigInt(der[i++]);
    return v;
  };
  const r = readInt(), s0 = readInt();
  const s = s0 > n / 2n ? n - s0 : s0;
  const out = new Uint8Array(64);
  const be = (v) => { const h = v.toString(16).padStart(64, "0"); return Uint8Array.from(h.match(/../g).map((x) => parseInt(x, 16))); };
  out.set(be(r), 0); out.set(be(s), 32);
  return out;
}


/* The credential's public key, read out of the attestation the browser returns.
 *
 * Chrome exposes PublicKeyCredential.getPublicKey() in recent builds, but not in all of them, and a
 * passkey the page cannot read is a step a reader cannot finish. So the key comes out of the
 * attestation object itself: a small CBOR map whose authData ends with the COSE key the account will
 * verify against. Only the few CBOR types an attestation uses are handled here. */
function cborDecode(buf) {
  let i = 0;
  const need = (n) => { if (i + n > buf.length) throw new Error("attestation is shorter than its CBOR says"); };
  const readLen = (ai) => {
    if (ai < 24) return ai;
    if (ai === 24) { need(1); return buf[i++]; }
    if (ai === 25) { need(2); const v = (buf[i] << 8) | buf[i + 1]; i += 2; return v; }
    if (ai === 26) { need(4); const v = ((buf[i] << 24) | (buf[i + 1] << 16) | (buf[i + 2] << 8) | buf[i + 3]) >>> 0; i += 4; return v; }
    throw new Error("unsupported CBOR length");
  };
  const item = () => {
    need(1);
    const b = buf[i++], major = b >> 5, ai = b & 0x1f;
    if (major === 0) return readLen(ai);
    if (major === 1) return -1 - readLen(ai);
    if (major === 2) { const l = readLen(ai); need(l); const out = buf.slice(i, i + l); i += l; return out; }
    if (major === 3) { const l = readLen(ai); need(l); const out = new TextDecoder().decode(buf.slice(i, i + l)); i += l; return out; }
    if (major === 5) { const l = readLen(ai); const m = {}; for (let k = 0; k < l; k++) { const key = item(); m[key] = item(); } return m; }
    if (major === 4) { const l = readLen(ai); const a = []; for (let k = 0; k < l; k++) a.push(item()); return a; }
    if (major === 7) return null;
    throw new Error("unsupported CBOR type");
  };
  return item();
}

function publicKeyFromAttestation(attestationObject) {
  const att = cborDecode(new Uint8Array(attestationObject));
  const authData = att.authData;
  const flags = authData[32];
  if (!(flags & 0x40)) throw new Error("the attestation carries no credential public key");
  const credIdLen = (authData[53] << 8) | authData[54];
  const coseStart = 55 + credIdLen;
  const cose = cborDecode(authData.slice(coseStart));
  const x = cose[-2], y = cose[-3];
  if (!x || !y || x.length !== 32 || y.length !== 32) throw new Error("the credential public key is not a P-256 point");
  const out = new Uint8Array(65);
  out[0] = 4; out.set(x, 1); out.set(y, 33);
  return out;
}

/* The assertion the account's __check_auth reads: the browser signs sha256(authData || sha256(clientDataJSON))
 * over a challenge that must be the authorization payload hash. */
async function assertion(payloadHash) {
  const allow = [{ type: "public-key", id: b64urlToBytes(state.credId) }];
  const a = await navigator.credentials.get({ publicKey: {
    challenge: new Uint8Array(payloadHash), rpId: location.hostname, allowCredentials: allow,
    userVerification: "required", timeout: 60000 } });
  return { ad: new Uint8Array(a.response.authenticatorData), cd: new Uint8Array(a.response.clientDataJSON),
           sig: new Uint8Array(a.response.signature) };
}



/* ---- 01 the passkey ---------------------------------------------------- */
$("rp").textContent = location.hostname;
$("do1").addEventListener("click", async () => {
  try {
    say("log1", "asking this browser for a passkey for " + location.hostname + "...");
    const cred = await navigator.credentials.create({ publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { id: location.hostname, name: "PayoutFirst" },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: "recipient@payoutfirst", displayName: "PayoutFirst recipient" },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }],
      authenticatorSelection: { userVerification: "required", residentKey: "required" },
      timeout: 60000 } });
    state.pub65 = (typeof cred.getPublicKey === "function")
      ? new Uint8Array(await crypto.subtle.exportKey("spki", await cred.getPublicKey())).slice(-65)
      : publicKeyFromAttestation(cred.response.attestationObject);
    state.credId = btoa(String.fromCharCode(...new Uint8Array(cred.rawId)));
    // self-test: a fresh assertion over a random challenge must verify against the key this page
    // derived from the attestation. If it does not, the key and the authenticator disagree and every
    // signature the account receives will be refused by secp256r1_verify.
    let selfTest = "not run";
    try {
      const t = new Uint8Array(32); crypto.getRandomValues(t);
      const a = await assertion(t);
      const key = await crypto.subtle.importKey("raw", state.pub65, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
      const cdHash = new Uint8Array(await crypto.subtle.digest("SHA-256", a.cd));
      const msg = new Uint8Array(a.ad.length + 32); msg.set(a.ad, 0); msg.set(cdHash, a.ad.length);
      selfTest = (await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, derToRaw(a.sig), msg)) ? "ok" : "FAILED";
    } catch (e) { selfTest = "error " + ((e && e.message) || e); }
    say("log1", "passkey created. signer public key " + hex(state.pub65).slice(0, 24) + "… self-test " + selfTest, "good");
    done("s1");
    $("s2").setAttribute("data-state", "waiting"); $("do2").disabled = false;
  } catch (e) {
    say("log1", "this browser did not create a passkey: " + (e && e.message ? e.message : e) + ". Nothing was sent.", "bad");
  }
});

/* ---- 02 the wallet that deploys it -------------------------------------- */
$("do2").disabled = true;
$("do2").addEventListener("click", async () => {
  try {
    say("log2", "making a wallet and asking the friendbot for XLM...");
    await PF.sdk();
    state.wallet = PF.loadWallet("account") || await PF.createWallet("account");
    state.kp = PF.sdkSync().Keypair.fromSecret(state.wallet.secret);
    const b = await PF.ensureFunded(state.kp, { withPft: true, say: (m) => say("log2", m) });
    say("log2", "wallet " + PF.short(state.kp.publicKey()) + " holds " + (b.xlm || 0).toFixed(2) + " XLM and " +
      PF.pft(b.pft || 0) + " PFT", "good");
    done("s2"); $("s3").setAttribute("data-state", "waiting"); $("do3").disabled = false;
  } catch (e) {
    say("log2", PF.readableError(e), "bad");
  }
});

/* ---- 03 the account ---------------------------------------------------- */
$("do3").disabled = true;
$("do3").addEventListener("click", async () => {
  try {
    const S = PF.sdkSync();
    const server = PF.rpcServer();
    say("log3", "building the deploy transaction...");
    const src = await server.getAccount(state.kp.publicKey());
    const salt = PF.randomBytes(32);
    const originBytes = new TextEncoder().encode(location.origin);
    const rpHash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(location.hostname)));
    const constructorArgs = [
      S.xdr.ScVal.scvBytes(state.pub65),
      S.xdr.ScVal.scvBytes(rpHash),
      S.xdr.ScVal.scvBytes(originBytes),
      PF.addr(PF.CFG.escrow),
      S.xdr.ScVal.scvVec([PF.addr(state.kp.publicKey())]),
      S.nativeToScVal(BigInt(LIMIT), { type: "i128" }),
      S.nativeToScVal(PERIOD_LEN, { type: "u64" }),
    ];
    const op = S.Operation.createCustomContract({
      address: new S.Address(state.kp.publicKey()),
      wasmHash: PF.bytesFromHex(ACCOUNT_WASM_HASH),
      salt,
      constructorArgs,
    });
    const tx = new S.TransactionBuilder(src, { fee: S.BASE_FEE, networkPassphrase: PF.CFG.passphrase })
      .addOperation(op).setTimeout(180).build();
    const prepared = await server.prepareTransaction(tx);
    prepared.sign(state.kp);
    const sent = await server.sendTransaction(prepared);
    if (sent.status === "ERROR") throw new Error("the network refused the deploy: " + JSON.stringify(sent.errorResult || sent.status));
    const got = await server.pollTransaction(sent.hash, { attempts: 30 });
    if (String(got.status) !== "SUCCESS") throw new Error("the deploy did not land: " + String(got.status));
    // the address the chain created, taken from the transaction's own return value
    const returned = got.returnValue ? S.scValToNative(got.returnValue) : null;
    state.account = (returned && (returned.address || returned)) ? String(returned.address || returned) : null;
    if (!state.account) throw new Error("the deploy landed but its return value could not be read");
    $("acct-kv").hidden = false;
    $("acct-kv").innerHTML = "<b>account</b> " + state.account + "<br><b>deploy tx</b> " +
      '<a href="' + PF.txLink(sent.hash) + '" target="_blank" rel="noreferrer">' + sent.hash + "</a>";
    say("log3", "deployed. the account's only signer is the passkey you just made.", "good");
    done("s3");
  } catch (e) {
    say("log3", PF.readableError(e), "bad");
  }
});
