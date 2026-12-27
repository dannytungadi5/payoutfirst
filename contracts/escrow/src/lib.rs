#![no_std]

//! PayoutFirst escrow.
//!
//! The quote the recipient agreed to stops being a hash in a memo and becomes state that the
//! contract enforces: the amount, the payout legs, the deadline, the quote hash, the recipient's
//! net floor and the payout id are written at lock time, the money sits in the contract's own
//! account, and the contract decides who may move it and when.
//!
//! This build enforces the recipient's net floor inside the contract. A lock whose net is below
//! the floor the recipient set is refused before any money moves, and a settlement whose payouts
//! add up to less than that floor is refused too. A split is held to the same rule: the legs must
//! add up to the net, every leg has to meet its own floor, and the total paid has to meet the
//! payment's floor. The floor is stored with the payment, so a receipt can show it.

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, symbol_short, token, Address, BytesN, Env,
    IntoVal, MuxedAddress, Symbol, Vec,
};

/// Basis points in one whole. Payout legs are expressed in bps of the locked amount.
pub const BPS_DENOM: u32 = 10_000;

/// The highest fee any channel may charge. A channel that asks for more is refused.
pub const MAX_CHANNEL_BPS: u32 = 250;

/// The longest deadline this contract accepts, in seconds. The escrow stores an entry's time to
/// live as `(deadline - now + grace) / 5` in a `u32`, so a deadline far enough out could wrap that
/// value and leave the entry expiring before its own deadline. Thirty days keeps the arithmetic
/// well inside the type, and a payout rail has no use for a quote a year out.
pub const MAX_DEADLINE_SECONDS: u64 = 30 * 24 * 60 * 60;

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
    /// The fee in basis points is above the ceiling this contract allows: MAX_CHANNEL_BPS, 250 bps (2.5%).
    FeeTooHigh = 12,
    /// The claim asked to pay somewhere other than the destination locked at lock time.
    DestinationMismatch = 13,
    /// The claim's quote hash, net, fee or expiry does not match what was locked.
    QuoteMismatch = 14,
    /// An amount calculation would have overflowed.
    Overflow = 15,
    /// The payout channel is not one this contract knows, so it has no agreed fee.
    UnknownChannel = 16,
    /// The legs carried by the settlement are not the legs that were agreed at lock time.
    LegsMismatch = 17,
    /// The net the recipient would receive is below the floor the recipient set.
    BelowFloor = 18,
    /// A payout leg would pay less than the floor recorded for that leg.
    LegBelowFloor = 19,
    /// The claim named a token that is not the token locked for this payment.
    TokenMismatch = 20,
    /// The claim named a payout id that is not the one locked for this payment.
    PayoutIdMismatch = 21,
    /// This payout id is already bound to another payment.
    PayoutIdReused = 22,
    /// A floor cannot be negative.
    FloorNegative = 23,
    /// A payout id must be greater than zero.
    PayoutIdInvalid = 24,
    /// The deadline is further out than this contract accepts.
    DeadlineTooFar = 25,
}

