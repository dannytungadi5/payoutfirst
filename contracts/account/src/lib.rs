#![no_std]

//! PayoutFirst recipient smart account.
//!
//! The account is a custom account. Its `__check_auth` does two things at once: it verifies a
//! WebAuthn/passkey P-256 assertion over the authorization payload, and it applies the payout
//! policy to the claim that assertion is authorising.
//!
//! Why the policy lives in `__check_auth` rather than in an entry point of the account: Soroban
//! treats `require_auth` for the contract that is currently executing as already satisfied, so an
//! entry point on the account itself can never be gated by the account's own passkey. The passkey
//! can only guard calls the account is not the invoker of, which is exactly the shape of a claim:
//! the escrow requires the recipient's authorisation, the recipient is this account, and the
//! authorisation is a passkey-signed auth entry. That entry is what runs this code.
//!
//! A payout is one transaction. The escrow pays the destination that was locked at lock time, and
//! it refuses the claim unless the destination, quote hash, net, fee and expiry carried by
//! `claim_to` match what it stored. The account checks the same call before authorising it: the
//! destination must be on the allowlist, the net must fit the period limit, and the whole quote is
//! recorded on the account so the payout can be audited afterwards. The relayer submits the
//! transaction and pays the fee; the account itself needs no XLM.

use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    Val,
    contract, contracterror, contractimpl, contracttype,
    crypto::Hash,
    Address, Bytes, BytesN, Env, MuxedAddress, Symbol, TryFromVal, Vec,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    /// The destination is not on the account's allowlist.
    DestinationNotAllowed = 3,
    /// This payout would take the account over its limit for the current period.
    PeriodLimitExceeded = 4,
    /// clientDataJSON was not a WebAuthn get assertion for this origin.
    BadClientData = 5,
    /// The WebAuthn challenge did not match the authorization payload.
    BadChallenge = 6,
    /// authenticatorData did not belong to this relying party.
    RpIdMismatch = 7,
    /// authenticatorData was too short to carry an rpIdHash.
    BadAuthenticatorData = 8,
    /// The account authorises nothing but the escrow's claim_to.
    UnsupportedContext = 9,
    /// The period length must be greater than zero.
    BadPeriod = 10,
    /// The claim did not carry the arguments a locked payment needs.
    BadClaimArgs = 11,
}

/// What the passkey last authorised: the payment, where its money goes, and the quoted net and fee.
/// Written inside `__check_auth`, so it can only be written by a valid passkey assertion.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Receipt {
    pub payment_id: u64,
    pub destination: Address,
    pub net: i128,
    pub fee: i128,
    pub quote_hash: BytesN<32>,
    pub expiry: u64,
    pub ledger_time: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Period {
    pub started_at: u64,
    pub spent: i128,
}

/// The passkey's assertion over the authorization payload.
/// Basis points in one whole. Payout legs are expressed in bps of the net being settled.
pub const BPS_DENOM: u32 = 10_000;

/// One payout path, as the escrow carries it: where the money goes and its share of the net.
/// The account decodes the same shape the escrow uses, so it can hold every destination to its own
/// allowlist before it authorises a settlement.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Leg {
    pub to: Address,
    pub bps: u32,
    /// The least this leg is allowed to receive, as the escrow records it.
    pub min_net: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PasskeySignature {
    pub authenticator_data: Bytes,
    pub client_data_json: Bytes,
    pub signature: BytesN<64>,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Signer,
    RpIdHash,
    Origin,
    Escrow,
    Allowlist,
    Limit,
    PeriodLen,
    Period,
    Receipt,
    /// This account's own address, written by the constructor. The policy needs it to tell
    /// whether the account is the recipient of a lock or the sender of one.
    SelfAddress,
    /// The code of the last error this account returned from its auth check, 0 for none. The host
    /// reports every auth failure the same way, so this is the only way to read the reason back.
    LastAuthError,
}

#[contract]
pub struct PayoutAccount;

