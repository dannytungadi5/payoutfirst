#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Events as _, Ledger as _, MockAuth, MockAuthInvoke, MuxedAddress as _},
    token, Address, BytesN, Env, InvokeError, IntoVal, MuxedAddress, Symbol, TryFromVal, Val, Vec,
};

/// The contract error a refused call answered with. A refusal is only proven by its code: a call
/// that fails for another reason is a different test result.
macro_rules! refused {
    ($call:expr) => {{
        let answered = $call.err().expect("expected a refusal, the call went through");
        let text = std::format!("{:?}", answered);
        let hash = text.find('#').expect("the refusal did not come from the contract");
        let rest = &text[hash + 1..];
        let end = rest.find(|c: char| !c.is_ascii_digit()).unwrap_or(rest.len());
        rest[..end].parse::<u32>().expect("the refusal carried no error code")
    }};
}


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

/// A deployed escrow with a funded sender and no authorization mocked, so a test can choose
/// between `mock_all_auths` and an explicit list of signatures.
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
    legs.push_back(Leg { to: to.clone(), bps: 10_000, min_net: 0 });
    legs
}

fn split_legs(env: &Env, first: &Address, second: &Address) -> Vec<Leg> {
    let mut legs = Vec::new(env);
    legs.push_back(Leg { to: first.clone(), bps: 9_500, min_net: 0 });
    legs.push_back(Leg { to: second.clone(), bps: 500, min_net: 0 });
    legs
}

/// What a locked payment agreed to, so a claim can quote it back exactly.
struct Locked {
    id: u64,
    legs: Vec<Leg>,
    net: i128,
    fee: i128,
    deadline: u64,
    to: MuxedAddress,
    floor: i128,
    payout_id: u64,
}

fn lock_at(f: &Fixture, channel: &Symbol, seed: u8, floor: i128, payout_id: u64) -> Locked {
    let legs = one_leg(&f.env, &f.destination);
    let to = MuxedAddress::from(f.destination.clone());
    let id = f.client.lock(
        &f.sender,
        &f.recipient,
        &f.token,
        &2_000_000_000,
        channel,
        &quote(&f.env, seed),
        &1_000_600,
        &legs,
        &to,
        &floor,
        &payout_id,
    );
    let view = f.client.payment_view(&id);
    Locked { id, legs, net: view.net_amount, fee: view.fee, deadline: view.expiry, to, floor, payout_id }
}

fn lock_one_leg(f: &Fixture, channel: &Symbol, seed: u8) -> Locked {
    lock_at(f, channel, seed, 0, seed as u64)
}

fn claim_of(f: &Fixture, locked: &Locked, seed: u8) {
    f.client.claim_to(
        &locked.id,
        &locked.to,
        &quote(&f.env, seed),
        &locked.net,
        &locked.fee,
        &locked.deadline,
        &locked.legs,
        &f.token,
        &locked.payout_id,
    );
}

