#!/usr/bin/env python3
"""Read a policy account's whole policy from testnet and print it.

This is the integration example that goes with docs/policy-account.md: before you point a sender at
an account, this shows exactly what that account will and will not authorise. It is read-only: every
call is a simulation, nothing is signed and nothing is submitted.

    python scripts/policy_read.py CBSZKQLFEAZKY3TNZTHH5ZIAGOV4Z7CJ2HF3NGWJSBXTXX7FOKB3DNMN
"""

import sys

import verify_receipt as verifier


def read(account, function_name, args=()):
    return verifier.sim_read(account, function_name, list(args))


def as_addresses(value):
    """Contract addresses come back as strkeys or as raw bytes depending on the SDK version."""
    out = []
    for item in value or []:
        if isinstance(item, (bytes, bytearray)):
            out.append(bytes(item).hex())
        else:
            out.append(str(item))
    return out


def main(argv):
    if len(argv) != 2:
        print("usage: python scripts/policy_read.py <account contract address>", file=sys.stderr)
        return 2
    account = argv[1].strip()
    print("account   ", account)
    try:
        print("signer    ", bytes(read(account, "signer")).hex())
        print("rp_id_hash", bytes(read(account, "rp_id_hash")).hex())
        origin = read(account, "origin")
        print("origin    ", bytes(origin).decode() if isinstance(origin, (bytes, bytearray)) else origin)
        print("escrow    ", read(account, "escrow"))
        print("allowlist ", ", ".join(as_addresses(read(account, "allowlist"))) or "(empty)")
        print("limit     ", read(account, "limit"))
        print("period_len", read(account, "period_len"), "seconds")
        print("period    ", read(account, "period"))
        receipt = read(account, "last_receipt")
        print("last_receipt", receipt if receipt is not None else "(none)")
    except verifier.UpstreamError as exc:
        print("could not finish: %s" % exc, file=sys.stderr)
        return 3
    except Exception as exc:  # noqa: BLE001 - the point is to name the failure, not to hide it
        print("could not read the policy: %s" % verifier.short(exc), file=sys.stderr)
        return 3
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