/// One payout path: where the money goes, what share of the locked amount it carries, and the
/// smallest amount that leg is allowed to receive. A leg floor of zero means the leg only has to
/// take its share.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Leg {
    pub to: Address,
    pub bps: u32,
    pub min_net: i128,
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
    /// The least the recipient is willing to receive, set by the recipient and signed at lock
    /// time. A lock below it is refused, and so is a settlement that pays less than it.
    pub floor: i128,
    /// The payout id this payment is bound to. It is written here, it must be quoted back by the
    /// claim, and the contract refuses to bind the same payout id to a second payment.
    pub payout_id: u64,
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
    pub floor: i128,
    pub payout_id: u64,
    pub route: Symbol,
    pub quote_hash: BytesN<32>,
    pub expiry: u64,
    pub dest: Address,
    pub dest_muxed_id: Option<u64>,
    /// The payout split agreed at lock time. A receipt has to show it to prove the split.
    pub legs: Vec<Leg>,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Escrow(u64),
    NextId,
    ChannelBps(Symbol),
    Treasury,
    /// The payment a payout id is bound to. Written at lock, so a payout id cannot be reused.
    PayoutUsed(u64),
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
    /// `sender` authorises the transfer; the recipient co-signs the quote. The amount, the
    /// recipient, the deadline, the quote hash, the payout legs, the recipient's net floor and the
    /// payout id are all written into contract state and cannot be changed afterwards.
    #[allow(clippy::too_many_arguments)]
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
        floor: i128,
        payout_id: u64,
    ) -> u64 {
        // Both sides sign before any money moves. The sender releases the funds; the recipient
        // agrees, before anything is locked, to the amount, the legs, the destination, the
        // deadline, the floor and the payout id this payment will be settled against.
        sender.require_auth();
        recipient.require_auth();

        if net_amount <= 0 {
            soroban_sdk::panic_with_error!(&env, Error::AmountNotPositive);
        }
        let now = env.ledger().timestamp();
        if deadline <= now {
            soroban_sdk::panic_with_error!(&env, Error::DeadlineNotInFuture);
        }
        if deadline > now + MAX_DEADLINE_SECONDS {
            soroban_sdk::panic_with_error!(&env, Error::DeadlineTooFar);
        }
        if floor < 0 {
            soroban_sdk::panic_with_error!(&env, Error::FloorNegative);
        }
        if payout_id == 0 {
            soroban_sdk::panic_with_error!(&env, Error::PayoutIdInvalid);
        }
        if legs.is_empty() {
            soroban_sdk::panic_with_error!(&env, Error::LegsEmpty);
        }
        let mut total_bps: u32 = 0;
        for leg in legs.iter() {
            if leg.min_net < 0 {
                soroban_sdk::panic_with_error!(&env, Error::FloorNegative);
            }
            // Checked: a leg list cannot wrap the total around onto 10_000.
            total_bps = match total_bps.checked_add(leg.bps) {
                Some(sum) => sum,
                None => soroban_sdk::panic_with_error!(&env, Error::Overflow),
            };
        }
        if total_bps != BPS_DENOM {
            soroban_sdk::panic_with_error!(&env, Error::LegsDoNotSumTo10000);
        }
        // The floor is enforced here, before the sender's money moves: every leg has to meet its
        // own floor and the payout as a whole has to meet the recipient's floor.
        Self::checked_payout(&env, net_amount, &legs, floor);

        // A payout id is bound to one payment. A second lock with the same id is refused, so a
        // settlement cannot be replayed against a different payment.
        let payout_key = DataKey::PayoutUsed(payout_id);
        if env.storage().persistent().has(&payout_key) {
            soroban_sdk::panic_with_error!(&env, Error::PayoutIdReused);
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
        token::Client::new(&env, &token).transfer(&sender, &env.current_contract_address(), &total);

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
            floor,
            payout_id,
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
        env.storage().persistent().extend_ttl(&key, extend_to, extend_to);

        // The payout id is bound to this payment for as long as the payment is readable.
        env.storage().persistent().set(&payout_key, &id);
        env.storage()
            .persistent()
            .extend_ttl(&payout_key, extend_to, extend_to);

        // The lock event carries the legs, the destination, the floor and the payout id, so what a
        // payment will settle is on the ledger from the moment the money is locked.
        env.events().publish(
            (symbol_short!("lock"), id),
            (
                sender,
                recipient,
                token,
                net_amount,
                fee,
                route,
                deadline,
                quote_hash,
                dest.address(),
                dest.id(),
                legs,
                floor,
                payout_id,
            ),
        );
        id
    }

    /// Settle a payment. This is the only path money leaves the escrow by.
    ///
    /// Only the recipient recorded at lock time may call it, only before the deadline, and only
    /// once. The recipient co-signs the quote itself, not only the call: the authorisation is over
    /// the quote hash, the net, the fee, the expiry and the payout id, and every one of them is
    /// checked against what `lock` stored. The claim also carries the token and the payout id, and
    /// both have to be the ones locked. The payout legs are paid at the shares agreed at lock time,
    /// the last leg taking the remainder so the payout is exact to the stroop, and the whole payout
    /// has to meet the recipient's floor and every leg's own floor. The platform fee goes to the
    /// treasury after the legs.
    #[allow(clippy::too_many_arguments)]
    pub fn claim_to(
        env: Env,
        id: u64,
        to: MuxedAddress,
        quote_hash: BytesN<32>,
        net: i128,
        fee: i128,
        expiry: u64,
        legs: Vec<Leg>,
        token: Address,
        payout_id: u64,
    ) {
        let mut escrow: Escrow = Self::load(&env, id);
        if escrow.claimed || escrow.reclaimed {
            soroban_sdk::panic_with_error!(&env, Error::AlreadySettled);
        }
        if env.ledger().timestamp() >= escrow.deadline {
            soroban_sdk::panic_with_error!(&env, Error::DeadlinePassed);
        }
        // The recipient co-signs the quote: this authorisation covers the settlement call itself,
        // whose arguments are the quote (its hash, net, fee and expiry), the destination, the token
        // and the payout id. Every one of them is compared with what `lock` stored below, so a
        // signature made for one quote cannot settle another.
        escrow.recipient.require_auth();

        // The token is bound: the claim has to name the token that was locked.
        if token != escrow.token {
            soroban_sdk::panic_with_error!(&env, Error::TokenMismatch);
        }
        // The payout id is bound to the payment and quoted back by the claim.
        if payout_id != escrow.payout_id {
            soroban_sdk::panic_with_error!(&env, Error::PayoutIdMismatch);
        }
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
        // The legs travel with the call so the recipient's account can apply its own allowlist to
        // every one of them before it authorises the settlement. They must be the legs the
        // recipient agreed to at lock time.
        if legs != escrow.legs {
            soroban_sdk::panic_with_error!(&env, Error::LegsMismatch);
        }
        // The amounts this claim will actually pay are checked against the floor before anything
        // moves: every leg against its own floor, and the payout as a whole against the payment's.
        let shares = Self::checked_payout(&env, escrow.net_amount, &legs, escrow.floor);

        // Settled before the first transfer, so a second call in the same ledger cannot pass the
        // guard, and so the state a receipt reads is already final.
        escrow.claimed = true;
        escrow.settled_at = env.ledger().timestamp();
        env.storage().persistent().set(&DataKey::Escrow(id), &escrow);

        let client = token::Client::new(&env, &escrow.token);
        let me = env.current_contract_address();
        let legs = escrow.legs.clone();
        for (index, leg) in legs.iter().enumerate() {
            // The shares were computed and checked above: every leg but the last takes its bps
            // share and the last takes the remainder, so the payout is exact to the stroop.
            let share = shares.get(index as u32).unwrap();
            if leg.to == escrow.dest {
                // The destination leg keeps its muxed id, so the asset contract's transfer event
                // carries to_muxed_id and the payout reconciles from the ledger alone.
                client.transfer(&me, &to, &share);
            } else {
                client.transfer(&me, &leg.to, &share);
            }
        }

        // The platform fee is taken at settlement and only when there is a settlement. Nothing is
        // charged on a payment that is never claimed.
        if escrow.fee > 0 {
            client.transfer(&me, &Self::treasury(env.clone()), &escrow.fee);
        }

        // The settlement event carries the destination, its muxed id, every leg, the floor and the
        // payout id, so a receipt and a reconciliation can prove the split from the ledger alone.
        env.events().publish(
            (symbol_short!("claimto"), id),
            (
                escrow.recipient,
                escrow.dest.clone(),
                escrow.dest_muxed_id,
                escrow.net_amount,
                escrow.fee,
                escrow.settled_at,
                legs,
                escrow.floor,
                escrow.payout_id,
            ),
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
        env.storage().persistent().set(&DataKey::Escrow(id), &escrow);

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

    /// Read a payment back. This is what the page renders: state read from the contract.
    pub fn read_payment(env: Env, id: u64) -> Escrow {
        Self::load(&env, id)
    }

    /// One view for the page and for anyone reading the payment: what was locked, where it must
    /// go, the quote it is bound to, the floor it has to meet, and where it stands now.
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
            floor: escrow.floor,
            payout_id: escrow.payout_id,
            route: escrow.route,
            quote_hash: escrow.quote_hash,
            expiry: escrow.deadline,
            dest: escrow.dest,
            dest_muxed_id: escrow.dest_muxed_id,
            legs: escrow.legs,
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

    /// What each leg would be paid out of `payout`, checked against the leg floors and the
    /// payment's floor. This is the only place the split is computed, so the lock and the claim
    /// cannot disagree about it, and it runs before any money moves in either of them.
    fn checked_payout(env: &Env, payout: i128, legs: &Vec<Leg>, floor: i128) -> Vec<i128> {
        let mut shares = Vec::new(env);
        let last = legs.len() - 1;
        let mut distributed: i128 = 0;
        for (index, leg) in legs.iter().enumerate() {
            let share: i128 = if index as u32 == last {
                payout - distributed
            } else {
                match payout.checked_mul(leg.bps as i128) {
                    Some(product) => product / (BPS_DENOM as i128),
                    None => soroban_sdk::panic_with_error!(env, Error::Overflow),
                }
            };
            if share < leg.min_net {
                soroban_sdk::panic_with_error!(env, Error::LegBelowFloor);
            }
            distributed = match distributed.checked_add(share) {
                Some(total) => total,
                None => soroban_sdk::panic_with_error!(env, Error::Overflow),
            };
            shares.push_back(share);
        }
        if distributed < floor {
            soroban_sdk::panic_with_error!(env, Error::BelowFloor);
        }
        shares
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
