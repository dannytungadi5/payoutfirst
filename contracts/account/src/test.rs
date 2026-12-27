#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::{
    auth::ContractContext,
    testutils::{Address as _, Ledger as _, MuxedAddress as _},
    symbol_short, Address, Bytes, BytesN, Env, IntoVal, MuxedAddress, Symbol, Val, Vec,
};
use std::boxed::Box;

// A real WebAuthn assertion for this account's relying party, generated once and pinned here.
// The key is throwaway test material: it signs nothing outside this test module.
const TEST_SIGNER: [u8; 65] = [4, 6, 168, 170, 221, 232, 232, 204, 68, 32, 253, 246, 110, 0, 69, 152, 33, 228, 254, 168, 6, 142, 4, 106, 36, 23, 46, 143, 60, 107, 182, 202, 60, 44, 64, 52, 43, 14, 217, 136, 232, 92, 139, 216, 86, 61, 146, 26, 207, 58, 65, 202, 30, 202, 151, 181, 243, 97, 162, 22, 45, 152, 190, 235, 198];
const TEST_SIGNATURE: [u8; 64] = [37, 243, 251, 201, 163, 115, 108, 95, 33, 28, 175, 181, 101, 7, 33, 77, 246, 91, 133, 19, 165, 199, 126, 223, 191, 62, 48, 185, 11, 70, 99, 84, 2, 144, 154, 72, 107, 143, 88, 214, 165, 108, 122, 80, 73, 65, 251, 145, 125, 116, 197, 79, 44, 168, 203, 96, 214, 102, 247, 153, 152, 205, 153, 46];
const TEST_AUTH_DATA: [u8; 37] = [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 5, 0, 0, 0, 1];
const TEST_CLIENT_DATA: &[u8] = b"{\"type\":\"webauthn.get\",\"challenge\":\"CQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQk\",\"origin\":\"https://payoutfirst.test\",\"crossOrigin\":false}";
const TEST_PAYLOAD: [u8; 32] = [9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9];


struct Account {
    env: Env,
    client: PayoutAccountClient<'static>,
    address: Address,
    escrow: Address,
    allowlist: Vec<Address>,
    limit: i128,
    period_len: u64,
    signer: BytesN<65>,
}

fn bytes32(env: &Env, seed: u8) -> BytesN<32> {
    BytesN::from_array(env, &[seed; 32])
}

fn setup() -> Account {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|li| li.timestamp = 1_000_000);
    let escrow = Address::generate(&env);
    let mut allowlist = Vec::new(&env);
    allowlist.push_back(Address::generate(&env));
    allowlist.push_back(Address::generate(&env));
    let signer = BytesN::from_array(&env, &[7u8; 65]);
    let origin = Bytes::from_slice(&env, b"https://payoutfirst.test");
    let limit = 500_0000000i128;
    let period_len = 86_400u64;
    let address = env.register(
        PayoutAccount,
        PayoutAccountArgs::__constructor(
            &signer,
            &bytes32(&env, 3),
            &origin,
            &escrow,
            &allowlist,
            &limit,
            &period_len,
        ),
    );
    let client = PayoutAccountClient::new(&env, &address);
    Account { env, client, address, escrow, allowlist, limit, period_len, signer }
}

fn legs_to(env: &Env, to: &Address) -> Vec<Leg> {
    let mut legs = Vec::new(env);
    legs.push_back(Leg { to: to.clone(), bps: 10_000, min_net: 0 });
    legs
}

fn split_legs(env: &Env, first: &Address, second: &Address) -> Vec<Leg> {
    let mut legs = Vec::new(env);
    legs.push_back(Leg { to: first.clone(), bps: 9_500, min_net: 0 });
    legs.push_back(Leg { to: second.clone(), bps: 500, min_net: 0 });
    legs
}

fn one_context(env: &Env, context: Context) -> Vec<Context> {
    let mut contexts = Vec::new(env);
    contexts.push_back(context);
    contexts
}

