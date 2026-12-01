#![no_std]

mod storage;
mod types;

#[cfg(test)]
mod test;

use soroban_sdk::{contract, contractimpl, symbol_short, token, Address, Env, Symbol, Vec};

pub use crate::types::{
    Agreement, AgreementKind, AgreementStatus, BatchStreamItem, DataKey, Milestone, MilestoneInput,
    MilestoneStatus, PayRailError, ProtocolConfig, BPS_DENOMINATOR, MAX_FEE_BPS,
};

use crate::storage::{
    append_party_indexes, bump_instance, has_config, next_agreement_id, read_address_agreements,
    read_agreement, read_agreement_count, read_config, write_agreement, write_config,
};

#[contract]
pub struct PayRailEscrowContract;

#[contractimpl]
impl PayRailEscrowContract {
    /// Initialize protocol configuration (admin, fee collector, fee in basis points).
    pub fn initialize(
        env: Env,
        admin: Address,
        fee_collector: Address,
        fee_bps: u32,
    ) -> Result<(), PayRailError> {
        if has_config(&env) {
            return Err(PayRailError::AlreadyInitialized);
        }
        if fee_bps > MAX_FEE_BPS {
            return Err(PayRailError::FeeTooHigh);
        }

        write_config(
            &env,
            &ProtocolConfig {
                admin: admin.clone(),
                fee_collector,
                fee_bps,
            },
        );

        emit_event(&env, symbol_short!("init"), admin, fee_bps);
        Ok(())
    }

    /// Update protocol fee collector and fee bps (admin only).
    pub fn update_fee(
        env: Env,
        fee_collector: Address,
        fee_bps: u32,
    ) -> Result<(), PayRailError> {
        let mut config = read_config(&env)?;
        config.admin.require_auth();
        if fee_bps > MAX_FEE_BPS {
            return Err(PayRailError::FeeTooHigh);
        }
        config.fee_collector = fee_collector;
        config.fee_bps = fee_bps;
        write_config(&env, &config);

        emit_event(&env, symbol_short!("fee_upd"), config.admin, fee_bps);
        Ok(())
    }

    /// Create a linear streaming payroll agreement funded upfront by the employer.
    #[allow(clippy::too_many_arguments)]
    pub fn create_stream(
        env: Env,
        employer: Address,
        recipient: Address,
        token: Address,
        total_amount: i128,
        start_time: u64,
        cliff_time: u64,
        end_time: u64,
        cancellable: bool,
    ) -> Result<u64, PayRailError> {
        let _ = read_config(&env)?;
        employer.require_auth();

        validate_stream_params(total_amount, start_time, cliff_time, end_time)?;

        let token_client = token::Client::new(&env, &token);
        token_client.transfer(&employer, &env.current_contract_address(), &total_amount);

        let id = store_stream_agreement(
            &env,
            &employer,
            &recipient,
            &token,
            total_amount,
            start_time,
            cliff_time,
            end_time,
            cancellable,
        );

        emit_event(&env, symbol_short!("stream"), employer, id);
        Ok(id)
    }

    /// Create multiple streaming payroll agreements in a single atomic token transfer.
    pub fn create_batch_streams(
        env: Env,
        employer: Address,
        token: Address,
        items: Vec<BatchStreamItem>,
    ) -> Result<Vec<u64>, PayRailError> {
        let _ = read_config(&env)?;
        employer.require_auth();

        if items.is_empty() {
            return Err(PayRailError::EmptyBatch);
        }

        let mut total_batch_amount: i128 = 0;
        for item in items.iter() {
            validate_stream_params(
                item.total_amount,
                item.start_time,
                item.cliff_time,
                item.end_time,
            )?;
            total_batch_amount += item.total_amount;
        }

        let token_client = token::Client::new(&env, &token);
        token_client.transfer(&employer, &env.current_contract_address(), &total_batch_amount);

        let mut ids = Vec::new(&env);
        for item in items.iter() {
            let id = store_stream_agreement(
                &env,
                &employer,
                &item.recipient,
                &token,
                item.total_amount,
                item.start_time,
                item.cliff_time,
                item.end_time,
                item.cancellable,
            );
            ids.push_back(id);
        }

        emit_event(&env, symbol_short!("batch"), employer, ids.len());
        Ok(ids)
    }

    /// Compute the currently claimable amount for a streaming payroll agreement.
    pub fn get_claimable(env: Env, agreement_id: u64) -> Result<i128, PayRailError> {
        let agreement = read_agreement(&env, agreement_id)?;
        if agreement.kind != AgreementKind::Stream {
            return Err(PayRailError::InvalidAgreementType);
        }
        if agreement.status != AgreementStatus::Active {
            return Ok(0);
        }
        Ok(compute_stream_claimable(&agreement, env.ledger().timestamp()))
    }

