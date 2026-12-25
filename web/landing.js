/* Landing: tabs, plus three moves that each carry a meaning. */
(function () {
  /* one place to change when the end-to-end flow is live */
  var TRY_URL = "https://landing.payoutfirst.pages.dev/#demo";
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce) document.documentElement.classList.add("no-anim");
  requestAnimationFrame(function () { document.body.classList.add("ready"); });

  /* every try button and the QR point at the same URL */
  Array.prototype.forEach.call(document.querySelectorAll("[data-try]"), function (a) { a.setAttribute("href", TRY_URL); });
  var qr = document.querySelector(".qr-block");
  if (qr && qr.getAttribute("data-url") !== TRY_URL) { qr.hidden = true; console.warn("QR hidden: it encodes a different URL than TRY_URL"); }

  /* ---------------------------------------------------------------- tabs */
  var bar = document.querySelector(".tabbar");
  var tabs = bar ? Array.prototype.slice.call(bar.querySelectorAll('[role="tab"]')) : [];
  var wrap = document.querySelector(".tabbar-wrap");
  var IDS = tabs.map(function (t) { return t.getAttribute("aria-controls"); });

  function panelOf(id) { return document.getElementById(id); }

  /* start the tab strip on a whole tab instead of mid-word */
  function alignStrip(tab) {
    if (!tab || !bar || bar.scrollWidth <= bar.clientWidth) return;
    var br = bar.getBoundingClientRect();
    var ar = tab.getBoundingClientRect();
    if (ar.left < br.left || ar.right > br.right) bar.scrollLeft += (ar.left - br.left) - 12;
  }

  /* the header and the tab bar are sticky, so a panel that starts at the
     viewport top has its heading hidden behind them. Put the panel top just
     below the pair, and only when the bar is already stuck. */
  function alignToPanel(id) {
    var head = document.querySelector(".topbar");
    var bar = document.querySelector(".tabbar-wrap");
    var panel = document.getElementById(id);
    if (!head || !bar || !panel) return;
    if (bar.getBoundingClientRect().top > head.offsetHeight + 1) return;
    var stick = head.offsetHeight + bar.offsetHeight;
    var max = document.documentElement.scrollHeight - window.innerHeight;
    var top = panel.getBoundingClientRect().top + window.scrollY - stick - 6;
    var target = Math.max(0, Math.min(Math.round(top), max));
    if (Math.abs(window.scrollY - target) > 2) {
      window.scrollTo({ top: target, behavior: reduce ? "auto" : "smooth" });
    }
  }

  function activate(id, moveFocus, updateHash) {
    if (IDS.indexOf(id) < 0) return false;
    tabs.forEach(function (t) {
      var on = t.getAttribute("aria-controls") === id;
      t.setAttribute("aria-selected", on ? "true" : "false");
      t.setAttribute("tabindex", on ? "0" : "-1");
      var p = panelOf(t.getAttribute("aria-controls"));
      if (!p) return;
      if (on) {
        p.hidden = false;
        if (!reduce) {
          p.classList.remove("is-entering");
          void p.offsetWidth;
          p.classList.add("is-entering");
        }
      } else {
        p.hidden = true;
        p.classList.remove("is-entering");
      }
    });
    if (moveFocus) {
      var active = tabs[IDS.indexOf(id)];
      if (active) active.focus({ preventScroll: true });
    }
    if (updateHash !== false && history.replaceState) history.replaceState(null, "", "#" + id);
    /* a panel that was hidden has no width while hidden, so anything that
       sizes itself to its box has to be measured again once it is shown */
    window.dispatchEvent(new Event("resize"));
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () {
        window.dispatchEvent(new Event("resize"));
        alignStrip(tabs[IDS.indexOf(id)]);
      });
    }
    var activeTab = tabs[IDS.indexOf(id)];
    alignStrip(activeTab);
    return true;
  }

  if (tabs.length) {
    tabs.forEach(function (t, i) {
      t.addEventListener("click", function (e) {
        e.preventDefault();
        activate(t.getAttribute("aria-controls"), false);
        alignToPanel(t.getAttribute("aria-controls"));
      });
      t.addEventListener("keydown", function (e) {
        var k = e.key, next = null;
        if (k === "ArrowRight" || k === "ArrowDown") next = (i + 1) % tabs.length;
        else if (k === "ArrowLeft" || k === "ArrowUp") next = (i - 1 + tabs.length) % tabs.length;
        else if (k === "Home") next = 0;
        else if (k === "End") next = tabs.length - 1;
        else if (k === " " || k === "Spacebar" || k === "Enter") { e.preventDefault(); activate(t.getAttribute("aria-controls"), true); return; }
        if (next === null) return;
        e.preventDefault();
        activate(tabs[next].getAttribute("aria-controls"), true);
      });
    });

    var initial = (location.hash || "").replace("#", "");
    activate(IDS.indexOf(initial) >= 0 ? initial : IDS[0], false, false);
    window.addEventListener("hashchange", function () {
      var id = (location.hash || "").replace("#", "");
      if (IDS.indexOf(id) >= 0) { activate(id, false, false); alignToPanel(id); }
    });
  }


  /* ------------------- the four routes, compared from the live demo state */
  function buildCompare() {
    var wrap = document.getElementById("cmpWrap");
    var box = document.getElementById("channels");
    if (!wrap || !box) return;
    /* the rate each route actually uses: its net divided by the amount left
       after that route's own channel fee, taken from the engine's own numbers */
    var amount = 0;
    var usdcEl = document.getElementById("netUsdc");
    if (usdcEl) {
      var am = usdcEl.textContent.match(/([\d.,]+)\s*USDC\s*after fee\s*([\d.,]+)/i);
      if (am) amount = parseFloat(am[1].replace(/,/g, "")) + parseFloat(am[2].replace(/,/g, ""));
    }
    function rateFor(netText, fee) {
      if (!amount || !fee || !/IDR/.test(netText)) return "\u2014";
      var net = parseFloat(netText.replace(/,/g, "").replace(/[^\d.]/g, ""));
      if (!isFinite(net)) return "\u2014";
      var r = net / (amount - fee);
      if (!isFinite(r) || r <= 0) return "\u2014";
      return r.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    var rows = Array.prototype.slice.call(box.querySelectorAll(".terminal")).map(function (t) {
      var name = t.querySelector(".t-name").textContent.trim();
      var net = t.querySelector(".t-net").textContent.trim();
      var sub = t.querySelector(".t-sub").textContent.trim();
      var feeM = sub.match(/fee\s*([\d.,]+)/);
      var time = sub.split("\u00b7")[0].trim();
      if (/^fee/i.test(time)) time = "\u2014";
      var feeNum = feeM ? parseFloat(feeM[1].replace(/,/g, "")) : 0;
      return {
        name: name, net: net, fee: feeM ? feeM[1] : "\u2014",
        rate: rateFor(net, feeNum), time: time,
        blocked: t.dataset.blocked === "true",
        sel: t.getAttribute("aria-checked") === "true"
      };
    });
    var caps = Array.prototype.slice.call(document.querySelectorAll(".limit")).map(function (l) {
      return l.textContent.replace(/\s+/g, " ").trim();
    });
    var html = '<table class="cmp"><thead><tr><th scope="col">Route</th><th scope="col">Net you receive</th><th scope="col">Fee</th><th scope="col">Rate</th><th scope="col">Time</th><th scope="col">Cap and floor</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      var status = r.blocked ? '<span class="cmp-no">Over fee cap</span>' : (r.sel ? '<span class="cmp-ok">Selected</span>' : '<span class="cmp-yes">Available</span>');
      html += '<tr' + (r.sel ? ' class="on"' : "") + '><th scope="row">' + r.name + '</th>'
        + '<td class="num" data-k="Net ">' + r.net + '</td>'
        + '<td data-k="Fee ">' + r.fee + '</td>'
        + '<td data-k="Rate ">' + r.rate + '</td>'
        + '<td data-k="Time ">' + r.time + '</td>'
        + '<td data-k="Status ">' + status + '</td></tr>';
    });
    html += "</tbody></table>";
    if (caps.length) html += '<ul class="cmp-foot">' + caps.map(function (c) { return "<li>" + c + "</li>"; }).join("") + "</ul>";
    wrap.innerHTML = html;
  }
  buildCompare();
  setTimeout(buildCompare, 60);
  var chan = document.getElementById("channels");
  if (chan && "MutationObserver" in window) {
    new MutationObserver(buildCompare).observe(chan, { attributes: true, subtree: true, attributeFilter: ["aria-checked", "data-blocked"], childList: true });
  }

  /* ------------------------------------------- numbers count up once, on view */
  var values = Array.prototype.slice.call(document.querySelectorAll(".num-v"));
  function run(el) {
    var to = Number(el.getAttribute("data-to"));
    var dec = Number(el.getAttribute("data-dec"));
    var start = null, dur = 900;
    function frame(t) {
      if (document.hidden) { el.dataset.started = ""; return; }
      if (start === null) start = t;
      var p = Math.min(1, (t - start) / dur);
      el.textContent = (to * (1 - Math.pow(1 - p, 3))).toFixed(dec);
      if (p < 1) requestAnimationFrame(frame); else el.textContent = to.toFixed(dec);
    }
    requestAnimationFrame(frame);
  }
  if (values.length) {
    if (reduce) {
      values.forEach(function (el) {
        el.textContent = Number(el.getAttribute("data-to")).toFixed(Number(el.getAttribute("data-dec")));
      });
    } else {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (e) {
          if (e.isIntersecting && !e.target.dataset.done) {
            e.target.dataset.done = "1";
            run(e.target);
            io.unobserve(e.target);
          }
        });
      }, { threshold: 0.4 });
      values.forEach(function (el) { io.observe(el); });
    }
  }

  /* -------------------------------- the flow diagram, only while it is on screen */
  var stage = document.getElementById("howStage");
  var cap = document.getElementById("howCap");
  var steps = document.getElementById("howSteps");
  if (!stage || !cap || !steps) return;

  var items = Array.prototype.slice.call(steps.children);
  var captions = [
    "Sender locks a quote for 200.00 USDC",
    "Recipient picks the route: bank transfer",
    "3,183,798.75 IDR lands in the bank account"
  ];
  var phase = 0, timer = null, running = false;

  function show(i) {
    phase = i;
    stage.classList.remove("ph1", "ph2", "ph3");
    stage.classList.add("ph" + (i + 1));
    for (var k = 0; k < items.length; k++) items[k].classList.toggle("on", k === i);
    cap.textContent = captions[i];
  }
  function stop() {
    running = false;
    if (timer) { clearInterval(timer); timer = null; }
  }
  function start() {
    if (running || reduce || stage.closest("[hidden]")) return;
    running = true;
    show(0);
    timer = setInterval(function () { show((phase + 1) % 3); }, 3800);
  }

  if (reduce) { show(2); return; }
  show(0);
  new IntersectionObserver(function (entries) {
    for (var i = 0; i < entries.length; i++) {
      if (entries[i].isIntersecting) start(); else stop();
    }
  }, { threshold: 0.25 }).observe(stage);

  document.addEventListener("visibilitychange", function () {
    if (document.hidden) { stop(); return; }
    if (stage.getBoundingClientRect().top < window.innerHeight) start();
  });
})();

  /* --------------------------------------------------- the live flow slots
     Nothing here touches the chain yet. When the flow module lands, its
     callbacks call payoutFlow.update({...}) and the page keeps its shape:
     only the source of these five values changes. */
  var flowBox = document.getElementById("liveFlow");
  var flowEls = {
    wallet: document.getElementById("lfWallet"),
    route: document.getElementById("lfRoute"),
    hash: document.getElementById("lfHash"),
    status: document.getElementById("lfStatus"),
    explorer: document.getElementById("lfExplorer")
  };

  function shortHash(h) { return h ? h.slice(0, 10) + "\u2026" + h.slice(-6) : "\u2014"; }

  function updateFlow(next) {
    next = next || {};
    if (next.state && flowBox) flowBox.dataset.state = next.state;
    if (next.note && flowBox) {
      var note = flowBox.querySelector(".sub-k");
      if (note) note.textContent = next.note;
    }
    if (next.wallet && flowEls.wallet) flowEls.wallet.textContent = next.wallet;
    if (next.route && flowEls.route) flowEls.route.textContent = next.route;
    if (next.status && flowEls.status) flowEls.status.textContent = next.status;
    if (next.hash) {
      if (flowEls.hash) flowEls.hash.textContent = shortHash(next.hash);
      if (flowEls.explorer) {
        flowEls.explorer.textContent = shortHash(next.hash);
        if (next.explorer) {
          flowEls.explorer.href = next.explorer;
          flowEls.explorer.target = "_blank";
          flowEls.explorer.rel = "noopener noreferrer";
        }
      }
    }
  }

  /* ---------------- keep the channel and the split across a reload -------- */
  (function rememberChoice() {
    var KEY = "pf-replay-choice";
    var channels = document.getElementById("channels");
    var toggle = document.getElementById("splitToggle");
    var range = document.getElementById("splitRange");
    if (!channels || !toggle || !range) return;
    function save() {
      var sel = channels.querySelector('[aria-checked="true"]');
      try {
        localStorage.setItem(KEY, JSON.stringify({
          channel: sel ? sel.getAttribute("data-id") : "",
          splitOn: !!toggle.checked,
          split: Number(range.value)
        }));
      } catch (e) {}
    }
    function restore() {
      var saved = null;
      try { saved = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) {}
      if (!saved) return;
      if (saved.splitOn && !toggle.checked) {
        toggle.checked = true;
        toggle.dispatchEvent(new Event("change", { bubbles: true }));
      }
      if (typeof saved.split === "number" && saved.split !== Number(range.value)) {
        range.value = String(saved.split);
        range.dispatchEvent(new Event("input", { bubbles: true }));
      }
      if (saved.channel) {
        var btn = channels.querySelector('[data-id="' + saved.channel + '"]');
        if (btn && btn.getAttribute("aria-checked") !== "true") btn.click();
      }
    }
    channels.addEventListener("click", save);
    toggle.addEventListener("change", save);
    range.addEventListener("input", save);
    /* app.js builds the channel buttons on DOMContentLoaded, so wait for load */
    if (document.readyState === "complete") restore();
    else window.addEventListener("load", restore);
  })();

  window.payoutFlow = { update: updateFlow };
