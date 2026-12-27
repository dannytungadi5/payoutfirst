# The policy account: a reusable payout guard

`contracts/account` is a custom Stellar account whose `__check_auth` does two jobs at once: it
verifies a WebAuthn P-256 (passkey) assertion, and it applies a payout policy to the call being
authorised. It was written for PayoutFirst, but nothing in it is specific to PayoutFirst's escrow.
This page is the spec another project needs in order to reuse it, and `scripts/policy_read.py` is a
working example that reads a live account's policy from testnet.

## What it guarantees

1. **Only two calls, ever.** The policy allows exactly two functions on the escrow contract it was
   constructed with: `lock`, where the account is the recipient co-signing a quote, and `claim_to`,
   where the account receives the money. A call to any other contract, or any other function, is
   refused before the signature is even considered.
2. **The destination and every leg are on an allowlist.** `claim_to` is refused unless the
   destination and every payout leg address are in the account's allowlist, so a compromised or
   mistaken quote cannot redirect the money.
3. **A per-period limit.** The net of a `claim_to` must fit inside the account's limit for the
   current period. The period length is fixed at construction.
4. **The limit cannot be bypassed by locking.** A `lock` in which this account is the *sender* is
   refused: it would move the account's own funds through a token contract the policy does not
   allow, and it would let the account spend without the limit applying.
5. **No admin, no upgrade path.** There is no setter for the signer, the allowlist, the limit or the
   period. Changing any of them means deploying a new account.

The signer, the relying-party hash, the origin, the escrow, the allowlist, the limit and the period
length are written by the constructor inside the deploy transaction. There is no window in which the
account exists without a signer.

## What it does not do

- It does not hold or move money by itself; it authorises calls, and the escrow does the paying.
- It does not decide *which* payments are legitimate beyond the allowlist and the limit. Policy
  about who may pay the account lives in the escrow, not here.
- It does not read the user-presence and user-verification bits in `authenticatorData`. The auth check
  reads the relying-party hash, the origin, the challenge and the signature over
  `sha256(authenticatorData || sha256(clientDataJSON))`. The signature covers the whole of
  `authenticatorData`, so those bits cannot be altered after the assertion is signed, and whether an
  authenticator performed a presence check or a user verification is the authenticator's own policy on
  the client. On-chain authorisation rests on the signature, not on those flags.
- `last_auth_error()` is not a record of why a call was refused: a refused auth check is rolled back
  with the rest of its transaction, so the value stays 0. A policy refusal does surface in the
  simulation's diagnostic events; a passkey signature that fails verification does not, because it
  panics inside the crypto check.

## Constructor

```rust
pub fn __constructor(
    env: Env,
    signer: BytesN<65>,        // uncompressed P-256 public key, 0x04 || X || Y
    rp_id_hash: BytesN<32>,    // sha256 of the WebAuthn relying-party id
    origin: Bytes,             // the origin the assertion must come from
    escrow: Address,           // the only contract this account will call
    allowlist: Vec<Address>,   // destinations and leg addresses it will accept
    limit: i128,               // per-period ceiling on the net it will receive
    period_len: u64,           // seconds per period
)
```

## Reading the policy

Every one of these is a read-only contract call, no wallet and no authorisation needed:

| Function | Returns |
| --- | --- |
| `signer()` | the P-256 public key the account verifies against |
| `rp_id_hash()` | the relying-party hash the assertion must carry |
| `origin()` | the origin string the assertion must carry |
| `escrow()` | the one contract this account will call |
| `allowlist()` | the addresses it will accept as destination or leg |
| `limit()` | the per-period ceiling |
| `period_len()` | the period length in seconds |
| `period()` | the current period: what has been used and when it resets |
| `last_receipt()` | the last settlement the account authorised, if any |

## Integrating it in another project

The account is a drop-in second signer for anything that needs a policy-bound payout. In practice:

1. Deploy the account with the constructor above, pointing `escrow` at the contract that will pay it.
2. When your sender builds a lock or a claim, add the account as a required signer, exactly as you
   would add any other address.
3. Collect the assertion from the account holder's passkey, wrap it in the Soroban authorisation
   entry the network expects, and submit. The policy runs inside `__check_auth`, so a call that
   breaks the allowlist or the limit fails at simulation, before any money moves.

`scripts/policy_read.py` does step 0 for an existing account: it reads the whole policy and prints
it, so an integrator can confirm what an account will and will not authorise before pointing
anything at it. Run it with an account address:

```bash
python scripts/policy_read.py CDIOWU4LNFWTV7GT5VNUKADH47NKQYOLZEPORPDZKGX6IAQ2ZWVIJS3M
```

## Status

The account contract is live on testnet and used by the demo's recipient flow. It has not been
audited, and it has no fuzzing. It is a primitive in the sense that it is self-contained and has a
narrow interface, not in the sense that it has been adopted elsewhere: no other project uses it yet.
