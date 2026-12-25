#![no_std]

//! PayoutFirst escrow.
//!
//! The quote the recipient agreed to stops being a hash in a memo and becomes state that the
//! contract enforces: the amount, the payout legs, the deadline and the quote hash are written at
//! lock time, the money sits in the contract's own account, and the contract decides who may move
//! it and when.

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, symbol_short, token, Address, BytesN, Env,
    MuxedAddress, Symbol, Vec,
};

/// Basis points in one whole. Payout legs are expressed in bps of the locked amount.
pub const BPS_DENOM: u32 = 10_000;

/// Smallest fee the platform takes, in the asset's smallest unit: 0.01 of a unit for a 7 decimal asset.
pub const MIN_FEE: i128 = 100_000;
/// Largest fee the platform takes, in the same unit: 1 whole unit.
pub const MAX_FEE: i128 = 10_000_000;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// Amount must be greater than zero.
    AmountNotPositive = 1,
    /// The deadline must be strictly in the future.
    DeadlineNotInFuture = 2,
    /// At least one payout leg is required.
    LegsEmpty = 3,
    /// Leg shares must add up to exactly 10_000 bps.
    LegsDoNotSumTo10000 = 4,
    /// No escrow with that id.
    NotFound = 5,
    /// This payment was already claimed or already reclaimed.
    AlreadySettled = 6,
    /// The deadline has passed; the recipient can no longer claim.
    DeadlinePassed = 7,
    /// The deadline has not been reached; the sender cannot reclaim yet.
    DeadlineNotReached = 8,
    /// Caller is not the recipient recorded at lock time.
    NotRecipient = 9,
    /// Caller is not the sender recorded at lock time.
    NotSender = 10,
    /// The net amount the recipient was quoted is larger than the amount being locked.
    NetAboveAmount = 11,
    /// The fee in basis points is above the 10% ceiling this contract allows.
    FeeTooHigh = 12,
}

/// One payout path: where the money goes and what share of the locked amount it carries.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Leg {
    pub to: Address,
    pub bps: u32,
}

/// Everything the contract enforces for one payment.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Escrow {
    pub id: u64,
    pub sender: Address,
    pub recipient: Address,
    pub token: Address,
    pub amount: i128,
    pub net_amount: i128,
    pub route: Symbol,
    pub deadline: u64,
    pub quote_hash: BytesN<32>,
    /// Platform fee fixed at lock time, so the quote the recipient agreed to cannot move.
    pub fee: i128,
    pub legs: Vec<Leg>,
    pub claimed: bool,
    pub reclaimed: bool,
    pub settled_at: u64,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Escrow(u64),
    NextId,
    FeeBps,
    Treasury,
}

#[contract]
pub struct PayoutFirstEscrow;

#[contractimpl]
impl PayoutFirstEscrow {
    /// Fee and treasury are deploy-time parameters, not constants buried in the claim logic.
    pub fn __constructor(env: Env, fee_bps: u32, treasury: Address) {
        if fee_bps > 1_000 {
            soroban_sdk::panic_with_error!(&env, Error::FeeTooHigh);
        }
        env.storage().instance().set(&DataKey::FeeBps, &fee_bps);
        env.storage().instance().set(&DataKey::Treasury, &treasury);
    }

    /// The platform fee in basis points.
    pub fn fee_bps(env: Env) -> u32 {
        env.storage().instance().get(&DataKey::FeeBps).unwrap_or(0)
    }

    /// Where the fee is paid.
    pub fn treasury(env: Env) -> Address {
        env.storage()
            .instance()
            .get(&DataKey::Treasury)
            .expect("treasury not set")
    }

    /// The fee this contract would take on an amount: floored to the smallest unit, then held
    /// between MIN_FEE and MAX_FEE so tiny and large payments stay sensible.
    pub fn fee_for(env: Env, amount: i128) -> i128 {
        let fee = amount * (Self::fee_bps(env.clone()) as i128) / (BPS_DENOM as i128);
        if fee < MIN_FEE {
            MIN_FEE
        } else if fee > MAX_FEE {
            MAX_FEE
        } else {
            fee
        }
    }

