#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger as _},
    token, Address, BytesN, Env, MuxedAddress, Vec,
};

struct Fixture {
    env: Env,
    client: PayoutFirstEscrowClient<'static>,
    contract: Address,
    token: Address,
    sender: Address,
    recipient: Address,
    destination: Address,
    treasury: Address,
}

fn setup() -> Fixture {
    let env = Env::default();
    env.mock_all_auths();
    let treasury = Address::generate(&env);
    let contract = env.register(PayoutFirstEscrow, PayoutFirstEscrowArgs::__constructor(&treasury));
    let client = PayoutFirstEscrowClient::new(&env, &contract);
    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let token = sac.address();
    let sender = Address::generate(&env);
    let recipient = Address::generate(&env);
    let destination = Address::generate(&env);
    token::StellarAssetClient::new(&env, &token).mint(&sender, &10_000_0000000i128);
    env.ledger().with_mut(|li| li.timestamp = 1_000_000);
    Fixture { env, client, contract, token, sender, recipient, destination, treasury }
}

fn quote(env: &Env, seed: u8) -> BytesN<32> {
    BytesN::from_array(env, &[seed; 32])
}

fn one_leg(env: &Env, to: &Address) -> Vec<Leg> {
    let mut legs = Vec::new(env);
    legs.push_back(Leg { to: to.clone(), bps: 10_000 });
    legs
}

fn lock_default(f: &Fixture, channel: &soroban_sdk::Symbol, seed: u8) -> u64 {
    f.client.lock(
        &f.sender, &f.recipient, &f.token, &2_000_000_000, channel,
        &quote(&f.env, seed), &1_000_600, &one_leg(&f.env, &f.destination),
        &MuxedAddress::from(f.destination.clone()),
    )
}

#[test]
fn the_fee_comes_from_the_channel() {
    let f = setup();
    let amount = 2_000_000_000i128; // 200.00
    assert_eq!(f.client.fee_for(&amount, &symbol_short!("bank")), 25_000_000); // 2.50
    assert_eq!(f.client.fee_for(&amount, &symbol_short!("ewallet")), 18_000_000); // 1.80
    assert_eq!(f.client.fee_for(&amount, &symbol_short!("cash")), 45_000_000); // 4.50
    assert_eq!(f.client.fee_for(&amount, &symbol_short!("usdc")), 5_000_000); // 0.50
    assert_eq!(f.client.total_for(&amount, &symbol_short!("ewallet")), 2_018_000_000); // 201.80
}

#[test]
fn an_unknown_channel_is_refused() {
    let f = setup();
    assert!(f.client.try_fee_for(&2_000_000_000i128, &symbol_short!("paypal")).is_err());
    assert!(f.client.try_lock(
        &f.sender, &f.recipient, &f.token, &2_000_000_000, &symbol_short!("paypal"),
        &quote(&f.env, 1), &1_000_600, &one_leg(&f.env, &f.destination),
        &MuxedAddress::from(f.destination.clone()),
    ).is_err());
}

#[test]
fn a_channel_fee_above_the_ceiling_is_refused() {
    let f = setup();
    // 250 bps is the ceiling and is allowed.
    f.client.set_channel_bps(&symbol_short!("bank"), &250);
    assert_eq!(f.client.channel_bps(&symbol_short!("bank")), 250);
    // Anything above it is not.
    assert!(f.client.try_set_channel_bps(&symbol_short!("bank"), &251).is_err());
    assert!(f.client.try_set_channel_bps(&symbol_short!("bank"), &300).is_err());
}

#[test]
fn lock_charges_the_channel_fee_on_top_and_records_the_destination() {
    let f = setup();
    let id = lock_default(&f, &symbol_short!("ewallet"), 7);
    let token = token::Client::new(&f.env, &f.token);
    // 200.00 net plus the e-wallet fee of 1.80.
    assert_eq!(token.balance(&f.sender), 10_000_0000000 - 2_018_000_000);
    assert_eq!(token.balance(&f.contract), 2_018_000_000);

    let view = f.client.payment_view(&id);
    assert_eq!(view.net_amount, 2_000_000_000);
    assert_eq!(view.fee, 18_000_000);
    assert_eq!(view.dest, f.destination);
    assert_eq!(view.status, symbol_short!("LOCKED"));
}