#[contractimpl]
impl PayoutAccount {
    /// One-time setup, run inside the deploy transaction itself.
    ///
    /// The passkey key, the escrow this account settles against and its payout policy all land in
    /// the same ledger entry as the contract code. There is no window between a deploy and a
    /// setup call in which the account exists without its signer and anyone can claim it.
    #[allow(clippy::too_many_arguments)]
    pub fn __constructor(
        env: Env,
        signer: BytesN<65>,
        rp_id_hash: BytesN<32>,
        origin: Bytes,
        escrow: Address,
        allowlist: Vec<Address>,
        limit: i128,
        period_len: u64,
    ) {
        // A contract can only be constructed once on chain. The guard keeps a re-registration in
        // a test from quietly replacing the signer of a live account.
        if env.storage().instance().has(&DataKey::Signer) {
            soroban_sdk::panic_with_error!(&env, Error::AlreadyInitialized);
        }
        if period_len == 0 {
            soroban_sdk::panic_with_error!(&env, Error::BadPeriod);
        }
        env.storage()
            .instance()
            .set(&DataKey::SelfAddress, &env.current_contract_address());
        env.storage().instance().set(&DataKey::Signer, &signer);
        env.storage().instance().set(&DataKey::RpIdHash, &rp_id_hash);
        env.storage().instance().set(&DataKey::Origin, &origin);
        env.storage().instance().set(&DataKey::Escrow, &escrow);
        env.storage().instance().set(&DataKey::Allowlist, &allowlist);
        env.storage().instance().set(&DataKey::Limit, &limit);
        env.storage().instance().set(&DataKey::PeriodLen, &period_len);
        env.storage()
            .instance()
            .set(&DataKey::Period, &Period { started_at: env.ledger().timestamp(), spent: 0 });
    }

    /// The digest the account verifies the passkey signature over, so a client can check it
    /// builds the same bytes: sha256(authenticatorData || sha256(clientDataJSON)).
    pub fn digest_of(env: Env, authenticator_data: Bytes, client_data_json: Bytes) -> BytesN<32> {
        let client_data_hash: Bytes = env.crypto().sha256(&client_data_json).into();
        let mut signed = authenticator_data;
        signed.append(&client_data_hash);
        env.crypto().sha256(&signed).into()
    }

    pub fn signer(env: Env) -> BytesN<65> {
        env.storage().instance().get(&DataKey::Signer).unwrap()
    }

    pub fn rp_id_hash(env: Env) -> BytesN<32> {
        env.storage().instance().get(&DataKey::RpIdHash).unwrap()
    }

    pub fn origin(env: Env) -> Bytes {
        env.storage().instance().get(&DataKey::Origin).unwrap()
    }

    pub fn escrow(env: Env) -> Address {
        env.storage().instance().get(&DataKey::Escrow).unwrap()
    }

    pub fn allowlist(env: Env) -> Vec<Address> {
        env.storage().instance().get(&DataKey::Allowlist).unwrap()
    }

    pub fn limit(env: Env) -> i128 {
        env.storage().instance().get(&DataKey::Limit).unwrap()
    }

    pub fn period_len(env: Env) -> u64 {
        env.storage().instance().get(&DataKey::PeriodLen).unwrap()
    }

    pub fn period(env: Env) -> Period {
        env.storage().instance().get(&DataKey::Period).unwrap()
    }

    /// The code the last auth check wrote: 0 when it accepted, otherwise the error it returned. A
    /// refused auth check is rolled back with the rest of its transaction, so a refusal does not
    /// survive to be read here; what this returns is the last code a settled transaction kept, and
    /// the reason a call was refused is read from the simulation's diagnostic events instead.
    pub fn last_auth_error(env: Env) -> u32 {
        env.storage()
            .instance()
            .get(&DataKey::LastAuthError)
            .unwrap_or(0u32)
    }

    pub fn last_receipt(env: Env) -> Option<Receipt> {
        env.storage().persistent().get(&DataKey::Receipt)
    }
}

#[contractimpl]
impl CustomAccountInterface for PayoutAccount {
    type Signature = PasskeySignature;
    type Error = Error;

    fn __check_auth(
        env: Env,
        signature_payload: Hash<32>,
        signature: PasskeySignature,
        auth_contexts: Vec<Context>,
    ) -> Result<(), Error> {
        // The host turns every failure from this function into the same auth error, so the exact
        // reason is written where it can be read back with `last_auth_error`.
        let outcome = check_auth(env.clone(), signature_payload.into(), signature, auth_contexts);
        let code = match &outcome {
            Ok(()) => 0u32,
            Err(error) => *error as u32,
        };
        env.storage().instance().set(&DataKey::LastAuthError, &code);
        outcome
    }
}