    /// Claim accrued funds from an active streaming payroll agreement.
    pub fn claim_stream(env: Env, agreement_id: u64) -> Result<i128, PayRailError> {
        let config = read_config(&env)?;
        let mut agreement = read_agreement(&env, agreement_id)?;
        if agreement.kind != AgreementKind::Stream {
            return Err(PayRailError::InvalidAgreementType);
        }
        if agreement.status != AgreementStatus::Active {
            return Err(PayRailError::AgreementInactive);
        }

        agreement.recipient.require_auth();

        let claimable = compute_stream_claimable(&agreement, env.ledger().timestamp());
        if claimable <= 0 {
            return Err(PayRailError::NothingToClaim);
        }

        let (net_amount, _fee) = disburse_with_fee(
            &env,
            &agreement.token,
            &agreement.recipient,
            &config.fee_collector,
            config.fee_bps,
            claimable,
        );

        agreement.claimed_amount += claimable;
        if agreement.claimed_amount >= agreement.total_amount {
            agreement.status = AgreementStatus::Completed;
        }
        write_agreement(&env, &agreement);
        bump_instance(&env);

        emit_event(&env, symbol_short!("claim"), agreement.recipient, net_amount);
        Ok(net_amount)
    }

    /// Cancel a cancellable stream: settles accrued amount to recipient and refunds unvested balance to employer.
    pub fn cancel_stream(env: Env, agreement_id: u64) -> Result<(i128, i128), PayRailError> {
        let config = read_config(&env)?;
        let mut agreement = read_agreement(&env, agreement_id)?;
        if agreement.kind != AgreementKind::Stream {
            return Err(PayRailError::InvalidAgreementType);
        }
        if agreement.status != AgreementStatus::Active {
            return Err(PayRailError::AgreementInactive);
        }
        if !agreement.cancellable {
            return Err(PayRailError::NotCancellable);
        }

        agreement.employer.require_auth();

        let claimable = compute_stream_claimable(&agreement, env.ledger().timestamp());
        let unvested = agreement.total_amount - agreement.claimed_amount - claimable;

        let mut recipient_net: i128 = 0;
        if claimable > 0 {
            let (net, _fee) = disburse_with_fee(
                &env,
                &agreement.token,
                &agreement.recipient,
                &config.fee_collector,
                config.fee_bps,
                claimable,
            );
            recipient_net = net;
            agreement.claimed_amount += claimable;
        }

        if unvested > 0 {
            let token_client = token::Client::new(&env, &agreement.token);
            token_client.transfer(&env.current_contract_address(), &agreement.employer, &unvested);
        }

        agreement.status = AgreementStatus::Cancelled;
        write_agreement(&env, &agreement);
        bump_instance(&env);

        emit_event(&env, symbol_short!("cancel"), agreement.employer, agreement_id);
        Ok((recipient_net, unvested))
    }

    /// Create a milestone-based escrow agreement funded upfront by the employer.
    pub fn create_milestone_escrow(
        env: Env,
        employer: Address,
        recipient: Address,
        arbiter: Address,
        token: Address,
        milestones: Vec<MilestoneInput>,
    ) -> Result<u64, PayRailError> {
        let _ = read_config(&env)?;
        employer.require_auth();

        if milestones.is_empty() {
            return Err(PayRailError::EmptyBatch);
        }

        let mut total_amount: i128 = 0;
        let mut stored_milestones = Vec::new(&env);
        for m in milestones.iter() {
            if m.amount <= 0 {
                return Err(PayRailError::InvalidAmount);
            }
            total_amount += m.amount;
            stored_milestones.push_back(Milestone {
                description: m.description,
                amount: m.amount,
                status: MilestoneStatus::Pending,
            });
        }

        let token_client = token::Client::new(&env, &token);
        token_client.transfer(&employer, &env.current_contract_address(), &total_amount);

        let id = next_agreement_id(&env);
        let agreement = Agreement {
            id,
            kind: AgreementKind::Milestone,
            status: AgreementStatus::Active,
            employer: employer.clone(),
            recipient: recipient.clone(),
            arbiter: Some(arbiter),
            token,
            total_amount,
            claimed_amount: 0,
            start_time: 0,
            cliff_time: 0,
            end_time: 0,
            cancellable: false,
            milestones: stored_milestones,
            created_at: env.ledger().timestamp(),
        };

        write_agreement(&env, &agreement);
        append_party_indexes(&env, &employer, &recipient, id);

        emit_event(&env, symbol_short!("ms_new"), employer, id);
        Ok(id)
    }