    /// What the recipient receives on an amount. The fee is paid by the sender on top, so this is
    /// the amount itself; it exists so a client never has to guess.
    pub fn net_for(_env: Env, amount: i128) -> i128 {
        amount
    }
    /// Lock funds behind an agreed quote.
    ///
    /// `sender` authorises the transfer; the amount, the recipient, the deadline, the quote hash
    /// and the payout legs are all written into contract state and cannot be changed afterwards.
    pub fn lock(
        env: Env,
        sender: Address,
        recipient: Address,
        token: Address,
        amount: i128,
        net_amount: i128,
        route: Symbol,
        quote_hash: BytesN<32>,
        deadline: u64,
        legs: Vec<Leg>,
    ) -> u64 {
        sender.require_auth();

        if amount <= 0 || net_amount <= 0 {
            soroban_sdk::panic_with_error!(&env, Error::AmountNotPositive);
        }
        if net_amount > amount {
            soroban_sdk::panic_with_error!(&env, Error::NetAboveAmount);
        }
        if deadline <= env.ledger().timestamp() {
            soroban_sdk::panic_with_error!(&env, Error::DeadlineNotInFuture);
        }
        if legs.is_empty() {
            soroban_sdk::panic_with_error!(&env, Error::LegsEmpty);
        }
        let mut total_bps: u32 = 0;
        for leg in legs.iter() {
            total_bps += leg.bps;
        }
        if total_bps != BPS_DENOM {
            soroban_sdk::panic_with_error!(&env, Error::LegsDoNotSumTo10000);
        }

        // The sender pays the amount plus the platform fee. The recipient is never charged, so
        // what the quote shows is exactly what lands.
        let fee = Self::fee_for(env.clone(), amount);
        token::Client::new(&env, &token).transfer(
            &sender,
            &env.current_contract_address(),
            &(amount + fee),
        );

        let id: u64 = env
            .storage()
            .instance()
            .get(&DataKey::NextId)
            .unwrap_or(1u64);
        env.storage().instance().set(&DataKey::NextId, &(id + 1));

        let escrow = Escrow {
            id,
            sender: sender.clone(),
            recipient: recipient.clone(),
            token: token.clone(),
            amount,
            net_amount,
            route: route.clone(),
            deadline,
            quote_hash: quote_hash.clone(),
            fee,
            legs: legs.clone(),
            claimed: false,
            reclaimed: false,
            settled_at: 0,
        };
        env.storage()
            .persistent()
            .set(&DataKey::Escrow(id), &escrow);

        env.events().publish(
            (symbol_short!("lock"), id),
            (sender, recipient, token, amount, net_amount, route, deadline, quote_hash, fee),
        );
        id
    }

    /// Claim a payment. Only the recipient recorded at lock time, only before the deadline, and
    /// only once. Each payout leg is paid out at the share agreed in the quote.
    pub fn claim(env: Env, id: u64) {
        let mut escrow: Escrow = Self::load(&env, id);
        if escrow.claimed || escrow.reclaimed {
            soroban_sdk::panic_with_error!(&env, Error::AlreadySettled);
        }
        if env.ledger().timestamp() >= escrow.deadline {
            soroban_sdk::panic_with_error!(&env, Error::DeadlinePassed);
        }
        escrow.recipient.require_auth();

        // Settled before any transfer, so a second call in the same ledger cannot pass the guard.
        escrow.claimed = true;
        escrow.settled_at = env.ledger().timestamp();
        env.storage()
            .persistent()
            .set(&DataKey::Escrow(id), &escrow);

        let client = token::Client::new(&env, &escrow.token);
        let me = env.current_contract_address();
        let legs = escrow.legs.clone();
        let last = legs.len() - 1;
        let payout = escrow.amount;
        let mut distributed: i128 = 0;
        for (index, leg) in legs.iter().enumerate() {
            // Every leg but the last takes its bps share; the last takes the remainder so the
            // payout is exact to the stroop and nothing is left behind.
            let share: i128 = if index as u32 == last {
                payout - distributed
            } else {
                payout * (leg.bps as i128) / (BPS_DENOM as i128)
            };
            distributed += share;
            client.transfer(&me, &leg.to, &share);
        }

        // The platform fee is taken at claim time and only when there is a claim. Nothing is
        // charged on a payment that is never claimed.
        if escrow.fee > 0 {
            client.transfer(&me, &Self::treasury(env.clone()), &escrow.fee);
        }

        env.events().publish(
            (symbol_short!("claim"), id),
            (escrow.recipient, payout, escrow.fee, escrow.settled_at),
        );
    }