fn args(env: &Env, values: &[Val]) -> Vec<Val> {
    let mut out = Vec::new(env);
    for value in values {
        out.push_back(value.clone());
    }
    out
}

fn claim_context(
    a: &Account,
    id: u64,
    to: &MuxedAddress,
    seed: u8,
    net: i128,
    fee: i128,
    expiry: u64,
    legs: &Vec<Leg>,
) -> Context {
    let payout_id = 1_000 + id;
    let _ = legs;
    let env = &a.env;
    Context::Contract(ContractContext {
        contract: a.escrow.clone(),
        fn_name: Symbol::new(env, "claim_to"),
        args: args(
            env,
            &[
                id.into_val(env),
                to.clone().into_val(env),
                bytes32(env, seed).into_val(env),
                net.into_val(env),
                fee.into_val(env),
                expiry.into_val(env),
                legs.clone().into_val(env),
                Address::generate(env).into_val(env),
                payout_id.into_val(env),
            ],
        ),
    })
}

fn lock_context(
    a: &Account,
    legs: &Vec<Leg>,
    net: i128,
    to: &MuxedAddress,
    sender: &Address,
    recipient: &Address,
) -> Context {
    let env = &a.env;
    Context::Contract(ContractContext {
        contract: a.escrow.clone(),
        fn_name: Symbol::new(env, "lock"),
        args: args(
            env,
            &[
                sender.clone().into_val(env),
                recipient.clone().into_val(env),
                Address::generate(env).into_val(env),
                net.into_val(env),
                symbol_short!("bank").into_val(env),
                bytes32(env, 9).into_val(env),
                1_000_600u64.into_val(env),
                legs.clone().into_val(env),
                to.clone().into_val(env),
                0i128.into_val(env),
                (1_000 + net as u64).into_val(env),
            ],
        ),
    })
}

fn apply(a: &Account, contexts: &Vec<Context>) -> Result<(), Error> {
    let escrow = a.escrow.clone();
    let allowlist = a.allowlist.clone();
    let (limit, period_len) = (a.limit, a.period_len);
    a.env.as_contract(&a.address, || {
        apply_policy(&a.env, contexts, &escrow, &allowlist, limit, period_len)
    })
}

#[test]
fn deploy_installs_the_signer_and_the_policy_in_one_step() {
    let a = setup();
    // Immediately after deploy, with no second call, the account already has its signer and the
    // policy it will enforce. There is no state in which the account is live and unowned.
    assert_eq!(a.client.signer(), a.signer);
    assert_eq!(a.client.rp_id_hash(), bytes32(&a.env, 3));
    assert_eq!(a.client.escrow(), a.escrow);
    assert_eq!(a.client.allowlist(), a.allowlist);
    assert_eq!(a.client.limit(), a.limit);
    assert_eq!(a.client.period_len(), a.period_len);
    assert_eq!(a.client.period().spent, 0);
    assert_eq!(a.client.period().started_at, 1_000_000);
    assert_eq!(a.client.last_receipt(), None);
}

#[test]
fn deploy_without_a_signer_is_refused() {
    let env = Env::default();
    env.mock_all_auths();
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(|_| {}));
    // A deploy that carries no constructor arguments cannot produce a live account: the signer is
    // part of the deploy itself, not a follow-up call.
    let without_args = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        env.register(PayoutAccount, ())
    }));
    std::panic::set_hook(previous);
    assert!(without_args.is_err());
}

#[test]
fn deploy_with_a_zero_period_is_refused() {
    let env = Env::default();
    env.mock_all_auths();
    let escrow = Address::generate(&env);
    let mut allowlist = Vec::new(&env);
    allowlist.push_back(Address::generate(&env));
    let signer = BytesN::from_array(&env, &[7u8; 65]);
    let origin = Bytes::from_slice(&env, b"https://payoutfirst.test");
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(|_| {}));
    let bad_period = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        env.register(
            PayoutAccount,
            PayoutAccountArgs::__constructor(
                &signer,
                &bytes32(&env, 3),
                &origin,
                &escrow,
                &allowlist,
                &1_000_0000000i128,
                &0u64,
            ),
        )
    }));
    std::panic::set_hook(previous);
    assert!(bad_period.is_err());
}

