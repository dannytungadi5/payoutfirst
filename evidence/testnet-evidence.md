# PayoutFirst — Stellar testnet proof chain

All of this ran on Stellar testnet on 2026-12-24T17:58:19Z. No real money, no KYC, no card. Asset is a self-issued test token shaped like USDC (`USDC:GBSW2SWUGNVNT3OLCBQC4NPHCPT2R55D5FMTZMQ2PNKKSN2QCE5IX433`), not real USDC and not an anchor integration.

## Accounts

- **sender** `GAL2JMRMCWY2OAGEMILCJVRXHGPXCE7W5MLAEWXTEIKNH772XQGZUPZJ`
- **recipient** `GAJPTLOERWRFWCQVM2KG4I2V5BTR2OUGA644TXOJWXDFJZHRENKMSRS2`
- **issuer** `GBSW2SWUGNVNT3OLCBQC4NPHCPT2R55D5FMTZMQ2PNKKSN2QCE5IX433`
- **sponsor** `GCGDW7BAX5QYFBHWMHWN5X6Y22OFBV5VSE4INGKWL6PHB3RH6GNLE6TF`

## What the run proved

### testnet accounts
_2026-12-24T17:58:49Z_

- sender: GAL2JMRMCWY2OAGEMILCJVRXHGPXCE7W5MLAEWXTEIKNH772XQGZUPZJ
- recipient: GAJPTLOERWRFWCQVM2KG4I2V5BTR2OUGA644TXOJWXDFJZHRENKMSRS2
- asset: USDC:GBSW2SWUGNVNT3OLCBQC4NPHCPT2R55D5FMTZMQ2PNKKSN2QCE5IX433
- note: self-issued testnet asset shaped like a stablecoin. Not real USDC, no anchor or Circle integration.
- xlm: `{"sender": "9999.9999900", "recipient": "9999.9999900"}`
- usdc: `{"sender": "1000.0000000"}`

### balance A created
_2026-12-24T17:58:54Z_

- amount: 200.0000000 USDC (test asset)
- recipient_window_closes_utc: 2026-12-26T17:58:49Z
- tx_hash: 16fca25c8754856d39feb7cf3cf6ae58ec06d57cc1ef250e5c94af17306002cd
- explorer: https://stellar.expert/explorer/testnet/claimable-balance/00000000cfa5f62be237824c526baae64ed7a365a9d659f9c719b00ed5fb1347360263b8
- horizon: https://horizon-testnet.stellar.org/claimable_balances/00000000cfa5f62be237824c526baae64ed7a365a9d659f9c719b00ed5fb1347360263b8
- balance_id: 00000000cfa5f62be237824c526baae64ed7a365a9d659f9c719b00ed5fb1347360263b8

### balance A read back from the network
_2026-12-24T17:58:54Z_

- asset: USDC:GBSW2SWUGNVNT3OLCBQC4NPHCPT2R55D5FMTZMQ2PNKKSN2QCE5IX433
- amount: 200.0000000
- sponsor: GAL2JMRMCWY2OAGEMILCJVRXHGPXCE7W5MLAEWXTEIKNH772XQGZUPZJ
- last_modified_ledger: 6422295
- claimants: `[{"destination": "GAJPTLOERWRFWCQVM2KG4I2V5BTR2OUGA644TXOJWXDFJZHRENKMSRS2", "predicate": {"abs_before": "2026-12-26T17:58:49Z", "abs_before_epoch": "1798307929"}}, {"destination": "GAL2JMRMCWY2OAGEMILCJVRXHGPXCE7W5MLAEWXTEIKNH772XQGZUPZJ", "predicate": {"not": {"abs_before": "2026-12-26T17:58:49Z", "abs_before_epoch": "1798307929"}}}]`
- balance_id: 00000000cfa5f62be237824c526baae64ed7a365a9d659f9c719b00ed5fb1347360263b8
- explorer: https://stellar.expert/explorer/testnet/claimable-balance/00000000cfa5f62be237824c526baae64ed7a365a9d659f9c719b00ed5fb1347360263b8
- horizon: https://horizon-testnet.stellar.org/claimable_balances/00000000cfa5f62be237824c526baae64ed7a365a9d659f9c719b00ed5fb1347360263b8

### recipient claimed balance A inside the window
_2026-12-24T17:58:59Z_

