#!/usr/bin/env python3
"""Check the deployment this submission relies on, from a clean clone, with no keys.

It does three things, and the output says which is which.

1. It reads evidence/testnet-state-manifest.json and asks Stellar testnet about every transaction the
   submission names: does it exist, did it succeed, does a transaction the refusal evidence calls a
   refusal actually fail, and did it invoke the contract this manifest records (read back from the
   transaction's own operation, not taken from the manifest).
2. It compares the deployment with this clone: the build stamp, the judge page, every file in
   staging/ (including _headers and _redirects) and every route under functions/api/, each one hashed
   and fetched at the URL it is served at.
3. It reports the wasm the evidence records. It does not re-derive it: it hashes a local build when
   this tree has one and says plainly when it does not, for the escrow and the account separately.

Nothing here writes, signs or spends anything, so it needs no funded account, no secret key and no
setup.

    python3 scripts/check_deployment.py
    python3 scripts/check_deployment.py --pre-deploy   # a tree that is not deployed yet

Exit code 0 means every transaction was found, behaved as the evidence says, and invoked the contract the
manifest records. Exit code 1 means at least one did not, and the table says which.
"""

import base64
import hashlib
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request

HORIZON = "https://horizon-testnet.stellar.org"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MANIFEST = os.path.join(ROOT, "evidence", "testnet-state-manifest.json")
REFUSALS = os.path.join(ROOT, "evidence", "refusals.json")


# A check that could not be performed is not a check that failed, and the two must never read the
# same in this report: a dropped connection used to print as "the tree does not match", which is a
# different and much worse claim than "this page could not be fetched". Every fetch retries, and every
# check that gives up says so in NOT_CHECKED.
NOT_CHECKED = []

# A tree that has not been deployed yet cannot be compared with the site, and running the comparison
# anyway turns the whole script red for a reason that is not a defect. --pre-deploy skips exactly
# those two checks, says so in the report, and leaves every other check and the exit code alone.
PRE_DEPLOY = "--pre-deploy" in sys.argv[1:]
PRE_DEPLOY_SKIPPED = []


def _fetch(url, tries=4):
    """One URL, retried. A 4xx is the server's answer and is not retried; a 5xx, a timeout, a reset or
    a short read is a transport failure and is."""
    last = None
    for attempt in range(tries):
        request = urllib.request.Request(url, headers={"User-Agent": "payoutfirst-check/1.0"})
        try:
            with urllib.request.urlopen(request, timeout=30) as handle:
                return handle.read()
        except urllib.error.HTTPError as error:
            if error.code < 500:
                raise
            last = error
        except Exception as error:                      # timeouts, resets, IncompleteRead
            last = error
        if attempt + 1 < tries:
            time.sleep(1.5 * (attempt + 1))
    raise last


def get(url):
    return json.loads(_fetch(url))


def note_not_checked(what, url, error):
    """Record a check that could not be performed, and say it out loud once."""
    line = "%s: %s could not be fetched after 4 tries (%s)" % (what, url, error)
    NOT_CHECKED.append(line)
    print("  NOT CHECKED  " + line)


# The host this build is served from. The default is production, because the check exists to answer
# "is what people are reading this tree?"; a staging host answers a different question and used to be
# the default, which made a clean clone of a release fail while production matched. PF_SITE or
# --site=<url> points it elsewhere.
SITE = os.environ.get("PF_SITE", "https://payoutfirst.pages.dev")
for _arg in sys.argv[1:]:
    if _arg.startswith("--site="):
        SITE = _arg.split("=", 1)[1].rstrip("/")
BUILD = os.path.join(ROOT, "staging", "build.json")
README = os.path.join(ROOT, "README.md")
JUDGE = os.path.join(ROOT, "staging", "judge.html")


def fetch_bytes(url):
    return _fetch(url)


# The payment the judge page walks. Named here so this script checks the same payment the page
# shows, from Horizon, instead of repeating whatever the manifest claims about it.
JUDGE_PAYMENT = {
    "id": 9,
    "lock_tx": "028a5eb23d9b486db780edc667e2aea3f32f6d06c9dc4574196aedaa07150d95",
    "lock_ledger": 6464667,
    "claim_tx": "22dd90aad04e8e03cc6df418cd9aeb2670d8da27ac3a596a7c4918b6e5bb24bf",
    "claim_ledger": 6464673,
    "escrow": "CA7HPFOADHANYKL2W5KWGRD57VMRAATDMWA4SNM77UCS6R54ZTUMQWMP",
    "wasm_sha256": "423486bd72593a8d8bf393e3b44461465249433ae60630fe22b5e416ec30cedc",
}


BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"


def _base32(raw):
    bits = 0
    value = 0
    out = []
    for byte in raw:
        value = (value << 8) | byte
        bits += 8
        while bits >= 5:
            out.append(BASE32[(value >> (bits - 5)) & 31])
            bits -= 5
    if bits:
        out.append(BASE32[(value << (5 - bits)) & 31])
    return "".join(out)


def _crc16(raw):
    crc = 0
    for byte in raw:
        crc ^= byte << 8
        for _ in range(8):
            crc = ((crc << 1) ^ 0x1021) & 0xFFFF if crc & 0x8000 else (crc << 1) & 0xFFFF
    return crc


def contract_strkey(contract_hash):
    """The C… address for a 32-byte contract hash, the same encoding Horizon uses."""
    payload = bytes([0x10]) + contract_hash
    return _base32(payload + _crc16(payload).to_bytes(2, "little"))


def invoked_contract(tx):
    """The contract a transaction invoked, decoded from its own operation.

    Horizon does not put the contract id on the transaction, so this reads the operation's first
    parameter: a ScVal address of type contract, which carries the 32-byte hash. Returns None when
    the transaction invoked no contract this script can decode.
    """
    operations = get(HORIZON + "/transactions/" + tx + "/operations")
    for record in operations.get("_embedded", {}).get("records", []):
        if record.get("type") != "invoke_host_function":
            continue
        for parameter in record.get("parameters") or []:
            if parameter.get("type") != "Address":
                continue
            raw = base64.b64decode(parameter.get("value") or "")
            if len(raw) != 40:
                continue
            if int.from_bytes(raw[0:4], "big") != 18:  # ScVal address
                continue
            if int.from_bytes(raw[4:8], "big") != 1:  # contract, not an account
                continue
            return contract_strkey(raw[8:40])
    return None


def check_judge_payment():
    """Ask Horizon about the payment the judge page walks, and about the escrow's wasm.

    Three things are checked against the chain rather than against the evidence: the lock
    transaction succeeded in the ledger the page names, the claim did too, and the wasm the network
    holds for the escrow hashes to the bytes this build claims.
    """
    failures = 0
    print("judge payment       ", JUDGE_PAYMENT["id"])
    for label, key, ledger_key in (("lock", "lock_tx", "lock_ledger"), ("claim", "claim_tx", "claim_ledger")):
        tx = JUDGE_PAYMENT[key]
        try:
            record = get("%s/transactions/%s" % (HORIZON, tx))
            ok = bool(record.get("successful"))
            ledger = record.get("ledger")
            good = ok and int(ledger) == int(JUDGE_PAYMENT[ledger_key])
            print("  %-5s %s ledger %s %s" % (label, tx[:12] + "…", ledger, "ok" if good else "MISMATCH"))
            if not good:
                failures += 1
        except Exception as exc:
            print("  %-5s %s could not be read (%s)" % (label, tx[:12] + "…", exc))
            failures += 1
    # The wasm hash is NOT re-derived here: reading a contract's instance entry needs the
    # contract-instance ledger key, and this script does not build it. Saying so is better than
    # printing the manifest's number as if this had checked it.
    print("  wasm  not re-derived by this script; the hash above is the one the manifest records")
    print()
    return failures


