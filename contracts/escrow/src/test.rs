use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger as _},
    symbol_short, token, Address, BytesN, Env, IntoVal, Vec,
};

fn setup() -> (Env, PayoutFirstEscrowClient<'static>, Address, Address, Address, Address) {
    let env = Env::default();
    env.mock_all_auths();
    let contract_id = env.register(PayoutFirstEscrow, ());
    let client = PayoutFirstEscrowClient::new(&env, &contract_id);

    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin);
    let token_id = sac.address();
    token::StellarAssetClient::new(&env, &token_id).mint(&Address::generate(&env), &0i128);

    let sender = Address::generate(&env);
    let recipient = Address::generate(&env);
    token::StellarAssetClient::new(&env, &token_id).mint(&sender, &1_000_0000000i128);

    env.ledger().with_mut(|li| li.timestamp = 1_000_000);
    (env, client, contract_id, token_id, sender, recipient)
}

fn quote_hash(env: &Env, seed: u8) -> BytesN<32> {
    BytesN::from_array(env, &[seed; 32])
}

#[test]
fn lock_moves_funds_into_the_contract_and_records_the_quote() {
    let (env, client, contract_id, token_id, sender, recipient) = setup();
    let mut legs = Vec::new(&env);
    legs.push_back(Leg { to: recipient.clone(), bps: 10_000 });

    let id = client.lock(&sender, &recipient, &token_id, &250_0000000, &250_0000000, &symbol_short!("bank"), &quote_hash(&env, 7), &1_000_600, &legs);
    assert_eq!(id, 1);
    assert_eq!(client.count(), 1);

    let token = token::Client::new(&env, &token_id);
    assert_eq!(token.balance(&sender), 750_0000000);
    assert_eq!(token.balance(&contract_id), 250_0000000);

    let escrow = client.read_payment(&id);
    assert_eq!(escrow.amount, 250_0000000);
    assert_eq!(escrow.deadline, 1_000_600);
    assert_eq!(escrow.recipient, recipient);
    assert_eq!(escrow.quote_hash, quote_hash(&env, 7));
    assert!(!escrow.claimed);
    assert!(!escrow.reclaimed);
}

#[test]
fn recipient_claims_before_the_deadline_and_only_once() {
    let (env, client, contract_id, token_id, sender, recipient) = setup();
    let mut legs = Vec::new(&env);
    legs.push_back(Leg { to: recipient.clone(), bps: 10_000 });
    let id = client.lock(&sender, &recipient, &token_id, &100_0000000, &100_0000000, &symbol_short!("bank"), &quote_hash(&env, 1), &1_000_600, &legs);

    env.ledger().with_mut(|li| li.timestamp = 1_000_100);
    client.claim(&id);

    let token = token::Client::new(&env, &token_id);
    assert_eq!(token.balance(&recipient), 100_0000000);
    assert_eq!(token.balance(&contract_id), 0);
    assert!(client.read_payment(&id).claimed);

    let second = client.try_claim(&id);
    assert!(second.is_err());
    assert_eq!(token.balance(&recipient), 100_0000000);
}

#[test]
fn claim_after_the_deadline_is_rejected() {
    let (env, client, contract_id, token_id, sender, recipient) = setup();
    let mut legs = Vec::new(&env);
    legs.push_back(Leg { to: recipient.clone(), bps: 10_000 });
    let id = client.lock(&sender, &recipient, &token_id, &100_0000000, &100_0000000, &symbol_short!("bank"), &quote_hash(&env, 2), &1_000_600, &legs);

    env.ledger().with_mut(|li| li.timestamp = 1_000_600);
    assert!(client.try_claim(&id).is_err());
    let token = token::Client::new(&env, &token_id);
    assert_eq!(token.balance(&contract_id), 100_0000000);
    assert!(!client.read_payment(&id).claimed);
}