- recipient_usdc_before: 0.0000000
- recipient_usdc_after: 200.0000000
- balance_after_claim: `{"status": "gone", "meaning": "no such balance on the network: already claimed or reclaimed"}`
- tx_hash: 4993c92519b23bbfc3479f276e02ef9a9c58ea694d78d8c7762b65d3ee6ff75e
- explorer: https://stellar.expert/explorer/testnet/tx/4993c92519b23bbfc3479f276e02ef9a9c58ea694d78d8c7762b65d3ee6ff75e
- horizon: https://horizon-testnet.stellar.org/transactions/4993c92519b23bbfc3479f276e02ef9a9c58ea694d78d8c7762b65d3ee6ff75e

### balance B created with an 80 second window
_2026-12-24T17:59:04Z_

- amount: 75.0000000 USDC (test asset)
- recipient_window_closes_utc: 2026-12-24T18:00:19Z
- tx_hash: 3665bf88847709f9d32da366fcedaad7c6b4edd94ed1a29a088c516b6f21faa9
- explorer: https://stellar.expert/explorer/testnet/claimable-balance/00000000cea576ad80204574416cd3edfb4469781ce584559c1ed3d46842d5e5e557fd7e
- horizon: https://horizon-testnet.stellar.org/claimable_balances/00000000cea576ad80204574416cd3edfb4469781ce584559c1ed3d46842d5e5e557fd7e
- balance_id: 00000000cea576ad80204574416cd3edfb4469781ce584559c1ed3d46842d5e5e557fd7e

### balance B after its deadline, still unclaimed on chain
_2026-12-24T18:00:31Z_

- amount: 75.0000000
- claimants: `[{"destination": "GAJPTLOERWRFWCQVM2KG4I2V5BTR2OUGA644TXOJWXDFJZHRENKMSRS2", "predicate": {"abs_before": "2026-12-24T18:00:19Z", "abs_before_epoch": "1798135219"}}, {"destination": "GAL2JMRMCWY2OAGEMILCJVRXHGPXCE7W5MLAEWXTEIKNH772XQGZUPZJ", "predicate": {"not": {"abs_before": "2026-12-24T18:00:19Z", "abs_before_epoch": "1798135219"}}}]`
- balance_id: 00000000cea576ad80204574416cd3edfb4469781ce584559c1ed3d46842d5e5e557fd7e
- explorer: https://stellar.expert/explorer/testnet/claimable-balance/00000000cea576ad80204574416cd3edfb4469781ce584559c1ed3d46842d5e5e557fd7e
- horizon: https://horizon-testnet.stellar.org/claimable_balances/00000000cea576ad80204574416cd3edfb4469781ce584559c1ed3d46842d5e5e557fd7e

### sender reclaimed balance B after the deadline
_2026-12-24T18:00:40Z_

- sender_usdc_before: 725.0000000
- sender_usdc_after: 800.0000000
- recipient_usdc_before: 200.0000000
- recipient_usdc_after: 200.0000000
- balance_after_reclaim: `{"status": "gone", "meaning": "no such balance on the network: already claimed or reclaimed"}`
- tx_hash: dc7d5fdfcb9c02f00d92412cdd3e2d22b705895d1dc0270953efc85a0f99af30
- explorer: https://stellar.expert/explorer/testnet/tx/dc7d5fdfcb9c02f00d92412cdd3e2d22b705895d1dc0270953efc85a0f99af30
- horizon: https://horizon-testnet.stellar.org/transactions/dc7d5fdfcb9c02f00d92412cdd3e2d22b705895d1dc0270953efc85a0f99af30

### limit rules: sender caps the fee, recipient sets the floor on net
_2026-12-24T18:00:41Z_

- approved_quote: `{"sender_max_fee_usdc": 3.0, "fee_ok": true, "recipient_min_net_idr": 3000000.0, "net_idr": 3183798.75, "net_ok": true, "allowed": true}`
- counter_example_rate_15000: `{"sender_max_fee_usdc": 3.0, "fee_ok": true, "recipient_min_net_idr": 3000000.0, "net_idr": 2962500.0, "net_ok": false, "allowed": false, "gap": "recipient is 37500.00 IDR short of the floor"}`
- note: when either limit fails the app shows the gap and refuses to lock; nothing is created on chain

### quote approved by the recipient
_2026-12-24T18:00:41Z_