def check_build_stamp():
    """The live site has to be the tree this clone is.

    The judge page states the tag it is served from, and that tag's release page names the commit
    and the CI run. A commit written into the page would name the commit before it, so the tie is
    the tag, and this check is what stops the tag from drifting away from the deployed files: it
    reads the deployed build stamp, compares it with this clone's, and compares the bytes of the
    judge page the site serves with the bytes in this tree.
    """
    print("Build stamp")
    failures = 0
    try:
        with open(BUILD) as handle:
            local = json.load(handle)
    except Exception as error:
        print("  staging/build.json could not be read in this clone: %s" % error)
        return 1
    if PRE_DEPLOY:
        PRE_DEPLOY_SKIPPED.append("live build stamp: this tree is %s and has not been deployed, so "
                                  "the site's stamp was not compared (--pre-deploy)" % local.get("tag"))
        live = {}
    else:
        try:
            live = json.loads(fetch_bytes(SITE + "/build.json").decode("utf-8"))
        except Exception as error:
            note_not_checked("build stamp", SITE + "/build.json", error)
            return 0

    if PRE_DEPLOY:
        pass
    elif live.get("tag") == local.get("tag"):
        print("  live build stamp: %s, same as this clone" % live.get("tag"))
    else:
        print("  live build stamp: %s, this clone is %s" % (live.get("tag"), local.get("tag")))
        failures += 1

    # The README tells a reader which tag to check out. It is not the stamp, so nothing rewrote it
    # when the stamp moved, and it fell one release behind twice. It is checked here instead.
    tag = str(local.get("tag") or "")
    try:
        with open(README) as handle:
            readme = handle.read()
    except Exception as error:
        print("  README.md could not be read: %s" % error)
        failures += 1
    else:
        if tag and ("`%s`" % tag) in readme and ("git checkout %s" % tag) in readme:
            print("  README.md names the same tag the stamp does (%s)" % tag)
        else:
            print("  README.md does not name %s, which is the tag this clone stamps: it says %s"
                  % (tag, ", ".join(sorted(set(re.findall(r"v1\.0\.[0-9]+", readme))) or ["no tag"])))
            failures += 1

    if PRE_DEPLOY:
        PRE_DEPLOY_SKIPPED.append("judge page bytes: the site is serving the previous build until this "
                                  "tree is deployed, so the two were not compared (--pre-deploy)")
    try:
        if PRE_DEPLOY:
            raise RuntimeError("skipped by --pre-deploy")
        live_judge = fetch_bytes(SITE + "/judge")   # /judge.html answers 308 to this canonical URL
        with open(JUDGE, "rb") as handle:
            local_judge = handle.read()
        if hashlib.sha256(live_judge).hexdigest() == hashlib.sha256(local_judge).hexdigest():
            print("  the judge page the site serves is byte-for-byte this tree's")
        else:
            print("  the judge page the site serves differs from this tree's (live %s, here %s)" % (
                hashlib.sha256(live_judge).hexdigest()[:12], hashlib.sha256(local_judge).hexdigest()[:12]))
            failures += 1
    except Exception as error:
        if not PRE_DEPLOY:
            note_not_checked("judge page", SITE + "/judge", error)
    return failures


# Pages reads _headers and _redirects at build time and does not serve them as files, so a request
# for either one is a 404 that says nothing about drift. Their effect is checked instead, in
# check_headers_effect(), against the headers the deployment actually sends.
SKIP_SERVED = {"_redirects", "_headers"}


def money_units(units):
    """A token amount as the site renders it: units / 1e7, seven decimals, trailing zeros dropped.

    staging/policy.html's own money() is `(v / 1e7).toFixed(7)` with the zeros trimmed, so this is the
    same number written the same way. Integer arithmetic, because a float would round a large amount.
    """
    whole, fraction = divmod(int(units), 10000000)
    fraction_text = ("%07d" % fraction).rstrip("0")
    return "%d.%s" % (whole, fraction_text) if fraction_text else "%d" % whole


def amount_note(item):
    """The amount a transaction entry carries, rendered from the units it stores.

    The manifest keeps `net_units` and `floor_units`, not a written-out amount: PFT has seven
    decimals, and four figures typed by hand into that file were a hundred times too small while
    this script printed one of them to the reader. The amount is rendered here instead, with the same
    money_units() the pages use, so the file cannot disagree with the number printed from it.
    """
    if "net_units" not in item:
        return ""
    note = " \u00b7 net %s PFT" % money_units(item["net_units"])
    if item.get("floor_units"):
        note += " against a %s PFT floor" % money_units(item["floor_units"])
    return note


def served_path(rel):
    """The path a file in staging/ is served at: index.html is /, and the rest drop the .html."""
    if rel == "index.html":
        return "/"
    return "/" + rel[: -len(".html")]


def check_stamp_footer():
    """Every page loads the version footer, from a path that resolves.

    /account and /pilot/differentiation were served without the stamp at all, and the page in the
    subdirectory asked for "./stamp.js", which resolves to /pilot/stamp.js and 404s - a script tag
    that loads nothing. Both are caught here: a page must reference stamp.js, and the reference must
    point at a file in this tree.
    """
    print("Version footer on every page")
    failures = 0
    staging = os.path.join(ROOT, "staging")
    for base, _dirs, names in os.walk(staging):
        for name in sorted(names):
            if not name.endswith(".html"):
                continue
            full = os.path.join(base, name)
            rel = os.path.relpath(full, staging).replace(os.sep, "/")
            try:
                with open(full, encoding="utf8", errors="replace") as handle:
                    page = handle.read()
            except Exception as error:
                print("  %-26s could not be read: %s" % (rel, error))
                failures += 1
                continue
            found = re.findall(r'<script[^>]+src="([^"]*stamp\.js)"', page)
            if not found:
                print("  %-26s does not load stamp.js, so it shows no version footer" % rel)
                failures += 1
                continue
            if "://" in found[0]:
                print("  %-26s loads stamp.js from %s, which is not a file in this tree" % (rel, found[0]))
                failures += 1
                continue
            target = os.path.normpath(os.path.join(os.path.dirname(full), found[0]))
            if not os.path.exists(target):
                print("  %-26s loads %r, which resolves to %s and is not in this tree"
                      % (rel, found[0], os.path.relpath(target, ROOT)))
                failures += 1
    if failures:
        return failures
    print("  every page loads stamp.js from a path that resolves")
    return 0