#[test]
fn policy_allows_a_valid_settlement() {
    let a = setup();
    let destination = a.allowlist.get(0).unwrap();
    let to = MuxedAddress::from(destination.clone());
    let legs = legs_to(&a.env, &destination);
    let net = 1_000_000_000i128;
    let contexts = one_context(&a.env, claim_context(&a, 7, &to, 1, net, 25_000_000, 1_002_000, &legs));

    assert_eq!(apply(&a, &contexts), Ok(()));
    // The settlement counted against the period and was recorded on the account.
    assert_eq!(a.client.period().spent, net);
    let receipt = a.client.last_receipt().unwrap();
    assert_eq!(receipt.payment_id, 7);
    assert_eq!(receipt.destination, destination);
    assert_eq!(receipt.net, net);
    assert_eq!(receipt.fee, 25_000_000);
    assert_eq!(receipt.expiry, 1_002_000);
}

#[test]
fn policy_allows_a_split_settlement_across_allowlisted_destinations() {
    let a = setup();
    let first = a.allowlist.get(0).unwrap();
    let second = a.allowlist.get(1).unwrap();
    let to = MuxedAddress::from(first.clone());
    let legs = split_legs(&a.env, &first, &second);
    let net = 2_000_000_000i128;
    let contexts = one_context(&a.env, claim_context(&a, 8, &to, 2, net, 18_000_000, 1_002_000, &legs));

    assert_eq!(apply(&a, &contexts), Ok(()));
    assert_eq!(a.client.period().spent, net);
}

#[test]
fn policy_refuses_a_destination_outside_the_allowlist() {
    let a = setup();
    let allowed = a.allowlist.get(0).unwrap();
    let stranger = Address::generate(&a.env);
    let to = MuxedAddress::from(stranger);
    let legs = legs_to(&a.env, &allowed);
    let contexts =
        one_context(&a.env, claim_context(&a, 9, &to, 3, 1_000_000_000, 0, 1_002_000, &legs));

    assert_eq!(apply(&a, &contexts), Err(Error::DestinationNotAllowed));
    assert_eq!(a.client.period().spent, 0);
}

#[test]
fn policy_refuses_a_settlement_to_a_destination_outside_the_allowlist() {
    let a = setup();
    let allowed = a.allowlist.get(0).unwrap();
    let stranger = Address::generate(&a.env);
    // The co-signed settlement names a destination the account never allowed. The legs are not in
    // the co-signature: the escrow pays only the legs it locked, and every one of them was held to
    // this allowlist at lock time.
    let to = MuxedAddress::from(stranger);
    let legs = split_legs(&a.env, &allowed, &allowed);
    let contexts =
        one_context(&a.env, claim_context(&a, 10, &to, 4, 1_000_000_000, 0, 1_002_000, &legs));

    assert_eq!(apply(&a, &contexts), Err(Error::DestinationNotAllowed));
    assert_eq!(a.client.period().spent, 0);
}

#[test]
fn policy_refuses_a_settlement_above_the_limit() {
    let a = setup();
    let destination = a.allowlist.get(0).unwrap();
    let to = MuxedAddress::from(destination.clone());
    let legs = legs_to(&a.env, &destination);
    let over = a.limit + 1;
    let contexts = one_context(&a.env, claim_context(&a, 11, &to, 5, over, 0, 1_002_000, &legs));

    assert_eq!(apply(&a, &contexts), Err(Error::PeriodLimitExceeded));
    assert_eq!(a.client.period().spent, 0);
}

