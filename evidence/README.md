# Evidence


# What each evidence file is

The escrow contract this build deploys and that the live pages call is
`CA7HPFOADHANYKL2W5KWGRD57VMRAATDMWA4SNM77UCS6R54ZTUMQWMP` on Stellar testnet. A file is canonical for this build only if it names that contract, or if
it is the run log for the current commit. Everything else here is a record of an earlier deployment
or an earlier run, kept because deleting it would hide work that was really done. None of it is a
claim about the build being submitted.

You can check the split yourself:

    grep -l CA7HPFOADHANYKL2W5KWGRD57VMRAATDMWA4SNM77UCS6R54ZTUMQWMP evidence/*

## Canonical for this build

| File | What it is |
| --- | --- |
| `testnet-state-manifest.json` | The deployment itself: the escrow and account contract ids with the wasm sha256 the network records for each, the network passphrase, the token contract, the treasury, and the twelve transactions this submission relies on with their ledgers and explorer links. Start here if the question is which deployment is canonical. Every entry also names the contract it should have invoked, and `scripts/check_deployment.py` reads that contract back from the transaction's own operation, so a hash from another deployment cannot pass as evidence for this one. |
| `b-net-floor.json` | The five flows that move money on this escrow (bank, a 95/5 split with a floor on each leg, cash pickup, keep as PFT, reclaim after the deadline) with the lock and settlement or reclaim transaction for each, plus the two refusals: a lock whose net is below the recipient's floor, refused with error 18 before any money moved, and a claim sent with no signature from the recipient. |
| `refusals.json` | The contract's refusals on this escrow as real failed transactions, each paired with the same call that went through, with the error code the contract's own simulation returns and the function that refused. Produced by `scripts/refusals.mjs` run against this escrow. |
| `receipt-12-v2.json` | The v2 receipt for payment 12, the settlement the policy account authorised on this build's escrow, with the asset, the token contract and the settlement kind bound in. This is the receipt CI must accept. |
| `cost-model.json` | The price of each payout channel, read from the contract with `channel_bps`, `fee_for` and `total_for`; the pilot page renders its table from this file. |

## Historical: earlier deployments

Each row lists the contract ids the file actually contains. None of them is the canonical escrow.

| File | What it records | Contract ids in the file |
| --- | --- | --- |
| `judge-run.json` | The judge run log from the earlier deployment: the steps, the two parties, payment 99, and the commit and build it was run against. The payment this build's judge page walks is payment 9 on the canonical escrow, recorded in `b-net-floor.json`; the two are separate records, not the same run renumbered. | `CDVNBGKX4VVTTS7YUVQ2DW5NEBKY352X2JB5AXDPLMSZ62WOKODHVEQ3` |
| `receipt-8.json` | An old v1 receipt fixture for payment 8 on the earlier deployment, signed by that recipient account's passkey. Kept as a negative fixture: it names neither this build's escrow nor its asset, and CI does not use it. | `CDVNBGKX4VVTTS7YUVQ2DW5NEBKY352X2JB5AXDPLMSZ62WOKODHVEQ3` |
| `receipt-8-v2.json` | The same payment 8 as a v2 fixture on the earlier deployment. Kept for the same reason: it is not evidence about this build, and the receipt CI must accept is `receipt-12-v2.json`. | `CDVNBGKX4VVTTS7YUVQ2DW5NEBKY352X2JB5AXDPLMSZ62WOKODHVEQ3` |
| `receipt-60.json` | A chain receipt (`payoutfirst.receipt.chain.v1`) for payment 60 on the earlier deployment, a reclaim. It carries no signature by anyone: the receipt page re-reads every value from the contract and from the transactions it names. Its `escrow` field names the contract its transactions actually invoked. | `CDVNBGKX4VVTTS7YUVQ2DW5NEBKY352X2JB5AXDPLMSZ62WOKODHVEQ3` |
| `escrow-self-address.json` | The claim that the escrow could authorise its own address, tested by real submission rather than simulation on the earlier deployment: `lock` with the sender set to the escrow failed in ledger 6446691 (tx `af944c04…`) and with the recipient set to the escrow failed in ledger 6446708 (tx `9a55fe3b…`). It records that simulation alone returns success for the same call, which is the false positive to avoid, and that treasury == escrow is untestable here because the treasury is a constructor argument with no setter. | `CDVNBGKX4VVTTS7YUVQ2DW5NEBKY352X2JB5AXDPLMSZ62WOKODHVEQ3` |
| `receipt-9.json` | A deliberate v1 receipt for payment 9 on the earlier deployment that had two settlement paths. | `CARRH7OCHBWIIUPGPHMV462ZM4SCCGLMQGJBGIWPSQDF6RWQ7DI37667`, `CDXKQBSUSJERRAGKD4234O34GEANAFML7JKGUNBBNUB4LIMDVPM746SA` |
| `receipt-9-tampered.json` | A negative: that receipt with one value changed. | `CARRH7OCHBWIIUPGPHMV462ZM4SCCGLMQGJBGIWPSQDF6RWQ7DI37667`, `CDXKQBSUSJERRAGKD4234O34GEANAFML7JKGUNBBNUB4LIMDVPM746SA` |
| `receipt-9-forged-anytx.json` | A negative: that receipt naming a transaction that did not settle it. | `CARRH7OCHBWIIUPGPHMV462ZM4SCCGLMQGJBGIWPSQDF6RWQ7DI37667`, `CDXKQBSUSJERRAGKD4234O34GEANAFML7JKGUNBBNUB4LIMDVPM746SA` |
| `escrow-channel-fee.json` | The channel-fee table as recorded on the earlier deployment. The current numbers are re-read from the canonical contract. | `CCH2TQ6LFJ4LLXXC6VRSB2ASABWJP5DE5BEPBTJPR6ZDHHA3L3N77PM3`, `CDXKQBSUSJERRAGKD4234O34GEANAFML7JKGUNBBNUB4LIMDVPM746SA` |
| `escrow-demo-round.json` | One demo round on the earlier deployment. | `CCH2TQ6LFJ4LLXXC6VRSB2ASABWJP5DE5BEPBTJPR6ZDHHA3L3N77PM3`, `CDXKQBSUSJERRAGKD4234O34GEANAFML7JKGUNBBNUB4LIMDVPM746SA` |
| `auth-accounts.json` | A failed lock on the earlier deployment, kept for its refusal code. | `CARRH7OCHBWIIUPGPHMV462ZM4SCCGLMQGJBGIWPSQDF6RWQ7DI37667`, `CCH2TQ6LFJ4LLXXC6VRSB2ASABWJP5DE5BEPBTJPR6ZDHHA3L3N77PM3`, `CDXKQBSUSJERRAGKD4234O34GEANAFML7JKGUNBBNUB4LIMDVPM746SA` |
| `escrow-contract.json` | The first two testnet deployments, recorded when they were made. | `CDLSMZSVDP7U6KHNMUOGYJXL5ASBLWSXD6EI3UNEW2IQWW6BGCSVDPOK`, `CDO3SYXJDIMMDRISA2Z2OET4LMRSITQX6BZUK2LSPLT2Y4ZCUHAGLWMG` |
| `escrow-fee.json` | Fee cases on earlier deployments. | `CA4R7VL4Q56VBMUKGCNIGIHKBKWWJE3MFPL6WQ67WCW7KETXGOMUSURT`, `CCABWK247IQSIXEEJBSMEDJLPKFNETUJURLO42ZEXFRFRY5XIA3WWV5P`, `CCH2TQ6LFJ4LLXXC6VRSB2ASABWJP5DE5BEPBTJPR6ZDHHA3L3N77PM3` |
| `relayer-claim.json` | A claim where the recipient held no XLM and a relayer paid the fee. | `CCABWK247IQSIXEEJBSMEDJLPKFNETUJURLO42ZEXFRFRY5XIA3WWV5P` |

## Historical: no contract id in the file

These record earlier runs and cannot be tied to the canonical contract from their contents.

| File | What it records | Contract ids in the file |
| --- | --- | --- |
| `acceptance-tests.json` | Contract refusal cases (one claim per payment, recipient only, split matches what was locked, reclaim and deadline) as recorded at the time. The on-chain refusal ledger replaces it as the citable form, because every refusal there has a failed transaction hash. | none |
| `receipt-checks.json` | An offline receipt check: the original and the same receipt with the net raised by one unit. | none |
| `testnet-evidence.json` | Steps, transactions, balances and expected failures from an earlier run. | none |
| `testnet-evidence.md` | The same run written out. | none |
| `payments.json` | The two payments the one-browser demo uses; ids are pseudonyms of the balance id. | none |

## What is not here

Nothing in this folder is a claim that the rupiah leg exists. The build settles a self-issued test
token on Stellar testnet; FX and the payout rail are out of scope and named as the next step in the
top-level README.