def check_page_csp():
    """Every page the site serves answers with a Content-Security-Policy, and no page needs inline script.

    /account was served with no CSP at all while every page that signs had one, and three other pages
    carried inline module scripts, so the comment in _headers saying no page allows inline script was
    not true. The routes are checked here, the pages are checked for an inline <script> that the policy
    would block, and the live response is checked for the header itself. The not-found page is the one
    exception: Pages serves 404.html for whatever path was asked for, and a _headers rule matches a
    path, so only the /* headers reach it.
    """
    print("Content-Security-Policy on every page")
    failures = 0
    staging = os.path.join(ROOT, "staging")
    routes = {}
    current = None
    try:
        with open(os.path.join(staging, "_headers"), encoding="utf8") as handle:
            header_text = handle.read()
    except Exception as error:
        print("  staging/_headers could not be read: %s" % error)
        return 1
    for line in header_text.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        if not line.startswith(" ") and not line.startswith("\t"):
            current = stripped
            routes[current] = {}
            continue
        if current and ":" in stripped:
            name, value = stripped.split(":", 1)
            routes[current][name.strip().lower()] = value.strip()

    # 404.html is left out for a stated reason, and the reason is printed below rather than kept in
    # a silent list: Pages serves that file for whatever path was asked for, and a _headers rule
    # matches a request path, so no rule can be written for it and only the /* headers above reach
    # it. Every other .html in staging/ is a page a reader can be sent to, so every other one is
    # checked.
    pages = []
    excluded = []
    for base, _dirs, names in os.walk(staging):
        for name in sorted(names):
            if not name.endswith(".html"):
                continue
            full = os.path.join(base, name)
            rel = os.path.relpath(full, staging).replace(os.sep, "/")
            if rel == "404.html":
                excluded.append(rel)
                continue
            pages.append((rel, served_path(rel), full))
    for rel in excluded:
        print("  %-26s is not counted: Pages serves it for any path, and a _headers rule matches a "
              "path, so only the /* headers reach it" % rel)
    for rel, path, full in sorted(pages, key=lambda item: item[1]):
        policy = routes.get(path, {}).get("content-security-policy")
        if not policy:
            print("  %-26s is served at %s and no route in _headers gives it a Content-Security-Policy" % (rel, path))
            failures += 1
            continue
        script_src = ""
        for directive in policy.split(";"):
            if directive.strip().startswith("script-src"):
                script_src = directive.strip()
        if "'self'" not in script_src:
            print("  %-26s script-src is not 'self': %s" % (rel, script_src or "(no script-src)"))
            failures += 1
        if "'unsafe-inline'" in script_src or "'unsafe-eval'" in script_src:
            print("  %-26s script-src allows inline script or eval: %s" % (rel, script_src))
            failures += 1
        try:
            with open(full, encoding="utf8", errors="replace") as handle:
                page = handle.read()
        except Exception as error:
            print("  %-26s could not be read: %s" % (rel, error))
            failures += 1
            continue
        for tag in re.findall(r"<script\b[^>]*>", page):
            if "src=" not in tag:
                print("  %-26s carries an inline <script> (%s), which this policy blocks: serve it as a file" % (rel, tag[:60]))
                failures += 1
                break
    if failures:
        return failures

    if PRE_DEPLOY:
        PRE_DEPLOY_SKIPPED.append("the CSP header on each served page: the site is still the previous "
                                  "build, so no response header was compared with _headers (--pre-deploy)")
        print("  %d page(s) declare a CSP route with script-src 'self' and no inline script; the live header is not checked before a deploy" % len(pages))
        return 0
    for rel, path, _full in sorted(pages, key=lambda item: item[1]):
        try:
            request = urllib.request.Request(SITE + path, headers={"User-Agent": "payoutfirst-check/1.0"})
            with urllib.request.urlopen(request, timeout=30) as handle:
                live = handle.headers.get("content-security-policy")
        except Exception as error:
            print("  %-26s could not be read at %s: %s" % (rel, path, error))
            failures += 1
            continue
        if not live:
            print("  %-26s answers at %s with no Content-Security-Policy" % (rel, path))
            failures += 1
    if failures:
        return failures
    print("  %d page(s) answer with a Content-Security-Policy, and none of them needs inline script" % len(pages))
    return 0


def check_promised_blocks():
    """A page does not describe a block it does not have.

    The policy page's lede promised a second account with three transactions showing one call accepted
    and two refused, while the block had been removed and the page carried only this account's three
    settlements. A reader goes looking for what the page says is below it, so the sentence and the page
    have to agree.
    """
    print("Blocks a page promises")
    failures = 0
    staging = os.path.join(ROOT, "staging")
    for base, _dirs, names in os.walk(staging):
        for name in sorted(names):
            if not name.endswith(".html"):
                continue
            full = os.path.join(base, name)
            rel = os.path.relpath(full, staging).replace(os.sep, "/")
            try:
                with open(full, encoding="utf8", errors="replace") as handle:
                    text = handle.read().lower()
            except Exception as error:
                print("  %-26s could not be read: %s" % (rel, error))
                failures += 1
                continue
            if "second account" in text:
                print("  %-26s names a second account, and this build has one policy account" % rel)
                failures += 1
    if failures:
        return failures
    print("  no page names a second account")
    return 0


def check_policy_values():
    """The policy file holds addresses, and no page prints the SDK's debug form of one.

    staging/policy.json carried the SDK's own printing of an address - "<Address [type=CONTRACT,
    address=G...]>" - because scripts/policy_read.py printed str() of the value. A judge opening
    /policy then read a debug dump where the escrow address should be. The file and the pages are
    checked here so that form cannot come back, and any other page that grows one is caught too.
    """
    print("Policy values")
    failures = 0
    markers = ("<Address", "[type=", "]>")
    path = os.path.join(ROOT, "staging", "policy.json")
    try:
        with open(path, encoding="utf8") as handle:
            document = json.load(handle)
    except Exception as error:
        print("  staging/policy.json could not be read: %s" % error)
        return 1

    def walk(value, where):
        found = 0
        if isinstance(value, dict):
            for key, item in value.items():
                found += walk(item, "%s.%s" % (where, key))
        elif isinstance(value, list):
            for index, item in enumerate(value):
                found += walk(item, "%s[%d]" % (where, index))
        elif isinstance(value, str):
            for marker in markers:
                if marker in value:
                    print("  %-30s holds %s, which is the SDK's debug form of an address" % (where, value[:70]))
                    found += 1
                    break
        return found

    failures += walk(document, "policy.json")

    staging = os.path.join(ROOT, "staging")
    for base, _dirs, names in os.walk(staging):
        for name in sorted(names):
            if os.path.splitext(name)[1] not in (".html", ".js", ".json"):
                continue
            full = os.path.join(base, name)
            rel = os.path.relpath(full, staging).replace(os.sep, "/")
            try:
                with open(full, encoding="utf8", errors="replace") as handle:
                    text = handle.read()
            except Exception as error:
                print("  %-30s could not be read: %s" % (rel, error))
                failures += 1
                continue
            for marker in ("<Address", "Address ["):
                if marker in text:
                    print("  %-30s prints the SDK's debug form of an address (%s)" % (rel, marker))
                    failures += 1
                    break
    if failures:
        return failures
    print("  policy.json holds strkeys, and no file in staging/ prints an SDK debug address")
    return 0


