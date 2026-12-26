/* The front page sells the deal before it asks anyone to try it.
 *
 * The four routes are drawn once, as bars whose length is the fee each one costs. The demo below owns
 * which route the recipient picked (it sets aria-pressed on the route buttons), so this reads that
 * state rather than keeping a second copy of it: one click in the demo lights the matching row.
 *
 * It is a separate file because / is served with script-src 'self', so there is no inline script on
 * this page, by the same rule the pages that sign follow.
 */
(function () {
  var rows = Array.prototype.slice.call(document.querySelectorAll("[data-flow-route]"));

  function picked() {
    var on = document.querySelector('[data-route][aria-pressed="true"]');
    return on ? on.getAttribute("data-route") : "bank";
  }

  function paint() {
    var name = picked();
    rows.forEach(function (row) {
      row.classList.toggle("lit", row.getAttribute("data-flow-route") === name);
    });
  }

  paint();

  // the demo paints its own pressed state, so the observer runs after it has done so
  var host = document.querySelector("[data-routes]");
  if (host && window.MutationObserver) {
    new MutationObserver(paint).observe(host, { attributes: true, attributeFilter: ["aria-pressed"], subtree: true });
  }
  document.addEventListener("click", function (e) {
    var chip = e.target && e.target.closest ? e.target.closest("[data-route]") : null;
    if (chip) setTimeout(paint, 0);
  });
})();
