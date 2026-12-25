/* PayoutFirst embeddable flow.
 *
 * One function: PayoutFirst.init(container, options). It renders the whole flow inside the
 * element it is given, talks to the escrow contract and to a live FX rate, and reports every
 * state change through callbacks so the host page can style its own surroundings.
 *
 * No build step, no framework, no globals beyond window.PayoutFirst.
 */
(function () {
  "use strict";

  const DEFAULTS = {
    contractId: "CDXKQBSUSJERRAGKD4234O34GEANAFML7JKGUNBBNUB4LIMDVPM746SA",
    // test token: classic USDC:GAXV423REMYNXMMT4RAZYRPE3MRBALCPOL24SHBDNXW2POCPXINMR7ZC, 7 decimals.
    // The same address is sent to lock and to fee_for: the page never mixes two tokens.
    token: "CCH2TQ6LFJ4LLXXC6VRSB2ASABWJP5DE5BEPBTJPR6ZDHHA3L3N77PM3",
    tokenLabel: "USDC (test token)",
    tokenIssuer: "GAXV423REMYNXMMT4RAZYRPE3MRBALCPOL24SHBDNXW2POCPXINMR7ZC",
    senderMaxFee: 0.03,   // USDC, the sender's own cap, compared against the contract's fee
    rpcUrl: "https://soroban-testnet.stellar.org",
    horizonUrl: "https://horizon-testnet.stellar.org",
    friendbotUrl: "https://friendbot.stellar.org",
    rateUrl: "https://open.er-api.com/v6/latest/USD",
    rateRefreshMs: 60000,
    rateMaxAgeMs: 5 * 60 * 1000,
    sdkUrl: "https://cdn.jsdelivr.net/npm/@stellar/stellar-sdk@17.5.0/dist/stellar-sdk.min.js",
    networkPassphrase: "Test SDF Network ; September 2015",
    quoteHashHex: "a8f8d4980ccaa5641236e236b27817ef16438b984bcf6c3880f2d37288ceb61e",
    callbacks: {},
  };

  const CSS = `
  .pf-embed{font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;color:#eaeaea;background:#0d0d0d;
    border:1px solid #26331a;border-radius:14px;padding:16px;max-width:100%}
  .pf-embed *{box-sizing:border-box}
  .pf-embed h3{font-size:13px;margin:0 0 8px;color:#c6f432;letter-spacing:.06em;text-transform:uppercase}
  .pf-embed .pf-step{border-top:1px solid #26331a;padding-top:12px;margin-top:12px}
  .pf-embed label{display:block;font-size:12px;color:#93a86a;margin:8px 0 3px}
  .pf-embed input,.pf-embed select{width:100%;padding:9px;border-radius:8px;border:1px solid #26331a;
    background:#0a0c08;color:#fff;font:inherit}
  .pf-embed button{margin-top:10px;padding:11px 14px;border-radius:9px;border:0;background:#c6f432;color:#0d0d0d;
    font:inherit;font-weight:700;cursor:pointer;width:100%}
  .pf-embed button.pf-ghost{background:transparent;color:#c6f432;border:1px solid #26331a}
  .pf-embed button[disabled]{opacity:.35;cursor:not-allowed}
  .pf-embed .pf-kv{display:flex;justify-content:space-between;gap:10px;font-size:13px;padding:4px 0;
    border-bottom:1px dashed #1b2413}
  .pf-embed .pf-kv span:first-child{color:#93a86a;white-space:nowrap}
  .pf-embed .pf-kv span:last-child{text-align:right;word-break:break-all}
  .pf-embed .pf-rate{font-size:12px;color:#93a86a;border:1px solid #26331a;border-radius:9px;padding:8px 10px;margin-bottom:12px}
  .pf-embed .pf-log{white-space:pre-wrap;word-break:break-all;font-size:11.5px;color:#cfcfcf;background:#0a0c08;
    border:1px solid #26331a;border-radius:8px;padding:9px;margin:9px 0 0;max-height:130px;overflow:auto}
  .pf-embed .pf-warn{color:#ff7a59;font-size:12px;margin:6px 0 0}
  .pf-embed a{color:#c6f432}
  @media (max-width:420px){.pf-embed{padding:12px}.pf-embed .pf-kv{font-size:12px}}
  `;

  // no Buffer in the browser, and the host page must not have to shim one
  function hexToBytes(hex) {
    const clean = String(hex || "").replace(/^0x/i, "");
    if (clean.length % 2 !== 0 || /[^0-9a-f]/i.test(clean)) throw new Error("quote hash is not valid hex");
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

  // the muxed contract address (W) a payout is paid to: contract address + muxed id
  function wAddress(sdk, contractId, paymentId) {
    const id = String(1000 + Number(paymentId));
    if (sdk && typeof sdk.encodeMuxedContractAddress === "function") return sdk.encodeMuxedContractAddress(contractId, id);
    throw new Error("this SDK build cannot encode a muxed contract address");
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
      <h3>1. Wallet</h3>
      <div class="pf-kv"><span>session wallet</span><span data-wallet>none</span></div>
      <button data-start>Create session wallet</button>
      <button data-copy>Copy wallet address</button>
      <p class="pf-note">The session wallet receives testnet XLM and test tokens after setup.</p>
      <pre class="pf-log" data-walletlog>idle</pre>

      <div class="pf-step">
        <h3>2. Choose a route, then lock</h3>
        <label>Amount (USDC, test token)</label><input data-amount value="1" />
        <label>Route</label>
        <select data-route>
          <option value="bank">bank transfer</option>
          <option value="ewallet">e-wallet</option>
          <option value="cash">cash pickup</option>
          <option value="usdc">keep as USDC</option>
        </select>
        <p class="pf-warn" data-routewarn hidden>Cash pickup costs more than the sender's fee cap, so it cannot be locked.</p>
        <label>Split</label>
        <select data-split>
          <option value="off">no split, one leg</option>
          <option value="60">60 / 40</option>
          <option value="50">50 / 50</option>
        </select>
        <label>Deadline (seconds from now)</label><input data-deadline value="90" />
        <div class="pf-kv"><span>net at the live rate</span><span data-quote>—</span></div>
        <button data-lock>Lock</button>
        <pre class="pf-log" data-locklog>idle</pre>
      </div>

      <div class="pf-step">
        <h3>3. Payment, read from the contract</h3>
        <div class="pf-kv"><span>payment id</span><span data-pid>—</span></div>
        <div class="pf-kv"><span>route</span><span data-proute>—</span></div>
        <div class="pf-kv"><span>legs</span><span data-plegs>—</span></div>
        <div class="pf-kv"><span>status</span><span data-pstatus>—</span></div>
        <div class="pf-kv"><span>payout id</span><span data-payoutid>—</span></div>
        <div class="pf-kv"><span>fee paid by the sender</span><span data-fee>—</span></div>
        <div class="pf-kv"><span>net the recipient receives</span><span data-net>—</span></div>
        <div class="pf-kv"><span>paid to (from the contract)</span><span data-waddr>—</span></div>
        <div class="pf-kv"><span>muxed id (from the contract)</span><span data-muxedid>—</span></div>
        <div class="pf-kv"><span>time left</span><span data-clock>—</span></div>
        <button data-claim disabled>Claim</button>
        <button class="pf-ghost" data-reclaim disabled>Reclaim after the deadline</button>
        <button class="pf-ghost" data-reset>Start over</button>
        <pre class="pf-log" data-claimlog>idle</pre>
      </div>`;
    container.appendChild(root);

    const $ = (sel) => root.querySelector(sel);
    const say = (sel, line) => { const el = $(sel); el.textContent += "\n" + line; };

    const state = { wallet: null, paymentId: null, deadline: null, status: null, rate: null, stale: false, timer: null, rateTimer: null };
    let S = null;

    const escrowCall = async (method, args) => {
      const kp = S.Keypair.fromSecret(state.wallet.secret);
      const server = new S.rpc.Server(cfg.rpcUrl);
      const account = await server.getAccount(kp.publicKey());
      const contract = new S.Contract(cfg.contractId);
      const tx = new S.TransactionBuilder(account, { fee: S.BASE_FEE, networkPassphrase: cfg.networkPassphrase })
        .addOperation(contract.call(method, ...args)).setTimeout(180).build();
      let prepared;
      try { prepared = await server.prepareTransaction(tx); }
      catch (e) { throw new Error(String(e.message || e)); }
      prepared.sign(kp);
      const sent = await server.sendTransaction(prepared);
      let got = await server.getTransaction(sent.hash);
      for (let i = 0; i < 40 && got.status === "NOT_FOUND"; i++) {
        await new Promise((r) => setTimeout(r, 1000));
        got = await server.getTransaction(sent.hash);
      }
      let returned = null;
      try { if (got.returnValue) returned = S.scValToNative(got.returnValue); } catch (e) { returned = null; }
      return { status: got.status, hash: sent.hash, returned,
        explorer: `https://stellar.expert/explorer/testnet/tx/${sent.hash}` };
    };

    // Read-only call: simulate and take the contract's answer. No signing, no state change.
    const callRead = async (method, args) => {
      const server = new S.rpc.Server(cfg.rpcUrl);
      const account = await server.getAccount(state.wallet.publicKey);
      const contract = new S.Contract(cfg.contractId);
      const tx = new S.TransactionBuilder(account, { fee: S.BASE_FEE, networkPassphrase: cfg.networkPassphrase })
        .addOperation(contract.call(method, ...args)).setTimeout(60).build();
      const sim = await server.simulateTransaction(tx);
      if (S.rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
      return S.scValToNative(sim.result.retval);
    };
    const feeArgs = (stroops, channel) => [
      S.nativeToScVal(BigInt(stroops), { type: "i128" }),
      S.nativeToScVal(channel, { type: "symbol" }),
    ];
    const feeFor = async (stroops, channel) => Number(await callRead("fee_for", feeArgs(stroops, channel)));
    const totalFor = async (stroops, channel) => Number(await callRead("total_for", feeArgs(stroops, channel)));

    const readPayment = async (id) => {
      const server = new S.rpc.Server(cfg.rpcUrl);
      const account = await server.getAccount(state.wallet.publicKey);
      const contract = new S.Contract(cfg.contractId);
      const one = (method, args) => {
        const tx = new S.TransactionBuilder(account, { fee: S.BASE_FEE, networkPassphrase: cfg.networkPassphrase })
          .addOperation(contract.call(method, ...args)).setTimeout(60).build();
        return server.simulateTransaction(tx).then((sim) => {
          if (S.rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
          return S.scValToNative(sim.result.retval);
        });
      };
      const u = (n) => S.nativeToScVal(BigInt(n), { type: "u64" });
      const [p, escrow] = await Promise.all([
        one("payment_view", [u(id)]),
        one("read_payment", [u(id)]),
      ]);
      const status = String(p.status || "").toUpperCase();
      return { id: String(p.id), route: p.route || "—", status, deadline: String(p.expiry),
        dest: p.dest, destMuxedId: p.dest_muxed_id === null || p.dest_muxed_id === undefined ? null : String(p.dest_muxed_id),
        amount: String(p.net_amount), netAmount: String(p.net_amount), fee: String(p.fee),
        expiry: String(p.expiry), legs: (escrow.legs || []).map((leg) => ({ to: leg.to, bps: Number(leg.bps) })),
        quoteHash: bytesToHex(p.quote_hash) };
    };

    // times are shown in UTC+8, with no city name
    const fmtClock = (d) => new Date(new Date(d).getTime() + 8 * 3600 * 1000).toISOString().slice(11, 16) + " UTC+8";

    function renderRate() {
      const el = $("[data-rate]");
      if (!state.rate) { el.textContent = "rate: unavailable — the lock stays disabled until a rate arrives"; return; }
      const age = Date.now() - state.rate.fetchedAt;
      const stale = state.stale ? ` · STALE, last good ${fmtClock(state.rate.fetchedAt)}` : "";
      const old = age > cfg.rateMaxAgeMs ? " · too old, lock disabled" : "";
      el.textContent = `rate: ${state.rate.value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} IDR/USD`
        + ` · source open.er-api.com · fetched ${fmtClock(state.rate.fetchedAt)}`
        + ` · provider updated ${fmtClock(state.rate.providerUpdatedAt)}${stale}${old}`;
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

    let quoteSeq = 0;
    async function renderQuote() {
      const el = $("[data-quote]");
      const units = Number($("[data-amount]").value || "1");
      const stroops = Math.round(units * 1e7);
      const channel = $("[data-route]").value;
      const idr = state.rate
        ? (units * state.rate.value).toLocaleString("en-US", { maximumFractionDigits: 0 }) + " IDR"
        : "rate unavailable";
      const L = 'display:block;white-space:normal;overflow-wrap:break-word;word-break:normal;text-align:left;';
      const line = (a, b, c) => `<span style="${L}">${a}</span><span style="${L}">${b}</span><span style="${L}">${c}</span>`;
      if (!state.wallet) {
        el.innerHTML = line("Create a session wallet first and the contract will answer the fee and the total",
          `recipient receives: ${units.toFixed(4)} ${cfg.tokenLabel} → ${idr}`,
          "IDR uses the market rate, not 1 unit = 1 USD");
        return;
      }
      const seq = ++quoteSeq;
      try {
        const fee = await feeFor(stroops, channel);
        const total = await totalFor(stroops, channel);
        if (seq !== quoteSeq) return;                       // a newer keystroke already asked
        state.fees = state.fees || {};
        state.fees[channel] = fee / 1e7;                    // the contract's answer, in token units
        el.innerHTML = line(
          `you pay ${(total / 1e7).toFixed(4)} ${cfg.tokenLabel} (${(stroops / 1e7).toFixed(4)} + ${(fee / 1e7).toFixed(4)} fee from fee_for)`,
          `recipient receives ${units.toFixed(4)} ${cfg.tokenLabel} → ${idr}`,
          "IDR uses the market rate, not 1 unit = 1 USD");
      } catch (e) {
        if (seq !== quoteSeq) return;
        el.innerHTML = line(`contract fee unavailable: ${String(e.message || e)}`,
          `recipient receives ${units.toFixed(4)} ${cfg.tokenLabel} → ${idr}`,
          "the lock stays disabled until fee_for answers");
      }
    }

    // blocked only when the contract's fee_for answer for this route is over the sender cap
    function routeBlocked() {
      const fee = state.fees && state.fees[$("[data-route]").value];
      return typeof fee === "number" && fee > cfg.senderMaxFee;
    }

    function sync() {
      const blocked = routeBlocked();
      $("[data-routewarn]").hidden = !blocked;
      const fresh = state.rate && Date.now() - state.rate.fetchedAt <= cfg.rateMaxAgeMs;
      $("[data-lock]").disabled = blocked || !fresh;
      const now = Math.floor(Date.now() / 1000);
      const live = state.status === "LOCKED" && state.deadline;
      $("[data-claim]").disabled = !(live && now < state.deadline);
      $("[data-reclaim]").disabled = !(live && now >= state.deadline);
    }

    function startClock() {
      if (state.timer) clearInterval(state.timer);
      state.timer = setInterval(() => {
        if (!state.deadline) { $("[data-clock]").textContent = "—"; return; }
        if (state.status !== "LOCKED") { $("[data-clock]").textContent = "—"; return; }
        const left = state.deadline - Math.floor(Date.now() / 1000);
        $("[data-clock]").textContent = left > 0 ? `${left}s left` : "expired";
        sync();
      }, 1000);
    }

    async function refresh() {
      if (!state.wallet || state.paymentId === null) return null;
      const p = await readPayment(Number(state.paymentId));
      state.status = p.status; state.deadline = Number(p.deadline);
      $("[data-pid]").textContent = p.id;
      $("[data-proute]").textContent = p.route;
      $("[data-plegs]").textContent = p.legs.map((l) => `${l.bps / 100}% → ${l.to.slice(0, 6)}…`).join(", ");
      $("[data-pstatus]").textContent = p.status;
      $("[data-payoutid]").textContent = p.id;
      $("[data-fee]").textContent = (Number(p.fee) / 1e7).toFixed(7) + " " + cfg.tokenLabel;
      $("[data-net]").textContent = (Number(p.netAmount) / 1e7).toFixed(7) + " " + cfg.tokenLabel;
      // Show exactly what payment_view recorded. Never derive an address the contract did not return.
      $("[data-waddr]").textContent = p.dest || "the contract returned no dest for this payment";
      $("[data-muxedid]").textContent = p.destMuxedId === null
        ? "null: the contract returned no muxed id for this payment"
        : p.destMuxedId;
      startClock(); sync();
      return p;
    }

    function resetAll() {
      state.wallet = null; state.paymentId = null; state.deadline = null; state.status = null;
      if (state.timer) { clearInterval(state.timer); state.timer = null; }
      localStorage.removeItem("payoutfirst.wallet");
      localStorage.removeItem("payoutfirst.dripped");
      localStorage.removeItem("payoutfirst.testTokenDripped");
      $("[data-wallet]").textContent = "none";
      $("[data-walletlog]").textContent = "idle";
      $("[data-locklog]").textContent = "idle";
      $("[data-claimlog]").textContent = "idle";
      ["[data-pid]", "[data-proute]", "[data-plegs]", "[data-pstatus]", "[data-clock]"].forEach((s) => ($(s).textContent = "—"));
      $("[data-route]").value = "bank"; $("[data-split]").value = "off"; $("[data-amount]").value = "1"; $("[data-deadline]").value = "90";
      sync();
    }

    async function ensureSdk() {
      if (!S) S = await loadSdk(cfg.sdkUrl);
      return S;
    }

    $("[data-start]").addEventListener("click", async () => {
      try {
        await ensureSdk();
        let raw = localStorage.getItem("payoutfirst.wallet");
        if (raw) state.wallet = JSON.parse(raw);
        else {
          const kp = S.Keypair.random();
          state.wallet = { publicKey: kp.publicKey(), secret: kp.secret() };
          localStorage.setItem("payoutfirst.wallet", JSON.stringify(state.wallet));
        }
        $("[data-wallet]").textContent = state.wallet.publicKey.slice(0, 8) + "…" + state.wallet.publicKey.slice(-4);
        say("[data-walletlog]", "wallet " + state.wallet.publicKey);
        if (localStorage.getItem("payoutfirst.dripped") !== "1") {
          const res = await fetch(`${cfg.friendbotUrl}?addr=${encodeURIComponent(state.wallet.publicKey)}`);
          say("[data-walletlog]", "drip " + res.status);
          localStorage.setItem("payoutfirst.dripped", "1");
        } else say("[data-walletlog]", "drip skipped, this browser already took one");
        const horizon = new S.Horizon.Server(cfg.horizonUrl);
        const kp = S.Keypair.fromSecret(state.wallet.secret);
        let acct = await horizon.loadAccount(state.wallet.publicKey);
        const hasLine = () => acct.balances.some((b) => b.asset_code === "USDC" && b.asset_issuer === cfg.tokenIssuer);
        if (!hasLine()) {
          // the test token is a classic asset: this wallet has to trust it before anything can arrive
          const asset = new S.Asset("USDC", cfg.tokenIssuer);
          const tx = new S.TransactionBuilder(acct, { fee: "100000", networkPassphrase: cfg.networkPassphrase })
            .addOperation(S.Operation.changeTrust({ asset, limit: "1000000" }))
            .setTimeout(60).build();
          tx.sign(kp);
          const sent = await horizon.submitTransaction(tx);
          say("[data-walletlog]", "trustline tx " + sent.hash + " · waiting for Horizon");
          for (let i = 0; i < 20; i++) {
            await new Promise((r) => setTimeout(r, 1500));
            acct = await horizon.loadAccount(state.wallet.publicKey);
            if (hasLine()) break;
          }
        }
        const native = acct.balances.find((b) => b.asset_type === "native");
        let tok = acct.balances.find((b) => b.asset_code === "USDC" && b.asset_issuer === cfg.tokenIssuer);
        if (!tok) {
          say("[data-walletlog]", "no trustline yet for " + cfg.tokenLabel + " · add the trustline, then try again");
        } else {
          let tokenBalance = Number(tok.balance || "0");
          const required = Number($("[data-amount]").value || "1");
          if (tokenBalance < required && localStorage.getItem("payoutfirst.testTokenDripped") !== "1") {
            try {
              const response = await fetch("/api/faucet", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ address: state.wallet.publicKey }),
              });
              const result = await response.json();
              if (!response.ok) {
                say("[data-walletlog]", "test-token faucet " + response.status + ": " +
                  (result.error || "request failed") + (result.detail ? " (" + result.detail + ")" : ""));
              } else {
                localStorage.setItem("payoutfirst.testTokenDripped", "1");
                say("[data-walletlog]", "test-token faucet sent " + result.sent + " " + cfg.tokenLabel +
                  " · tx " + result.hash + " · " + result.explorer);
                acct = await horizon.loadAccount(state.wallet.publicKey);
                tok = acct.balances.find((b) => b.asset_code === "USDC" && b.asset_issuer === cfg.tokenIssuer);
                tokenBalance = Number((tok && tok.balance) || "0");
              }
            } catch (e) {
              say("[data-walletlog]", "test-token faucet ERROR " + e.message);
            }
          }
          say("[data-walletlog]", "balance " + tokenBalance + " " + cfg.tokenLabel);
        }
        renderQuote();
      } catch (e) { say("[data-walletlog]", "ERROR " + e.message); cb.onError && cb.onError({ step: "wallet", error: e.message }); }
    });

    const copyBtn = $("[data-copy]");
    if (copyBtn) copyBtn.addEventListener("click", async () => {
      if (!state.wallet) { say("[data-walletlog]", "create a session wallet first"); return; }
      try { await navigator.clipboard.writeText(state.wallet.publicKey); say("[data-walletlog]", "address copied: " + state.wallet.publicKey); }
      catch (e) { say("[data-walletlog]", "copy failed, the address is " + state.wallet.publicKey); }
    });

    $("[data-route]").addEventListener("change", () => { sync(); renderQuote(); });
    $("[data-amount]").addEventListener("input", renderQuote);

    $("[data-lock]").addEventListener("click", async () => {
      if (routeBlocked()) return;
      try {
        await ensureSdk();
        if (!state.wallet) $("[data-start]").click();
        const units = Number($("[data-amount]").value || "1");
        const stroops = Math.round(units * 1e7);
        const net = stroops;                      // recipient receives exactly this
        const fee = await feeFor(stroops, $("[data-route]").value); // the contract's answer, paid by the sender on top
        const deadline = Math.floor(Date.now() / 1000) + Number($("[data-deadline]").value || "90");
        const split = $("[data-split]").value;
        const legs = split === "off"
          ? [[state.wallet.publicKey, 10000]]
          : [[state.wallet.publicKey, Number(split) * 100], [state.wallet.publicKey, 10000 - Number(split) * 100]];
        const legVal = S.xdr.ScVal.scvVec(legs.map(([to, bps]) => S.xdr.ScVal.scvMap([
          new S.xdr.ScMapEntry({ key: S.xdr.ScVal.scvSymbol("bps"), val: S.nativeToScVal(bps, { type: "u32" }) }),
          new S.xdr.ScMapEntry({ key: S.xdr.ScVal.scvSymbol("to"), val: S.nativeToScVal(to, { type: "address" }) }),
        ])));
        const dest = state.wallet.publicKey;
        const res = await escrowCall("lock", [
          S.nativeToScVal(state.wallet.publicKey, { type: "address" }),
          S.nativeToScVal(state.wallet.publicKey, { type: "address" }),
          S.nativeToScVal(cfg.token, { type: "address" }),
          S.nativeToScVal(BigInt(net), { type: "i128" }),
          S.nativeToScVal($("[data-route]").value, { type: "symbol" }),
          S.nativeToScVal(freshQuoteHash(), { type: "bytes" }),
          S.nativeToScVal(BigInt(deadline), { type: "u64" }),
          legVal,
          S.nativeToScVal(dest, { type: "address" }),
        ]);
        say("[data-locklog]", `lock route=${$("[data-route]").value} split=${split} ${safeJson(res)}`);
        state.paymentId = res.returned !== null && res.returned !== undefined ? String(res.returned) : null;
        const p = await refresh();
        cb.onLocked && cb.onLocked({ hash: res.hash, explorer: res.explorer, payment: p });
      } catch (e) { say("[data-locklog]", "ERROR " + e.message); cb.onError && cb.onError({ step: "lock", error: e.message }); }
    });

    $("[data-claim]").addEventListener("click", async () => {
      try {
        await ensureSdk();
        const pv = await readPayment(Number(state.paymentId));
        const res = await escrowCall("claim_to", [
          S.nativeToScVal(BigInt(state.paymentId), { type: "u64" }),
          S.nativeToScVal(pv.dest, { type: "address" }),
          S.nativeToScVal(hexToBytes(pv.quoteHash), { type: "bytes" }),
          S.nativeToScVal(BigInt(pv.netAmount), { type: "i128" }),
          S.nativeToScVal(BigInt(pv.fee), { type: "i128" }),
          S.nativeToScVal(BigInt(pv.expiry), { type: "u64" }),
        ]);
        say("[data-claimlog]", "claim " + safeJson(res));
        const p = await refresh();
        cb.onClaimed && cb.onClaimed({ hash: res.hash, explorer: res.explorer, payment: p });
      } catch (e) { say("[data-claimlog]", "claim REJECTED " + e.message); cb.onError && cb.onError({ step: "claim", error: e.message }); }
    });

    $("[data-reclaim]").addEventListener("click", async () => {
      try {
        await ensureSdk();
        const res = await escrowCall("reclaim", [S.nativeToScVal(BigInt(state.paymentId), { type: "u64" })]);
        say("[data-claimlog]", "reclaim " + safeJson(res));
        const p = await refresh();
        cb.onReclaimed && cb.onReclaimed({ hash: res.hash, explorer: res.explorer, payment: p });
      } catch (e) { say("[data-claimlog]", "reclaim REJECTED " + e.message); cb.onError && cb.onError({ step: "reclaim", error: e.message }); }
    });

    $("[data-reset]").addEventListener("click", resetAll);

    resetAll();
    fetchRate();
    state.rateTimer = setInterval(fetchRate, cfg.rateRefreshMs);

    return {
      refresh,
      reset: resetAll,
      destroy() {
        if (state.timer) clearInterval(state.timer);
        if (state.rateTimer) clearInterval(state.rateTimer);
        root.remove();
      },
    };
  }

  window.PayoutFirst = { init };
})();