fn check_auth(
    env: Env,
    payload: [u8; 32],
    signature: PasskeySignature,
    auth_contexts: Vec<Context>,
) -> Result<(), Error> {
        let signer: BytesN<65> = env
            .storage()
            .instance()
            .get(&DataKey::Signer)
            .ok_or(Error::NotInitialized)?;
        let rp_id_hash: BytesN<32> = env
            .storage()
            .instance()
            .get(&DataKey::RpIdHash)
            .ok_or(Error::NotInitialized)?;
        let origin: Bytes = env
            .storage()
            .instance()
            .get(&DataKey::Origin)
            .ok_or(Error::NotInitialized)?;

        // 1. The assertion must come from this relying party.
        let auth_data = signature.authenticator_data.clone();
        if auth_data.len() < 37 {
            return Err(Error::BadAuthenticatorData);
        }
        let mut rp_from_assertion = [0u8; 32];
        let mut i: u32 = 0;
        while i < 32 {
            rp_from_assertion[i as usize] = auth_data.get(i).ok_or(Error::BadAuthenticatorData)?;
            i += 1;
        }
        if BytesN::from_array(&env, &rp_from_assertion) != rp_id_hash {
            return Err(Error::RpIdMismatch);
        }

        // 2. clientDataJSON: a get assertion, for this origin, over this exact payload.
        let client_data = signature.client_data_json.clone();
        if !contains(&client_data, &Bytes::from_slice(&env, b"\"type\":\"webauthn.get\"")) {
            return Err(Error::BadClientData);
        }
        let mut origin_needle = Bytes::from_slice(&env, b"\"origin\":\"");
        origin_needle.append(&origin);
        origin_needle.append(&Bytes::from_slice(&env, b"\""));
        if !contains(&client_data, &origin_needle) {
            return Err(Error::BadClientData);
        }
        // A cross-origin assertion, or one made for another top-level site, is refused: the policy
        // belongs to this origin and nowhere else.
        if !contains(&client_data, &Bytes::from_slice(&env, b"\"crossOrigin\":false")) {
            return Err(Error::BadClientData);
        }
        if contains(&client_data, &Bytes::from_slice(&env, b"\"topOrigin\":\"")) {
            let mut top_needle = Bytes::from_slice(&env, b"\"topOrigin\":\"");
            top_needle.append(&origin);
            top_needle.append(&Bytes::from_slice(&env, b"\""));
            if !contains(&client_data, &top_needle) {
                return Err(Error::BadClientData);
            }
        }
        let mut challenge_needle = Bytes::from_slice(&env, b"\"challenge\":\"");
        challenge_needle.append(&b64url(&env, &BytesN::from_array(&env, &payload)));
        challenge_needle.append(&Bytes::from_slice(&env, b"\""));
        if !contains(&client_data, &challenge_needle) {
            return Err(Error::BadChallenge);
        }

        // 3. P-256 over sha256(authenticatorData || sha256(clientDataJSON)).
        let client_data_hash: Bytes = env.crypto().sha256(&client_data).into();
        let mut signed = auth_data.clone();
        signed.append(&client_data_hash);
        let digest = env.crypto().sha256(&signed);
        env.crypto()
            .secp256r1_verify(&signer, &digest, &signature.signature);

        // 4. The policy, applied to every call this assertion authorises.
        let escrow: Address = env
            .storage()
            .instance()
            .get(&DataKey::Escrow)
            .ok_or(Error::NotInitialized)?;
        let allowlist: Vec<Address> = env
            .storage()
            .instance()
            .get(&DataKey::Allowlist)
            .ok_or(Error::NotInitialized)?;
        let limit: i128 = env
            .storage()
            .instance()
            .get(&DataKey::Limit)
            .ok_or(Error::NotInitialized)?;
        let period_len: u64 = env
            .storage()
            .instance()
            .get(&DataKey::PeriodLen)
            .ok_or(Error::NotInitialized)?;
        apply_policy(&env, &auth_contexts, &escrow, &allowlist, limit, period_len)
}