#[test]
fn spending_resets_in_a_new_period() {
    let a = setup();
    let destination = a.allowlist.get(0).unwrap();
    let to = MuxedAddress::from(destination.clone());
    let legs = legs_to(&a.env, &destination);
    let net = a.limit - 1;

    // Spend almost the whole limit in the first period.
    let first = one_context(&a.env, claim_context(&a, 12, &to, 6, net, 0, 1_002_000, &legs));
    assert_eq!(apply(&a, &first), Ok(()));
    assert_eq!(a.client.period().spent, net);
    // A second settlement in the same period is refused.
    let second = one_context(&a.env, claim_context(&a, 13, &to, 6, net, 0, 1_002_000, &legs));
    assert_eq!(apply(&a, &second), Err(Error::PeriodLimitExceeded));

    // Once the period has rolled over the counter starts again.
    let started = a.client.period().started_at;
    a.env.ledger().with_mut(|li| li.timestamp = started + a.period_len);
    let third = one_context(&a.env, claim_context(&a, 14, &to, 6, net, 0, 1_002_000, &legs));
    assert_eq!(apply(&a, &third), Ok(()));
    assert_eq!(a.client.period().spent, net);
}

#[test]
fn policy_allows_the_recipient_to_cosign_a_lock() {
    let a = setup();
    let first = a.allowlist.get(0).unwrap();
    let second = a.allowlist.get(1).unwrap();
    let legs = split_legs(&a.env, &first, &second);
    let to = MuxedAddress::from(first.clone());
    let sender = Address::generate(&a.env);
    let contexts =
        one_context(&a.env, lock_context(&a, &legs, 2_000_000_000, &to, &sender, &a.address));

    assert_eq!(apply(&a, &contexts), Ok(()));
    // Locking takes nothing from the account's period budget; the sender pays.
    assert_eq!(a.client.period().spent, 0);
}

#[test]
fn policy_refuses_a_lock_that_pays_outside_the_allowlist() {
    let a = setup();
    let allowed = a.allowlist.get(0).unwrap();
    let stranger = Address::generate(&a.env);
    let legs = split_legs(&a.env, &allowed, &stranger);
    let to = MuxedAddress::from(allowed);
    let sender = Address::generate(&a.env);
    let contexts =
        one_context(&a.env, lock_context(&a, &legs, 2_000_000_000, &to, &sender, &a.address));

    assert_eq!(apply(&a, &contexts), Err(Error::DestinationNotAllowed));
}

#[test]
fn policy_refuses_any_other_contract() {
    let a = setup();
    let destination = a.allowlist.get(0).unwrap();
    let to = MuxedAddress::from(destination.clone());
    let legs = legs_to(&a.env, &destination);
    let mut context = claim_context(&a, 15, &to, 7, 1_000_000_000, 0, 1_002_000, &legs);
    // The same call, aimed at a different contract, is not something this account authorises.
    if let Context::Contract(ref mut call) = context {
        call.contract = Address::generate(&a.env);
    }
    let contexts = one_context(&a.env, context);

    assert_eq!(apply(&a, &contexts), Err(Error::UnsupportedContext));
}

#[test]
fn policy_refuses_a_lock_where_the_account_is_the_sender() {
    let a = setup();
    let first = a.allowlist.get(0).unwrap();
    let second = a.allowlist.get(1).unwrap();
    let legs = split_legs(&a.env, &first, &second);
    let to = MuxedAddress::from(first.clone());
    // The account itself signs as the sender and a stranger is the recipient. The token would
    // leave the account without ever touching the period budget, so the policy refuses it.
    let contexts =
        one_context(&a.env, lock_context(&a, &legs, 2_000_000_000, &to, &a.address, &second));

    assert_eq!(apply(&a, &contexts), Err(Error::UnsupportedContext));
    assert_eq!(a.client.period().spent, 0);
}