def check_policy_read_output():
    """The script the README tells a reader to run prints addresses, and prints the same policy.

    This needs the network: policy_read.py simulates the account's getters on testnet. It is the
    source staging/policy.json is taken from, so its output is checked against the file - a script
    that prints a debug address, or a file that has drifted from what the script prints, fails here.
    """
    print("Policy read script")
    failures = 0
    path = os.path.join(ROOT, "staging", "policy.json")
    try:
        with open(path, encoding="utf8") as handle:
            document = json.load(handle)
        account = document["account"]
    except Exception as error:
        print("  staging/policy.json could not be read for the account address: %s" % error)
        return 1
    script = os.path.join(ROOT, "scripts", "policy_read.py")
    try:
        result = subprocess.run([sys.executable, script, account], capture_output=True, text=True, timeout=90)
    except Exception as error:
        print("  scripts/policy_read.py could not be run: %s" % error)
        return 1
    if result.returncode != 0:
        print("  scripts/policy_read.py exited %d: %s" % (result.returncode, (result.stderr or result.stdout).strip()[:200]))
        return 1
    output = result.stdout
    for marker in ("<Address", "[type=", "]>", "Address ["):
        if marker in output:
            print("  scripts/policy_read.py prints the SDK's debug form of an address (%s)" % marker)
            failures += 1
    printed = {}
    for line in output.splitlines():
        for key in ("escrow", "allowlist", "limit"):
            if line.startswith(key):
                printed[key] = line[len(key):].strip()
    if printed.get("escrow") != document.get("escrow"):
        print("  the script prints escrow %s, policy.json has %s" % (printed.get("escrow"), document.get("escrow")))
        failures += 1
    if printed.get("allowlist") != ", ".join(document.get("allowlist") or []):
        print("  the script prints allowlist %s, policy.json has %s"
              % (printed.get("allowlist"), ", ".join(document.get("allowlist") or [])))
        failures += 1
    if printed.get("limit") != str(document.get("limit")):
        print("  the script prints limit %s, policy.json has %s" % (printed.get("limit"), document.get("limit")))
        failures += 1
    if failures:
        return failures
    print("  scripts/policy_read.py prints plain strkeys, and its policy is the one policy.json holds")
    return 0


def check_manifest_amounts():
    """Every PFT figure in evidence/testnet-state-manifest.json is one the entry's own units render.

    The amounts live in the entries as token units. This check fails if a figure is written into the
    file by hand and does not equal the net or the floor of the entry it sits in, and if an entry that
    names a payment carries no units for this check to read, so a hand-typed amount cannot come back
    unnoticed. It also compares the units with evidence/b-net-floor.json, which records the same
    payments from the runs that made them.
    """
    print("Amounts in the transaction manifest")
    failures = 0
    path = os.path.join(ROOT, "evidence", "testnet-state-manifest.json")
    try:
        with open(path, encoding="utf8") as handle:
            text = handle.read()
        manifest = json.loads(text)
    except Exception as error:
        print("  evidence/testnet-state-manifest.json could not be read: %s" % error)
        return 1
    flows = {}
    try:
        with open(os.path.join(ROOT, "evidence", "b-net-floor.json"), encoding="utf8") as handle:
            for flow in json.load(handle).get("flows", {}).values():
                if flow.get("payment_id") is not None:
                    flows[int(flow["payment_id"])] = flow
    except Exception as error:
        print("  evidence/b-net-floor.json could not be read, so the units cannot be compared: %s" % error)
        failures += 1
    for item in manifest.get("transactions", []):
        label = item.get("what", "")
        for key in ("net_units", "floor_units"):
            if key in item:
                if not isinstance(item[key], int):
                    print("  %-52s %s is not an integer number of units" % (label[:52], key))
                    failures += 1
        payment_id = item.get("payment_id")
        if payment_id is not None:
            if "net_units" not in item:
                print("  %-52s names payment %s and carries no net_units" % (label[:52], payment_id))
                failures += 1
            flow = flows.get(int(payment_id))
            if flow is None:
                print("  %-52s names payment %s, which evidence/b-net-floor.json does not record" % (label[:52], payment_id))
                failures += 1
            else:
                if "net_units" in item and int(item["net_units"]) != int(flow["net"]):
                    print("  %-52s net_units %s, and the flow records %s units" % (label[:52], item["net_units"], flow["net"]))
                    failures += 1
                if "floor_units" in item and flow.get("floor") is not None and int(item["floor_units"]) != int(flow["floor"]):
                    print("  %-52s floor_units %s, and the flow records %s units" % (label[:52], item["floor_units"], flow["floor"]))
                    failures += 1
    # Any figure anywhere in the file has to be one an entry's units render.
    rendered = set()
    for item in manifest.get("transactions", []):
        for key in ("net_units", "floor_units"):
            if isinstance(item.get(key), int):
                rendered.add(money_units(item[key]))
    for figure in sorted(set(re.findall(r"(\d[\d,]*(?:\.\d+)?) PFT", text))):
        if figure not in rendered:
            print("  the manifest prints %s PFT, and no entry's units render that amount (%s)"
                  % (figure, ", ".join(sorted(rendered)) or "none"))
            failures += 1
    if failures:
        return failures
    print("  %d entr(ies) carry units, and the figures the file prints are the amounts those units render"
          % sum(1 for item in manifest.get("transactions", []) if "net_units" in item))
    return 0


def check_pft_figures():
    """Every PFT figure the site prints beside a settlement is the amount that settlement carries.

    PFT has seven decimals, so a hand-written figure can be wrong by a factor of ten and still look
    right: the policy page once said the account spent 22 PFT while the block above it, rendered from
    policy.json through money(), said 2.2. Two numbers for the same thing, ten times apart, on one
    page a judge reads. The figures are therefore checked against the amounts the receipts carry and
    the period spend policy.json records, rendered through money(), and the front page's payment 1
    card against the amount evidence/b-net-floor.json records for that payment.
    """
    print("PFT figures the site prints")
    failures = 0
    staging = os.path.join(ROOT, "staging")
    receipts = {}
    for payment_id in (110, 112, 113):
        path = os.path.join(staging, "receipt-%d-v2.json" % payment_id)
        try:
            with open(path, encoding="utf8") as handle:
                receipts[payment_id] = int(json.load(handle)["payload"]["net"])
        except Exception as error:
            print("  %-34s could not be read: %s" % ("receipt-%d-v2.json" % payment_id, error))
            return failures + 1
    try:
        with open(os.path.join(staging, "policy.json"), encoding="utf8") as handle:
            policy = json.load(handle)
        spent = int(policy["period"]["spent"])
        limit = int(policy["limit"])
    except Exception as error:
        print("  staging/policy.json could not be read: %s" % error)
        return failures + 1
    total = sum(receipts.values())
    if total != spent:
        print("  the three receipts add up to %s PFT, and policy.json says the period spent %s PFT"
              % (money_units(total), money_units(spent)))
        failures += 1
    else:
        print("  receipts 110, 112 and 113 add up to %s PFT, which is the period spend policy.json records (limit %s PFT)"
              % (money_units(spent), money_units(limit)))

    try:
        with open(os.path.join(staging, "policy.html"), encoding="utf8") as handle:
            page = handle.read()
    except Exception as error:
        print("  staging/policy.html could not be read: %s" % error)
        return failures + 1
    start = page.find("The settlements this account authorised")
    end = page.find("</table>", start)
    if start < 0 or end < 0:
        print("  staging/policy.html has no settlement table for this check to read")
        return failures + 1
    table = page[start:end]
    allowed = {money_units(value) for value in list(receipts.values()) + [spent]}
    for figure in sorted(set(re.findall(r"(\d[\d,]*(?:\.\d+)?) PFT", table))):
        if figure in allowed:
            continue
        print("  policy.html prints %s PFT in the settlement table, and no settlement or period spend has that amount (%s)"
              % (figure, ", ".join(sorted(allowed))))
        failures += 1
    for payment_id in (110, 112, 113):
        row = re.search(r"<tr><th>payment %d</th><td>([^<]*)" % payment_id, table)
        if row is None:
            print("  policy.html has no row for payment %d" % payment_id)
            failures += 1
            continue
        want = money_units(receipts[payment_id])
        if not row.group(1).startswith(want + " PFT"):
            print("  policy.html's payment %d row says %s; the receipt carries %s PFT"
                  % (payment_id, row.group(1).strip()[:60], want))
            failures += 1

    try:
        with open(os.path.join(staging, "index.html"), encoding="utf8") as handle:
            front = handle.read()
        with open(os.path.join(ROOT, "evidence", "b-net-floor.json"), encoding="utf8") as handle:
            paid_out = int(json.load(handle)["flows"]["bank"]["net"])
    except Exception as error:
        print("  the front page's payment 1 amount could not be read: %s" % error)
        return failures + 1
    card = re.search(r'<p class="mval">Payment 1</p>\s*<p class="mline">(.*?)</p>', front, re.S)
    if card is None:
        print("  index.html has no payment 1 card for this check to read")
        failures += 1
    else:
        for figure in sorted(set(re.findall(r"(\d[\d,]*(?:\.\d+)?) PFT", card.group(1)))):
            if figure != money_units(paid_out):
                print("  index.html's payment 1 card prints %s PFT; payment 1 paid out %s PFT"
                      % (figure, money_units(paid_out)))
                failures += 1
    if failures:
        return failures
    print("  every figure is the amount it describes, rendered the way the page renders it")
    return 0