#[test]
fn claim_pays_the_net_to_the_locked_destination_and_only_once() {
    let f = setup();
    let id = lock_default(&f, &symbol_short!("bank"), 2);
    f.env.ledger().with_mut(|li| li.timestamp = 1_000_100);
    f.client.claim_to(&id, &MuxedAddress::from(f.destination.clone()), &quote(&f.env, 2), &2_000_000_000, &25_000_000, &1_000_600);

    let token = token::Client::new(&f.env, &f.token);
    assert_eq!(token.balance(&f.destination), 2_000_000_000);
    assert_eq!(token.balance(&f.treasury), 25_000_000);
    assert_eq!(token.balance(&f.contract), 0);
    assert!(f.client.try_claim_to(&id, &MuxedAddress::from(f.destination.clone()), &quote(&f.env, 2), &2_000_000_000, &25_000_000, &1_000_600).is_err());
}

#[test]
fn a_claim_to_another_destination_is_refused() {
    let f = setup();
    let id = lock_default(&f, &symbol_short!("bank"), 3);
    let elsewhere = Address::generate(&f.env);
    assert!(f.client.try_claim_to(&id, &MuxedAddress::from(elsewhere), &quote(&f.env, 3), &2_000_000_000, &25_000_000, &1_000_600).is_err());
}

#[test]
fn a_claim_with_a_changed_quote_is_refused() {
    let f = setup();
    let id = lock_default(&f, &symbol_short!("bank"), 4);
    let to = MuxedAddress::from(f.destination.clone());
    assert!(f.client.try_claim_to(&id, &to, &quote(&f.env, 4), &2_000_000_001, &25_000_000, &1_000_600).is_err());
    assert!(f.client.try_claim_to(&id, &to, &quote(&f.env, 4), &2_000_000_000, &24_999_999, &1_000_600).is_err());
    assert!(f.client.try_claim_to(&id, &to, &quote(&f.env, 4), &2_000_000_000, &25_000_000, &1_000_601).is_err());
    assert!(f.client.try_claim_to(&id, &to, &quote(&f.env, 5), &2_000_000_000, &25_000_000, &1_000_600).is_err());
}

#[test]
fn claim_after_the_deadline_is_refused() {
    let f = setup();
    let id = lock_default(&f, &symbol_short!("cash"), 6);
    f.env.ledger().with_mut(|li| li.timestamp = 1_000_600);
    assert!(f.client.try_claim_to(&id, &MuxedAddress::from(f.destination.clone()), &quote(&f.env, 6), &2_000_000_000, &45_000_000, &1_000_600).is_err());
}

#[test]
fn reclaim_returns_the_net_plus_the_fee_and_keeps_nothing() {
    let f = setup();
    let id = lock_default(&f, &symbol_short!("usdc"), 8);
    f.env.ledger().with_mut(|li| li.timestamp = 1_000_500);
    assert!(f.client.try_reclaim(&id).is_err());

    f.env.ledger().with_mut(|li| li.timestamp = 1_000_600);
    f.client.reclaim(&id);
    let token = token::Client::new(&f.env, &f.token);
    assert_eq!(token.balance(&f.sender), 10_000_0000000);
    assert_eq!(token.balance(&f.treasury), 0);
    assert_eq!(token.balance(&f.contract), 0);
}

#[test]
fn a_two_path_quote_is_paid_from_the_net() {
    let f = setup();
    let second = Address::generate(&f.env);
    let mut legs = Vec::new(&f.env);
    legs.push_back(Leg { to: f.destination.clone(), bps: 9_500 });
    legs.push_back(Leg { to: second.clone(), bps: 500 });
    let id = f.client.lock(
        &f.sender, &f.recipient, &f.token, &2_000_000_000, &symbol_short!("ewallet"),
        &quote(&f.env, 9), &1_000_600, &legs, &MuxedAddress::from(f.destination.clone()),
    );
    f.env.ledger().with_mut(|li| li.timestamp = 1_000_100);
    f.client.claim(&id);

    let token = token::Client::new(&f.env, &f.token);
    assert_eq!(token.balance(&f.destination), 1_900_000_000);
    assert_eq!(token.balance(&second), 100_000_000);
    assert_eq!(token.balance(&f.treasury), 18_000_000);
    assert_eq!(token.balance(&f.contract), 0);
}

#[test]
fn leg_shares_must_add_up_to_one_hundred_percent() {
    let f = setup();
    let mut legs = Vec::new(&f.env);
    legs.push_back(Leg { to: f.destination.clone(), bps: 9_000 });
    legs.push_back(Leg { to: f.destination.clone(), bps: 500 });
    assert!(f.client.try_lock(
        &f.sender, &f.recipient, &f.token, &2_000_000_000, &symbol_short!("bank"),
        &quote(&f.env, 10), &1_000_600, &legs, &MuxedAddress::from(f.destination.clone()),
    ).is_err());
}
