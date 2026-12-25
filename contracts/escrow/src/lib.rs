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

/// The highest fee any channel may charge. A channel that asks for more is refused.
pub const MAX_CHANNEL_BPS: u32 = 250;

/// Fee per payout channel, in basis points of the amount the recipient receives.
/// These are the same numbers the page shows, so the screen and the chain cannot disagree.
pub fn default_channel_bps(channel: &Symbol) -> Option<u32> {
    if *channel == symbol_short!("bank") {
        Some(125)
    } else if *channel == symbol_short!("ewallet") {
        Some(90)
    } else if *channel == symbol_short!("cash") {
        Some(225)
    } else if *channel == symbol_short!("usdc") {
        Some(25)
    } else {
        None
    }
}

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
    /// The claim asked to pay somewhere other than the destination locked at lock time.
    DestinationMismatch = 13,
    /// The claim's quote hash, net, fee or expiry does not match what was locked.
    QuoteMismatch = 14,
    /// An amount calculation would have overflowed.
    Overflow = 15,
    /// The payout channel is not one this contract knows, so it has no agreed fee.
    UnknownChannel = 16,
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
    /// Where the money must go. Fixed at lock time: a claim cannot redirect the payout.
    pub dest: Address,
    pub dest_muxed_id: Option<u64>,
    /// Platform fee fixed at lock time, so the quote the recipient agreed to cannot move.
    pub fee: i128,
    pub legs: Vec<Leg>,
    pub claimed: bool,
    pub reclaimed: bool,
    pub settled_at: u64,
}

/// Everything a client needs to render a payment, in one call.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PaymentView {
    pub id: u64,
    pub status: Symbol,
    pub sender: Address,
    pub recipient: Address,
    pub amount: i128,
    pub net_amount: i128,
    pub fee: i128,
    pub route: Symbol,
    pub quote_hash: BytesN<32>,
    pub expiry: u64,
    pub dest: Address,
    pub dest_muxed_id: Option<u64>,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Escrow(u64),
    NextId,
    ChannelBps(Symbol),
    Treasury,
}

#[contract]
pub struct PayoutFirstEscrow;

#[contractimpl]
impl PayoutFirstEscrow {
    /// Fee and treasury are deploy-time parameters, not constants buried in the claim logic.
    pub fn __constructor(env: Env, treasury: Address) {
        env.storage().instance().set(&DataKey::Treasury, &treasury);
        for channel in [
            symbol_short!("bank"),
            symbol_short!("ewallet"),
            symbol_short!("cash"),
            symbol_short!("usdc"),
        ]
        .iter()
        {
            let bps = default_channel_bps(channel).unwrap();
            env.storage()
                .instance()
                .set(&DataKey::ChannelBps(channel.clone()), &bps);
        }
    }

    /// The fee a channel charges, in basis points. An unknown channel is refused.
    pub fn channel_bps(env: Env, channel: Symbol) -> u32 {
        match env.storage().instance().get(&DataKey::ChannelBps(channel.clone())) {
            Some(bps) => bps,
            None => soroban_sdk::panic_with_error!(&env, Error::UnknownChannel),
        }
    }

    /// Set a channel's fee. Only the treasury may do it, and never above the 250 bps ceiling.
    pub fn set_channel_bps(env: Env, channel: Symbol, bps: u32) {
        Self::treasury(env.clone()).require_auth();
        if bps > MAX_CHANNEL_BPS {
            soroban_sdk::panic_with_error!(&env, Error::FeeTooHigh);
        }
        env.storage()
            .instance()
            .set(&DataKey::ChannelBps(channel), &bps);
    }

    /// Where the fee is paid.
    pub fn treasury(env: Env) -> Address {
        env.storage()
            .instance()
            .get(&DataKey::Treasury)
            .expect("treasury not set")
    }

    /// The fee this contract takes on an amount for a channel: the channel's bps, floored to the
    /// smallest unit. This is the only place a fee is calculated, on chain or off.
    pub fn fee_for(env: Env, amount: i128, channel: Symbol) -> i128 {
        let bps = Self::channel_bps(env.clone(), channel) as i128;
        match amount.checked_mul(bps) {
            Some(product) => product / (BPS_DENOM as i128),
            None => soroban_sdk::panic_with_error!(&env, Error::Overflow),
        }
    }