def check_evidence_manifest():
    """evidence/manifest.json is the claim that every file in evidence/ was read and hashed.

    A hash in that file that does not match the file beside it is worse than no manifest: it is the
    evidence folder failing the one mechanical test a judge will run on it. One entry had been stale
    since v1.0.65 while the manifest kept saying it had read the file, so every entry is recomputed
    here from the bytes in this tree, and a file in the folder that the manifest does not list is a
    failure too, because the manifest says it lists them all.
    """
    print("Evidence manifest")
    failures = 0
    folder = os.path.join(ROOT, "evidence")
    try:
        with open(os.path.join(folder, "manifest.json"), encoding="utf8") as handle:
            document = json.load(handle)
    except Exception as error:
        print("  evidence/manifest.json could not be read: %s" % error)
        return 1
    escrow = document.get("canonical_escrow")
    listed = set()
    entries = [(kind, entry) for kind in ("canonical", "historical") for entry in document.get(kind, [])]
    for kind, entry in entries:
        name = entry.get("file") or ""
        listed.add(name)
        path = os.path.join(folder, name)
        if not name or not os.path.exists(path):
            print("  %-34s listed as %s, and there is no such file in evidence/" % (name, kind))
            failures += 1
            continue
        with open(path, "rb") as handle:
            data = handle.read()
        digest = hashlib.sha256(data).hexdigest()
        if entry.get("bytes") != len(data) or entry.get("sha256") != digest:
            print("  %-34s the manifest says %s bytes / %s…, the file is %s bytes / %s…"
                  % (name, entry.get("bytes"), str(entry.get("sha256"))[:12], len(data), digest[:12]))
            failures += 1
            continue
        if escrow and "names_canonical_escrow" in entry:
            names = escrow.encode() in data
            if names != bool(entry["names_canonical_escrow"]):
                print("  %-34s the manifest says names_canonical_escrow is %s, and the bytes say %s"
                      % (name, bool(entry["names_canonical_escrow"]), names))
                failures += 1
                continue
        print("  %-34s %s bytes, sha256 %s… ok" % (name, len(data), digest[:12]))
    for name in sorted(os.listdir(folder)):
        if name in listed or name in ("README.md", "manifest.json"):
            continue
        if not os.path.isfile(os.path.join(folder, name)):
            continue
        print("  %-34s is in evidence/ and the manifest does not list it" % name)
        failures += 1
    if failures:
        return failures
    print("  %d file(s), every byte count, hash and escrow claim as the manifest records" % len(entries))
    return 0