fn try_claim_of(f: &Fixture, locked: &Locked, seed: u8) -> bool {
    f.client
        .try_claim_to(
            &locked.id,
            &locked.to,
            &quote(&f.env, seed),
            &locked.net,
            &locked.fee,
            &locked.deadline,
            &locked.legs,
            &f.token,
            &locked.payout_id,
        )
        .is_err()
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
    assert!(f
        .client
        .try_lock(
            &f.sender,
            &f.recipient,
            &f.token,
            &2_000_000_000,
            &symbol_short!("paypal"),
            &quote(&f.env, 1),
            &1_000_600,
            &one_leg(&f.env, &f.destination),
            &MuxedAddress::from(f.destination.clone()),
            &0,
            &1,
        )
        .is_err());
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
fn lock_charges_the_channel_fee_on_top_and_records_the_quote() {
    let f = setup();
    let locked = lock_one_leg(&f, &symbol_short!("ewallet"), 7);
    let token = token::Client::new(&f.env, &f.token);
    // 200.00 net plus the e-wallet fee of 1.80.
    assert_eq!(token.balance(&f.sender), 10_000_0000000 - 2_018_000_000);
    assert_eq!(token.balance(&f.contract), 2_018_000_000);

    let view = f.client.payment_view(&locked.id);
    assert_eq!(view.net_amount, 2_000_000_000);
    assert_eq!(view.fee, 18_000_000);
    assert_eq!(view.dest, f.destination);
    assert_eq!(view.dest_muxed_id, None);
    assert_eq!(view.legs, locked.legs);
    assert_eq!(view.status, symbol_short!("LOCKED"));
    assert_eq!(view.floor, 0);
    assert_eq!(view.payout_id, locked.payout_id);
}

#[test]
fn a_split_quote_pays_every_leg_and_the_fee_through_the_single_path() {
    let f = setup();
    let second = Address::generate(&f.env);
    let legs = split_legs(&f.env, &f.destination, &second);
    let to = MuxedAddress::from(f.destination.clone());
    let id = f.client.lock(
        &f.sender,
        &f.recipient,
        &f.token,
        &2_000_000_000,
        &symbol_short!("ewallet"),
        &quote(&f.env, 9),
        &1_000_600,
        &legs,
        &to,
        &0,
        &9,
    );
    let view = f.client.payment_view(&id);
    f.env.ledger().with_mut(|li| li.timestamp = 1_000_100);
    f.client.claim_to(
        &id,
        &to,
        &quote(&f.env, 9),
        &view.net_amount,
        &view.fee,
        &view.expiry,
        &legs,
        &f.token,
        &9,
    );

    let token = token::Client::new(&f.env, &f.token);
    // 95% of the 200.00 net to the first leg, 5% to the second, and the fee to the treasury.
    assert_eq!(token.balance(&f.destination), 1_900_000_000);
    assert_eq!(token.balance(&second), 100_000_000);
    assert_eq!(token.balance(&f.treasury), 18_000_000);
    assert_eq!(token.balance(&f.contract), 0);
    assert_eq!(f.client.payment_view(&id).status, symbol_short!("CLAIMED"));
}

#[test]
fn a_settlement_to_another_destination_is_refused() {
    let f = setup();
    let locked = lock_one_leg(&f, &symbol_short!("bank"), 3);
    let elsewhere = MuxedAddress::from(Address::generate(&f.env));
    assert_eq!(
        refused!(f.client.try_claim_to(
            &locked.id,
            &elsewhere,
            &quote(&f.env, 3),
            &locked.net,
            &locked.fee,
            &locked.deadline,
            &locked.legs,
            &f.token,
            &locked.payout_id,
        )),
        Error::DestinationMismatch as u32
    );
    // Nothing moved and the payment is still claimable.
    assert_eq!(f.client.payment_view(&locked.id).status, symbol_short!("LOCKED"));
}

#[test]
fn a_settlement_to_another_muxed_id_is_refused() {
    let f = setup();
    let legs = one_leg(&f.env, &f.destination);
    let to = MuxedAddress::new(f.destination.clone(), 2001);
    let id = f.client.lock(
        &f.sender,
        &f.recipient,
        &f.token,
        &2_000_000_000,
        &symbol_short!("bank"),
        &quote(&f.env, 12),
        &1_000_600,
        &legs,
        &to,
        &0,
        &12,
    );
    let view = f.client.payment_view(&id);
    assert_eq!(view.dest_muxed_id, Some(2001));

    // Same account, different payout id: refused.
    let other_id = MuxedAddress::new(f.destination.clone(), 2002);
    assert!(f
        .client
        .try_claim_to(
            &id,
            &other_id,
            &quote(&f.env, 12),
            &view.net_amount,
            &view.fee,
            &view.expiry,
            &legs,
            &f.token,
            &12,
        )
        .is_err());
    // Same account, no id at all: also refused.
    let no_id = MuxedAddress::from(f.destination.clone());
    assert!(f
        .client
        .try_claim_to(
            &id,
            &no_id,
            &quote(&f.env, 12),
            &view.net_amount,
            &view.fee,
            &view.expiry,
            &legs,
            &f.token,
            &12,
        )
        .is_err());

    // The id that was locked is paid, and the transfer keeps the id.
    f.env.ledger().with_mut(|li| li.timestamp = 1_000_100);
    f.client.claim_to(&id, &to, &quote(&f.env, 12), &view.net_amount, &view.fee, &view.expiry, &legs, &f.token, &12);
    let token = token::Client::new(&f.env, &f.token);
    assert_eq!(token.balance(&f.destination), 2_000_000_000);
    assert_eq!(token.balance(&f.contract), 0);
}

#[test]
fn a_settlement_with_a_changed_quote_is_refused() {
    let f = setup();
    let locked = lock_one_leg(&f, &symbol_short!("bank"), 4);
    let (id, to, net, fee, expiry) = (locked.id, locked.to.clone(), locked.net, locked.fee, locked.deadline);
    let legs = locked.legs.clone();
    let pid = locked.payout_id;
    assert_eq!(refused!(f.client.try_claim_to(&id, &to, &quote(&f.env, 4), &(net + 1), &fee, &expiry, &legs, &f.token, &pid)), Error::QuoteMismatch as u32);
    assert_eq!(refused!(f.client.try_claim_to(&id, &to, &quote(&f.env, 4), &net, &(fee - 1), &expiry, &legs, &f.token, &pid)), Error::QuoteMismatch as u32);
    assert_eq!(refused!(f.client.try_claim_to(&id, &to, &quote(&f.env, 4), &net, &fee, &(expiry + 1), &legs, &f.token, &pid)), Error::QuoteMismatch as u32);
    assert_eq!(refused!(f.client.try_claim_to(&id, &to, &quote(&f.env, 5), &net, &fee, &expiry, &legs, &f.token, &pid)), Error::QuoteMismatch as u32);
    // Every refusal left the payment unsettled, and the exact quote still settles.
    assert_eq!(f.client.payment_view(&id).status, symbol_short!("LOCKED"));
    f.env.ledger().with_mut(|li| li.timestamp = 1_000_100);
    claim_of(&f, &locked, 4);
    assert_eq!(f.client.payment_view(&id).status, symbol_short!("CLAIMED"));
}

#[test]
fn a_settlement_with_different_legs_is_refused() {
    let f = setup();
    let locked = lock_one_leg(&f, &symbol_short!("bank"), 13);
    let elsewhere = Address::generate(&f.env);
    // Redirecting the payout by handing the contract a different split is refused.
    let hijacked = one_leg(&f.env, &elsewhere);
    assert_eq!(
        refused!(f.client.try_claim_to(
            &locked.id,
            &locked.to,
            &quote(&f.env, 13),
            &locked.net,
            &locked.fee,
            &locked.deadline,
            &hijacked,
            &f.token,
            &locked.payout_id,
        )),
        Error::LegsMismatch as u32
    );
    // So is a split that keeps the destination but adds a second leg.
    let widened = split_legs(&f.env, &f.destination, &elsewhere);
    assert_eq!(
        refused!(f.client.try_claim_to(
            &locked.id,
            &locked.to,
            &quote(&f.env, 13),
            &locked.net,
            &locked.fee,
            &locked.deadline,
            &widened,
            &f.token,
            &locked.payout_id,
        )),
        Error::LegsMismatch as u32
    );
    assert_eq!(f.client.payment_view(&locked.id).status, symbol_short!("LOCKED"));
}

#[test]
fn a_settlement_from_someone_other_than_the_recipient_is_refused() {
    let f = setup();
    let locked = lock_one_leg(&f, &symbol_short!("bank"), 14);
    // Only a third party signs the settlement. The recorded recipient never does.
    let stranger = Address::generate(&f.env);
    let args = soroban_sdk::vec![
        &f.env,
        locked.id.into_val(&f.env),
        locked.to.clone().into_val(&f.env),
        quote(&f.env, 14).into_val(&f.env),
        locked.net.into_val(&f.env),
        locked.fee.into_val(&f.env),
        locked.deadline.into_val(&f.env),
        locked.legs.clone().into_val(&f.env),
        f.token.clone().into_val(&f.env),
        locked.payout_id.into_val(&f.env),
    ];
    let auths = [MockAuth {
        address: &stranger,
        invoke: &MockAuthInvoke {
            contract: &f.contract,
            fn_name: "claim_to",
            args,
            sub_invokes: &[],
        },
    }];
    f.env.mock_auths(&auths);
    // The refusal comes from the host, not from a numbered contract error: claim_to calls
    // recipient.require_auth(), so a stranger's signature never reaches the contract's own checks
    // and NotRecipient is not the code that answers. The payment is what proves the refusal.
    assert!(try_claim_of(&f, &locked, 14));
    assert_eq!(f.client.payment_view(&locked.id).status, symbol_short!("LOCKED"));
}

#[test]
fn a_second_settlement_is_refused() {
    let f = setup();
    let locked = lock_one_leg(&f, &symbol_short!("bank"), 2);
    f.env.ledger().with_mut(|li| li.timestamp = 1_000_100);
    claim_of(&f, &locked, 2);
    assert_eq!(f.client.payment_view(&locked.id).status, symbol_short!("CLAIMED"));
    assert_eq!(
        refused!(f.client.try_claim_to(
            &locked.id,
            &locked.to,
            &quote(&f.env, 2),
            &locked.net,
            &locked.fee,
            &locked.deadline,
            &locked.legs,
            &f.token,
            &locked.payout_id,
        )),
        Error::AlreadySettled as u32
    );
    // The second call moved nothing.
    let token = token::Client::new(&f.env, &f.token);
    assert_eq!(token.balance(&f.destination), 2_000_000_000);
}

#[test]
fn a_settlement_after_the_deadline_is_refused() {
    let f = setup();
    let locked = lock_one_leg(&f, &symbol_short!("cash"), 6);
    f.env.ledger().with_mut(|li| li.timestamp = 1_000_600);
    assert!(try_claim_of(&f, &locked, 6));
}

#[test]
fn reclaim_returns_the_net_plus_the_fee_and_keeps_nothing() {
    let f = setup();
    let locked = lock_one_leg(&f, &symbol_short!("usdc"), 8);
    f.env.ledger().with_mut(|li| li.timestamp = 1_000_500);
    assert!(f.client.try_reclaim(&locked.id).is_err());

    f.env.ledger().with_mut(|li| li.timestamp = 1_000_600);
    f.client.reclaim(&locked.id);
    let token = token::Client::new(&f.env, &f.token);
    assert_eq!(token.balance(&f.sender), 10_000_0000000);
    assert_eq!(token.balance(&f.treasury), 0);
    assert_eq!(token.balance(&f.contract), 0);
    // A reclaimed payment cannot be settled afterwards.
    assert!(try_claim_of(&f, &locked, 8));
}

#[test]
fn leg_shares_must_add_up_to_one_hundred_percent() {
    let f = setup();
    let mut legs = Vec::new(&f.env);
    legs.push_back(Leg { to: f.destination.clone(), bps: 9_000, min_net: 0 });
    legs.push_back(Leg { to: f.destination.clone(), bps: 500, min_net: 0 });
    assert!(f
        .client
        .try_lock(
            &f.sender,
            &f.recipient,
            &f.token,
            &2_000_000_000,
            &symbol_short!("bank"),
            &quote(&f.env, 10),
            &1_000_600,
            &legs,
            &MuxedAddress::from(f.destination.clone()),
            &0,
            &10,
        )
        .is_err());
}

#[test]
fn lock_without_the_recipient_signature_is_refused() {
    let f = setup();
    let legs = one_leg(&f.env, &f.destination);
    let to = MuxedAddress::from(f.destination.clone());
    let net = 2_000_000_000i128;
    let fee = f.client.fee_for(&net, &symbol_short!("bank"));
    let total = net + fee;

    // The sender signs the lock and the token transfer it makes. The recipient does not sign.
    let lock_args = soroban_sdk::vec![
        &f.env,
        f.sender.clone().into_val(&f.env),
        f.recipient.clone().into_val(&f.env),
        f.token.clone().into_val(&f.env),
        net.into_val(&f.env),
        symbol_short!("bank").into_val(&f.env),
        quote(&f.env, 11).into_val(&f.env),
        1_000_600u64.into_val(&f.env),
        legs.clone().into_val(&f.env),
        to.clone().into_val(&f.env),
        0i128.into_val(&f.env),
        11u64.into_val(&f.env),
    ];
    let transfer_args = soroban_sdk::vec![
        &f.env,
        f.sender.clone().into_val(&f.env),
        f.contract.clone().into_val(&f.env),
        total.into_val(&f.env),
    ];
    let sub = [MockAuthInvoke {
        contract: &f.token,
        fn_name: "transfer",
        args: transfer_args,
        sub_invokes: &[],
    }];
    let auths = [MockAuth {
        address: &f.sender,
        invoke: &MockAuthInvoke {
            contract: &f.contract,
            fn_name: "lock",
            args: lock_args,
            sub_invokes: &sub,
        },
    }];
    f.env.mock_auths(&auths);

    // A lock the recipient never agreed to cannot be created.
    assert!(f
        .client
        .try_lock(
            &f.sender,
            &f.recipient,
            &f.token,
            &net,
            &symbol_short!("bank"),
            &quote(&f.env, 11),
            &1_000_600,
            &legs,
            &to,
            &0,
            &11,
        )
        .is_err());
    assert_eq!(f.client.count(), 0);
    let token = token::Client::new(&f.env, &f.token);
    assert_eq!(token.balance(&f.sender), 10_000_0000000);
}

/// The data of the first event with this name, from the events of the last invocation.
fn find_event(env: &Env, name: Symbol) -> Option<Val> {
    for event in env.events().all().events() {
        let body = match &event.body {
            soroban_sdk::xdr::ContractEventBody::V0(body) => body,
        };
        let topics = soroban_sdk::xdr::ScVal::Vec(Some(body.topics.clone().into()));
        let topics = Val::try_from_val(env, &topics).unwrap();
        let topics = Vec::<Val>::try_from_val(env, &topics).unwrap();
        let topic = Symbol::try_from_val(env, &topics.get(0).unwrap()).unwrap();
        if topic == name {
            return Some(Val::try_from_val(env, &body.data).unwrap());
        }
    }
    None
}

#[test]
fn the_lock_event_carries_the_floor_and_the_payout_id_and_the_settlement_carries_them_too() {
    let f = setup();
    let second = Address::generate(&f.env);
    let legs = split_legs(&f.env, &f.destination, &second);
    let to = MuxedAddress::new(f.destination.clone(), 2001);
    let id = f.client.lock(
        &f.sender,
        &f.recipient,
        &f.token,
        &2_000_000_000,
        &symbol_short!("bank"),
        &quote(&f.env, 15),
        &1_000_600,
        &legs,
        &to,
        &1_500_000_000,
        &15,
    );
    // The lock event is on the ledger before anything is settled, and it carries the split, the
    // floor and the payout id.
    let lock_event = find_event(&f.env, symbol_short!("lock")).unwrap();
    let view = f.client.payment_view(&id);
    let lock_event = Vec::<Val>::try_from_val(&f.env, &lock_event).unwrap();
    assert_eq!(lock_event.len(), 13);
    let locked_legs = Vec::<Leg>::try_from_val(&f.env, &lock_event.get(10).unwrap()).unwrap();
    assert_eq!(locked_legs, legs);
    let locked_dest = Address::try_from_val(&f.env, &lock_event.get(8).unwrap()).unwrap();
    assert_eq!(locked_dest, f.destination);
    let locked_floor = i128::try_from_val(&f.env, &lock_event.get(11).unwrap()).unwrap();
    assert_eq!(locked_floor, 1_500_000_000);
    let locked_payout = u64::try_from_val(&f.env, &lock_event.get(12).unwrap()).unwrap();
    assert_eq!(locked_payout, 15);

    f.env.ledger().with_mut(|li| li.timestamp = 1_000_100);
    f.client.claim_to(&id, &to, &quote(&f.env, 15), &view.net_amount, &view.fee, &view.expiry, &legs, &f.token, &15);

    // The settlement event carries the destination, its muxed id, every leg, the floor and the
    // payout id, so a receipt can prove the split and the floor from the ledger alone.
    let settlement = find_event(&f.env, symbol_short!("claimto")).unwrap();
    let settlement = Vec::<Val>::try_from_val(&f.env, &settlement).unwrap();
    assert_eq!(settlement.len(), 9);
    let dest = Address::try_from_val(&f.env, &settlement.get(1).unwrap()).unwrap();
    let dest_id = Option::<u64>::try_from_val(&f.env, &settlement.get(2).unwrap()).unwrap();
    let paid_legs = Vec::<Leg>::try_from_val(&f.env, &settlement.get(6).unwrap()).unwrap();
    assert_eq!(dest, f.destination);
    assert_eq!(dest_id, Some(2001));
    assert_eq!(paid_legs, legs);
    let settled_floor = i128::try_from_val(&f.env, &settlement.get(7).unwrap()).unwrap();
    assert_eq!(settled_floor, 1_500_000_000);
}

/* ---------------------------------------------------------------- the net floor */

#[test]
fn a_lock_below_the_recipients_floor_is_refused() {
    let f = setup();
    let token = token::Client::new(&f.env, &f.token);
    // 200.00 net against a 250.00 floor: the recipient would receive less than they agreed to.
    assert_eq!(
        refused!(f.client.try_lock(
            &f.sender,
            &f.recipient,
            &f.token,
            &2_000_000_000,
            &symbol_short!("bank"),
            &quote(&f.env, 21),
            &1_000_600,
            &one_leg(&f.env, &f.destination),
            &MuxedAddress::from(f.destination.clone()),
            &2_500_000_000,
            &21,
        )),
        Error::BelowFloor as u32
    );
    // Nothing was locked and no money moved.
    assert_eq!(f.client.count(), 0);
    assert_eq!(token.balance(&f.sender), 10_000_0000000);
    assert_eq!(token.balance(&f.contract), 0);

    // A floor the net meets exactly is allowed, and the floor is stored with the payment.
    let locked = lock_at(&f, &symbol_short!("bank"), 22, 2_000_000_000, 22);
    let view = f.client.payment_view(&locked.id);
    assert_eq!(view.floor, 2_000_000_000);
    assert_eq!(view.net_amount, 2_000_000_000);
}

#[test]
fn a_negative_floor_is_refused() {
    let f = setup();
    assert!(f
        .client
        .try_lock(
            &f.sender,
            &f.recipient,
            &f.token,
            &2_000_000_000,
            &symbol_short!("bank"),
            &quote(&f.env, 23),
            &1_000_600,
            &one_leg(&f.env, &f.destination),
            &MuxedAddress::from(f.destination.clone()),
            &-1,
            &23,
        )
        .is_err());
}

#[test]
fn a_split_leg_below_its_own_floor_is_refused() {
    let f = setup();
    let second = Address::generate(&f.env);
    // 95 / 5 of a 200.00 net is 190.00 and 10.00. The second leg's floor is 20.00, so the split
    // would pay that leg less than the recipient agreed to.
    let mut legs = Vec::new(&f.env);
    legs.push_back(Leg { to: f.destination.clone(), bps: 9_500, min_net: 0 });
    legs.push_back(Leg { to: second.clone(), bps: 500, min_net: 200_000_000 });
    assert_eq!(
        refused!(f.client.try_lock(
            &f.sender,
            &f.recipient,
            &f.token,
            &2_000_000_000,
            &symbol_short!("bank"),
            &quote(&f.env, 24),
            &1_000_600,
            &legs,
            &MuxedAddress::from(f.destination.clone()),
            &0,
            &24,
        )),
        Error::LegBelowFloor as u32
    );
    assert_eq!(f.client.count(), 0);

    // The same split with the second leg's floor at the 10.00 it actually receives is allowed.
    let mut ok = Vec::new(&f.env);
    ok.push_back(Leg { to: f.destination.clone(), bps: 9_500, min_net: 1_900_000_000 });
    ok.push_back(Leg { to: second.clone(), bps: 500, min_net: 100_000_000 });
    let id = f.client.lock(
        &f.sender,
        &f.recipient,
        &f.token,
        &2_000_000_000,
        &symbol_short!("bank"),
        &quote(&f.env, 25),
        &1_000_600,
        &ok,
        &MuxedAddress::from(f.destination.clone()),
        &1_900_000_000,
        &25,
    );
    let view = f.client.payment_view(&id);
    f.env.ledger().with_mut(|li| li.timestamp = 1_000_100);
    f.client.claim_to(&id, &MuxedAddress::from(f.destination.clone()), &quote(&f.env, 25), &view.net_amount, &view.fee, &view.expiry, &ok, &f.token, &25);
    let token = token::Client::new(&f.env, &f.token);
    assert_eq!(token.balance(&second), 100_000_000);
}

#[test]
fn a_claim_that_would_pay_less_than_the_floor_is_refused() {
    let f = setup();
    let locked = lock_at(&f, &symbol_short!("bank"), 26, 1_500_000_000, 26);
    // The floor is raised behind the payment's back, which is the only way a locked payment can
    // reach a claim that pays below its floor. The claim has to refuse it, not pay it.
    let raised = f.env.as_contract(&f.contract, || {
        let mut escrow: Escrow = f.env.storage().persistent().get(&DataKey::Escrow(locked.id)).unwrap();
        escrow.floor = 2_500_000_000;
        f.env.storage().persistent().set(&DataKey::Escrow(locked.id), &escrow);
        escrow.floor
    });
    assert_eq!(raised, 2_500_000_000);
    f.env.ledger().with_mut(|li| li.timestamp = 1_000_100);
    assert!(try_claim_of(&f, &locked, 26));
    // Nothing moved: the payment is still there to be settled or reclaimed.
    let token = token::Client::new(&f.env, &f.token);
    assert_eq!(token.balance(&f.destination), 0);
    assert_eq!(f.client.payment_view(&locked.id).status, symbol_short!("LOCKED"));
}

/* ---------------------------------------------------------------- the bindings */

#[test]
fn a_reused_payout_id_is_refused() {
    let f = setup();
    let _first = lock_at(&f, &symbol_short!("bank"), 31, 0, 777);
    // The same payout id cannot be bound to a second payment.
    assert_eq!(
        refused!(f.client.try_lock(
            &f.sender,
            &f.recipient,
            &f.token,
            &2_000_000_000,
            &symbol_short!("bank"),
            &quote(&f.env, 32),
            &1_000_600,
            &one_leg(&f.env, &f.destination),
            &MuxedAddress::from(f.destination.clone()),
            &0,
            &777,
        )),
        Error::PayoutIdReused as u32
    );
    assert_eq!(f.client.count(), 1);
    // A different payout id is a different payment and is allowed.
    let second = lock_at(&f, &symbol_short!("bank"), 33, 0, 778);
    assert_eq!(f.client.count(), 2);
    assert_eq!(f.client.payment_view(&second.id).payout_id, 778);
}

#[test]
fn a_zero_payout_id_is_refused() {
    let f = setup();
    assert!(f
        .client
        .try_lock(
            &f.sender,
            &f.recipient,
            &f.token,
            &2_000_000_000,
            &symbol_short!("bank"),
            &quote(&f.env, 34),
            &1_000_600,
            &one_leg(&f.env, &f.destination),
            &MuxedAddress::from(f.destination.clone()),
            &0,
            &0,
        )
        .is_err());
}

#[test]
fn a_claim_with_another_token_is_refused() {
    let f = setup();
    let locked = lock_one_leg(&f, &symbol_short!("bank"), 35);
    let other = f.env.register_stellar_asset_contract_v2(Address::generate(&f.env)).address();
    assert_eq!(
        refused!(f.client.try_claim_to(
            &locked.id,
            &locked.to,
            &quote(&f.env, 35),
            &locked.net,
            &locked.fee,
            &locked.deadline,
            &locked.legs,
            &other,
            &locked.payout_id,
        )),
        Error::TokenMismatch as u32
    );
    assert_eq!(f.client.payment_view(&locked.id).status, symbol_short!("LOCKED"));
}

#[test]
fn a_claim_with_another_payout_id_is_refused() {
    let f = setup();
    let locked = lock_one_leg(&f, &symbol_short!("bank"), 36);
    assert_eq!(
        refused!(f.client.try_claim_to(
            &locked.id,
            &locked.to,
            &quote(&f.env, 36),
            &locked.net,
            &locked.fee,
            &locked.deadline,
            &locked.legs,
            &f.token,
            &(locked.payout_id + 1),
        )),
        Error::PayoutIdMismatch as u32
    );
    assert_eq!(f.client.payment_view(&locked.id).status, symbol_short!("LOCKED"));
}

#[test]
fn a_claim_authorised_by_someone_else_is_refused() {
    let f = setup();
    let locked = lock_one_leg(&f, &symbol_short!("bank"), 37);
    // A settlement the recipient never signed. The authorisation has to come from the recipient
    // recorded at lock time, over this settlement and the quote it carries.
    let stranger = Address::generate(&f.env);
    let args = soroban_sdk::vec![
        &f.env,
        locked.id.into_val(&f.env),
        locked.to.clone().into_val(&f.env),
        quote(&f.env, 37).into_val(&f.env),
        locked.net.into_val(&f.env),
        locked.fee.into_val(&f.env),
        locked.deadline.into_val(&f.env),
        locked.legs.clone().into_val(&f.env),
        f.token.clone().into_val(&f.env),
        locked.payout_id.into_val(&f.env),
    ];
    let auths = [MockAuth {
        address: &stranger,
        invoke: &MockAuthInvoke { contract: &f.contract, fn_name: "claim_to", args, sub_invokes: &[] },
    }];
    f.env.mock_auths(&auths);
    assert!(try_claim_of(&f, &locked, 37));
    let token = token::Client::new(&f.env, &f.token);
    assert_eq!(token.balance(&f.destination), 0);
    assert_eq!(f.client.payment_view(&locked.id).status, symbol_short!("LOCKED"));
}


#[test]
fn a_deadline_further_out_than_thirty_days_is_refused() {
    let f = setup();
    let far = 1_000_000 + MAX_DEADLINE_SECONDS + 1;
    assert_eq!(
        refused!(f.client.try_lock(
            &f.sender,
            &f.recipient,
            &f.token,
            &2_000_000_000,
            &symbol_short!("bank"),
            &quote(&f.env, 41),
            &far,
            &one_leg(&f.env, &f.destination),
            &MuxedAddress::from(f.destination.clone()),
            &0,
            &41,
        )),
        Error::DeadlineTooFar as u32
    );
    // The longest deadline the contract accepts still locks.
    let edge = 1_000_000 + MAX_DEADLINE_SECONDS;
    let id = f.client.lock(
        &f.sender,
        &f.recipient,
        &f.token,
        &2_000_000_000,
        &symbol_short!("bank"),
        &quote(&f.env, 42),
        &edge,
        &one_leg(&f.env, &f.destination),
        &MuxedAddress::from(f.destination.clone()),
        &0,
        &42,
    );
    assert_eq!(f.client.payment_view(&id).expiry, edge);
}

/* ---------------------------------------------------------------- property tests
 *
 * Deterministic pseudo-random cases instead of a fuzz corpus: the same seed replays the same run,
 * and a failing case prints its inputs so it can be pasted into a unit test as it stands.
 */

fn next_case(state: &mut u64) -> u64 {
    *state = state
        .wrapping_mul(6_364_136_223_846_793_005)
        .wrapping_add(1_442_695_040_888_963_407);
    *state >> 33
}

#[test]
fn property_the_fee_and_the_total_follow_the_channel_rate() {
    let f = setup();
    let channels = [
        symbol_short!("bank"),
        symbol_short!("ewallet"),
        symbol_short!("cash"),
        symbol_short!("usdc"),
    ];
    // Two seeds, not one: a single sequence is one walk through the space, and a second walk is
    // what turns "these 250 cases pass" into something closer to a property. Each seed is still
    // fixed, so a failure prints the seed it came from and replays exactly.
    for seed_start in [0xC0FFEEu64, 0x9E3779B9u64] {
        let mut seed = seed_start;
        for case in 0..250u32 {
            let amount = 1 + (next_case(&mut seed) % 100_000_000_000) as i128;
            let channel = channels[(next_case(&mut seed) % 4) as usize].clone();
            let bps = f.client.channel_bps(&channel) as i128;
            let fee = f.client.fee_for(&amount, &channel);
            let total = f.client.total_for(&amount, &channel);
            let expected_fee = amount * bps / 10_000;
            if fee != expected_fee || total != amount + fee {
                panic!(
                    "seed {:#x} case {}: amount {} channel {:?} bps {} -> fee {} (contract) vs {} (amount * bps / 10000), total {} vs {}",
                    seed_start, case, amount, channel, bps, fee, expected_fee, total, amount + fee
                );
            }
        }
    }
}

#[test]
fn property_a_claim_pays_out_exactly_what_was_locked_and_never_below_the_floor() {
    let f = setup();
    let token = token::Client::new(&f.env, &f.token);
    let channels = [symbol_short!("bank"), symbol_short!("ewallet"), symbol_short!("cash")];
    // Two seeds here as well, and the seed is part of what a failing case prints, so any failure
    // replays on its own.
    for seed_start in [0x5EEDu64, 0xBEEFCAFEu64] {
        let mut seed = seed_start;
        for case in 0..40u32 {
            let net = 10_000 + (next_case(&mut seed) % 1_000_000_000) as i128;
            let channel = channels[(next_case(&mut seed) % 3) as usize].clone();
            let first_bps = 1 + (next_case(&mut seed) % 9_999) as u32;
            let second = Address::generate(&f.env);
            let mut legs = Vec::new(&f.env);
            legs.push_back(Leg { to: f.destination.clone(), bps: first_bps, min_net: 0 });
            legs.push_back(Leg { to: second.clone(), bps: 10_000 - first_bps, min_net: 0 });
            let to = MuxedAddress::from(f.destination.clone());
            let quote_seed = (next_case(&mut seed) % 251) as u8;
            let payout_id = 1 + (next_case(&mut seed) % 1_000_000_000);
            // The floor is half the net: a payment that locks has to pay at least that.
            let floor = net / 2;
            let id = f.client.lock(
                &f.sender,
                &f.recipient,
                &f.token,
                &net,
                &channel,
                &quote(&f.env, quote_seed),
                &1_000_600,
                &legs,
                &to,
                &floor,
                &payout_id,
            );
            let view = f.client.payment_view(&id);
            if view.floor != floor {
                panic!("seed {:#x} case {}: floor {} not stored as {}", seed_start, case, floor, view.floor);
            }
            let first_before = token.balance(&f.destination);
            let second_before = token.balance(&second);
            let treasury_before = token.balance(&f.treasury);
            f.env.ledger().with_mut(|li| li.timestamp = 1_000_100);
            f.client.claim_to(&id, &to, &quote(&f.env, quote_seed), &view.net_amount, &view.fee, &view.expiry, &legs, &f.token, &payout_id);

            let paid_first = token.balance(&f.destination) - first_before;
            let paid_second = token.balance(&second) - second_before;
            let paid_treasury = token.balance(&f.treasury) - treasury_before;
            if paid_first + paid_second + paid_treasury != view.net_amount + view.fee
                || token.balance(&f.contract) != 0
                || paid_first <= 0
                || paid_second <= 0
                || paid_first + paid_second < view.floor
            {
                panic!(
                    "seed {:#x} case {}: net {} floor {} channel {:?} legs {} + {} bps paid {} / {} / {} fee {}, contract holds {}",
                    seed_start, case, net, view.floor, channel, first_bps, 10_000 - first_bps, paid_first, paid_second, paid_treasury,
                    view.fee, token.balance(&f.contract)
                );
            }
        }
    }
}