/// The account's payout policy, applied to every call the passkey assertion authorises.
///
/// Two calls on the escrow are allowed, and nothing else:
///
/// - `lock`, where this account is the recipient co-signing the quote it will later settle. Every
///   payout leg must be on the allowlist. Nothing is spent from the period budget here: at lock
///   time the sender pays and the account receives nothing.
/// - `claim_to`, the single settlement path. The destination and every payout leg must be on the
///   allowlist, and the net being settled counts against the period limit.
fn apply_policy(
    env: &Env,
    auth_contexts: &Vec<Context>,
    escrow: &Address,
    allowlist: &Vec<Address>,
    limit: i128,
    period_len: u64,
) -> Result<(), Error> {
    let lock = Symbol::new(env, "lock");
    let claim_to = Symbol::new(env, "claim_to");
    let mut outgoing: i128 = 0;
    let mut authorized = 0u32;
    let mut receipt: Option<Receipt> = None;

    for context in auth_contexts.iter() {
        match context {
            Context::Contract(call) => {
                if call.contract != *escrow {
                    return Err(Error::UnsupportedContext);
                }
                if call.fn_name == lock {
                    // lock(sender, recipient, token, net_amount, route, quote_hash, deadline,
                    //      legs, dest, floor, payout_id)
                    if call.args.len() < 11 {
                        return Err(Error::BadClaimArgs);
                    }
                    // This account may only co-sign a lock as the recipient. If it were allowed to
                    // sign as the sender, funds would leave the account without the period budget
                    // ever being charged, which is exactly the limit the policy exists to hold.
                    let recipient = Address::try_from_val(env, &call.args.get(1).unwrap())
                        .map_err(|_| Error::BadClaimArgs)?;
                    let me: Address = env
                        .storage()
                        .instance()
                        .get(&DataKey::SelfAddress)
                        .ok_or(Error::NotInitialized)?;
                    if recipient != me {
                        return Err(Error::UnsupportedContext);
                    }
                    let net_amount = i128::try_from_val(env, &call.args.get(3).unwrap())
                        .map_err(|_| Error::BadClaimArgs)?;
                    if net_amount <= 0 {
                        return Err(Error::BadClaimArgs);
                    }
                    let legs = Vec::<Leg>::try_from_val(env, &call.args.get(7).unwrap())
                        .map_err(|_| Error::BadClaimArgs)?;
                    check_legs(&legs, allowlist)?;
                    // The destination the payment is locked to is held to the allowlist as well,
                    // not only the legs: a lock that pays somewhere else is refused here.
                    let dest = MuxedAddress::try_from_val(env, &call.args.get(8).unwrap())
                        .map_err(|_| Error::BadClaimArgs)?;
                    if !allowed(&dest.address(), allowlist) {
                        return Err(Error::DestinationNotAllowed);
                    }
                    // The floor this account co-signs has to be a real floor, and the payment has
                    // to be able to meet it: the account refuses to sign a lock whose net is
                    // below the floor it is being asked to accept.
                    let floor = i128::try_from_val(env, &call.args.get(9).unwrap())
                        .map_err(|_| Error::BadClaimArgs)?;
                    if floor < 0 || net_amount < floor {
                        return Err(Error::BadClaimArgs);
                    }
                    let payout_id = u64::try_from_val(env, &call.args.get(10).unwrap())
                        .map_err(|_| Error::BadClaimArgs)?;
                    if payout_id == 0 {
                        return Err(Error::BadClaimArgs);
                    }
                    authorized += 1;
                } else if call.fn_name == claim_to {
                    // claim_to(id, to, quote_hash, net, fee, expiry, legs, token, payout_id). The
                    // account holds the destination and every leg to its own allowlist before it
                    // authorises the settlement.
                    if call.args.len() < 9 {
                        return Err(Error::BadClaimArgs);
                    }
                    let id = u64::try_from_val(env, &call.args.get(0).unwrap())
                        .map_err(|_| Error::BadClaimArgs)?;
                    let to = MuxedAddress::try_from_val(env, &call.args.get(1).unwrap())
                        .map_err(|_| Error::BadClaimArgs)?;
                    let quote_hash = BytesN::<32>::try_from_val(env, &call.args.get(2).unwrap())
                        .map_err(|_| Error::BadClaimArgs)?;
                    let net = i128::try_from_val(env, &call.args.get(3).unwrap())
                        .map_err(|_| Error::BadClaimArgs)?;
                    let fee = i128::try_from_val(env, &call.args.get(4).unwrap())
                        .map_err(|_| Error::BadClaimArgs)?;
                    let expiry = u64::try_from_val(env, &call.args.get(5).unwrap())
                        .map_err(|_| Error::BadClaimArgs)?;
                    let legs = Vec::<Leg>::try_from_val(env, &call.args.get(6).unwrap())
                        .map_err(|_| Error::BadClaimArgs)?;
                    let payout_id = u64::try_from_val(env, &call.args.get(8).unwrap())
                        .map_err(|_| Error::BadClaimArgs)?;
                    if net <= 0 || fee < 0 || payout_id == 0 {
                        return Err(Error::BadClaimArgs);
                    }
                    // The escrow settles the destination and the legs it locked. The account holds
                    // the same two to its own allowlist before it authorises the settlement.
                    let destination = to.address();
                    if !allowed(&destination, allowlist) {
                        return Err(Error::DestinationNotAllowed);
                    }
                    check_legs(&legs, allowlist)?;
                    outgoing = match outgoing.checked_add(net) {
                        Some(total) => total,
                        None => return Err(Error::BadClaimArgs),
                    };
                    authorized += 1;
                    receipt = Some(Receipt {
                        payment_id: id,
                        destination,
                        net,
                        fee,
                        quote_hash,
                        expiry,
                        ledger_time: env.ledger().timestamp(),
                    });
                } else {
                    return Err(Error::UnsupportedContext);
                }
            }
            _ => return Err(Error::UnsupportedContext),
        }
    }
    if authorized == 0 {
        return Err(Error::UnsupportedContext);
    }

    // The per-period counter, reset on ledger time.
    let now = env.ledger().timestamp();
    let mut period: Period = env
        .storage()
        .instance()
        .get(&DataKey::Period)
        .unwrap_or(Period { started_at: now, spent: 0 });
    if now >= period.started_at + period_len {
        period = Period { started_at: now, spent: 0 };
    }
    // Checked: a caller cannot pick a net that overflows the period counter past the limit.
    let spent = match period.spent.checked_add(outgoing) {
        Some(total) => total,
        None => return Err(Error::BadClaimArgs),
    };
    if spent > limit {
        return Err(Error::PeriodLimitExceeded);
    }
    period.spent = spent;
    env.storage().instance().set(&DataKey::Period, &period);

    // Keep the quote that was authorised, so the payout can be audited from the account.
    if let Some(receipt) = receipt {
        env.storage().persistent().set(&DataKey::Receipt, &receipt);
    }

    Ok(())
}