    /// Mark a pending milestone as submitted for employer review (recipient only).
    pub fn submit_milestone(
        env: Env,
        agreement_id: u64,
        milestone_index: u32,
    ) -> Result<(), PayRailError> {
        let _ = read_config(&env)?;
        let mut agreement = read_agreement(&env, agreement_id)?;
        ensure_active_milestone_agreement(&agreement)?;

        agreement.recipient.require_auth();

        let mut milestone = agreement
            .milestones
            .get(milestone_index)
            .ok_or(PayRailError::InvalidMilestoneIndex)?;

        if milestone.status != MilestoneStatus::Pending {
            return Err(PayRailError::InvalidMilestoneStatus);
        }

        milestone.status = MilestoneStatus::Submitted;
        agreement.milestones.set(milestone_index, milestone);
        write_agreement(&env, &agreement);

        emit_event(&env, symbol_short!("ms_sub"), agreement.recipient, milestone_index);
        Ok(())
    }

    /// Approve a milestone and release funds to the recipient (employer only).
    pub fn approve_milestone(
        env: Env,
        agreement_id: u64,
        milestone_index: u32,
    ) -> Result<i128, PayRailError> {
        let config = read_config(&env)?;
        let mut agreement = read_agreement(&env, agreement_id)?;
        ensure_active_milestone_agreement(&agreement)?;

        agreement.employer.require_auth();

        let mut milestone = agreement
            .milestones
            .get(milestone_index)
            .ok_or(PayRailError::InvalidMilestoneIndex)?;

        if milestone.status != MilestoneStatus::Pending
            && milestone.status != MilestoneStatus::Submitted
        {
            return Err(PayRailError::InvalidMilestoneStatus);
        }

        let (net_amount, _fee) = disburse_with_fee(
            &env,
            &agreement.token,
            &agreement.recipient,
            &config.fee_collector,
            config.fee_bps,
            milestone.amount,
        );

        milestone.status = MilestoneStatus::Approved;
        agreement.milestones.set(milestone_index, milestone.clone());
        agreement.claimed_amount += milestone.amount;
        if all_milestones_finalized(&agreement.milestones) {
            agreement.status = AgreementStatus::Completed;
        }
        write_agreement(&env, &agreement);
        bump_instance(&env);

        emit_event(&env, symbol_short!("ms_appr"), agreement.employer, milestone_index);
        Ok(net_amount)
    }

    /// Raise a dispute on a pending or submitted milestone (employer or recipient).
    pub fn raise_dispute(
        env: Env,
        agreement_id: u64,
        milestone_index: u32,
        caller: Address,
    ) -> Result<(), PayRailError> {
        let _ = read_config(&env)?;
        let mut agreement = read_agreement(&env, agreement_id)?;
        ensure_active_milestone_agreement(&agreement)?;

        caller.require_auth();
        if caller != agreement.employer && caller != agreement.recipient {
            return Err(PayRailError::Unauthorized);
        }

        let mut milestone = agreement
            .milestones
            .get(milestone_index)
            .ok_or(PayRailError::InvalidMilestoneIndex)?;

        if milestone.status != MilestoneStatus::Pending
            && milestone.status != MilestoneStatus::Submitted
        {
            return Err(PayRailError::InvalidMilestoneStatus);
        }

        milestone.status = MilestoneStatus::Disputed;
        agreement.milestones.set(milestone_index, milestone);
        write_agreement(&env, &agreement);

        emit_event(&env, symbol_short!("dispute"), caller, milestone_index);
        Ok(())
    }

    /// Resolve a disputed milestone by splitting funds between recipient and employer (arbiter only).
    pub fn resolve_dispute(
        env: Env,
        agreement_id: u64,
        milestone_index: u32,
        recipient_bps: u32,
    ) -> Result<(i128, i128), PayRailError> {
        let config = read_config(&env)?;
        let mut agreement = read_agreement(&env, agreement_id)?;
        ensure_active_milestone_agreement(&agreement)?;

        let arbiter = agreement
            .arbiter
            .clone()
            .ok_or(PayRailError::Unauthorized)?;
        arbiter.require_auth();

        if recipient_bps as i128 > BPS_DENOMINATOR {
            return Err(PayRailError::InvalidSplitBps);
        }

        let mut milestone = agreement
            .milestones
            .get(milestone_index)
            .ok_or(PayRailError::InvalidMilestoneIndex)?;

        if milestone.status != MilestoneStatus::Disputed {
            return Err(PayRailError::InvalidMilestoneStatus);
        }

        let recipient_gross = (milestone.amount * recipient_bps as i128) / BPS_DENOMINATOR;
        let employer_refund = milestone.amount - recipient_gross;

        let mut recipient_net: i128 = 0;
        if recipient_gross > 0 {
            let (net, _fee) = disburse_with_fee(
                &env,
                &agreement.token,
                &agreement.recipient,
                &config.fee_collector,
                config.fee_bps,
                recipient_gross,
            );
            recipient_net = net;
        }

        if employer_refund > 0 {
            let token_client = token::Client::new(&env, &agreement.token);
            token_client.transfer(
                &env.current_contract_address(),
                &agreement.employer,
                &employer_refund,
            );
        }

        milestone.status = MilestoneStatus::Resolved;
        agreement.milestones.set(milestone_index, milestone.clone());
        agreement.claimed_amount += recipient_gross;
        if all_milestones_finalized(&agreement.milestones) {
            agreement.status = AgreementStatus::Completed;
        }
        write_agreement(&env, &agreement);
        bump_instance(&env);

        emit_event(&env, symbol_short!("resolve"), arbiter, milestone_index);
        Ok((recipient_net, employer_refund))
    }

