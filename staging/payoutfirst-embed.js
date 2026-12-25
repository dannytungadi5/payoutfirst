/* PayoutFirst embeddable flow.
 *
 * One function: PayoutFirst.init(container, options). It renders the whole flow inside the
 * element it is given, talks to the escrow contract v2 and to a live FX rate, and reports every
 * state change through callbacks so the host page can style its own surroundings.
 *
 * The escrow has one settlement path: claim_to(id, to, quote_hash, net, fee, expiry, legs).
 * There is no claim(): the legs that were locked are the legs that are paid, one transfer each.
 *
 * No build step, no framework, no globals beyond window.PayoutFirst.
 */
(function () {
  "use strict";

  const DEFAULTS = {
    // escrow v2, deployed 25 Dec 2026; wasm 4bf4126398edb4cc7c9a20e51414c64fa636fbaa4b4b2b792cd222399f35ab67
    contractId: "CDVNBGKX4VVTTS7YUVQ2DW5NEBKY352X2JB5AXDPLMSZ62WOKODHVEQ3",
    // the asset contract for the classic test asset PFT:GD6HDZQ... (7 decimals)
    token: "CCBT565O7Y2CBPCE7W6AWOMR2KNMM3LY2KTDEHGEGXDFCWZSPSCLRHMN",
    // the account contract the demo pays through: its error numbers are its own
    accountContract: "CBSZKQLFEAZKY3TNZTHH5ZIAGOV4Z7CJ2HF3NGWJSBXTXX7FOKB3DNMN",
    tokenAssetCode: "PFT",
    tokenIssuer: "GD6HDZQPEQOQZHOCALTMB5OIDESNW5HQHQQC3W6DIIZHMUI6FZA7SPJZ",
    tokenLabel: "PFT (test token)",
    senderMaxFee: 0.03,   // the sender's own cap in token units, compared with the contract's fee
    repoUrl: "https://github.com/dannytungadi5/payoutfirst",
    rpcUrl: "https://soroban-testnet.stellar.org",
    horizonUrl: "https://horizon-testnet.stellar.org",
    friendbotUrl: "https://friendbot.stellar.org",
    rateUrl: "https://open.er-api.com/v6/latest/USD",
    rateRefreshMs: 60000,
    rateMaxAgeMs: 5 * 60 * 1000,
    sdkUrl: "https://cdn.jsdelivr.net/npm/@stellar/stellar-sdk@17.5.0/dist/stellar-sdk.min.js",
    networkPassphrase: "Test SDF Network ; September 2015",
    minDeadlineSeconds: 30,
    maxDeadlineSeconds: 3600,
    callbacks: {},
  };

  const CSS = `
  .pf-embed{font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;color:#eaeaea;background:#0d0d0d;
    border:1px solid #26331a;border-radius:14px;padding:16px;max-width:100%;overflow-wrap:anywhere}
  .pf-embed *{box-sizing:border-box}
  .pf-embed h3{font-size:13px;margin:0 0 8px;color:#c6f432;letter-spacing:.06em;text-transform:uppercase}
  .pf-embed .pf-step{border-top:1px solid #26331a;padding-top:12px;margin-top:12px}
  .pf-embed .pf-lead{font-size:15px;color:#eaeaea;margin:10px 0 6px}
  .pf-embed .pf-steps{margin:0 0 4px;padding-left:20px;color:#93a86a;font-size:13px}
  .pf-embed .pf-steps li{margin:2px 0}
  .pf-embed .pf-more{margin:8px 0}
  .pf-embed .pf-more summary{cursor:pointer;font-size:12px;color:#93a86a}
  .pf-embed .pf-more summary:hover{color:#c6f432}
  .pf-embed label{display:block;font-size:12px;color:#93a86a;margin:8px 0 3px}
  .pf-embed input,.pf-embed select{width:100%;padding:9px;border-radius:8px;border:1px solid #26331a;
    background:#0a0c08;color:#fff;font:inherit}
  .pf-embed button{margin-top:10px;padding:11px 14px;border-radius:9px;border:0;background:#c6f432;color:#0d0d0d;
    font:inherit;font-weight:700;cursor:pointer;width:100%}
  .pf-embed button.pf-ghost{background:transparent;color:#c6f432;border:1px solid #26331a}
  .pf-embed button[disabled],.pf-embed button.pf-ghost[disabled]{background:#151a10;color:#6f7d52;border:1px solid #222c18;
    opacity:1;cursor:not-allowed}
  .pf-embed .pf-kv{display:flex;justify-content:space-between;gap:12px;font-size:13px;padding:5px 0;
    border-bottom:1px dashed #1b2413}
  .pf-embed .pf-kv span:first-child{color:#93a86a;flex:0 0 auto}
  .pf-embed .pf-kv span:last-child{text-align:right;min-width:0}
  .pf-embed .pf-rate{font-size:12px;color:#93a86a;border:1px solid #26331a;border-radius:9px;padding:8px 10px;margin-bottom:12px}
  .pf-embed .pf-log{white-space:pre-wrap;word-break:break-word;font-size:11.5px;color:#cfcfcf;background:#0a0c08;
    border:1px solid #26331a;border-radius:8px;padding:9px;margin:9px 0 0;max-height:160px;overflow:auto}
  .pf-embed .pf-warn{color:#ff7a59;font-size:12px;margin:6px 0 0}
  .pf-embed .pf-ok{color:#c6f432}
  .pf-embed .pf-note{font-size:12px;color:#93a86a;margin:6px 0 0}
  .pf-embed a{color:#c6f432}
  .pf-embed .pf-foot{margin-top:14px;padding-top:10px;border-top:1px solid #26331a;font-size:11.5px;color:#93a86a;
    display:flex;flex-wrap:wrap;gap:6px 14px}
  @media (max-width:420px){
    .pf-embed{padding:12px;font-size:14px}
    .pf-embed .pf-kv{font-size:12px;gap:8px}
    .pf-embed .pf-log{font-size:11px}
  }`;

  // no Buffer in the browser, and the host page must not have to shim one
  function hexToBytes(hex) {
    const clean = String(hex || "").replace(/^0x/i, "");
    if (clean.length % 2 !== 0 || /[^0-9a-f]/i.test(clean)) throw new Error("that quote hash is not valid hex");
    const out = new Uint8Array(clean.length / 2);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    return out;
  }

  // BigInt comes back from the contract; plain JSON.stringify throws on it
  function safeJson(v) {
    return JSON.stringify(v, (k, x) => (typeof x === "bigint" ? x.toString() : x));
  }

  function bytesToHex(bytes) {
    const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let s = "";
    for (let i = 0; i < arr.length; i++) s += arr[i].toString(16).padStart(2, "0");
    return s;
  }

  // a fresh 32-byte quote hash per lock: the contract treats it as this quote's identity
  function freshQuoteHash() {
    const b = new Uint8Array(32);
    (window.crypto || window.msCrypto).getRandomValues(b);
    return b;
  }

  // The escrow's own error codes. They are not the only numbering in this flow: the account
  // contract numbers its own errors (3 DestinationNotAllowed, 4 PeriodLimitExceeded,
  // 9 UnsupportedContext), so a number is only read through the map of the contract it came from.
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
  };

  const ACCOUNT_ERRORS = {
    3: "the destination is not one this account allows",
    4: "the account's limit for this period would be exceeded",
    9: "the account does not allow this operation in this context",
  };

  // Which contract refused, when the message says so. Never guessed from the number alone.
  function errorOrigin(text) {
    if (cfg.accountContract && text.includes(cfg.accountContract)) return "account";
    if (cfg.contractId && text.includes(cfg.contractId)) return "escrow";
    return null;
  }

  function readableError(e, knownOrigin) {
    const text = String((e && (e.message || e)) || e);
    const m = text.match(/(?:Error\()?Contract,?\s*#(\d+)/i) || text.match(/Error\(Contract,\s*(\d+)\)/);
    if (!m) return text;
    const n = Number(m[1]);
    const origin = knownOrigin || errorOrigin(text);
    const maps = { escrow: ESCROW_ERRORS, account: ACCOUNT_ERRORS };
    const named = origin ? maps[origin] : null;

    if (named && named[n]) return named[n] + " (" + origin + " contract error " + n + ")";
    if (named) {
      // the origin is certain but this page has no sentence for that number: say exactly that
      return "the " + origin + " contract refused with error " + n
        + ", and this page has no sentence for that number; check the amount, the destination and the account's policy ("
        + origin + " contract error " + n + ")";
    }
    const inEscrow = ESCROW_ERRORS[n];
    const inAccount = ACCOUNT_ERRORS[n];
    if (inEscrow && inAccount && inEscrow !== inAccount) {
      // the same number means two different things and the message does not say which contract
      // refused: both readings are shown rather than one being picked
      return "a contract refused with error " + n + ", and that number means different things: "
        + "in the escrow, " + inEscrow + "; in the account contract, " + inAccount
        + ". This message does not say which contract refused (contract error " + n + ")";
    }
    const single = inEscrow || inAccount;
    if (single) return single + " (contract error " + n + ", the contract is not named in this message)";
    return "a contract refused with error " + n
      + ", and this page has no sentence for that number; check the amount, the destination and the account's policy (contract error "
      + n + ")";
  }

  function loadSdk(url) {
    if (window.StellarSdk) return Promise.resolve(window.StellarSdk);
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = url;
      s.onload = () => (window.StellarSdk ? resolve(window.StellarSdk) : reject(new Error("sdk missing")));
      s.onerror = () => reject(new Error("could not load the Stellar SDK"));
      document.head.appendChild(s);
    });
  }

  const LS = {
    wallet: "payoutfirst.wallet",
    payment: "payoutfirst.payment",
    xlm: "payoutfirst.dripped",
    token: "payoutfirst.tokenDripped",
  };

  function init(container, options) {
    if (!container) throw new Error("PayoutFirst.init needs a container element");
    const cfg = Object.assign({}, DEFAULTS, options || {});
    const cb = Object.assign({}, cfg.callbacks, (options && options.callbacks) || {});

    const style = document.createElement("style");
    style.textContent = CSS;
    container.appendChild(style);

    const root = document.createElement("div");
    root.className = "pf-embed";
    root.innerHTML = `
      <div class="pf-rate" data-rate>rate: loading…</div>
      <p class="pf-lead">PayoutFirst pays a quoted amount from a sender to a recipient on Stellar testnet, and lets the sender take the money back if the payment is never settled.</p>
      <ol class="pf-steps">
        <li>Create a session wallet and fund it with test tokens.</li>
        <li>Pick a payout route and lock the amount against the quote.</li>
        <li>Claim before the deadline, or reclaim after it.</li>
      </ol>
      <h3>1. Wallet</h3>
      <div class="pf-kv"><span>session wallet</span><span data-wallet>none</span></div>
      <div class="pf-kv"><span>XLM (testnet)</span><span data-xlm>—</span></div>
      <div class="pf-kv"><span data-tokenlabel>PFT balance</span><span data-tokenbal>—</span></div>
      <button data-start>Create a session wallet</button>
      <button class="pf-ghost" data-copy disabled>Copy wallet address</button>
      <p class="pf-note">A session wallet is a throwaway testnet key that exists only in this browser tab: it is created here, funded from friendbot and the demo faucet, and never leaves this page except as a signed testnet transaction.</p>

      <div class="pf-step">
        <h3>2. Choose a route, then lock</h3>
        <label>Amount (${cfg.tokenLabel})</label><input data-amount value="1" inputmode="decimal" />
        <label>Route</label>
        <select data-route>
          <option value="bank">bank transfer</option>
          <option value="ewallet">e-wallet</option>
          <option value="cash">cash pickup</option>
          <option value="usdc">keep as ${cfg.tokenAssetCode}</option>
        </select>
        <p class="pf-warn" data-routewarn hidden></p>
        <p class="pf-note">This demo caps the sender's own fee at 0.03 PFT. A route whose contract fee is above that cap cannot be locked here, and the contract refuses any channel it does not know.</p>
        <label>Split</label>
        <select data-split>
          <option value="off">one leg</option>
          <option value="60">two legs, 60 / 40</option>
          <option value="50">two legs, 50 / 50</option>
        </select>
        <label>Payout destination (optional: paste another testnet address to pay someone else)</label>
        <input data-dest placeholder="G… leave empty to pay this session wallet" spellcheck="false" />
        <label>Deadline (seconds from now)</label><input data-deadline value="90" inputmode="numeric" />
        <label>IDR per USD (optional: use this when the live rate is unavailable)</label>
        <input data-manualrate placeholder="e.g. 18400" inputmode="decimal" />
        <div class="pf-kv"><span>channel fee (from the contract)</span><span data-feebps>—</span></div>
        <div class="pf-kv"><span>you pay</span><span data-totalq>—</span></div>
        <div class="pf-kv"><span>recipient receives</span><span data-netq>—</span></div>
        <div class="pf-kv"><span>in IDR (demo convention: 1 PFT = 1 USD)</span><span data-idr>—</span></div>
        <details class="pf-more"><summary>Technical detail: legs, bps, muxed id</summary>
        <div class="pf-kv"><span>legs at lock</span><span data-legsq>—</span></div>
        </details>
        <p class="pf-note">The IDR figure uses the live USD/IDR rate on the demo convention that 1 PFT counts as 1 USD. PFT is a self-issued test token; that is not a market price for it.</p>
        <p class="pf-warn" data-validate hidden></p>
        <button data-lock disabled>Lock</button>
        <pre class="pf-log" data-locklog>idle</pre>
      </div>

      <div class="pf-step">
        <h3>3. Payment, read from the contract</h3>
        <div class="pf-kv"><span>payment id</span><span data-pid>—</span></div>
        <p class="pf-note" data-track hidden><a data-tracklink href="./track.html">Track this payment</a>: the sender can open it with no wallet, and the link carries this payment's id.</p>
        <div class="pf-kv"><span>route</span><span data-proute>—</span></div>
        <div class="pf-kv"><span>status</span><span data-pstatus>—</span></div>
        <div class="pf-kv"><span>legs, from payment_view</span><span data-plegs>—</span></div>
        <div class="pf-kv"><span>fee paid by the sender</span><span data-fee>—</span></div>
        <div class="pf-kv"><span>net the recipient receives</span><span data-net>—</span></div>
        <div class="pf-kv"><span>paid to (from the contract)</span><span data-waddr>—</span></div>
        <details class="pf-more"><summary>Technical detail: muxed id</summary>
        <div class="pf-kv"><span>muxed id (from the contract)</span><span data-muxedid>—</span></div>
        </details>
        <div class="pf-kv"><span>fee goes to</span><span data-treasury>—</span></div>
        <div class="pf-kv"><span>time left</span><span data-clock>—</span></div>
        <button data-claim disabled>Claim</button>
        <button class="pf-ghost" data-reclaim disabled>Reclaim after the deadline</button>
        <button class="pf-ghost" data-reset>Start over</button>
        <pre class="pf-log" data-claimlog>idle</pre>
      </div>
      <div class="pf-step">
        <h3>Transaction log</h3>
        <p class="pf-note">Every step above writes here as it happens: wallet creation, funding, lock, claim, reclaim.</p>
        <pre class="pf-log" data-walletlog>idle</pre>
      </div>
      <div class="pf-foot">
        <a data-contractlink target="_blank" rel="noreferrer">escrow ${cfg.contractId.slice(0, 6)}…${cfg.contractId.slice(-4)} on the explorer</a>
        <a data-repolink target="_blank" rel="noreferrer" hidden>source repository</a>
      </div>`;
    container.appendChild(root);

    const $ = (sel) => root.querySelector(sel);
    const set = (sel, text) => { const el = $(sel); if (el) el.textContent = text; };
    const clearLog = (sel) => { $(sel).textContent = "idle"; };
    const say = (sel, line) => {
      const el = $(sel);
      el.textContent = (el.textContent === "idle" ? "" : el.textContent + "\n") + line;
      el.scrollTop = el.scrollHeight;
    };
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const units = (stroops) => (Number(stroops) / 1e7).toFixed(7).replace(/0+$/, "").replace(/\.$/, "");
    // seven decimals is the finest this asset carries: anything smaller is cut, never rounded up
    // into a stroop the reader did not type
    const stroopsOf = (n) => {
      const v = Number(n);
      if (!isFinite(v) || v <= 0) return 0;
      return Math.floor(Number((v * 1e7).toFixed(4)));
    };
    const short = (a) => (a ? String(a).slice(0, 6) + "…" + String(a).slice(-4) : "—");
    const txLink = (hash) => "https://stellar.expert/explorer/testnet/tx/" + hash;

    $("[data-contractlink]").href = "https://stellar.expert/explorer/testnet/contract/" + cfg.contractId;
    $("[data-repolink]").href = cfg.repoUrl;
    set("[data-tokenlabel]", cfg.tokenAssetCode + " balance");

    const state = {
      wallet: null, paymentId: null, deadline: null, status: null, rate: null, stale: false,
      fees: {}, bps: {}, busy: false, tokenBalance: null, timer: null, rateTimer: null,
    };
    let S = null;

    async function ensureSdk() {
      if (!S) S = await loadSdk(cfg.sdkUrl);
      return S;
    }

    const escrowCall = async (method, args) => {
      const kp = S.Keypair.fromSecret(state.wallet.secret);
      const server = new S.rpc.Server(cfg.rpcUrl);
      const account = await server.getAccount(kp.publicKey());
      const contract = new S.Contract(cfg.contractId);
      const tx = new S.TransactionBuilder(account, { fee: S.BASE_FEE, networkPassphrase: cfg.networkPassphrase })
        .addOperation(contract.call(method, ...args)).setTimeout(180).build();
      let prepared;
      try { prepared = await server.prepareTransaction(tx); }
      catch (e) { throw new Error(readableError(e)); }
      prepared.sign(kp);
      const sent = await server.sendTransaction(prepared);
      if (sent.status === "ERROR") throw new Error(readableError(safeJson(sent.errorResult || sent.status)));
      let got = await server.getTransaction(sent.hash);
      for (let i = 0; i < 40 && got.status === "NOT_FOUND"; i++) {
        await sleep(1000);
        got = await server.getTransaction(sent.hash);
      }
      const explorer = txLink(sent.hash);
      if (got.status !== "SUCCESS") {
        const err = new Error("the transaction landed on chain and failed: " + explorer);
        err.hash = sent.hash;
        throw err;
      }
      let returned = null;
      try { if (got.returnValue) returned = S.scValToNative(got.returnValue); } catch (e) { returned = null; }
      return { status: got.status, hash: sent.hash, returned, explorer };
    };

    // A funded testnet account used only as the simulation source when this browser has no
    // wallet yet: a read-only simulation needs some account to pay its fee, nothing is signed.
    const READ_SOURCE = "GDZKRZQ72EB4R4TYXYTFHNKG56O7JCEQ54UTUYO75BB4STNIX6BWB7YK";

    // Read-only call: simulate and take the contract's answer. No signing, no state change.
    const callRead = async (method, args, source) => {
      const server = new S.rpc.Server(cfg.rpcUrl);
      const account = await server.getAccount(source || (state.wallet && state.wallet.publicKey) || READ_SOURCE);
      const contract = new S.Contract(cfg.contractId);
      const tx = new S.TransactionBuilder(account, { fee: S.BASE_FEE, networkPassphrase: cfg.networkPassphrase })
        .addOperation(contract.call(method, ...args)).setTimeout(60).build();
      const sim = await server.simulateTransaction(tx);
      if (S.rpc.Api.isSimulationError(sim)) throw new Error(readableError(sim.error));
      return S.scValToNative(sim.result.retval);
    };
    const feeArgs = (stroops, channel) => [
      S.nativeToScVal(BigInt(stroops), { type: "i128" }),
      S.nativeToScVal(channel, { type: "symbol" }),
    ];
    const feeFor = async (stroops, channel) => Number(await callRead("fee_for", feeArgs(stroops, channel)));
    const totalFor = async (stroops, channel) => Number(await callRead("total_for", feeArgs(stroops, channel)));
    const channelBps = async (channel) => Number(await callRead("channel_bps", [S.nativeToScVal(channel, { type: "symbol" })]));

    // where the fee goes, read from the contract itself rather than hardcoded in the page
    let treasuryAddr = null;
    async function loadTreasury() {
      if (treasuryAddr) { set("[data-treasury]", treasuryAddr); return treasuryAddr; }
      try {
        // the first contract read needs the SDK: on a clean load this runs before anything else
        await ensureSdk();
        treasuryAddr = String(await callRead("treasury", [], READ_SOURCE));
        set("[data-treasury]", treasuryAddr);
      } catch (e) {
        set("[data-treasury]", "the contract did not answer: " + readableError(e));
      }
      return treasuryAddr;
    }

    const readPayment = async (id) => {
      const server = new S.rpc.Server(cfg.rpcUrl);
      const account = await server.getAccount(state.wallet.publicKey);
      const contract = new S.Contract(cfg.contractId);
      const one = (method, args) => {
        const tx = new S.TransactionBuilder(account, { fee: S.BASE_FEE, networkPassphrase: cfg.networkPassphrase })
          .addOperation(contract.call(method, ...args)).setTimeout(60).build();
        return server.simulateTransaction(tx).then((sim) => {
          if (S.rpc.Api.isSimulationError(sim)) throw new Error(readableError(sim.error));
          return S.scValToNative(sim.result.retval);
        });
      };
      const u = (n) => S.nativeToScVal(BigInt(n), { type: "u64" });
      const p = await one("payment_view", [u(id)]);
      return {
        id: String(p.id), route: p.route || "—", status: String(p.status || "").toUpperCase(),
        deadline: String(p.expiry),
        dest: p.dest,
        destMuxedId: p.dest_muxed_id === null || p.dest_muxed_id === undefined ? null : String(p.dest_muxed_id),
        netAmount: String(p.net_amount), fee: String(p.fee), expiry: String(p.expiry),
        recipient: p.recipient,
        legs: (p.legs || []).map((leg) => ({ to: leg.to, bps: Number(leg.bps) })),
        quoteHash: bytesToHex(p.quote_hash),
      };
    };

    // times are shown in UTC+8, with no city name
    const fmtClock = (d) => new Date(new Date(d).getTime() + 8 * 3600 * 1000).toISOString().slice(11, 16) + " UTC+8";

    // the live feed is preferred; the rate typed by the reader is the fallback, so the demo still
    // runs when the FX API is down or the last answer is too old
    function rateInfo() {
      const liveFresh = state.rate && Date.now() - state.rate.fetchedAt <= cfg.rateMaxAgeMs && !state.stale;
      if (liveFresh) return { value: state.rate.value, live: true };
      if (state.manualRate) return { value: state.manualRate, live: false };
      return null;
    }

    function renderRate() {
      const el = $("[data-rate]");
      const info = rateInfo();
      if (info && !info.live) {
        el.textContent = "rate: " + info.value.toLocaleString("en-US", { maximumFractionDigits: 2 })
          + " IDR/USD · the rate you typed, used because the live feed is unavailable or too old";
        return;
      }
      if (!state.rate) { el.textContent = "rate: unusable — type a rate below, or the lock stays disabled"; return; }
      const age = Date.now() - state.rate.fetchedAt;
      if (state.stale || age > cfg.rateMaxAgeMs) {
        // the same state the IDR line reports: there is no usable rate, only a last good number
        el.textContent = "rate: unusable — the live feed is stale or too old; last good "
          + state.rate.value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
          + " IDR/USD at " + fmtClock(state.rate.fetchedAt)
          + " · type a rate below to lock";
        return;
      }
      el.textContent = `rate: ${state.rate.value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} IDR/USD`
        + ` · source open.er-api.com · fetched ${fmtClock(state.rate.fetchedAt)}`
        + ` · provider updated ${fmtClock(state.rate.providerUpdatedAt)}`;
    }

    async function fetchRate() {
      try {
        const res = await fetch(cfg.rateUrl, { cache: "no-store" });
        const body = await res.json();
        if (body.result !== "success" || !body.rates || !body.rates.IDR) throw new Error("bad payload");
        state.rate = { value: Number(body.rates.IDR), providerUpdatedAt: Date.parse(body.time_last_update_utc), fetchedAt: Date.now() };
        state.stale = false;
      } catch (e) {
        state.stale = true; // keep the last number, never swap silently
        cb.onError && cb.onError({ step: "rate", error: String(e.message || e) });
      }
      renderRate(); renderQuote(); sync();
    }

    // "1,5" is how most of the world writes one and a half; accept it and say so when it is not a number
    const parseAmount = (raw) => Number(String(raw == null ? "" : raw).trim().replace(",", "."));

    function formState() {
      const rawAmount = $("[data-amount]").value;
      const amount = parseAmount(rawAmount);
      const deadline = Number($("[data-deadline]").value);
      const route = $("[data-route]").value;
      const split = $("[data-split]").value;
      const destRaw = $("[data-dest]").value.trim().toUpperCase();
      const stroops = stroopsOf(amount);
      const problems = [];
      // the first problem is the one the page shows: fix the amount before anything else
      if (String(rawAmount).trim() === "" || !isFinite(amount) || amount <= 0) {
        problems.push("the amount must be a number greater than zero, with a dot or a comma for decimals");
      } else if (stroops < 1) {
        problems.push("the smallest amount this asset can carry is 0.0000001 " + cfg.tokenAssetCode + " (one stroop)");
      } else if (amount > 1000) {
        problems.push("this demo locks at most 1000 " + cfg.tokenAssetCode + " in one payment");
      } else if (state.tokenBalance !== null && stroops > state.tokenBalance) {
        problems.push("this wallet holds " + units(state.tokenBalance) + " " + cfg.tokenLabel + ", so " + amount + " cannot be locked; fund the wallet or lower the amount");
      }
      if (destRaw && !/^G[A-Z2-7]{55}$/.test(destRaw)) {
        problems.push("the payout destination must be a Stellar account address (G…, 56 characters) or empty");
      }
      if (!Number.isInteger(deadline) || deadline < cfg.minDeadlineSeconds || deadline > cfg.maxDeadlineSeconds) {
        problems.push("the deadline must be a whole number of seconds between " + cfg.minDeadlineSeconds + " and " + cfg.maxDeadlineSeconds);
      }
      return { amount, deadline, route, split, stroops, problems, dest: destRaw || (state.wallet ? state.wallet.publicKey : "") };
    }

    function legsFor(split, dest) {
      if (split === "off") return [[dest, 10000]];
      const first = Number(split) * 100;
      return [[dest, first], [dest, 10000 - first]];
    }

    // the same arithmetic the contract uses at settlement: every leg but the last takes its bps
    // share, the last takes the remainder, so the legs add up to the net exactly
    function legAmounts(stroops, legs) {
      const out = [];
      let distributed = 0;
      legs.forEach((leg, index) => {
        const share = index === legs.length - 1 ? stroops - distributed : Math.floor(stroops * leg.bps / 10000);
        distributed += share;
        out.push(share);
      });
      return out;
    }

    let quoteSeq = 0;
    async function renderQuote() {
      const f = formState();
      const dest = f.dest || null;
      const legs = legsFor(f.split, dest || "the session wallet");
      // only an address the page will actually pay is drawn as a destination; a typo shows as —
      const destOk = !!f.dest && /^G[A-Z2-7]{55}$/.test(f.dest);
      set("[data-legsq]", legs.map(([to, bps]) => `${bps / 100}% → ${destOk ? short(to) : f.dest ? "—" : "the session wallet"}`).join(" · "));
      const info = rateInfo();
      const rate = info ? info.value : null;
      set("[data-idr]", rate && f.amount > 0
        ? (f.amount * rate).toLocaleString("en-US", { maximumFractionDigits: 0 }) + " IDR"
        : f.amount > 0 ? "no usable rate yet — type a rate below" : "—");
      if (!state.wallet) {
        set("[data-feebps]", "create a session wallet and the contract answers the fee");
        set("[data-totalq]", "—");
        set("[data-netq]", f.amount > 0 ? units(f.stroops) + " " + cfg.tokenLabel : "—");
        sync();
        return;
      }
      if (!(f.amount > 0)) {
        set("[data-feebps]", "—"); set("[data-totalq]", "—"); set("[data-netq]", "—"); sync();
        return;
      }
      const seq = ++quoteSeq;
      // the numbers on screen stop being true the moment the input changes: clear the fee lines
      // until the contract answers for this amount and this route
      if (!state.feeKey || state.feeKey.stroops !== f.stroops || state.feeKey.route !== f.route) {
        delete state.fees[f.route];
        set("[data-feebps]", "reading the contract for this amount…");
        set("[data-totalq]", "—");
      }
      try {
        const fee = await feeFor(f.stroops, f.route);
        const total = await totalFor(f.stroops, f.route);
        const bps = await channelBps(f.route);
        if (seq !== quoteSeq) return;                       // a newer keystroke already asked
        // the answer is only usable for the input it was asked about: a late reply for an older
        // amount or another route is dropped instead of being shown next to the new numbers
        const now = formState();
        if (now.stroops !== f.stroops || now.route !== f.route) return;
        state.fees[f.route] = fee / 1e7;                    // the contract's answer, in token units
        state.bps[f.route] = bps;
        state.feeKey = { stroops: f.stroops, route: f.route };
        set("[data-feebps]", bps + " bps = " + units(fee) + " " + cfg.tokenLabel);
        set("[data-totalq]", units(total) + " " + cfg.tokenLabel + " (" + units(f.stroops) + " + " + units(fee) + " fee)");
        set("[data-netq]", units(f.stroops) + " " + cfg.tokenLabel);
      } catch (e) {
        if (seq !== quoteSeq) return;
        delete state.fees[f.route];
        const why = readableError(e);
        set("[data-feebps]", /account not found|not found/i.test(why)
          ? "fund this wallet first (press Fund / top up), then the contract can answer the fee"
          : "the contract did not answer: " + why);
        set("[data-totalq]", "—"); set("[data-netq]", units(f.stroops) + " " + cfg.tokenLabel);
      }
      sync();
    }

    function sync() {
      const f = formState();
      const known = state.feeKey && state.feeKey.stroops === f.stroops && state.feeKey.route === f.route;
      const fee = known ? state.fees[f.route] : undefined;
      const overCap = typeof fee === "number" && fee > cfg.senderMaxFee;
      const warn = $("[data-routewarn]");
      warn.hidden = !overCap;
      if (overCap) {
        warn.textContent = "This route's fee is " + fee + " " + cfg.tokenLabel + ", above the sender's own cap of "
          + cfg.senderMaxFee + ", so the lock stays disabled. Lower the amount or pick another route.";
      }
      const fresh = !!rateInfo();
      const validate = $("[data-validate]");
      validate.hidden = f.problems.length === 0;
      if (f.problems.length) validate.textContent = f.problems[0];
      // one message at a time: while the form itself is wrong, the fee-cap warning waits
      if (f.problems.length) warn.hidden = true;
      const feeKnown = typeof fee === "number";
      // a payment that has already settled is finished: the lock stays shut until Start over
      const terminal = state.status === "CLAIMED" || state.status === "RECLAIMED";
      $("[data-lock]").disabled = terminal || !state.wallet || !fresh || !feeKnown || overCap || f.problems.length > 0 || state.busy;
      $("[data-start]").disabled = state.busy;
      $("[data-copy]").disabled = !state.wallet || state.busy;
      // The contract decides: a payment it still holds is LOCKED before the deadline and EXPIRED
      // after it, and reclaim is open to the sender from the deadline on. Both keep the action
      // available, including after a reload that lands past the deadline. The clock is the ledger's,
      // not this browser's, when the ledger time could be read.
      const now = Math.floor((Date.now() + (state.ledgerSkew || 0)) / 1000);
      const held = state.status !== null && state.status !== "CLAIMED" && state.status !== "RECLAIMED";
      $("[data-claim]").disabled = !(held && state.deadline && now < state.deadline) || state.busy;
      $("[data-reclaim]").disabled = !(held && state.deadline && now >= state.deadline) || state.busy;
    }

    function startClock() {
      if (state.timer) clearInterval(state.timer);
      state.timer = setInterval(() => {
        const held = state.status !== null && state.status !== "CLAIMED" && state.status !== "RECLAIMED";
        if (!state.deadline || !held) { set("[data-clock]", "—"); return; }
        const left = state.deadline - Math.floor((Date.now() + (state.ledgerSkew || 0)) / 1000);
        set("[data-clock]", left > 0 ? `${left}s left` : "expired");
        sync();
      }, 1000);
    }

    async function refresh() {
      if (!state.wallet || state.paymentId === null) return null;
      const p = await readPayment(Number(state.paymentId));
      try {
        const head = await new S.rpc.Server(cfg.rpcUrl).getLatestLedger();
        const t = Number(head && (head.closeTime || head.close_time));
        // keep the offset, not the instant: the ledger time must keep moving with the wall clock,
        // or a frozen reading would hold the deadline open forever
        if (t > 0) { state.ledgerNow = t; state.ledgerSkew = t * 1000 - Date.now(); }
      } catch (e) { /* the browser clock is the fallback; the contract still has the last word */ }
      const was = state.status;
      state.status = p.status; state.deadline = Number(p.deadline);
      if (was !== p.status && (p.status === "CLAIMED" || p.status === "RECLAIMED")) {
        say("[data-locklog]", "payment " + p.id + " is " + p.status + ": this round is finished, press Start over to lock a new payment");
      }
      set("[data-pid]", p.id);
      // the sender's next question is whether it arrived: hand them the link that answers it
      const track = $("[data-tracklink]");
      if (track) { track.href = "./track.html?id=" + encodeURIComponent(p.id); }
      const trackNote = $("[data-track]");
      if (trackNote) trackNote.hidden = false;
      set("[data-proute]", p.route);
      set("[data-pstatus]", p.status);
      const amounts = legAmounts(Number(p.netAmount), p.legs);
      set("[data-plegs]", p.legs.map((l, i) => `${l.bps / 100}% (${units(amounts[i])}) → ${short(l.to)}`).join(" · ") || "—");
      set("[data-fee]", units(p.fee) + " " + cfg.tokenLabel);
      set("[data-net]", units(p.netAmount) + " " + cfg.tokenLabel);
      // Show exactly what payment_view recorded. Never derive an address the contract did not return.
      set("[data-waddr]", p.dest || "the contract returned no dest for this payment");
      set("[data-muxedid]", p.destMuxedId === null ? "none: the contract recorded a plain destination" : p.destMuxedId);
      await loadTreasury();
      startClock(); sync();
      return p;
    }

    function savePayment() {
      if (state.paymentId === null) localStorage.removeItem(LS.payment);
      else localStorage.setItem(LS.payment, JSON.stringify({ id: state.paymentId }));
    }

    function resetRound() {
      state.paymentId = null; state.deadline = null; state.status = null;
      if (state.timer) { clearInterval(state.timer); state.timer = null; }
      ["[data-pid]", "[data-proute]", "[data-pstatus]", "[data-plegs]", "[data-fee]", "[data-net]",
       "[data-waddr]", "[data-muxedid]", "[data-clock]"].forEach((s) => set(s, "—"));
      $("[data-route]").value = "bank"; $("[data-split]").value = "off";
      $("[data-amount]").value = "1"; $("[data-deadline]").value = "90";
      clearLog("[data-locklog]"); clearLog("[data-claimlog]");
      renderQuote(); sync();
    }

    async function readAccount() {
      const horizon = new S.Horizon.Server(cfg.horizonUrl);
      try {
        const acct = await horizon.loadAccount(state.wallet.publicKey);
        const native = acct.balances.find((b) => b.asset_type === "native");
        const line = acct.balances.find((b) => b.asset_code === cfg.tokenAssetCode && b.asset_issuer === cfg.tokenIssuer);
        state.tokenBalance = line ? stroopsOf(line.balance) : 0;
        set("[data-xlm]", Number(native.balance).toFixed(2) + " XLM");
        set("[data-tokenbal]", units(state.tokenBalance) + " " + cfg.tokenLabel + (line ? "" : " · no trustline yet"));
        return acct;
      } catch (e) {
        state.tokenBalance = null;
        set("[data-xlm]", "not on testnet yet");
        set("[data-tokenbal]", "—");
        return null;
      }
    }

    async function fundWallet() {
      state.busy = true; sync();
      try {
        await ensureSdk();
        const horizon = new S.Horizon.Server(cfg.horizonUrl);
        let acct = await readAccount();
        if (!acct) {
          say("[data-walletlog]", "funding the account from testnet friendbot…");
          const res = await fetch(`${cfg.friendbotUrl}?addr=${encodeURIComponent(state.wallet.publicKey)}`);
          say("[data-walletlog]", "friendbot answered " + res.status);
          for (let i = 0; i < 20 && !acct; i++) { await sleep(1500); acct = await readAccount(); }
          if (!acct) throw new Error("the new account is not visible on Horizon yet; wait a few seconds and press fund again");
        }
        const hasLine = () => acct.balances.some((b) => b.asset_code === cfg.tokenAssetCode && b.asset_issuer === cfg.tokenIssuer);
        if (!hasLine()) {
          const kp = S.Keypair.fromSecret(state.wallet.secret);
          const tx = new S.TransactionBuilder(acct, { fee: "100000", networkPassphrase: cfg.networkPassphrase })
            .addOperation(S.Operation.changeTrust({ asset: new S.Asset(cfg.tokenAssetCode, cfg.tokenIssuer), limit: "1000000" }))
            .setTimeout(60).build();
          tx.sign(kp);
          const sent = await horizon.submitTransaction(tx);
          say("[data-walletlog]", "trustline for " + cfg.tokenAssetCode + " · tx " + sent.hash + " · " + txLink(sent.hash));
          for (let i = 0; i < 20; i++) {
            await sleep(1500);
            acct = await readAccount();
            if (acct && hasLine()) break;
          }
        }
        await readAccount();
        if (!state.tokenBalance || state.tokenBalance <= 0) {
          say("[data-walletlog]", "asking the demo faucet for " + cfg.tokenLabel + "…");
          const r = await fetch("/api/faucet", {
            method: "POST", headers: { "content-type": "application/json" },
            body: JSON.stringify({ address: state.wallet.publicKey }),
          });
          const result = await r.json().catch(() => ({}));
          if (!r.ok) {
            say("[data-walletlog]", "faucet " + r.status + ": " + (result.error || "request failed")
              + (result.detail ? " (" + result.detail + ")" : ""));
          } else {
            say("[data-walletlog]", "faucet sent " + result.sent + " " + cfg.tokenLabel
              + " · tx " + result.hash + " · " + (result.explorer || txLink(result.hash)));
            // the faucet answers before Horizon shows the new balance: wait for it, and say that is
            // what is happening rather than letting the page look like the wallet is unknown
            say("[data-walletlog]", "waiting for the network to show the new balance…");
            for (let i = 0; i < 12; i++) {
              await sleep(2000);
              await readAccount();
              if (state.tokenBalance && state.tokenBalance > 0) break;
            }
            if (!state.tokenBalance) {
              say("[data-walletlog]", "the faucet transaction is in, but this browser still cannot see the balance; press fund again in a moment");
            } else {
              say("[data-walletlog]", "balance is now visible: " + units(state.tokenBalance) + " " + cfg.tokenLabel);
            }
          }
        } else {
          say("[data-walletlog]", "the wallet already holds " + units(state.tokenBalance) + " " + cfg.tokenLabel);
        }
        renderQuote();
      } catch (e) {
        say("[data-walletlog]", "ERROR " + readableError(e));
        cb.onError && cb.onError({ step: "wallet", error: readableError(e) });
      }
      state.busy = false; sync();
    }

    $("[data-start]").addEventListener("click", async () => {
      try {
        await ensureSdk();
        if (!state.wallet) {
          const kp = S.Keypair.random();
          state.wallet = { publicKey: kp.publicKey(), secret: kp.secret() };
          localStorage.setItem(LS.wallet, JSON.stringify(state.wallet));
          set("[data-wallet]", short(state.wallet.publicKey));
          say("[data-walletlog]", "created session wallet " + state.wallet.publicKey);
          $("[data-start]").textContent = "Fund / top up this wallet";
        }
        await fundWallet();
      } catch (e) { say("[data-walletlog]", "ERROR " + readableError(e)); }
    });

    $("[data-copy]").addEventListener("click", async () => {
      if (!state.wallet) return;
      try {
        await navigator.clipboard.writeText(state.wallet.publicKey);
        say("[data-walletlog]", "address copied: " + state.wallet.publicKey);
      } catch (e) { say("[data-walletlog]", "copy failed, the address is " + state.wallet.publicKey); }
    });

    $("[data-route]").addEventListener("change", () => { renderQuote(); });
    $("[data-amount]").addEventListener("input", renderQuote);
    $("[data-split]").addEventListener("change", renderQuote);
    $("[data-dest]").addEventListener("input", () => { renderQuote(); });
    $("[data-manualrate]").addEventListener("input", () => {
      const v = parseAmount($("[data-manualrate]").value);
      state.manualRate = isFinite(v) && v > 0 ? v : null;
      renderRate(); renderQuote(); sync();
    });
    $("[data-deadline]").addEventListener("input", sync);

    $("[data-lock]").addEventListener("click", async () => {
      const f = formState();
      if (f.problems.length) return;
      state.busy = true; sync();
      try {
        await ensureSdk();
        if (!state.wallet) throw new Error("create a session wallet first");
        const net = f.stroops;                              // the recipient receives exactly this
        const fee = await feeFor(net, f.route);              // the contract's answer, paid by the sender on top
        const deadline = Math.floor(Date.now() / 1000) + f.deadline;
        const dest = f.dest || state.wallet.publicKey;
        const legs = legsFor(f.split, dest);
        const legVal = S.xdr.ScVal.scvVec(legs.map(([to, bps]) => S.xdr.ScVal.scvMap([
          new S.xdr.ScMapEntry({ key: S.xdr.ScVal.scvSymbol("bps"), val: S.nativeToScVal(bps, { type: "u32" }) }),
          new S.xdr.ScMapEntry({ key: S.xdr.ScVal.scvSymbol("to"), val: S.nativeToScVal(to, { type: "address" }) }),
        ])));
        const res = await escrowCall("lock", [
          S.nativeToScVal(state.wallet.publicKey, { type: "address" }),   // sender
          S.nativeToScVal(state.wallet.publicKey, { type: "address" }),   // recipient co-signs the quote
          S.nativeToScVal(cfg.token, { type: "address" }),
          S.nativeToScVal(BigInt(net), { type: "i128" }),
          S.nativeToScVal(f.route, { type: "symbol" }),
          S.nativeToScVal(freshQuoteHash(), { type: "bytes" }),
          S.nativeToScVal(BigInt(deadline), { type: "u64" }),
          legVal,
          S.nativeToScVal(dest, { type: "address" }),                     // plain destination, no muxed id
        ]);
        say("[data-locklog]", `lock route=${f.route} split=${f.split} net=${units(net)} fee=${units(fee)} · tx ${res.hash} · ${res.explorer}`);
        state.paymentId = res.returned !== null && res.returned !== undefined ? String(res.returned) : null;
        savePayment();
        const p = await refresh();
        await readAccount();
        cb.onLocked && cb.onLocked({ hash: res.hash, explorer: res.explorer, payment: p });
      } catch (e) {
        const msg = readableError(e);
        say("[data-locklog]", "lock REJECTED " + msg);
        cb.onError && cb.onError({ step: "lock", error: msg });
      }
      state.busy = false; sync();
    });

    $("[data-claim]").addEventListener("click", async () => {
      state.busy = true; sync();
      try {
        await ensureSdk();
        const p = await readPayment(Number(state.paymentId));
        // the legs must be the ones locked: claim_to refuses anything else (contract error 17)
        const legVal = S.xdr.ScVal.scvVec(p.legs.map((leg) => S.xdr.ScVal.scvMap([
          new S.xdr.ScMapEntry({ key: S.xdr.ScVal.scvSymbol("bps"), val: S.nativeToScVal(Number(leg.bps), { type: "u32" }) }),
          new S.xdr.ScMapEntry({ key: S.xdr.ScVal.scvSymbol("to"), val: S.nativeToScVal(leg.to, { type: "address" }) }),
        ])));
        const res = await escrowCall("claim_to", [
          S.nativeToScVal(BigInt(state.paymentId), { type: "u64" }),
          S.nativeToScVal(p.dest, { type: "address" }),                   // the destination locked at lock time
          S.nativeToScVal(hexToBytes(p.quoteHash), { type: "bytes" }),
          S.nativeToScVal(BigInt(p.netAmount), { type: "i128" }),
          S.nativeToScVal(BigInt(p.fee), { type: "i128" }),
          S.nativeToScVal(BigInt(p.expiry), { type: "u64" }),
          legVal,
        ]);
        say("[data-claimlog]", `claim_to net=${units(p.netAmount)} fee=${units(p.fee)} · tx ${res.hash} · ${res.explorer}`);
        const after = await refresh();
        await readAccount();
        cb.onClaimed && cb.onClaimed({ hash: res.hash, explorer: res.explorer, payment: after });
      } catch (e) {
        const msg = readableError(e);
        say("[data-claimlog]", "claim REJECTED " + msg + (e && e.hash ? " · tx " + e.hash : ""));
        cb.onError && cb.onError({ step: "claim", error: msg });
      }
      state.busy = false; sync();
    });

    $("[data-reclaim]").addEventListener("click", async () => {
      state.busy = true; sync();
      try {
        await ensureSdk();
        const res = await escrowCall("reclaim", [S.nativeToScVal(BigInt(state.paymentId), { type: "u64" })]);
        say("[data-claimlog]", `reclaim · tx ${res.hash} · ${res.explorer}`);
        const after = await refresh();
        await readAccount();
        cb.onReclaimed && cb.onReclaimed({ hash: res.hash, explorer: res.explorer, payment: after });
      } catch (e) {
        const msg = readableError(e);
        say("[data-claimlog]", "reclaim REJECTED " + msg + (e && e.hash ? " · tx " + e.hash : ""));
        cb.onError && cb.onError({ step: "reclaim", error: msg });
      }
      state.busy = false; sync();
    });

    $("[data-reset]").addEventListener("click", () => {
      resetRound();
      savePayment();
      say("[data-locklog]", "started over; the session wallet and its balance are kept");
    });

    async function restore() {
      try {
        const raw = localStorage.getItem(LS.wallet);
        if (!raw) return;
        const w = JSON.parse(raw);
        if (!w || !w.publicKey || !w.secret) return;
        state.wallet = { publicKey: w.publicKey, secret: w.secret };
        set("[data-wallet]", short(w.publicKey));
        $("[data-start]").textContent = "Fund / top up this wallet";
        say("[data-walletlog]", "restored the session wallet " + w.publicKey + " from this browser");
        await ensureSdk();
        await readAccount();
        renderQuote();
        const stored = localStorage.getItem(LS.payment);
        if (stored) {
          const meta = JSON.parse(stored);
          state.paymentId = String(meta.id);
          try {
            await refresh();
            say("[data-claimlog]", "restored payment " + state.paymentId + " and re-read it from the contract");
          } catch (e) {
            say("[data-claimlog]", "the stored payment " + meta.id + " could not be read: " + readableError(e));
            resetRound();
          }
        }
      } catch (e) { /* a broken localStorage entry must not break the page */ }
    }

    resetRound();
    loadTreasury();
    fetchRate();
    state.rateTimer = setInterval(fetchRate, cfg.rateRefreshMs);
    restore();

    return {
      refresh,
      reset: resetRound,
      destroy() {
        if (state.timer) clearInterval(state.timer);
        if (state.rateTimer) clearInterval(state.rateTimer);
        root.remove();
      },
    };
  }

  window.PayoutFirst = { init };
})();
