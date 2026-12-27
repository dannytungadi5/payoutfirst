# Wasm provenance

What the network is running, what this tree builds, and what could and could not be checked here.

## The deployed escrow

| | |
| --- | --- |
| contract | `CA7HPFOADHANYKL2W5KWGRD57VMRAATDMWA4SNM77UCS6R54ZTUMQWMP` |
| wasm sha256 | `423486bd72593a8d8bf393e3b44461465249433ae60630fe22b5e416ec30cedc` |
| wasm size | 19,150 bytes |
| how it is read | two RPC calls against `https://soroban-testnet.stellar.org`: `getLedgerEntries` for the contract instance entry, whose executable names the wasm hash, then `getLedgerEntries` for the `contractCode` entry carrying that hash, and `sha256` over the bytes it returns |

The account contract reads `7de489dc9b3408c1dcb21c1ac75c4d020c4faa4031baf1f881c91e8f185813a6` over 15,159 bytes the same way.

## What this tree builds

The sanctioned build, from the tag `v1.0.56`:

```
cd contracts/escrow && stellar contract build
cd ../account && stellar contract build
```

Toolchain this tree is built with: Rust 1.101.0 with the `wasm32v1-none` target, Stellar CLI 30.1.0, `soroban-sdk` pinned to `=30.1.0` in `contracts/escrow/Cargo.toml`.

## The build, and the comparison

Stellar CLI 30.1.0 was taken from its own GitHub release
(`stellar-cli-30.1.0-x86_64-unknown-linux-gnu.tar.gz`). The deployed bytes were read with that CLI:
`stellar contract fetch --id CA7HPFOADHANYKL2W5KWGRD57VMRAATDMWA4SNM77UCS6R54ZTUMQWMP --network testnet -o escrow.wasm`
writes 19,150 bytes whose sha256 is the hash below. `stellar contract build` was then run in
`contracts/escrow`, from the tag `v1.0.56` tree, with both `target/` directories removed first. Rust 1.101.0, `wasm32v1-none`,
`soroban-sdk =30.1.0` as pinned.

| | sha256 | size |
| --- | --- | --- |
| deployed, read from the chain with `stellar contract fetch --id CA7HPFOA… --network testnet` | `423486bd72593a8d8bf393e3b44461465249433ae60630fe22b5e416ec30cedc` | 19,150 bytes |
| built from tag `v1.0.56` with `stellar contract build` | `9af8283aa66bd186799a709321d48ac8a1cc2c3940f0c2dbb1af6ddbad97d48c` | 19,178 bytes |

They do not match. The artifact the network runs was compiled from a working tree that was never
committed, so no commit in this repository corresponds to the bytes on chain; this section records
what can be measured about the gap, and the decision taken on it is to record it rather than to
redeploy (a new build means new bytes, a new contract id, and a new round of evidence).

The difference is in the source, not in the pipeline. Comparing the two
wasms section by section, every section is byte-identical except the contract spec and the code's
embedded interface hash, and the spec difference is one doc string: the deployed artifact records
`The fee in basis points is above the 10% ceiling this contract allows.` where this tree's source
says `The fee in basis points is above the ceiling this contract allows: MAX_CHANNEL_...`. The
deployed artifact was therefore built from a source tree that predates that sentence.

The sentence came into this repository at commit `a153326` (2026-12-27, "pilot: the rates come from
the contract, and the ceiling comment matches the constant"), which changed that one line of
`contracts/escrow/src/lib.rs` from "the 10% ceiling" to "the ceiling this contract allows:
MAX_CHANNEL_BPS, 250 bps (2.5%)". The deployed artifact carries the older sentence.

The rules the artifact enforces are this tree's rules: its spec and its code carry `BelowFloor`,
`LegBelowFloor`, `TokenMismatch` and `PayoutIdMismatch`, the four refusals the net-floor work added,
and 41 of its 42 spec doc strings are this source's doc strings exactly.

A doc string is not a rule, and the behaviour on this tree and on the deployed bytes is the same
rule; but the bytes are not the same bytes, so this build is not reproducible from this tag, and the
statement that the network runs this tree's code is not established by this build. What is
established: the network runs the 19,150 bytes above (read from the chain), this tag builds the
19,178 bytes above, and the gap between them is one doc string plus the interface hash it moves.

## What is proven today

- The network is running the bytes whose sha256 is recorded above; that is read from the chain, not
  copied from a build log.
- CI runs the test suite; it does not run a hashed build, so no run of it can be pointed at as proof
  that the deployed bytes came from this tree.
- `scripts/wasm_provenance.py` reads a wasm and prints what it records about itself and whether its
  spec's `FeeTooHigh` sentence agrees with this source; it does not fetch the artifact and does not
  build one.