    /// What the sender pays in total for an amount on a channel: the amount plus its fee.
    pub fn total_for(env: Env, amount: i128, channel: Symbol) -> i128 {
        match amount.checked_add(Self::fee_for(env.clone(), amount, channel)) {
            Some(total) => total,
            None => soroban_sdk::panic_with_error!(&env, Error::Overflow),
        }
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
        net_amount: i128,
        route: Symbol,
        quote_hash: BytesN<32>,
        deadline: u64,
        legs: Vec<Leg>,
        dest: MuxedAddress,
    ) -> u64 {
        sender.require_auth();

        if net_amount <= 0 {
            soroban_sdk::panic_with_error!(&env, Error::AmountNotPositive);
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
        // The route is the channel, and the channel decides the fee. An unknown one is refused.
        let fee = Self::fee_for(env.clone(), net_amount, route.clone());
        // Checked: a caller cannot pick numbers that overflow into a different total.
        let total = match net_amount.checked_add(fee) {
            Some(total) => total,
            None => soroban_sdk::panic_with_error!(&env, Error::Overflow),
        };
        token::Client::new(&env, &token).transfer(
            &sender,
            &env.current_contract_address(),
            &total,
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
            // One model: the recipient is paid the net that was locked, and nothing else.
            amount: net_amount,
            net_amount,
            route: route.clone(),
            deadline,
            quote_hash: quote_hash.clone(),
            dest: dest.address(),
            dest_muxed_id: dest.id(),
            fee,
            legs: legs.clone(),
            claimed: false,
            reclaimed: false,
            settled_at: 0,
        };
        let key = DataKey::Escrow(id);
        env.storage().persistent().set(&key, &escrow);
        // Keep the payment readable well past its deadline, so a reclaim or an audit after the
        // fact does not find an archived entry. Ledgers close about every 5 seconds.
        let grace_seconds: u64 = 30 * 24 * 60 * 60;
        let extend_to = ((deadline - env.ledger().timestamp() + grace_seconds) / 5) as u32;
        env.storage()
            .persistent()
            .extend_ttl(&key, extend_to, extend_to);

        env.events().publish(
            (symbol_short!("lock"), id),
            (sender, recipient, token, net_amount, fee, route, deadline, quote_hash),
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
        let payout = escrow.net_amount;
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

        let total = match escrow.net_amount.checked_add(escrow.fee) {
            Some(total) => total,
            None => soroban_sdk::panic_with_error!(&env, Error::Overflow),
        };
        token::Client::new(&env, &escrow.token).transfer(
            &env.current_contract_address(),
            &escrow.sender,
            &total,
        );

        env.events().publish(
            (symbol_short!("reclaim"), id),
            (escrow.sender, escrow.net_amount, escrow.fee, escrow.settled_at),
        );
    }

    /// Claim and pay straight to a muxed address: a contract address plus a u64 id, the `W...`
    /// strkey added by CAP-84 in protocol 30. One payout account can then stand for many
    /// payouts, one id each, and the asset contract's transfer event carries `to_muxed_id`, so
    /// the money can be reconciled from the ledger alone.
    pub fn claim_to(
        env: Env,
        id: u64,
        to: MuxedAddress,
        quote_hash: BytesN<32>,
        net: i128,
        fee: i128,
        expiry: u64,
    ) {
        let mut escrow: Escrow = Self::load(&env, id);
        if escrow.claimed || escrow.reclaimed {
            soroban_sdk::panic_with_error!(&env, Error::AlreadySettled);
        }
        if env.ledger().timestamp() >= escrow.deadline {
            soroban_sdk::panic_with_error!(&env, Error::DeadlinePassed);
        }
        escrow.recipient.require_auth();

        // The payout destination was fixed at lock time. Anything else is refused.
        if to.address() != escrow.dest || to.id() != escrow.dest_muxed_id {
            soroban_sdk::panic_with_error!(&env, Error::DestinationMismatch);
        }
        // The authorisation is bound to the quote itself, not just to the payment id.
        if quote_hash != escrow.quote_hash
            || net != escrow.net_amount
            || fee != escrow.fee
            || expiry != escrow.deadline
        {
            soroban_sdk::panic_with_error!(&env, Error::QuoteMismatch);
        }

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

    /// One view for the page and for anyone reading the payment: what was locked, where it must
    /// go, the quote it is bound to, and where it stands now.
    pub fn payment_view(env: Env, id: u64) -> PaymentView {
        let escrow = Self::load(&env, id);
        let status = if escrow.claimed {
            symbol_short!("CLAIMED")
        } else if escrow.reclaimed {
            symbol_short!("RECLAIMED")
        } else if env.ledger().timestamp() >= escrow.deadline {
            symbol_short!("EXPIRED")
        } else {
            symbol_short!("LOCKED")
        };
        PaymentView {
            id: escrow.id,
            status,
            sender: escrow.sender,
            recipient: escrow.recipient,
            amount: escrow.amount,
            net_amount: escrow.net_amount,
            fee: escrow.fee,
            route: escrow.route,
            quote_hash: escrow.quote_hash,
            expiry: escrow.deadline,
            dest: escrow.dest,
            dest_muxed_id: escrow.dest_muxed_id,
        }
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
