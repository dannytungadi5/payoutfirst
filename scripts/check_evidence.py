"""The two checks that need no network: every hash in evidence/manifest.json, and every PFT figure
the site prints beside a settlement.

CI runs this on every push, so a hash that goes stale or a hand-written amount that drifts fails the
build instead of being found by a judge. `scripts/check_deployment.py` runs the same two sections as
part of the full release check, so a judge who runs only that script gets them too.

Usage: python3 scripts/check_evidence.py

Exit code 0 when both pass, 1 when either fails.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import check_deployment as deployment


def main():
    failures = (deployment.check_pft_figures()
                + deployment.check_policy_values()
                + deployment.check_stamp_footer()
                + deployment.check_manifest_amounts()
                + deployment.check_evidence_manifest())
    if failures:
        print("%d check(s) failed." % failures)
        return 1
    print("OK: the manifest matches the files in evidence/, and the site's PFT figures are the amounts they describe.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
