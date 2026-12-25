/* Landing: the flow diagram runs only while it is on screen. */
(function () {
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
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var phase = 0;
  var timer = null;
  var running = false;

  function show(i) {
    phase = i;
    stage.classList.remove("ph1", "ph2", "ph3");
    stage.classList.add("ph" + (i + 1));
    for (var k = 0; k < items.length; k++) {
      items[k].classList.toggle("on", k === i);
    }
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
  } else {
    start();
  }

  document.addEventListener("visibilitychange", function () {
    if (document.hidden) { stop(); return; }
    if (stage.getBoundingClientRect().top < window.innerHeight) start();
  });
})();