/// Every leg must be a payout this account allows: a destination on the allowlist, and shares that
/// add up to exactly one whole.
fn check_legs(legs: &Vec<Leg>, allowlist: &Vec<Address>) -> Result<(), Error> {
    if legs.is_empty() {
        return Err(Error::BadClaimArgs);
    }
    let mut total_bps: u32 = 0;
    for leg in legs.iter() {
        total_bps = match total_bps.checked_add(leg.bps) {
            Some(sum) => sum,
            None => return Err(Error::BadClaimArgs),
        };
        if !allowed(&leg.to, allowlist) {
            return Err(Error::DestinationNotAllowed);
        }
    }
    if total_bps != BPS_DENOM {
        return Err(Error::BadClaimArgs);
    }
    Ok(())
}

fn allowed(destination: &Address, allowlist: &Vec<Address>) -> bool {
    for entry in allowlist.iter() {
        if entry == *destination {
            return true;
        }
    }
    false
}

/// base64url without padding for a 32-byte digest: 43 characters.
fn b64url(env: &Env, input: &BytesN<32>) -> Bytes {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let src = input.to_array();
    let mut out = [0u8; 43];
    let mut i: usize = 0;
    let mut o: usize = 0;
    while i + 3 <= 32 {
        let b0 = src[i];
        let b1 = src[i + 1];
        let b2 = src[i + 2];
        out[o] = T[(b0 >> 2) as usize];
        out[o + 1] = T[((((b0 & 0x03) << 4) | (b1 >> 4)) & 0x3f) as usize];
        out[o + 2] = T[((((b1 & 0x0f) << 2) | (b2 >> 6)) & 0x3f) as usize];
        out[o + 3] = T[(b2 & 0x3f) as usize];
        i += 3;
        o += 4;
    }
    let b0 = src[30];
    let b1 = src[31];
    out[40] = T[(b0 >> 2) as usize];
    out[41] = T[((((b0 & 0x03) << 4) | (b1 >> 4)) & 0x3f) as usize];
    out[42] = T[((b1 & 0x0f) << 2) as usize];
    Bytes::from_slice(env, &out)
}

fn contains(hay: &Bytes, needle: &Bytes) -> bool {
    let hl = hay.len();
    let nl = needle.len();
    if nl == 0 || nl > hl {
        return false;
    }
    let mut i: u32 = 0;
    while i + nl <= hl {
        let mut j: u32 = 0;
        let mut ok = true;
        while j < nl {
            if hay.get_unchecked(i + j) != needle.get_unchecked(j) {
                ok = false;
                break;
            }
            j += 1;
        }
        if ok {
            return true;
        }
        i += 1;
    }
    false
}

#[cfg(test)]
mod test;