#[test]
fn sender_cannot_reclaim_before_the_deadline_but_can_after_it() {
    let (env, client, contract_id, token_id, sender, recipient) = setup();
    let mut legs = Vec::new(&env);
    legs.push_back(Leg { to: recipient.clone(), bps: 10_000 });
    let id = client.lock(&sender, &recipient, &token_id, &100_0000000, &100_0000000, &symbol_short!("bank"), &quote_hash(&env, 3), &1_000_600, &legs);

    env.ledger().with_mut(|li| li.timestamp = 1_000_500);
    assert!(client.try_reclaim(&id).is_err());

    env.ledger().with_mut(|li| li.timestamp = 1_000_600);
    client.reclaim(&id);
    let token = token::Client::new(&env, &token_id);
    assert_eq!(token.balance(&sender), 1_000_0000000);
    assert_eq!(token.balance(&contract_id), 0);
    assert!(client.read_payment(&id).reclaimed);
    assert!(client.try_claim(&id).is_err());
}

#[test]
fn two_path_quote_is_paid_out_by_the_contract_in_the_agreed_shares() {
    let (env, client, contract_id, token_id, sender, recipient) = setup();
    let cash = Address::generate(&env);
    let mut legs = Vec::new(&env);
    legs.push_back(Leg { to: recipient.clone(), bps: 9_500 });
    legs.push_back(Leg { to: cash.clone(), bps: 500 });
    let id = client.lock(&sender, &recipient, &token_id, &200_0000000, &197_5000000, &symbol_short!("split"), &quote_hash(&env, 4), &1_000_600, &legs);

    env.ledger().with_mut(|li| li.timestamp = 1_000_200);
    client.claim(&id);
    let token = token::Client::new(&env, &token_id);
    assert_eq!(token.balance(&recipient), 187_6250000);
    assert_eq!(token.balance(&cash), 9_8750000);
    assert_eq!(token.balance(&sender), 1_000_0000000 - 200_0000000 + 2_5000000);
    assert_eq!(token.balance(&contract_id), 0);
}

#[test]
fn leg_shares_must_add_up_to_one_hundred_percent() {
    let (env, client, _contract_id, token_id, sender, recipient) = setup();
    let mut legs = Vec::new(&env);
    legs.push_back(Leg { to: recipient.clone(), bps: 9_000 });
    legs.push_back(Leg { to: recipient.clone(), bps: 500 });
    assert!(client
        .try_lock(&sender, &recipient, &token_id, &100_0000000, &100_0000000, &symbol_short!("bank"), &quote_hash(&env, 5), &1_000_600, &legs)
        .is_err());
}

#[test]
fn a_stranger_cannot_claim() {
    let env = Env::default();
    env.mock_all_auths();
    let contract_id = env.register(PayoutFirstEscrow, ());
    let client = PayoutFirstEscrowClient::new(&env, &contract_id);
    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin);
    let token_id = sac.address();
    let sender = Address::generate(&env);
    let recipient = Address::generate(&env);
    let stranger = Address::generate(&env);
    token::StellarAssetClient::new(&env, &token_id).mint(&sender, &100_0000000);
    env.ledger().with_mut(|li| li.timestamp = 1_000_000);

    let mut legs = Vec::new(&env);
    legs.push_back(Leg { to: recipient.clone(), bps: 10_000 });

    let id = client.lock(&sender, &recipient, &token_id, &100_0000000, &100_0000000, &symbol_short!("bank"), &quote_hash(&env, 6), &1_000_600, &legs);

    // Only the stranger's authorisation is mocked, so the recipient's require_auth fails.
    env.mock_auths(&[soroban_sdk::testutils::MockAuth {
        address: &stranger,
        invoke: &soroban_sdk::testutils::MockAuthInvoke {
            contract: &contract_id,
            fn_name: "claim",
            args: (id,).into_val(&env),
            sub_invokes: &[],
        },
    }]);
    assert!(client.try_claim(&id).is_err());
}