- quote: `{"channel": "bank_transfer", "channel_label": "Bank transfer, 1-2 business days", "gross_usdc": "200.00", "fee_usdc": "2.50", "fee_percent": "1.25", "net_usdc": "197.50", "rate_idr_per_usdc": "16120.50", "net_idr": "3183798.75", "sender_max_fee_usdc": "3.00", "recipient_min_net_idr": "3000000.00", "quote_ttl_hours": 6, "label": "sandbox quote: rate and fee are simulated, not an anchor integration", "expires_at": "2026-12-25T00:00:41Z", "sender": "GAL2JMRMCWY2OAGEMILCJVRXHGPXCE7W5MLAEWXTEIKNH772XQGZUPZJ", "recipient": "GAJPTLOERWRFWCQVM2KG4I2V5BTR2OUGA644TXOJWXDFJZHRENKMSRS2", "asset": "USDC:GBSW2SWUGNVNT3OLCBQC4NPHCPT2R55D5FMTZMQ2PNKKSN2QCE5IX433"}`
- canonical_form: {"asset":"USDC:GBSW2SWUGNVNT3OLCBQC4NPHCPT2R55D5FMTZMQ2PNKKSN2QCE5IX433","channel":"bank_transfer","channel_label":"Bank transfer, 1-2 business days","expires_at":"2026-12-25T00:00:41Z","fee_percent":"1.25","fee_usdc":"2.50","gross_usdc":"200.00","label":"sandbox quote: rate and fee are simulated, not an anchor integration","net_idr":"3183798.75","net_usdc":"197.50","quote_ttl_hours":6,"rate_idr_per_usdc":"16120.50","recipient":"GAJPTLOERWRFWCQVM2KG4I2V5BTR2OUGA644TXOJWXDFJZHRENKMSRS2","recipient_min_net_idr":"3000000.00","sender":"GAL2JMRMCWY2OAGEMILCJVRXHGPXCE7W5MLAEWXTEIKNH772XQGZUPZJ","sender_max_fee_usdc":"3.00"}
- sha256: a8f8d4980ccaa5641236e236b27817ef16438b984bcf6c3880f2d37288ceb61e

### quote is locked in the same transaction that locked the money
_2026-12-24T18:00:49Z_

- balance: `{"amount": "197.5000000", "asset": "USDC:GBSW2SWUGNVNT3OLCBQC4NPHCPT2R55D5FMTZMQ2PNKKSN2QCE5IX433", "claimants": [{"destination": "GAJPTLOERWRFWCQVM2KG4I2V5BTR2OUGA644TXOJWXDFJZHRENKMSRS2", "predicate": {"abs_before": "2026-12-25T00:00:41Z", "abs_before_epoch": "1798156841"}}, {"destination": "GAL2JMRMCWY2OAGEMILCJVRXHGPXCE7W5MLAEWXTEIKNH772XQGZUPZJ", "predicate": {"not": {"abs_before": "2026-12-25T00:00:41Z", "abs_before_epoch": "1798156841"}}}], "balance_id": "00000000a8cf0f6da4b94e096bee1e5ab1346ed6773c5b6a6ad5178cc6a186cc1c346814", "explorer": "https://stellar.expert/explorer/testnet/claimable-balance/00000000a8cf0f6da4b94e096bee1e5ab1346ed6773c5b6a6ad5178cc6a186cc1c346814", "horizon": "https://horizon-testnet.stellar.org/claimable_balances/00000000a8cf0f6da4b94e096bee1e5ab1346ed6773c5b6a6ad5178cc6a186cc1c346814"}`
- memo_type_on_chain: hash
- memo_hash_on_chain: qPjUmAzKpWQSNuI2sngX7xZDi5hLz2w4gPLTcojOth4=
- sha256_of_published_quote: a8f8d4980ccaa5641236e236b27817ef16438b984bcf6c3880f2d37288ceb61e
- match: False
- canonical_form: {"asset":"USDC:GBSW2SWUGNVNT3OLCBQC4NPHCPT2R55D5FMTZMQ2PNKKSN2QCE5IX433","channel":"bank_transfer","channel_label":"Bank transfer, 1-2 business days","expires_at":"2026-12-25T00:00:41Z","fee_percent":"1.25","fee_usdc":"2.50","gross_usdc":"200.00","label":"sandbox quote: rate and fee are simulated, not an anchor integration","net_idr":"3183798.75","net_usdc":"197.50","quote_ttl_hours":6,"rate_idr_per_usdc":"16120.50","recipient":"GAJPTLOERWRFWCQVM2KG4I2V5BTR2OUGA644TXOJWXDFJZHRENKMSRS2","recipient_min_net_idr":"3000000.00","sender":"GAL2JMRMCWY2OAGEMILCJVRXHGPXCE7W5MLAEWXTEIKNH772XQGZUPZJ","sender_max_fee_usdc":"3.00"}
- tx_hash: 50fbc3a092bdd911d93713a56927988f9eb2e5c826c4c17f4ec06b7d46bad306
- explorer: https://stellar.expert/explorer/testnet/tx/50fbc3a092bdd911d93713a56927988f9eb2e5c826c4c17f4ec06b7d46bad306
- horizon: https://horizon-testnet.stellar.org/transactions/50fbc3a092bdd911d93713a56927988f9eb2e5c826c4c17f4ec06b7d46bad306

