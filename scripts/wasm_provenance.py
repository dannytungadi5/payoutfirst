#!/usr/bin/env python3
"""Reads a deployed escrow wasm and says what it is, and whether its spec agrees with this source.

Usage: python3 scripts/wasm_provenance.py PATH [--source PATH]

PATH is the wasm the network records for the contract, fetched with getLedgerEntries; the script
does not fetch it. It prints the sha256 and size, the toolchain versions the artifact records about
itself in its own custom sections, and the two fee doc strings its spec carries, then compares the
FeeTooHigh sentence with the one in the source. It exits 1 when they differ.

Why this exists: the artifact deployed for this build was compiled from a working tree that was never
committed, and its FeeTooHigh doc string still says 10% while the source and the behaviour say 250
bps. A doc string is not a rule, but a reader comparing the artifact with the source deserves to be
told which sentence is stale, by a script rather than by a paragraph.
"""
import hashlib
import re
import struct
import sys

def leb(buf, i):
    result = shift = 0
    while True:
        byte = buf[i]
        i += 1
        result |= (byte & 0x7F) << shift
        shift += 7
        if not byte & 0x80:
            return result, i

def sections(buf):
    i = 8
    while i < len(buf):
        sid = buf[i]
        i += 1
        size, i = leb(buf, i)
        yield sid, buf[i:i + size]
        i += size

def custom_meta(buf):
    """The contractmetav0 entries: the rustc and soroban-sdk versions the artifact records.

    The entries are 8-byte aligned, so rather than unpick the padding this reads the key, then the
    first printable run after it. Both keys are unique in the module and their values are printable.
    """
    out = {}
    for sid, body in sections(buf):
        if sid != 0:
            continue
        nlen, j = leb(body, 0)
        name = body[j:j + nlen].decode("utf8", "replace")
        j += nlen
        if name == "contractenvmetav0":
            out["env_meta"] = struct.unpack(">I", body[j + 4:j + 8])[0]
    for key in ("rsver", "rssdkver"):
        at = buf.find(key.encode())
        if at < 0:
            continue
        tail = buf[at + len(key):at + len(key) + 96].lstrip(b"\x00")
        run = re.search(rb"[0-9][0-9A-Za-z.#+~-]*", tail)
        if run:
            out[key] = run.group(0).decode("ascii").strip()
    return out

def fee_docs(buf):
    """The doc strings in the spec that talk about the fee ceiling, as the artifact carries them."""
    found = []
    for raw in re.findall(rb"[\x20-\x7e]{20,}", buf):
        text = raw.decode("ascii")
        if "basis points" in text:
            found.append(text.lstrip("FJVLN"))
    return found

def source_fee_doc(path):
    body = open(path, "r", encoding="utf8").read()
    line = re.search(r"///\s*(The fee in basis points[^\n]*)", body)
    return line.group(1).strip() if line else None

def main(argv):
    if len(argv) < 2:
        print(__doc__.strip().splitlines()[2])
        return 2
    wasm_path = argv[1]
    source_path = "contracts/escrow/src/lib.rs"
    if "--source" in argv:
        source_path = argv[argv.index("--source") + 1]
    buf = open(wasm_path, "rb").read()
    if buf[:4] != b"\0asm":
        print("this file is not a wasm module")
        return 2
    print("wasm:", wasm_path)
    print("  sha256:", hashlib.sha256(buf).hexdigest())
    print("  bytes:", len(buf))
    meta = custom_meta(buf)
    print("  rustc:", meta.get("rsver", "not recorded in the artifact"))
    print("  soroban-sdk:", meta.get("rssdkver", "not recorded in the artifact"))
    if "env_meta" in meta:
        print("  contract env interface version:", meta["env_meta"])
    docs = fee_docs(buf)
    print("  fee doc strings in the spec:")
    for text in docs:
        print("   -", text)
    artifact_doc = next((t for t in docs if "above the" in t and "ceiling" in t), None)
    src_doc = source_fee_doc(source_path)
    print("  source FeeTooHigh doc:", src_doc)
    if artifact_doc is None or src_doc is None:
        print("VERDICT: could not compare the two sentences")
        return 2
    if artifact_doc.strip() == src_doc.strip():
        print("VERDICT: the artifact's FeeTooHigh doc string matches this source")
        return 0
    print("VERDICT: the artifact's FeeTooHigh doc string does not match this source")
    print("  artifact:", artifact_doc.strip())
    print("  source:  ", src_doc.strip())
    return 1

if __name__ == "__main__":
    sys.exit(main(sys.argv))
