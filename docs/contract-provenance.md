# The deployed contract, and what the artifact says about itself

This page is about one question a reviewer is right to ask: is the code running on chain the code in
this repository? The short answer is that it is not proven, and this page records exactly what is and
is not known, so nobody has to take a paragraph's word for it.

## What is deployed

| Contract | Id | wasm sha256 the network records | bytes |
| --- | --- | --- | --- |
| Escrow | `CA7HPFOADHANYKL2W5KWGRD57VMRAATDMWA4SNM77UCS6R54ZTUMQWMP` | `423486bd72593a8d8bf393e3b44461465249433ae60630fe22b5e416ec30cedc` | 19,150 |
| Recipient policy account | `CDIOWU4LNFWTV7GT5VNUKADH47NKQYOLZEPORPDZKGX6IAQ2ZWVIJS3M` | `7de489dc9b3408c1dcb21c1ac75c4d020c4faa4031baf1f881c91e8f185813a6` | 15,159 |

Both hashes are read from the contract instance with `getLedgerEntries`, so they are the code the
network is actually running, not a local build. `scripts/check_deployment.py` reads them again and
compares them with `evidence/testnet-state-manifest.json`.

## What the artifact says about itself

A Soroban contract carries its build metadata in its own custom sections, so the artifact can be asked
what compiled it. For the escrow on chain:

| Field | Value |
| --- | --- |
| rustc | `1.101.0` |
| soroban-sdk | `30.1.0#1a4c2e0f4e8026575e3b810dc67b49386d3b8cc4` |
| contract env interface version | 30 |

`contracts/escrow/Cargo.toml` pins `soroban-sdk = "=30.1.0"`, which is the SDK the artifact names. The
tree has no `rust-toolchain.toml`, so the compiler version is recorded by the artifact and nowhere in
the repository.

To read this yourself:

    # the wasm the network records for the escrow, then what it says about itself
    python3 scripts/wasm_provenance.py path/to/escrow.wasm

## The one sentence that differs

The artifact's spec carries two sentences about the fee ceiling, and they disagree with each other:

- `FeeTooHigh`: "The fee in basis points is above the 10% ceiling this contract allows."
- `set_channel_bps`: "Set a channel's fee. Only the treasury may do it, and never above the 250 bps ceiling."

The source says 250 bps: `pub const MAX_CHANNEL_BPS: u32 = 250;` and `set_channel_bps` refuses anything
above it. The behaviour is 250 bps as well. So the 10% sentence is a stale doc comment from an earlier
revision of that enum variant, carried into the deployed artifact, and not a rule the contract applies.

`scripts/wasm_provenance.py` compares the artifact's sentence with the source's and exits non-zero when
they differ. On the deployed bytes it exits 1 and prints both sentences, which is the check that keeps
this page honest: the gap is measured, not described.

## Why this is a gap and not a bug

A doc string is metadata in the contract's spec, not an instruction the contract follows. What makes it
a gap is what it implies about provenance:

- the artifact was compiled from a working tree that was never committed, so no commit in this
  repository corresponds to the bytes on chain;
- a byte-identical rebuild from this tree has not been demonstrated;
- 41 of the artifact's 42 spec doc strings match this source exactly, and the forty-second is the
  sentence above. Everything the artifact does, this source does: the refusals reproduce on chain, and
  the fee table reads the same.

That is a strong correlation and not a proof, and this page does not present it as one.

## The rebuild plan (not run)

1. Add `rust-toolchain.toml` pinning `1.101.0`, the compiler the artifact names, plus the
   `wasm32-unknown-unknown` target.
2. Build the escrow and the policy account with that toolchain, using the same command that produced
   the deployed artifact (a `stellar contract build`, or `cargo build --release --target
   wasm32-unknown-unknown` followed by whatever optimisation step the 19,150-byte size implies; the
   build must be reproducible from the repository alone, so the exact command goes into the tree).
3. Compare the rebuilt sha256 with `423486bd…`. Identical means the tree is the artifact: commit it,
   tag it, and the provenance question is closed with a hash rather than a correlation.
4. If the hashes differ, the difference is the stale `FeeTooHigh` sentence plus whatever else the
   rebuild surfaces. Rebuilding fixes the sentence and produces new bytes, which means a **new contract
   id** and a deploy, which needs its own decision: every evidence file, page link and receipt on this
   site names the current escrow id, so a new id is a new round of evidence, not a patch.

What this fix round can do, and did: make the gap measurable, record what the artifact says about
itself, and write the rebuild down so it is one round of work rather than a research project. What it
cannot do is close the gap without a build and a deploy.

## The account artifact

The account contract at `CDIOWU4LNFWTV7GT5VNUKADH47NKQYOLZEPORPDZKGX6IAQ2ZWVIJS3M` runs a wasm of
15,159 bytes, sha256 `7de489dc9b3408c1dcb21c1ac75c4d020c4faa4031baf1f881c91e8f185813a6`, read from
testnet with `stellar contract fetch --id CDIOWU4… --network testnet` on 2026-12-28. The same hash is
what `evidence/testnet-state-manifest.json` records for `account_contract.wasm_sha256`.

No rebuild from this tree has been compared with those bytes, and nothing in this repository claims
one matches. It does not, for the reason the escrow's artifact does not: the doc comment on
`last_auth_error` at `contracts/account/src/lib.rs:207-210` was written after the artifact was built.
The deployed bytes carry the symbol `last_auth_error` (twice) and the account's other doc strings, and
they carry none of that comment's sentences: searching the 15,159 bytes for "The code the last auth
check wrote", "a refusal does not survive to be read here" or "diagnostic events" finds nothing. A
rebuild from this source would therefore produce a spec sentence the deployed artifact does not have,
so byte-identity is not something this tree can show.

What that means for a reader: the artifact on chain is the code that enforces the policy, and it is
what `/policy` reads when the page loads. The source in this tree is the source the policy is
described from, and where the two differ in a comment, the artifact is the thing running. The
constructor arguments are in the deploy transaction, the policy is readable from the contract with
`scripts/policy_read.py`, and both are facts about the deployed artifact rather than about this source.
