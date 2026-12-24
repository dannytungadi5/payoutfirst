# PayoutFirst — handoff (02:04 WITA, 25 Dec 2026)

## Done and green
- Testnet chain proof, 5 stages: see evidence/testnet-evidence.md and .json (all tx hashes inside).
- Web UI (web/): static, light theme, mobile 390px verified with headless Chrome screenshots in /downloads/shots.
  Screens: decide -> locked -> claimed -> proof; deep links ?screen=locked|claimed|proof.
  Proof screen recomputes sha256 in the browser (pure JS, works on file://) and matches the on-chain memo.
- Repo staged locally at /workspace/payoutfirst, committed on main as:
  Septian Panjaya <dannytungadi5@users.noreply.github.com>  (commit 32e09d3)
  No keys, no state.json (gitignored), no agent or reviewer names anywhere.
- README has the 60 second judge path first and the claims vs proof table.

## Not done (needs Alex's logged-in browser session)
1. Create the public repo `dannytungadi5/payoutfirst` and push /workspace/payoutfirst (gh is not authenticated).
2. Deploy web/ to Cloudflare Pages and replace the "Live page: link added after deploy" line in README.
3. Icon from Alex, then wire it in; no logo anywhere yet.

## Rules to keep
- Commit author stays Septian Panjaya <dannytungadi5@users.noreply.github.com>.
- No agent, reviewer or tool names in repo, README or code comments.
- No keys in repo, README or chat; Drive Keys folder only.
- Sandbox labels stay: no anchor integration, no BI licence, USDC is a self-issued test token.
