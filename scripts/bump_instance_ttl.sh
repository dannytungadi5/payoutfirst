#!/usr/bin/env bash
# Bump the escrow's instance TTL to the network's own maximum.
#
# The escrow keeps its counters in instance storage, and instance storage is not extended by a lock, a
# claim or a reclaim: only an ExtendFootprintTTLOp does that. If nothing extends it, the instance is
# evicted when its TTL runs out and every call to the contract fails until it is restored, so a judge
# who opens the product weeks after the submission finds a dead contract.
#
#   scripts/bump_instance_ttl.sh <stellar-key-alias> [network]
#
# It reads the ceiling from the network itself (state_archival.max_entry_ttl) instead of assuming a
# number, extends to just under it, and prints the ledger the instance now lives until. It needs the
# stellar CLI and jq on PATH, and a funded account: the account pays the rent, no key is stored here.
set -euo pipefail

CONTRACT=CA7HPFOADHANYKL2W5KWGRD57VMRAATDMWA4SNM77UCS6R54ZTUMQWMP
KEY=${1:?usage: scripts/bump_instance_ttl.sh <stellar-key-alias> [network]}
NETWORK=${2:-testnet}

MAX=$(stellar network settings --network "$NETWORK" \
  | jq -r '.. | objects | select(has("state_archival")) | .state_archival.max_entry_ttl' | head -1)
if [ -z "$MAX" ] || [ "$MAX" = "null" ]; then
  echo "could not read state_archival.max_entry_ttl from the network" >&2
  exit 1
fi

# Leave room for the ledgers that close between reading the ceiling and the operation applying: a
# request that lands a few ledgers later would otherwise ask for one ledger more than the network allows.
LEDGERS=$(( MAX - 6000 ))
echo "network $NETWORK allows $MAX ledgers; extending the escrow's instance by $LEDGERS"
stellar contract extend \
  --contract-id "$CONTRACT" \
  --ledgers-to-extend "$LEDGERS" \
  --source-account "$KEY" \
  --network "$NETWORK"