### quote verification, memo decoded to hex
_2026-12-24T18:00:52Z_

- memo_hash_on_chain_hex: a8f8d4980ccaa5641236e236b27817ef16438b984bcf6c3880f2d37288ceb61e
- sha256_of_published_quote: a8f8d4980ccaa5641236e236b27817ef16438b984bcf6c3880f2d37288ceb61e
- match: True
- how_to_check: sha256 of the canonical quote JSON (keys sorted, no spaces) equals the hash memo of the tx that created the balance
- tx_hash: 50fbc3a092bdd911d93713a56927988f9eb2e5c826c4c17f4ec06b7d46bad306
- balance_id: 00000000a8cf0f6da4b94e096bee1e5ab1346ed6773c5b6a6ad5178cc6a186cc1c346814

### split payout created: two legs, one transaction
_2026-12-24T18:00:59Z_

- plan: `{"shipment_net_usdc": "197.50", "legs": [{"leg": 1, "channel": "cash_pickup", "amount_usdc": "118.5000000", "percent": 60}, {"leg": 2, "channel": "keep_usdc", "amount_usdc": "79.0000000", "percent": 40}], "note": "recipient chose the split; both legs are created in one atomic transaction"}`
- plan_sha256: 04bee5d0e6ea24addeba896562e4338979c01ca279a7f3ab545308b2bab8f729
- legs_found_on_chain: `{"79.0000000": "00000000d5cf3e171d627e379a09cc0c0e85411eae2eea5c20a9c998be564c6d2e19e67b", "118.5000000": "0000000027218dd474f32d91589ac1593d355b3be6e9f5ad5d68e6b8436c7e99af9f3dc4"}`
- tx_hash: d1c3f7465c0fd1383e88231edd1b684836a26d79eeee10f28d6a79cf2b8502c2
- explorer: https://stellar.expert/explorer/testnet/tx/d1c3f7465c0fd1383e88231edd1b684836a26d79eeee10f28d6a79cf2b8502c2
- horizon: https://horizon-testnet.stellar.org/transactions/d1c3f7465c0fd1383e88231edd1b684836a26d79eeee10f28d6a79cf2b8502c2

### recipient claimed both legs at once
_2026-12-24T18:01:05Z_

- recipient_usdc_before: 200.0000000
- recipient_usdc_after: 397.5000000
- legs: `{"00000000d5cf3e171d627e379a09cc0c0e85411eae2eea5c20a9c998be564c6d2e19e67b": {"status": "gone", "meaning": "no such balance on the network: already claimed or reclaimed"}, "0000000027218dd474f32d91589ac1593d355b3be6e9f5ad5d68e6b8436c7e99af9f3dc4": {"status": "gone", "meaning": "no such balance on the network: already claimed or reclaimed"}}`
- tx_hash: 79a75d0e596b963e5f19918ec772d6d8d50fe9a672c7e81520868f01088ed60a
- explorer: https://stellar.expert/explorer/testnet/tx/79a75d0e596b963e5f19918ec772d6d8d50fe9a672c7e81520868f01088ed60a
- horizon: https://horizon-testnet.stellar.org/transactions/79a75d0e596b963e5f19918ec772d6d8d50fe9a672c7e81520868f01088ed60a

### claim with the fee paid by someone else
_2026-12-24T18:01:25Z_

- inner_tx_signed_by: recipient only
- fee_source: GCGDW7BAX5QYFBHWMHWN5X6Y22OFBV5VSE4INGKWL6PHB3RH6GNLE6TF
- sponsor_xlm_before: 10000.0000000
- sponsor_xlm_after: 9999.9999800
- recipient_before: `{"xlm": "9999.9999500", "usdc": "397.5000000"}`
- recipient_after: `{"xlm": "9999.9999500", "usdc": "409.5000000"}`
- balance_after_claim: `{"status": "gone", "meaning": "no such balance on the network: already claimed or reclaimed"}`
- tx_hash: ba7f21b8d107743b859bee91132edac5d54afd88b5b1f7906fd095eceb826823
- explorer: https://stellar.expert/explorer/testnet/tx/ba7f21b8d107743b859bee91132edac5d54afd88b5b1f7906fd095eceb826823
- horizon: https://horizon-testnet.stellar.org/transactions/ba7f21b8d107743b859bee91132edac5d54afd88b5b1f7906fd095eceb826823

