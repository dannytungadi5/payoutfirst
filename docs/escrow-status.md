# What `status()` answers, and why the site reads `payment_view()`

`status(id)` in `contracts/escrow/src/lib.rs:575-584` reports the settlement state of a payment and
nothing else: `CLAIMED` if it was claimed, `RECLAIMED` if the sender took it back, `LOCKED` otherwise.
It does not read the deadline, so a payment whose deadline has passed still answers `LOCKED`.

`payment_view(id)` answers with the payment's whole record, including `expiry`, and it is what carries
the expiry verdict. A payment past its deadline is `EXPIRED` there while `status()` still says
`LOCKED`. The two are not in conflict about the money: nothing has settled in either case, and a
`LOCKED` payment past its deadline can only be reclaimed by its sender.

The site reads `payment_view()`, through `scripts/verify_receipt.py` and the pages that show a
payment, because it needs the deadline to tell a reader what can still happen. The judge walkthrough's
floor case and the pilot page's payment 5 both depend on that reading: payment 5 was reclaimed after
its deadline passed.

`status()` keeps its behaviour. The escrow wasm deployed at
`CA7HPFOADHANYKL2W5KWGRD57VMRAATDMWA4SNM77UCS6R54ZTUMQWMP` was not rebuilt from this tree (see
[contract-provenance.md](contract-provenance.md)), so changing the source to make `status()` consider
the deadline would move this tree further from the artifact that runs, and deploying a new escrow
before a submission would replace every contract id, evidence file and receipt on the site. A reader
who needs the expiry verdict reads `payment_view()`, which is the call that has it.
