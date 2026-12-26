// The page states the tag it is served from, and the tag's release page names the commit and the
// CI run for that exact tree. A commit written into this file would name the commit before it, so
// the stamp names the tag and links the release, and scripts/check_deployment.py fails when the
// deployed files stop matching the tagged tree.
fetch("./build.json", { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (b) {
  var el = document.getElementById("build-stamp");
  if (!el) return;
  el.textContent = '';
  el.appendChild(document.createTextNode('This page is the build frozen as '));
  var a = document.createElement('a');
  a.href = String(b.release_url || '#');
  var code = document.createElement('code');
  code.textContent = String(b.tag || 'unknown');
  a.appendChild(code);
  el.appendChild(a);
  el.appendChild(document.createTextNode(': the release page for that tag names the commit it points at and the CI run on that commit.'));
}).catch(function () {
  var el = document.getElementById("build-stamp");
  if (el) el.textContent = "The build stamp could not be read, so this page is not claiming which build it is.";
});