    /// Take the money back. Only the sender recorded at lock time, only from the deadline on, and
    /// only if the payment was never claimed.
    pub fn reclaim(env: Env, id: u64) {
        let mut escrow: Escrow = Self::load(&env, id);
        if escrow.claimed || escrow.reclaimed {
            soroban_sdk::panic_with_error!(&env, Error::AlreadySettled);
        }
        if env.ledger().timestamp() < escrow.deadline {
            soroban_sdk::panic_with_error!(&env, Error::DeadlineNotReached);
        }
        escrow.sender.require_auth();

        escrow.reclaimed = true;
        escrow.settled_at = env.ledger().timestamp();
        env.storage()
            .persistent()
            .set(&DataKey::Escrow(id), &escrow);

        token::Client::new(&env, &escrow.token).transfer(
            &env.current_contract_address(),
            &escrow.sender,
            &(escrow.amount + escrow.fee),
        );

        env.events().publish(
            (symbol_short!("reclaim"), id),
            (escrow.sender, escrow.amount + escrow.fee, escrow.settled_at),
        );
    }

    /// Claim and pay straight to a muxed address: a contract address plus a u64 id, the `W...`
    /// strkey added by CAP-84 in protocol 30. One payout account can then stand for many
    /// payouts, one id each, and the asset contract's transfer event carries `to_muxed_id`, so
    /// the money can be reconciled from the ledger alone.
    pub fn claim_to(env: Env, id: u64, to: MuxedAddress) {
        let mut escrow: Escrow = Self::load(&env, id);
        if escrow.claimed || escrow.reclaimed {
            soroban_sdk::panic_with_error!(&env, Error::AlreadySettled);
        }
        if env.ledger().timestamp() >= escrow.deadline {
            soroban_sdk::panic_with_error!(&env, Error::DeadlinePassed);
        }
        escrow.recipient.require_auth();

        escrow.claimed = true;
        escrow.settled_at = env.ledger().timestamp();
        env.storage()
            .persistent()
            .set(&DataKey::Escrow(id), &escrow);

        let client = token::Client::new(&env, &escrow.token);
        let me = env.current_contract_address();
        // The asset contract emits the transfer event with to_muxed_id for this call.
        client.transfer(&me, &to, &escrow.amount);
        if escrow.fee > 0 {
            client.transfer(&me, &Self::treasury(env.clone()), &escrow.fee);
        }

        env.events().publish(
            (symbol_short!("claimto"), id),
            (to.address(), to.id(), escrow.amount),
        );
    }

    /// Read a payment back. This is what the page renders: state read from the contract.
    pub fn read_payment(env: Env, id: u64) -> Escrow {
        Self::load(&env, id)
    }

    /// The status word the page shows: LOCKED, CLAIMED or RECLAIMED.
    pub fn status(env: Env, id: u64) -> Symbol {
        let escrow = Self::load(&env, id);
        if escrow.claimed {
            symbol_short!("CLAIMED")
        } else if escrow.reclaimed {
            symbol_short!("RECLAIMED")
        } else {
            symbol_short!("LOCKED")
        }
    }

    /// How many payments this contract has locked.
    pub fn count(env: Env) -> u64 {
        env.storage()
            .instance()
            .get(&DataKey::NextId)
            .unwrap_or(1u64)
            - 1
    }

    /// Current ledger time as the contract sees it, so a client can show the same clock the
    /// deadline is judged against.
    pub fn now(env: Env) -> u64 {
        env.ledger().timestamp()
    }

    fn load(env: &Env, id: u64) -> Escrow {
        match env.storage().persistent().get(&DataKey::Escrow(id)) {
            Some(escrow) => escrow,
            None => soroban_sdk::panic_with_error!(env, Error::NotFound),
        }
    }
}

#[cfg(test)]
mod test;
