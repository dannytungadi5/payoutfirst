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
# Two contracts keep their counters in instance storage and neither is extended by a payment: the
# escrow, and the recipient policy account. A deployment starts both at the network's default, which
# is about a week, so both are bumped here in one run.
#
# It reads the ceiling from the network itself (state_archival.max_entry_ttl) instead of assuming a
# number, extends each contract to just under it, and prints the ledger each instance now lives until.
# It needs the stellar CLI and jq on PATH, and a funded account: the account pays the rent, no key is
# stored here.
set -euo pipefail

# the escrow this build settles against, and the policy account the pages describe
CONTRACTS=(
  CA7HPFOADHANYKL2W5KWGRD57VMRAATDMWA4SNM77UCS6R54ZTUMQWMP
  CDIOWU4LNFWTV7GT5VNUKADH47NKQYOLZEPORPDZKGX6IAQ2ZWVIJS3M
)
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
echo "network $NETWORK allows $MAX ledgers; extending each instance by $LEDGERS"
for CONTRACT in "${CONTRACTS[@]}"; do
  echo "== $CONTRACT"
  stellar contract extend \
    --contract-id "$CONTRACT" \
    --ledgers-to-extend "$LEDGERS" \
    --source-account "$KEY" \
    --network "$NETWORK"
done

# The account also keeps the last receipt it authorised, in a persistent entry of its own. Extending the
# instance does not extend that entry, so a receipt could be archived while the account was still live and
# the audit trail with it. The key below is the XDR of DataKey::Receipt, a unit variant of the account's
# DataKey enum; it is extended with the same budget as the instances above.
RECEIPT_KEY_XDR="AAAAEAAAAAEAAAABAAAADwAAAAdSZWNlaXB0AA=="
ACCOUNT=${CONTRACTS[1]}
echo "== $ACCOUNT receipt entry (DataKey::Receipt)"
stellar contract extend \
  --contract-id "$ACCOUNT" \
  --key-xdr "$RECEIPT_KEY_XDR" \
  --durability persistent \
  --ledgers-to-extend "$LEDGERS" \
  --source-account "$KEY" \
  --network "$NETWORK"
