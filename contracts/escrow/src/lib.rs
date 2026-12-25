#![no_std]

//! PayoutFirst escrow.
//!
//! The quote the recipient agreed to stops being a hash in a memo and becomes state that the
//! contract enforces: the amount, the payout legs, the deadline and the quote hash are written at
//! lock time, the money sits in the contract's own account, and the contract decides who may move
//! it and when.

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, symbol_short, token, Address, BytesN, Env,
    Symbol, Vec,
};

/// Basis points in one whole. Payout legs are expressed in bps of the locked amount.
pub const BPS_DENOM: u32 = 10_000;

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
}

#[contract]
pub struct PayoutFirstEscrow;

#[contractimpl]
impl PayoutFirstEscrow {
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

        // Funds move into the contract's own account, not to the sender, the recipient or any
        // intermediary. The contract is the only address that can move them again.
        token::Client::new(&env, &token).transfer(
            &sender,
            &env.current_contract_address(),
            &amount,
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
            (sender, recipient, token, amount, net_amount, route, deadline, quote_hash),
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
        let mut distributed: i128 = 0;
        for (index, leg) in legs.iter().enumerate() {
            // Every leg but the last takes its bps share; the last takes the remainder so the
            // payout is exact to the stroop and nothing is left behind.
            let share: i128 = if index as u32 == last {
                escrow.net_amount - distributed
            } else {
                escrow.net_amount * (leg.bps as i128) / (BPS_DENOM as i128)
            };
            distributed += share;
            client.transfer(&me, &leg.to, &share);
        }

        // Whatever the quote keeps as the fee is not the recipient's to receive; it goes back to
        // the sender in the same transaction, so the contract never sits on a leftover balance.
        let fee_part = escrow.amount - escrow.net_amount;
        if fee_part > 0 {
            client.transfer(&me, &escrow.sender, &fee_part);
        }

        env.events().publish(
            (symbol_short!("claim"), id),
            (escrow.recipient, escrow.net_amount, escrow.settled_at),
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
            &escrow.amount,
        );

        env.events().publish(
            (symbol_short!("reclaim"), id),
            (escrow.sender, escrow.amount, escrow.settled_at),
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
