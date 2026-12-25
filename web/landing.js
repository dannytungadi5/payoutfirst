/* Landing motion: three moves, each one carrying a meaning. */
(function () {
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* 1. hero entrance: the number lands, then the quote card arrives */
  if (reduce) document.documentElement.classList.add("no-anim");
  requestAnimationFrame(function () { document.body.classList.add("ready"); });

  /* 2. the three gap numbers count up once, when the block is on screen */
  var values = Array.prototype.slice.call(document.querySelectorAll(".num-v"));
  function settle(el) {
    el.textContent = Number(el.getAttribute("data-to")).toFixed(Number(el.getAttribute("data-dec")));
  }
  function run(el) {
    var to = Number(el.getAttribute("data-to"));
    var dec = Number(el.getAttribute("data-dec"));
    var start = null;
    var dur = 900;
    function frame(t) {
      if (document.hidden) { el.dataset.started = ""; return; }
      if (start === null) start = t;
      var p = Math.min(1, (t - start) / dur);
      var eased = 1 - Math.pow(1 - p, 3);
      el.textContent = (to * eased).toFixed(dec);
      if (p < 1) requestAnimationFrame(frame); else el.textContent = to.toFixed(dec);
    }
    requestAnimationFrame(frame);
  }
  if (values.length) {
    if (reduce) { values.forEach(settle); }
    else if ("IntersectionObserver" in window) {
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

  /* 3. the flow diagram in "how it works": runs only while it is on screen */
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
  var phase = 0;
  var timer = null;
  var running = false;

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
    if (running || reduce) return;
    running = true;
    show(0);
    timer = setInterval(function () { show((phase + 1) % 3); }, 3800);
  }

  if (reduce) { show(2); return; }
  show(0);
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i++) {
        if (entries[i].isIntersecting) start(); else stop();
      }
    }, { threshold: 0.25 }).observe(stage);
  } else { start(); }

  document.addEventListener("visibilitychange", function () {
    if (document.hidden) { stop(); return; }
    if (stage.getBoundingClientRect().top < window.innerHeight) start();
  });
})();