/// Register an account whose stored signer is the P-256 key the pinned assertion was made with,
/// so `__check_auth` can be exercised against a signature that really verifies.
fn setup_with_real_signer() -> Account {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|li| li.timestamp = 1_000_000);
    let escrow = Address::generate(&env);
    let mut allowlist = Vec::new(&env);
    allowlist.push_back(Address::generate(&env));
    allowlist.push_back(Address::generate(&env));
    let signer = BytesN::from_array(&env, &TEST_SIGNER);
    let origin = Bytes::from_slice(&env, b"https://payoutfirst.test");
    let limit = 500_0000000i128;
    let period_len = 86_400u64;
    let address = env.register(
        PayoutAccount,
        PayoutAccountArgs::__constructor(
            &signer,
            &bytes32(&env, 3),
            &origin,
            &escrow,
            &allowlist,
            &limit,
            &period_len,
        ),
    );
    let client = PayoutAccountClient::new(&env, &address);
    Account { env, client, address, escrow, allowlist, limit, period_len, signer }
}

fn pinned_assertion(env: &Env) -> PasskeySignature {
    PasskeySignature {
        authenticator_data: Bytes::from_slice(env, &TEST_AUTH_DATA),
        client_data_json: Bytes::from_slice(env, TEST_CLIENT_DATA),
        signature: BytesN::from_array(env, &TEST_SIGNATURE),
    }
}

fn check(a: &Account, signature: PasskeySignature, contexts: &Vec<Context>) -> Result<(), Error> {
    let env = a.env.clone();
    let address = a.address.clone();
    a.env.as_contract(&address, || check_auth(env.clone(), TEST_PAYLOAD, signature, contexts.clone()))
}

#[test]
fn a_real_passkey_assertion_authorises_a_settlement() {
    // The signature in this test is a real ECDSA P-256 signature over
    // sha256(authenticatorData || sha256(clientDataJSON)), made with the key the account stores.
    // Before this test the account suite only ever called apply_policy directly, so the WebAuthn
    // path itself was never exercised: nothing proved that a valid assertion gets past the
    // signature check and into the policy.
    let a = setup_with_real_signer();
    let destination = a.allowlist.get(0).unwrap();
    let to = MuxedAddress::from(destination.clone());
    let legs = legs_to(&a.env, &destination);
    let net = 1_000_000_000i128;
    let contexts = one_context(&a.env, claim_context(&a, 7, &to, 1, net, 25_000_000, 1_002_000, &legs));

    assert_eq!(check(&a, pinned_assertion(&a.env), &contexts), Ok(()));
    // The policy ran, so the settlement counted against the period and the receipt is the claim's.
    assert_eq!(a.client.period().spent, net);
    assert_eq!(a.client.last_receipt().unwrap().payment_id, 7);
}

#[test]
fn a_real_passkey_assertion_still_meets_the_policy() {
    // A valid signature is not a bypass: the same assertion that passes above is refused when the
    // call it authorises breaks the policy.
    let a = setup_with_real_signer();
    let allowed = a.allowlist.get(0).unwrap();
    let stranger = Address::generate(&a.env);
    let to = MuxedAddress::from(stranger);
    let legs = legs_to(&a.env, &allowed);
    let contexts = one_context(&a.env, claim_context(&a, 9, &to, 3, 1_000_000_000, 0, 1_002_000, &legs));

    assert_eq!(check(&a, pinned_assertion(&a.env), &contexts), Err(Error::DestinationNotAllowed));
    assert_eq!(a.client.period().spent, 0);
}

#[test]
fn an_assertion_for_another_challenge_is_refused() {
    // Same key, same authenticator data, but the client data names a different challenge: the
    // assertion is not about the call being authorised.
    let a = setup_with_real_signer();
    let destination = a.allowlist.get(0).unwrap();
    let to = MuxedAddress::from(destination.clone());
    let legs = legs_to(&a.env, &destination);
    let contexts = one_context(&a.env, claim_context(&a, 7, &to, 1, 1_000_000_000, 0, 1_002_000, &legs));

    let mut signature = pinned_assertion(&a.env);
    signature.client_data_json = Bytes::from_slice(
        &a.env,
        b"{\"type\":\"webauthn.get\",\"challenge\":\"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA\",\"origin\":\"https://payoutfirst.test\",\"crossOrigin\":false}",
    );
    assert_eq!(check(&a, signature, &contexts), Err(Error::BadChallenge));
}