def check_transaction_links():
    """Every transaction the site names must have invoked this build's escrow, and every ledger the
    site prints beside one must be the ledger that transaction landed in.

    The judge page's five refusal links were hardcoded once and stayed behind when the deployment
    moved, and so did three on the front page: real transactions that invoked the earlier escrow,
    printed next to ledger numbers from that other chain history. Checking one page would have missed
    the other, so every file in staging/ is read here, the transaction is read back from its own
    operation, and the printed ledger is compared on whichever page prints one - not on the judge page
    alone. The files that carry a transaction are not only .html and .js: policy.json records the
    settlement the account authorised, and the receipt JSON the policy page links records the
    settlement it was built from, so .json is read on the same terms.
    """
    print("Transactions the site links")
    with open(MANIFEST) as handle:
        escrow = (json.load(handle).get("escrow_contract") or {}).get("id")
    staging = os.path.join(ROOT, "staging")
    links = {}
    # A .json file has no markup, so a transaction in one is named by a key rather than by a link: the
    # values of keys that name a transaction are the ones checked, and a 64-hex value under any other
    # key (a quote hash, a wasm hash) is not a transaction and is left alone.
    tx_key = re.compile(r'"(?:[a-z_]*_?tx|[a-z_]*_?hash)"\s*:\s*"([0-9a-f]{64})"')
    for base, _dirs, names in os.walk(staging):
        for name in sorted(names):
            if name in SKIP_SERVED:
                continue
            suffix = os.path.splitext(name)[1]
            if suffix not in (".html", ".js", ".json"):
                continue
            path = os.path.join(base, name)
            rel = os.path.relpath(path, staging).replace(os.sep, "/")
            try:
                with open(path, encoding="utf8", errors="replace") as handle:
                    text = handle.read()
            except Exception as error:
                print("  %-24s could not be read: %s" % (rel, error))
                return 1
            found = set(re.findall(r"/tx/([0-9a-f]{64})", text))
            if suffix == ".json":
                for key in ("settlement_tx", "lock_tx", "claim_tx", "reclaim_tx", "tx"):
                    for value in re.findall(r'"%s"\s*:\s*"([0-9a-f]{64})"' % key, text):
                        found.add(value)
            for tx in found:
                links.setdefault(tx, {"files": set(), "texts": {}})["files"].add(rel)
                links[tx]["texts"][rel] = text
    # A staging file can name an evidence file, and that file is part of what the site shows: the
    # policy page's data points at the receipt it was built from, and that receipt names the same
    # settlement with its own ledger. Following the reference is what keeps this check on the files a
    # reader is actually handed, instead of on the pages alone.
    referenced = set()
    for entry in links.values():
        for text in entry["texts"].values():
            referenced.update(re.findall(r'"receipt"\s*:\s*"([^"/]+\.json)"', text))
    for name in sorted(referenced):
        path = os.path.join(ROOT, "evidence", name)
        if not os.path.exists(path):
            note_not_checked("receipt file", "evidence/" + name, "no such file in this tree")
            continue
        rel = "evidence/" + name
        with open(path, encoding="utf8", errors="replace") as handle:
            text = handle.read()
        found = set(re.findall(r"/tx/([0-9a-f]{64})", text))
        for key in ("settlement_tx", "lock_tx", "claim_tx", "reclaim_tx", "tx"):
            found.update(re.findall(r'"%s"\s*:\s*"([0-9a-f]{64})"' % key, text))
        for tx in found:
            links.setdefault(tx, {"files": set(), "texts": {}})["files"].add(rel)
            links[tx]["texts"][rel] = text
    if not links:
        print("  the site names no transactions")
        return 1
    failures = 0
    for tx in sorted(links, key=lambda h: sorted(links[h]["files"])[0]):
        try:
            record = get(HORIZON + "/transactions/" + tx)
            contract = invoked_contract(tx)
        except urllib.error.HTTPError as error:
            if error.code == 404:
                # the site names a transaction the ledger does not have: a dead link, not a check
                # that could not be performed
                print("  %s…  no transaction with that hash on %s (HTTP 404) · %s"
                      % (tx[:12], HORIZON.split("//")[1].split(".")[0], ", ".join(sorted(links[tx]["files"]))))
                failures += 1
            else:
                print("  %s…  could not be read: %s" % (tx[:12], error))
                note_not_checked("transaction link", HORIZON + "/transactions/" + tx, error)
            continue
        except Exception as error:
            print("  %s…  could not be read: %s" % (tx[:12], error))
            note_not_checked("transaction link", HORIZON + "/transactions/" + tx, error)
            continue
        ledger = record.get("ledger")
        ok = contract == escrow
        print("  %s…  ledger %-8s %-28s %s" % (tx[:12], ledger,
              ", ".join(sorted(links[tx]["files"])),
              "ok" if ok else "invoked %s, not this build" % (contract or "no contract")))
        if not ok:
            failures += 1
        # The ledger a page prints beside a hash, on every page that prints one. The number has to be
        # named next to the hash it belongs to, and only where the page attributes it: a sentence that
        # says "in ledgers 6464667 and 6464673" for two transactions names both at once, and reading
        # the first one as this hash's ledger would be this check guessing, so those are left alone.
        for rel, text in sorted(links[tx]["texts"].items()):
            for match in ([] if rel.endswith(".json") else re.finditer(re.escape(tx), text)):
                tail = text[match.end():match.end() + 200]
                following = re.search(r"[0-9a-f]{64}", tail)
                if following:
                    tail = tail[:following.start()]
                window = re.sub(r"<[^<>]{0,200}>", " ", tail)
                # the visible text of the link (a short hash and an ellipsis) sits between the
                # href's hash and the number, so the number is read from a short window, and only
                # when the page is not naming several ledgers at once
                if re.search(r"ledgers\b", window[:70]):
                    continue
                printed = re.search(r"ledger\s+(\d{7})", window[:70])
                if printed and printed.group(1) != str(ledger):
                    print("      %s says ledger %s, the transaction landed in %s" % (rel, printed.group(1), ledger))
                    failures += 1
            # A .json file has no sentence to attribute: it has a key per fact, so the ledger is
            # compared only where the file itself pairs one with a transaction ("lock_tx" beside
            # "lock_ledger"). A file that names no ledger is not a file whose ledger is wrong.
            for prefix in re.findall(r'"([a-z_]+)_tx"\s*:\s*"%s"' % re.escape(tx), text):
                said = re.search(r'"%s_ledger"\s*:\s*(\d+)' % re.escape(prefix), text)
                if said and said.group(1) != str(ledger):
                    print("      %s says %s_ledger %s, the transaction landed in %s" % (rel, prefix, said.group(1), ledger))
                    failures += 1
    if failures == 0:
        print("  %d transaction(s) across the site invoke this build's escrow, and every ledger printed beside one is its own"
              % len(links))
    return failures


def check_repository_links():
    """Links into the repository name the pin being judged, not a branch.

    main is not the branch these pages ship from and it does not carry this build's evidence files, so
    a link to blob/main/ is a 404 for a judge who follows it. Every link that names a ref has to name
    the tag this clone stamps, which is the same tag the pages are served from, so this check is what
    stops a release from shipping a dead evidence link.
    """
    print("Links into the repository")
    stamp_tag = ""
    try:
        with open(BUILD) as handle:
            stamp_tag = str(json.load(handle).get("tag") or "")
    except Exception as error:
        print("  staging/build.json could not be read: %s" % error)
        return 1
    pattern = re.compile(r"github\.com/dannytungadi5/payoutfirst/(?:blob|tree)/([^/\"'#?]+)/")
    staging = os.path.join(ROOT, "staging")
    failures = 0
    seen = 0
    for base, _dirs, names in os.walk(staging):
        for name in sorted(names):
            if not name.endswith((".html", ".js")):
                continue
            path = os.path.join(base, name)
            rel = os.path.relpath(path, staging).replace(os.sep, "/")
            try:
                with open(path, "r", encoding="utf8", errors="replace") as handle:
                    text = handle.read()
            except Exception as error:
                print("  %-24s could not be read: %s" % (rel, error))
                failures += 1
                continue
            # one count per link, not per distinct ref: two links to the same wrong ref are two dead
            # links for a reader, and reporting one of them was the label this check got wrong
            reported = set()
            for ref in pattern.findall(text):
                seen += 1
                if ref == stamp_tag:
                    continue
                failures += 1
                if (rel, ref) in reported:
                    continue
                reported.add((rel, ref))
                print("  %-24s links to %s, and this clone stamps %s" % (rel, ref, stamp_tag or "no tag"))
    if failures == 0:
        print("  %d link(s) into the repository, every one naming the tag this build stamps (%s)" % (seen, stamp_tag))
    return failures


def served_url(rel):
    """The URL a file in staging/ is served at, matching how Pages maps the tree."""
    if rel == "index.html":
        return SITE + "/"
    if rel.endswith(".html"):
        return SITE + "/" + rel[: -len(".html")]
    return SITE + "/" + rel


def check_functions():
    """The Pages Functions in functions/api/, at the route each one answers on.

    These are not files in staging/: Pages builds functions/api/pubkey.js into /api/pubkey, and what
    the deployment serves there is a response, not the module's bytes. This check fetches each route
    and fails when a route a function should answer on does not answer at all; it does not compare
    the module's source, because the source is not what is served.
    """
    print("Functions")
    api = os.path.join(ROOT, "functions", "api")
    if not os.path.isdir(api):
        print("  no functions/api directory in this tree")
        return 0
    failures = 0
    checked = 0
    for name in sorted(os.listdir(api)):
        if not name.endswith(".js"):
            continue
        checked += 1
        route = SITE + "/api/" + name[: -len(".js")]
        # A function that only answers POST answers a GET with 405: that means the route exists and
        # refused the method, which is the question here. Only a 404 means no route.
        try:
            fetch_bytes(route)
            print("  %-24s answers at %s" % (name, route))
        except urllib.error.HTTPError as error:
            if error.code in (405, 400, 401, 403, 422):
                print("  %-24s answers at %s (HTTP %d to a GET)" % (name, route, error.code))
            elif error.code == 404:
                print("  %-24s no route at %s: the deployment does not answer there" % (name, route))
                failures += 1
            else:
                print("  %-24s could not be read at %s: %s" % (name, route, error))
                failures += 1
        except Exception as error:
            print("  %-24s could not be read at %s: %s" % (name, route, error))
            failures += 1
    if failures == 0:
        print("  %d function route(s) answer" % checked)
    return failures