    /// Fetch a single agreement by ID.
    pub fn get_agreement(env: Env, agreement_id: u64) -> Result<Agreement, PayRailError> {
        read_agreement(&env, agreement_id)
    }

    /// List all agreement IDs created by an employer.
    pub fn get_employer_agreements(env: Env, employer: Address) -> Vec<u64> {
        read_address_agreements(&env, &DataKey::EmployerAgreements(employer))
    }

    /// List all agreement IDs assigned to a recipient.
    pub fn get_recipient_agreements(env: Env, recipient: Address) -> Vec<u64> {
        read_address_agreements(&env, &DataKey::RecipientAgreements(recipient))
    }

    /// Return the current protocol configuration.
    pub fn get_protocol_config(env: Env) -> Result<ProtocolConfig, PayRailError> {
        read_config(&env)
    }

    /// Return total number of agreements created.
    pub fn get_agreement_count(env: Env) -> u64 {
        read_agreement_count(&env)
    }
}

fn validate_stream_params(
    total_amount: i128,
    start_time: u64,
    cliff_time: u64,
    end_time: u64,
) -> Result<(), PayRailError> {
    if total_amount <= 0 {
        return Err(PayRailError::InvalidAmount);
    }
    if start_time >= end_time || cliff_time < start_time || cliff_time > end_time {
        return Err(PayRailError::InvalidTimeRange);
    }
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn store_stream_agreement(
    env: &Env,
    employer: &Address,
    recipient: &Address,
    token: &Address,
    total_amount: i128,
    start_time: u64,
    cliff_time: u64,
    end_time: u64,
    cancellable: bool,
) -> u64 {
    let id = next_agreement_id(env);
    let agreement = Agreement {
        id,
        kind: AgreementKind::Stream,
        status: AgreementStatus::Active,
        employer: employer.clone(),
        recipient: recipient.clone(),
        arbiter: None,
        token: token.clone(),
        total_amount,
        claimed_amount: 0,
        start_time,
        cliff_time,
        end_time,
        cancellable,
        milestones: Vec::new(env),
        created_at: env.ledger().timestamp(),
    };

    write_agreement(env, &agreement);
    append_party_indexes(env, employer, recipient, id);
    id
}

fn compute_stream_claimable(agreement: &Agreement, now: u64) -> i128 {
    if now < agreement.cliff_time {
        return 0;
    }
    let vested = if now >= agreement.end_time {
        agreement.total_amount
    } else {
        let elapsed = (now - agreement.start_time) as i128;
        let duration = (agreement.end_time - agreement.start_time) as i128;
        (agreement.total_amount * elapsed) / duration
    };
    let claimable = vested - agreement.claimed_amount;
    if claimable > 0 {
        claimable
    } else {
        0
    }
}

fn disburse_with_fee(
    env: &Env,
    token: &Address,
    recipient: &Address,
    fee_collector: &Address,
    fee_bps: u32,
    gross_amount: i128,
) -> (i128, i128) {
    let fee = (gross_amount * fee_bps as i128) / BPS_DENOMINATOR;
    let net = gross_amount - fee;
    let token_client = token::Client::new(env, token);
    let contract_addr = env.current_contract_address();

    if net > 0 {
        token_client.transfer(&contract_addr, recipient, &net);
    }
    if fee > 0 {
        token_client.transfer(&contract_addr, fee_collector, &fee);
    }
    (net, fee)
}

fn ensure_active_milestone_agreement(agreement: &Agreement) -> Result<(), PayRailError> {
    if agreement.kind != AgreementKind::Milestone {
        return Err(PayRailError::InvalidAgreementType);
    }
    if agreement.status != AgreementStatus::Active {
        return Err(PayRailError::AgreementInactive);
    }
    Ok(())
}

fn all_milestones_finalized(milestones: &Vec<Milestone>) -> bool {
    for m in milestones.iter() {
        if m.status != MilestoneStatus::Approved && m.status != MilestoneStatus::Resolved {
            return false;
        }
    }
    true
}

#[allow(deprecated)]
fn emit_event<T: soroban_sdk::IntoVal<Env, soroban_sdk::Val>>(
    env: &Env,
    topic: Symbol,
    actor: Address,
    data: T,
) {
    env.events().publish((symbol_short!("payrail"), topic, actor), data);
}
