#!/usr/bin/env python3
"""Load the testnet state file the transaction scripts need, or say plainly what to do instead.

The state file holds funded testnet secret keys, so it is never in this repository: it lives in
`keys/`, and `keys/` is gitignored. A clean clone therefore cannot run the scripts that send new
transactions. That is the boundary, and this module exists so a reader meets a sentence instead of a
traceback.

Without any keys, a clean clone can still check the deployment that is already on testnet:

    python3 scripts/check_deployment.py

To run the scripts that do send transactions, make a fresh deployment first:

    python3 scripts/escrow_testnet.py

which funds new testnet accounts from the friendbot, deploys the escrow and writes
`keys/state-escrow.json`. The friendbot rate-limits by address and by network, so it can refuse for a
few minutes; retry later if it does. A state file you already have can be pointed at with PF_STATE.
"""

import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DEFAULT = os.path.join(ROOT, "keys", "state-escrow.json")

MISSING = """\
{what} needs {path}, which is not in this repository.

That file holds funded testnet secret keys, so it is never committed; keys/ is gitignored. Nothing is
wrong with the clone.

What to do instead, without any keys:
    python3 scripts/check_deployment.py
checks every transaction this submission relies on against Stellar testnet and prints a table. It
needs no keys and no setup.

To actually send new transactions, create the state file by making a fresh deployment:
    python3 scripts/escrow_testnet.py
It funds new testnet accounts from the friendbot, deploys the escrow and writes
{default}. The friendbot rate-limits by address and by network, so it can refuse for a few minutes;
retry later if it does. If you already have a state file somewhere else, point at it:
    PF_STATE=/path/to/state-escrow.json python3 {script}
"""

UNREADABLE = """\
{what} found {path} but could not read it as JSON: {error}

Delete it and create a fresh deployment with `python3 scripts/escrow_testnet.py`, or point at a good
file with PF_STATE=/path/to/state-escrow.json.
"""


def load_state(path=None, what="this script"):
    """Return the parsed state file, or exit with a message that says what to do next."""
    chosen = path or os.environ.get("PF_STATE") or DEFAULT
    if not os.path.exists(chosen):
        sys.exit(MISSING.format(what=what, path=chosen, default=DEFAULT, script="scripts/" + os.path.basename(sys.argv[0])))
    try:
        with open(chosen) as handle:
            return json.load(handle)
    except Exception as error:  # a broken file is a setup problem, not a crash to read through
        sys.exit(UNREADABLE.format(what=what, path=chosen, error=error))