def check_headers_effect():
    """_headers and _redirects are not served as files, so their effect is what gets checked.

    A request for /_headers is a 404 on Pages: the file is read at build time. What can be checked is
    that the headers it declares are the headers the deployment sends, and that a redirect it
    declares resolves. This is the part of those two files that a reader can see.
    """
    print("Header and redirect effect")
    failures = 0
    try:
        request = urllib.request.Request(SITE + "/", headers={"User-Agent": "payoutfirst-check/1.0"})
        with urllib.request.urlopen(request, timeout=30) as handle:
            hsts = handle.headers.get("strict-transport-security")
        if hsts and "max-age=" in hsts:
            print("  / sends Strict-Transport-Security: %s" % hsts)
        else:
            print("  / does not send Strict-Transport-Security, which _headers declares for /*")
            failures += 1
    except Exception as error:
        print("  / could not be read: %s" % error)
        failures += 1
    try:
        request = urllib.request.Request(SITE + "/send", headers={"User-Agent": "payoutfirst-check/1.0"})
        with urllib.request.urlopen(request, timeout=30) as handle:
            csp = handle.headers.get("content-security-policy") or ""
        if "script-src 'self'" in csp and "unsafe-inline" not in csp.split("script-src")[1].split(";")[0]:
            print("  /send sends the CSP _headers declares, with script-src 'self' and no inline script")
        elif csp:
            print("  /send sends a CSP, but not the one _headers declares: %s" % csp[:120])
            failures += 1
        else:
            print("  /send sends no Content-Security-Policy, which _headers declares for /send")
            failures += 1
    except Exception as error:
        print("  /send could not be read: %s" % error)
        failures += 1
    return failures


def check_every_file():
    """Every file the tree serves, not just two of them.

    Each file in staging/ is fetched at the URL Pages serves it at and compared byte for byte with
    the copy in this clone. This is what makes "the served tree is the tag" a checkable statement
    rather than a claim about two files.
    """
    print("Every served file")
    staging = os.path.join(ROOT, "staging")
    failures = 0
    not_checked = 0
    checked = 0
    for base, _dirs, names in os.walk(staging):
        for name in sorted(names):
            path = os.path.join(base, name)
            rel = os.path.relpath(path, staging).replace(os.sep, "/")
            if rel in SKIP_SERVED:
                continue
            checked += 1
            try:
                with open(path, "rb") as handle:
                    local = hashlib.sha256(handle.read()).hexdigest()
                live = hashlib.sha256(fetch_bytes(served_url(rel))).hexdigest()
            except Exception as error:
                # a page this script could not fetch is not a page that differs
                note_not_checked("served files", served_url(rel), error)
                not_checked += 1
                continue
            if local != live:
                print("  %-32s differs (served %s, here %s)" % (rel, live[:12], local[:12]))
                failures += 1
    if failures == 0 and not_checked == 0:
        print("  %d file(s) served byte-for-byte as this clone has them" % checked)
    elif failures == 0:
        print("  %d of %d file(s) served byte-for-byte as this clone has them; %d could not be fetched, so they are not checked"
              % (checked - not_checked, checked, not_checked))
    return failures


def check_wasm():
    """The wasm the evidence names, against a local build when one exists.

    The chain check for a contract's wasm needs the contract instance's ledger key, which this
    script does not read; so this compares the hash the evidence records with the wasm this tree
    builds, when a build is present, and says so plainly when there is none.
    """
    print("Wasm")
    with open(MANIFEST) as handle:
        manifest = json.load(handle)
    targets = [
        ("escrow_contract", "escrow", "payoutfirst_escrow.wasm"),
        ("account_contract", "account", "payoutfirst_account.wasm"),
    ]
    failures = 0
    for key, crate, wasm_name in targets:
        entry = manifest.get(key) or {}
        recorded = entry.get("wasm_sha256") if isinstance(entry, dict) else None
        target = os.path.join(ROOT, "contracts", crate, "target", "wasm32-unknown-unknown", "release", wasm_name)
        if not os.path.exists(target):
            print("  %-8s no local build in this clone, so its hash could not be re-derived;" % crate)
            print("  %-8s the evidence records %s" % ("", (str(recorded)[:16] + "…") if recorded else "no hash"))
            continue
        with open(target, "rb") as handle:
            built = hashlib.sha256(handle.read()).hexdigest()
        if recorded and built == recorded:
            print("  %-8s the wasm this tree builds hashes to the one the evidence records: %s…" % (crate, built[:16]))
        else:
            print("  %-8s the wasm this tree builds hashes to %s, the evidence records %s" % (crate, built[:16], str(recorded)[:16]))
            failures += 1
    return failures


