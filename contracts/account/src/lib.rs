#![no_std]

//! PayoutFirst recipient smart account.
//!
//! The account is a custom account. Its `__check_auth` does two things: it verifies a
//! WebAuthn/passkey P-256 assertion over the authorization payload, and it applies the payout
//! policy to the calls the assertion is authorising.
//!
//! Why the policy lives in `__check_auth` rather than in an entry point of the account: Soroban
//! treats `require_auth` for the contract that is currently executing as already satisfied, so an
//! entry point on the account itself can never be gated by the account's own passkey. The passkey
//! can only guard calls the account is not the invoker of. A payout has exactly that shape:
//!
//!   1. `escrow.claim_to(id, payout_address)` — the escrow requires the recipient's
//!      authorisation, the recipient is this account, so the account's passkey auth entry runs
//!      this code. Money comes in, so nothing is refused here.
//!   2. `token.transfer(account, destination, amount)` — the account authorises money going out.
//!      This is where the policy bites: the destination must be on the allowlist, and the amount
//!      must fit the account's limit for the current period, counted on ledger time.
//!
//! Those are two transactions, not one: Soroban allows a single operation per transaction, so a
//! payout is submitted as two. Each one carries its own auth entry signed by the same passkey, the
//! relayer submits both and pays both fees, and the account itself needs no XLM.

use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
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
    /// The account authorises nothing but the escrow's claim_to and the token's transfer.
    UnsupportedContext = 9,
    /// The period length must be greater than zero.
    BadPeriod = 10,
    /// A transfer was not from this account, or the amount could not be read.
    BadTransferArgs = 11,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Period {
    pub started_at: u64,
    pub spent: i128,
}

/// The passkey's assertion over the authorization payload.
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
    Token,
    Allowlist,
    Limit,
    PeriodLen,
    Period,
}

#[contract]
pub struct PayoutAccount;

#[contractimpl]
impl PayoutAccount {
    /// One-time setup. `signer` is the passkey credential's public key, uncompressed (0x04|X|Y).
    pub fn init(
        env: Env,
        signer: BytesN<65>,
        rp_id_hash: BytesN<32>,
        origin: Bytes,
        escrow: Address,
        token: Address,
        allowlist: Vec<Address>,
        limit: i128,
        period_len: u64,
    ) -> Result<(), Error> {
        if env.storage().instance().has(&DataKey::Signer) {
            return Err(Error::AlreadyInitialized);
        }
        if period_len == 0 {
            return Err(Error::BadPeriod);
        }
        env.storage().instance().set(&DataKey::Signer, &signer);
        env.storage().instance().set(&DataKey::RpIdHash, &rp_id_hash);
        env.storage().instance().set(&DataKey::Origin, &origin);
        env.storage().instance().set(&DataKey::Escrow, &escrow);
        env.storage().instance().set(&DataKey::Token, &token);
        env.storage().instance().set(&DataKey::Allowlist, &allowlist);
        env.storage().instance().set(&DataKey::Limit, &limit);
        env.storage().instance().set(&DataKey::PeriodLen, &period_len);
        env.storage()
            .instance()
            .set(&DataKey::Period, &Period { started_at: env.ledger().timestamp(), spent: 0 });
        Ok(())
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

    pub fn token(env: Env) -> Address {
        env.storage().instance().get(&DataKey::Token).unwrap()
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
        let payload: [u8; 32] = signature_payload.into();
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
        let token: Address = env
            .storage()
            .instance()
            .get(&DataKey::Token)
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
        let me = env.current_contract_address();
        let claim_to = Symbol::new(&env, "claim_to");
        let transfer = Symbol::new(&env, "transfer");

        let mut outgoing: i128 = 0;
        let mut authorized = 0u32;
        for context in auth_contexts.iter() {
            match context {
                Context::Contract(call) => {
                    if call.contract == escrow && call.fn_name == claim_to {
                        // Money coming in. Nothing to refuse.
                        authorized += 1;
                    } else if call.contract == token && call.fn_name == transfer {
                        // Money going out. This is the policy.
                        if call.args.len() < 3 {
                            return Err(Error::BadTransferArgs);
                        }
                        let from = Address::try_from_val(&env, &call.args.get(0).unwrap())
                            .map_err(|_| Error::BadTransferArgs)?;
                        if from != me {
                            return Err(Error::BadTransferArgs);
                        }
                        let to = MuxedAddress::try_from_val(&env, &call.args.get(1).unwrap())
                            .map_err(|_| Error::BadTransferArgs)?;
                        let destination = to.address();
                        let mut allowed = false;
                        for entry in allowlist.iter() {
                            if entry == destination {
                                allowed = true;
                            }
                        }
                        if !allowed {
                            return Err(Error::DestinationNotAllowed);
                        }
                        let amount = i128::try_from_val(&env, &call.args.get(2).unwrap())
                            .map_err(|_| Error::BadTransferArgs)?;
                        if amount <= 0 {
                            return Err(Error::BadTransferArgs);
                        }
                        outgoing += amount;
                        authorized += 1;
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

        // 5. The per-period counter, reset on ledger time.
        if outgoing > 0 {
            let now = env.ledger().timestamp();
            let mut period: Period = env
                .storage()
                .instance()
                .get(&DataKey::Period)
                .unwrap_or(Period { started_at: now, spent: 0 });
            if now >= period.started_at + period_len {
                period = Period { started_at: now, spent: 0 };
            }
            if period.spent + outgoing > limit {
                return Err(Error::PeriodLimitExceeded);
            }
            period.spent += outgoing;
            env.storage().instance().set(&DataKey::Period, &period);
        }

        Ok(())
    }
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
