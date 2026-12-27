# Evidence

This branch deploys its own escrow (`CBLGK43U5MDSZUX5QU7HQAALEICULLR2GEXPK4MIHRQG5PMHPQXDEWUV`) and its own PFT asset contract (`CBON6ENOEJVAR57UDUDMRWR5VMP6V5CYPXAC2SZ7HBPMTWAXX3ASLK6C`). `b-net-floor.json` is the only canonical record for this build: the deployment, the parties, and the seven testnet proofs (a bank lock, a two-leg split, a cash pickup, a keep-as-PFT lock and their claims, a reclaim, a lock refused below the recipient's floor, and a claim refused without the recipient's signature). The files below it are the record of the earlier deployment, kept as it was: `receipt-8.json`, `receipt-8-v2.json`, `receipt-60.json`, `refusals.json`, `judge-run.json`, `judge-run-109.json`, `judge-run-2026-12-25.json`, `testnet-state-manifest.json`, `escrow-contract.json`, `policy-account.json` and the rest describe the older contract and are not part of this build.

# What each evidence file is

The escrow contract this build deploys and that the live pages call is
`CBLGK43U5MDSZUX5QU7HQAALEICULLR2GEXPK4MIHRQG5PMHPQXDEWUV` on Stellar testnet. A file is canonical for this build only if it names that contract, or if
it is the run log for the current commit. Everything else here is a record of an earlier deployment
or an earlier run, kept because deleting it would hide work that was really done. None of it is a
claim about the build being submitted.

You can check the split yourself:

    grep -l CBLGK43U5MDSZUX5QU7HQAALEICULLR2GEXPK4MIHRQG5PMHPQXDEWUV evidence/*

## Canonical for this build

| File | What it is |
| --- | --- |
| `judge-run.json` | The judge run log: the steps, the two parties, the payment it ran, and the commit and build it was run against. Read this one first. |
| `receipt-8.json` | A v1 receipt for payment 8 on the canonical escrow, signed by the recipient account's passkey. It proves the payment, the signer and the claim transaction; it does not name the asset or the settlement kind. |
| `receipt-8-v2.json` | The v2 receipt for the same settlement, with the asset, the token contract and the settlement kind bound in. This is the receipt CI must accept. |
| `receipt-60.json` | A chain receipt (`payoutfirst.receipt.chain.v1`) for payment 60 on the canonical escrow, a reclaim. It carries no signature by anyone: the receipt page re-reads every value from the contract and from the transactions it names. |
| `testnet-state-manifest.json` | The deployment itself: the escrow and account contract ids with the wasm sha256 the network records for each, the network passphrase, the token contract, the treasury, and every transaction this submission relies on with its ledger and an explorer link. Start here if the question is which deployment is canonical. |
| `refusals.json` | The contract's refusals as real failed transactions, each paired with the same call that went through, with the expected error code and the function that refused. |
| `judge-run-109.json` | The payment the judge page walks now: 109, lock `a7ea4224…` in ledger 6447466 and claim `fd13d11f…` in ledger 6447471, receipt CHAIN-VERIFIED. It supersedes the payment 99 run in `judge-run.json`, which is kept as it was run. |
| `escrow-self-address.json` | The claim that the escrow could authorise its own address, tested by real submission rather than simulation: `lock` with the sender set to the escrow failed in ledger 6446691 (tx `af944c04…`) and with the recipient set to the escrow failed in ledger 6446708 (tx `9a55fe3b…`). It records that simulation alone returns success for the same call, which is the false positive to avoid, and that treasury == escrow is untestable here because the treasury is a constructor argument with no setter. |
| `cost-model.json` | The price of each payout channel, read from the contract with `channel_bps`, `fee_for` and `total_for`; the pilot page renders its table from this file. |
| `policy-account.json` | The second policy account: its address, its policy, and three real transactions where the policy accepted one call (payment 97) and refused two, with the contract error each one carried. The policy page renders this file. |

## Historical: earlier deployments

Each row lists the contract ids the file actually contains. None of them is the canonical escrow.

| File | What it records | Contract ids in the file |
| --- | --- | --- |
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
| `escrow-canonical-regression.json` | Mixed, and the name is misleading: it names the canonical escrow **and** an earlier one, and its own note says the earlier deployment is what most of the file records. Read the note before quoting it. | `CARRH7OCHBWIIUPGPHMV462ZM4SCCGLMQGJBGIWPSQDF6RWQ7DI37667`, `CBQDFRLHL65CD3NVO3HE7SJEXNGEKMJC7Q2ZCVFOFFS2EWJ64W7DMWXL`, `CBSZKQLFEAZKY3TNZTHH5ZIAGOV4Z7CJ2HF3NGWJSBXTXX7FOKB3DNMN`, `CBON6ENOEJVAR57UDUDMRWR5VMP6V5CYPXAC2SZ7HBPMTWAXX3ASLK6C`, `CDPSMISAGEFFY5JGIQER3LFAMLNCE5YB5BGC2UUXTMFI5QVZO7SYTJ6T`, `CBLGK43U5MDSZUX5QU7HQAALEICULLR2GEXPK4MIHRQG5PMHPQXDEWUV`, `CDXKQBSUSJERRAGKD4234O34GEANAFML7JKGUNBBNUB4LIMDVPM746SA` |

## What is not here

Nothing in this folder is a claim that the rupiah leg exists. The build settles a self-issued test
token on Stellar testnet; FX and the payout rail are out of scope and named as the next step in the
top-level README.
