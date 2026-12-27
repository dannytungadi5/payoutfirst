// The page states the tag it is served from, and the tag's release page names the commit that tag
// points at. It does not claim a CI run there: a tag is not guaranteed to have one, and the page
// should not say more than it can stand behind. What it does claim is that the repository's own
// tests are the ones in the tree at that tag and can be run again from it. A commit written into
// this file would name the commit before it, so the stamp names the tag and links the release, and
// scripts/check_deployment.py fails when the deployed files stop matching the tagged tree.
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
  el.appendChild(document.createTextNode(': the release page for that tag names the commit it points at, and the repository\'s own tests can be run again from that tag.'));
}).catch(function () {
  var el = document.getElementById("build-stamp");
  if (el) el.textContent = "The build stamp could not be read, so this page is not claiming which build it is.";
});