## Rejections the ledger made (expected)

- **sender reclaim BEFORE the deadline** at 2026-12-24T17:59:09Z: `{"transaction": "tx_failed", "operations": ["op_cannot_claim"]}`
- **recipient claim AFTER the deadline** at 2026-12-24T18:00:34Z: `{"transaction": "tx_failed", "operations": ["op_cannot_claim"]}`

## Transactions

- issue 1000 test USDC to the sender — `7e03487d6a15de98aff301b6894f2e9f408be541ca97ac7694a31c340b45beab` — https://stellar.expert/explorer/testnet/tx/7e03487d6a15de98aff301b6894f2e9f408be541ca97ac7694a31c340b45beab
- lock A: 200 USDC, recipient window 48h — `16fca25c8754856d39feb7cf3cf6ae58ec06d57cc1ef250e5c94af17306002cd` — https://stellar.expert/explorer/testnet/tx/16fca25c8754856d39feb7cf3cf6ae58ec06d57cc1ef250e5c94af17306002cd
- recipient claims A inside the window — `4993c92519b23bbfc3479f276e02ef9a9c58ea694d78d8c7762b65d3ee6ff75e` — https://stellar.expert/explorer/testnet/tx/4993c92519b23bbfc3479f276e02ef9a9c58ea694d78d8c7762b65d3ee6ff75e
- lock B: 75 USDC, recipient window 80s — `3665bf88847709f9d32da366fcedaad7c6b4edd94ed1a29a088c516b6f21faa9` — https://stellar.expert/explorer/testnet/tx/3665bf88847709f9d32da366fcedaad7c6b4edd94ed1a29a088c516b6f21faa9
- sender reclaims B after the deadline — `dc7d5fdfcb9c02f00d92412cdd3e2d22b705895d1dc0270953efc85a0f99af30` — https://stellar.expert/explorer/testnet/tx/dc7d5fdfcb9c02f00d92412cdd3e2d22b705895d1dc0270953efc85a0f99af30
- split payout: two legs in one transaction — `d1c3f7465c0fd1383e88231edd1b684836a26d79eeee10f28d6a79cf2b8502c2` — https://stellar.expert/explorer/testnet/tx/d1c3f7465c0fd1383e88231edd1b684836a26d79eeee10f28d6a79cf2b8502c2
- recipient claims both legs in one transaction — `79a75d0e596b963e5f19918ec772d6d8d50fe9a672c7e81520868f01088ed60a` — https://stellar.expert/explorer/testnet/tx/79a75d0e596b963e5f19918ec772d6d8d50fe9a672c7e81520868f01088ed60a
- lock 12 USDC for the sponsored claim test — `f2a7457fb9c76299906171627a398b5c850f27244394d9b9ce448f91dab04045` — https://stellar.expert/explorer/testnet/tx/f2a7457fb9c76299906171627a398b5c850f27244394d9b9ce448f91dab04045
- lock 12 USDC for the sponsored claim test — `cf2aa855c51a91f3860a6f8218622c37fbd8b929461df3530e5c05d91b1df8e7` — https://stellar.expert/explorer/testnet/tx/cf2aa855c51a91f3860a6f8218622c37fbd8b929461df3530e5c05d91b1df8e7
- sponsored claim: fee-bump paid by a third account — `ba7f21b8d107743b859bee91132edac5d54afd88b5b1f7906fd095eceb826823` — https://stellar.expert/explorer/testnet/tx/ba7f21b8d107743b859bee91132edac5d54afd88b5b1f7906fd095eceb826823

## Not proven yet

- Passkey / smart-account claim. A classic claimable balance is claimed by a G-account signature; whether a contract account can authorise that claim needs its own test. The fee-bump path above already removes the fee problem for a plain account.
- Real USDC, real anchor quotes, real bank or cash payout. The quote is labelled sandbox everywhere.
- The ledger does not force the locked amount to equal the quoted net. The binding is the hash in the funding transaction plus the app refusing to lock on a mismatch. A small contract would enforce it on chain.