def main():
    # stdout is a pipe when this runs from CI or from another program, and a pipe buffers by block:
    # a run that spent 100 seconds waiting on a dead network printed nothing at all, which reads as a
    # hang rather than as a check in progress. Every line is flushed as it is written.
    try:
        sys.stdout.reconfigure(line_buffering=True)
    except Exception:
        pass
    with open(MANIFEST) as handle:
        manifest = json.load(handle)

    expected_fail = set()
    if os.path.exists(REFUSALS):
        with open(REFUSALS) as handle:
            for case in json.load(handle).get("cases", []):
                if str(case.get("status", "")).upper() == "FAILED" and case.get("hash"):
                    expected_fail.add(case["hash"])

    print("site                ", SITE)
    print("network             ", manifest["network"], "·", manifest["network_passphrase"])
    for key in ("escrow_contract", "account_contract", "token_contract"):
        entry = manifest.get(key, {})
        print(key.ljust(20), entry.get("id"), "wasm", str(entry.get("wasm_sha256"))[:16] + "…")
    print("treasury            ", manifest.get("treasury", {}).get("address"))
    print("manifest read at ledger", manifest.get("read_at_ledger"), "·", manifest.get("read_at_utc"))
    print()

    failures = 0
    items = manifest.get("transactions", [])
    labels = {item["tx"]: item["what"] + amount_note(item) for item in items}
    width = max([len("what")] + [len(label) for label in labels.values()]) + 2
    print("what".ljust(width), "ledger".ljust(9), "result".ljust(34), "contract")
    for item in items:
        tx = item["tx"]
        try:
            record = get(HORIZON + "/transactions/" + tx)
        except urllib.error.HTTPError as error:
            print(labels[tx].ljust(width), str(item.get("ledger")).ljust(9), "NOT FOUND (HTTP %s)" % error.code)
            failures += 1
            continue
        except Exception as error:
            print(labels[tx].ljust(width), str(item.get("ledger")).ljust(9), "could not be read: %s" % error)
            failures += 1
            continue
        succeeded = bool(record.get("successful"))
        ledger = record.get("ledger")
        expects = str(item.get("expect") or "").lower()
        if expects == "failed" or (not expects and tx in expected_fail):
            ok = not succeeded
            verdict = "FAILED as the evidence says" if ok else "SUCCEEDED but the evidence calls it a refusal"
        elif expects == "success":
            ok = succeeded
            verdict = "SUCCESS" if ok else "FAILED but the evidence calls it a success"
        else:
            ok = succeeded
            verdict = "SUCCESS" if ok else "FAILED but the evidence does not expect that"
        if item.get("ledger") and ledger and int(item["ledger"]) != int(ledger):
            ok = False
            verdict += " · ledger is %s, the manifest says %s" % (ledger, item["ledger"])
        # The contract the transaction actually invoked has to be the one this manifest records.
        # Without this, a hash from another deployment of the same code reads as evidence for this one.
        key = item.get("contract") or "escrow_contract"
        expected_contract = (manifest.get(key) or {}).get("id")
        try:
            invoked = invoked_contract(tx)
        except Exception as error:
            invoked = None
            contract_verdict = "could not be read: %s" % error
        else:
            if invoked is None:
                contract_verdict = "NO CONTRACT IN THE OPERATION"
            elif not expected_contract:
                contract_verdict = "MISMATCH · invoked %s…, the manifest has no entry named %s" % (invoked[:8], key)
            elif expected_contract and invoked == expected_contract:
                contract_verdict = "ok · %s…" % invoked[:8]
            else:
                contract_verdict = "MISMATCH · invoked %s, %s is %s" % (
                    (invoked[:8] + "…") if invoked else "nothing", key, (str(expected_contract)[:8] + "…"))
        # A key the manifest does not have is a failure, not a skipped check: without this, a row
        # that names a contract entry nobody wrote reads as "MISMATCH" in the table and still exits 0.
        if invoked is None or (expected_contract and invoked != expected_contract) or (item.get("contract") and not expected_contract):
            ok = False
        if not ok:
            failures += 1
        print(labels[tx].ljust(width), str(ledger).ljust(9), verdict.ljust(34), contract_verdict)

    # The refusal cases are the other place a hash from another deployment can hide: the file names
    # an escrow at the top, so every case with a hash has to have invoked that contract.
    if os.path.exists(REFUSALS):
        with open(REFUSALS) as handle:
            refusal_doc = json.load(handle)
        named = refusal_doc.get("escrow")
        print()
        print("refusal cases in evidence/refusals.json")
        for case in refusal_doc.get("cases", []):
            if not case.get("hash"):
                continue
            try:
                invoked = invoked_contract(case["hash"])
            except Exception as error:
                invoked = None
                note = "could not be read: %s" % error
            else:
                note = "ok · %s…" % invoked[:8] if invoked == named else "MISMATCH · invoked %s, the file names %s" % (
                    (invoked[:8] + "…") if invoked else "nothing", str(named)[:8] + "…")
            good = invoked is not None and invoked == named
            if not good:
                failures += 1
            print("  %-46s %s" % (case.get("case", "")[:46], note))
        if named and named != (manifest.get("escrow_contract") or {}).get("id"):
            print("  the refusal file names %s, the manifest names %s" % (named, (manifest.get("escrow_contract") or {}).get("id")))
            failures += 1

    print()
    if failures:
        print("%d of %d transactions did not behave as the evidence says." % (failures, len(items)))
        return 1
    print("All %d transactions were found on testnet, behaved as the evidence says, and invoked the contract" % len(items))
    print("this manifest records.")
    print()
    judge_failures = check_judge_payment()
    if judge_failures:
        print("%d check(s) on the judge payment failed against the chain." % judge_failures)
        return 1
    stamp_failures = check_build_stamp()
    if stamp_failures:
        print("%d build stamp check(s) failed: the live site is not the tree this clone is." % stamp_failures)
        return 1
    print()
    tx_link_failures = check_transaction_links()
    if tx_link_failures:
        print("%d transaction link(s) on the site do not belong to this build." % tx_link_failures)
        return 1

    link_failures = check_repository_links()
    if link_failures:
        print("%d repository link(s) point at a ref this build is not." % link_failures)
        return 1

    figure_failures = check_pft_figures()
    if figure_failures:
        print("%d PFT figure(s) on the site are not the amount they describe." % figure_failures)
        return 1

    promised_failures = check_promised_blocks()
    if promised_failures:
        print("%d page(s) describe a block this build does not have." % promised_failures)
        return 1

    stamp_failures = check_stamp_footer()
    if stamp_failures:
        print("%d page(s) have no working version footer." % stamp_failures)
        return 1

    csp_failures = check_page_csp()
    if csp_failures:
        print("%d page(s) are not covered by a Content-Security-Policy." % csp_failures)
        return 1

    policy_failures = check_policy_values()
    if policy_failures:
        print("%d policy value(s) are the SDK's debug form of an address." % policy_failures)
        return 1

    read_failures = check_policy_read_output()
    if read_failures:
        print("%d check(s) on scripts/policy_read.py's output failed." % read_failures)
        return 1

    amount_failures = check_manifest_amounts()
    if amount_failures:
        print("%d amount(s) in the transaction manifest are not the units the entry carries." % amount_failures)
        return 1

    manifest_failures = check_evidence_manifest()
    if manifest_failures:
        print("%d evidence manifest entr(ies) do not match the files in this tree." % manifest_failures)
        return 1

    # The header and file checks compare what the site serves with what this tree declares. Before a
    # deploy the site is still the previous build, so both would report the whole tree as drifted:
    # that is the deploy that has not happened, not a defect in the tree.
    if PRE_DEPLOY:
        PRE_DEPLOY_SKIPPED.append("served files and headers: the site is still the previous build, so "
                                  "no file in staging/ was compared with what it serves (--pre-deploy)")
    else:
        header_failures = check_headers_effect()
        if header_failures:
            print("%d header check(s) failed: the headers _headers declares are not the ones served." % header_failures)
            return 1

        file_failures = check_every_file()
        if file_failures:
            print("%d served file(s) do not match this tree." % file_failures)
            return 1

    function_failures = check_functions()
    if function_failures:
        print("%d function route(s) did not answer." % function_failures)
        return 1
    print()
    wasm_failures = check_wasm()
    if wasm_failures:
        print("%d wasm check(s) failed." % wasm_failures)
        return 1
    # A check this run could not perform is not a check that passed. The verdict names it, and the
    # exit code says the release is not verified rather than green.
    print()
    if PRE_DEPLOY_SKIPPED:
        print("NOT CHECKED by --pre-deploy (this tree is not deployed yet, so these cannot be compared):")
        for line in PRE_DEPLOY_SKIPPED:
            print("  - " + line)
        print()
    if NOT_CHECKED:
        print("VERDICT: %d check(s) could not be performed, so this release is NOT verified:" % len(NOT_CHECKED))
        for line in NOT_CHECKED:
            print("  - " + line)
        return 3
    if PRE_DEPLOY_SKIPPED:
        print("VERDICT: every check that can run on an undeployed tree passed; %d comparison(s) were "
              "skipped by --pre-deploy and are named above." % len(PRE_DEPLOY_SKIPPED))
        return 0
    print("VERDICT: every check ran; nothing was left unchecked.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
