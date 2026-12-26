// The version footer. The tag and the commit are read from build.json at load, so the stamp on
// every page is the same one value and cannot drift from the build it describes. Nothing here is
// typed into a page by hand.
const css = ".pf-stamp{font:11px/1.7 ui-monospace,SFMono-Regular,Menlo,monospace;color:#8a8a82;"
  + "text-align:center;margin:14px 12px 18px;overflow-wrap:anywhere;letter-spacing:.02em}"
const style = document.createElement("style");
style.textContent = css;
document.head.appendChild(style);

fetch("./build.json", { cache: "no-store" })
  .then((r) => (r.ok ? r.json() : null))
  .then((b) => {
    if (!b || !b.tag) return;
    const p = document.createElement("p");
    p.className = "pf-stamp";
    p.setAttribute("data-stamp", "");
    // the tag is the version; the commit belongs on the release page, and a file cannot name the
    // commit that contains it without the two disagreeing forever
    p.textContent = b.tag;
    document.body.appendChild(p);
  })
  .catch(() => {});