#[test]
fn an_assertion_from_another_relying_party_is_refused() {
    let a = setup_with_real_signer();
    let destination = a.allowlist.get(0).unwrap();
    let to = MuxedAddress::from(destination.clone());
    let legs = legs_to(&a.env, &destination);
    let contexts = one_context(&a.env, claim_context(&a, 7, &to, 1, 1_000_000_000, 0, 1_002_000, &legs));

    let mut signature = pinned_assertion(&a.env);
    let mut wrong_rp = [0u8; 37];
    wrong_rp[0] = 4; // a different rpIdHash in the first 32 bytes
    wrong_rp[36] = 1;
    signature.authenticator_data = Bytes::from_slice(&a.env, &wrong_rp);
    assert_eq!(check(&a, signature, &contexts), Err(Error::RpIdMismatch));
}

#[test]
fn an_assertion_signed_by_another_key_is_refused() {
    // The pinned signature is valid for its own key only. Flipping one byte of the signature makes
    // the P-256 check fail, which is the check that makes the signer mean anything.
    let a = setup_with_real_signer();
    let destination = a.allowlist.get(0).unwrap();
    let to = MuxedAddress::from(destination.clone());
    let legs = legs_to(&a.env, &destination);
    let contexts = one_context(&a.env, claim_context(&a, 7, &to, 1, 1_000_000_000, 0, 1_002_000, &legs));

    let mut signature = pinned_assertion(&a.env);
    let mut bytes = TEST_SIGNATURE;
    bytes[10] ^= 0xff;
    signature.signature = BytesN::from_array(&a.env, &bytes);

    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(|_| {}));
    let refused = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        check(&a, signature, &contexts)
    }));
    std::panic::set_hook(previous);
    // The host refuses a bad P-256 signature; whether it surfaces as a panic or an Err, it must not
    // authorise the call.
    match refused {
        Ok(result) => assert!(result.is_err(), "a forged signature was accepted"),
        // The host refuses a bad P-256 signature by failing the call, which the test harness
        // surfaces as a panic. Either way the call was not authorised.
        Err(_) => {}
    }
}

#[test]
fn the_policy_reads_the_destination_and_ignores_the_muxed_id() {
    // The policy binds the destination address only. A muxed id on an allowlisted address passes,
    // and the receipt records the plain address: the account cannot tell which sub-account was
    // tagged. That is the limit the policy page states, asserted here so the code says it too.
    let a = setup();
    let destination = a.allowlist.get(0).unwrap();
    let to = MuxedAddress::new(destination.clone(), 424_242);
    let legs = legs_to(&a.env, &destination);
    let contexts = one_context(&a.env, claim_context(&a, 21, &to, 8, 1_000_000_000, 0, 1_002_000, &legs));

    assert_eq!(apply(&a, &contexts), Ok(()));
    let receipt = a.client.last_receipt().unwrap();
    assert_eq!(receipt.destination, destination);
    assert_eq!(a.client.period().spent, 1_000_000_000);
}

#[test]
fn the_policy_does_not_read_the_fee_the_expiry_or_the_route() {
    // The same claim passes with a fee and an expiry the policy never looks at: those are the
    // escrow's checks, not the account's. Only the destination, the legs and the net count here.
    let a = setup();
    let destination = a.allowlist.get(0).unwrap();
    let to = MuxedAddress::from(destination.clone());
    let legs = legs_to(&a.env, &destination);
    let contexts =
        one_context(&a.env, claim_context(&a, 22, &to, 9, 1_000_000_000, 999_999_999, 9_999_999, &legs));

    assert_eq!(apply(&a, &contexts), Ok(()));
    assert_eq!(a.client.last_receipt().unwrap().fee, 999_999_999);
}
