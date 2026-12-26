  // the footer link follows the payment the page is showing, when there is one, so a sender
  // can share the same answer the card offers. With no payment open it stays a plain link.
  (function () {
    var link = document.querySelector("[data-footer-track]");
    if (!link) return;
    function sync() {
      var id = document.querySelector("[data-tape-id]");
      var text = id ? String(id.textContent || "").trim().replace(/^#/, "") : "";
      var ok = /^[0-9]+$/.test(text);
      link.setAttribute("href", ok ? "./track.html?id=" + text : "./track.html");
    }
    sync();
    // the tape fills in after the contract answers, so watch for it rather than guess a timing
    var tape = document.querySelector(".tape");
    if (tape && window.MutationObserver) {
      new MutationObserver(sync).observe(tape, { childList: true, subtree: true, characterData: true });
    }
  })();
