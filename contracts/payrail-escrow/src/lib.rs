#![no_std]

mod storage;
mod types;

#[cfg(test)]
mod test;

use soroban_sdk::{contract, contractevent, contractimpl, token, Address, BytesN, Env, Vec};

pub use crate::types::{
    Agreement, AgreementKind, AgreementStatus, BatchStreamItem, DataKey, Milestone, MilestoneInput,
    MilestoneStatus, PayRailError, ProtocolConfig, BPS_DENOMINATOR, DISPUTE_TIMEOUT_SECS,
    MAX_FEE_BPS,
};

use crate::storage::{
    append_party_index, bump_instance, next_agreement_id, read_agreement, read_agreement_count,
    read_config, read_party_agreements, read_party_agreements_page, write_agreement, write_config,
    ROLE_ARBITER, ROLE_EMPLOYER, ROLE_RECIPIENT,
};

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ProtocolInitialized {
    pub admin: Address,
    pub fee_collector: Address,
    pub fee_bps: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FeeUpdated {
    pub admin: Address,
    pub fee_collector: Address,
    pub fee_bps: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PauseUpdated {
    pub admin: Address,
    pub paused: bool,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AdminTransferred {
    pub old_admin: Address,
    pub new_admin: Address,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct StreamCreated {
    #[topic]
    pub agreement_id: u64,
    pub employer: Address,
    pub recipient: Address,
    pub total_amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct BatchStreamsCreated {
    pub employer: Address,
    pub count: u32,
    pub total_amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct StreamClaimed {
    #[topic]
    pub agreement_id: u64,
    pub recipient: Address,
    pub net_amount: i128,
    pub fee: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct StreamCancelled {
    #[topic]
    pub agreement_id: u64,
    pub employer: Address,
    pub recipient_net: i128,
    pub employer_refund: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MilestoneEscrowCreated {
    #[topic]
    pub agreement_id: u64,
    pub employer: Address,
    pub recipient: Address,
    pub arbiter: Address,
    pub total_amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MilestoneSubmitted {
    #[topic]
    pub agreement_id: u64,
    pub milestone_index: u32,
    pub recipient: Address,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MilestoneApproved {
    #[topic]
    pub agreement_id: u64,
    pub milestone_index: u32,
    pub net_amount: i128,
    pub fee: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DisputeRaised {
    #[topic]
    pub agreement_id: u64,
    pub milestone_index: u32,
    pub caller: Address,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DisputeResolved {
    #[topic]
    pub agreement_id: u64,
    pub milestone_index: u32,
    pub recipient_net: i128,
    pub employer_refund: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DisputeExpired {
    #[topic]
    pub agreement_id: u64,
    pub milestone_index: u32,
    pub employer_refund: i128,
}

#[contract]
pub struct PayRailEscrowContract;

#[contractimpl]
impl PayRailEscrowContract {
    /// Atomically initialize protocol configuration on deployment.
    pub fn __constructor(
        env: Env,
        admin: Address,
        fee_collector: Address,
        fee_bps: u32,
    ) -> Result<(), PayRailError> {
        if fee_bps > MAX_FEE_BPS {
            return Err(PayRailError::FeeTooHigh);
        }

        write_config(
            &env,
            &ProtocolConfig {
                admin: admin.clone(),
                fee_collector: fee_collector.clone(),
                fee_bps,
                paused: false,
            },
        );

        ProtocolInitialized {
            admin,
            fee_collector,
            fee_bps,
        }
        .publish(&env);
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
        config.fee_collector = fee_collector.clone();
        config.fee_bps = fee_bps;
        write_config(&env, &config);

        FeeUpdated {
            admin: config.admin,
            fee_collector,
            fee_bps,
        }
        .publish(&env);
        Ok(())
    }

    /// Pause or unpause creation of new agreements (admin only).
    /// Existing agreements remain claimable/approvable/cancellable so funds are never frozen.
    pub fn set_paused(env: Env, paused: bool) -> Result<(), PayRailError> {
        let mut config = read_config(&env)?;
        config.admin.require_auth();
        config.paused = paused;
        write_config(&env, &config);

        PauseUpdated {
            admin: config.admin,
            paused,
        }
        .publish(&env);
        Ok(())
    }

    /// Transfer protocol admin role with two-party authorization (current admin and new admin).
    pub fn transfer_admin(env: Env, new_admin: Address) -> Result<(), PayRailError> {
        let mut config = read_config(&env)?;
        config.admin.require_auth();
        new_admin.require_auth();

        let old_admin = config.admin;
        config.admin = new_admin.clone();
        write_config(&env, &config);

        AdminTransferred {
            old_admin,
            new_admin,
        }
        .publish(&env);
        Ok(())
    }

    /// Upgrade contract WASM hash (admin only).
    pub fn upgrade(env: Env, new_wasm_hash: BytesN<32>) -> Result<(), PayRailError> {
        let config = read_config(&env)?;
        config.admin.require_auth();
        env.deployer()
            .update_current_contract(soroban_sdk::ContractExecutable::Wasm(new_wasm_hash));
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
        let config = read_config(&env)?;
        if config.paused {
            return Err(PayRailError::ContractPaused);
        }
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

        StreamCreated {
            agreement_id: id,
            employer,
            recipient,
            total_amount,
        }
        .publish(&env);
        Ok(id)
    }

    /// Create multiple streaming payroll agreements in a single atomic token transfer.
    pub fn create_batch_streams(
        env: Env,
        employer: Address,
        token: Address,
        items: Vec<BatchStreamItem>,
    ) -> Result<Vec<u64>, PayRailError> {
        let config = read_config(&env)?;
        if config.paused {
            return Err(PayRailError::ContractPaused);
        }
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
            total_batch_amount = total_batch_amount
                .checked_add(item.total_amount)
                .ok_or(PayRailError::Overflow)?;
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

        BatchStreamsCreated {
            employer,
            count: ids.len(),
            total_amount: total_batch_amount,
        }
        .publish(&env);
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
        compute_stream_claimable(&agreement, env.ledger().timestamp())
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

        let claimable = compute_stream_claimable(&agreement, env.ledger().timestamp())?;
        if claimable <= 0 {
            return Err(PayRailError::NothingToClaim);
        }

        let (net_amount, fee) = disburse_with_fee(
            &env,
            &agreement.token,
            &agreement.recipient,
            &config.fee_collector,
            config.fee_bps,
            claimable,
        )?;

        agreement.claimed_amount = agreement
            .claimed_amount
            .checked_add(claimable)
            .ok_or(PayRailError::Overflow)?;
        if agreement.claimed_amount >= agreement.total_amount {
            agreement.status = AgreementStatus::Completed;
        }
        write_agreement(&env, &agreement);
        bump_instance(&env);

        StreamClaimed {
            agreement_id,
            recipient: agreement.recipient,
            net_amount,
            fee,
        }
        .publish(&env);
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

        let claimable = compute_stream_claimable(&agreement, env.ledger().timestamp())?;
        let unvested = agreement
            .total_amount
            .checked_sub(agreement.claimed_amount)
            .and_then(|v| v.checked_sub(claimable))
            .ok_or(PayRailError::Overflow)?;

        let mut recipient_net: i128 = 0;
        if claimable > 0 {
            let (net, _fee) = disburse_with_fee(
                &env,
                &agreement.token,
                &agreement.recipient,
                &config.fee_collector,
                config.fee_bps,
                claimable,
            )?;
            recipient_net = net;
            agreement.claimed_amount = agreement
                .claimed_amount
                .checked_add(claimable)
                .ok_or(PayRailError::Overflow)?;
        }

        if unvested > 0 {
            let token_client = token::Client::new(&env, &agreement.token);
            token_client.transfer(&env.current_contract_address(), &agreement.employer, &unvested);
        }

        agreement.status = AgreementStatus::Cancelled;
        write_agreement(&env, &agreement);
        bump_instance(&env);

        StreamCancelled {
            agreement_id,
            employer: agreement.employer,
            recipient_net,
            employer_refund: unvested,
        }
        .publish(&env);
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
        let config = read_config(&env)?;
        if config.paused {
            return Err(PayRailError::ContractPaused);
        }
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
            total_amount = total_amount
                .checked_add(m.amount)
                .ok_or(PayRailError::Overflow)?;
            stored_milestones.push_back(Milestone {
                description: m.description,
                amount: m.amount,
                status: MilestoneStatus::Pending,
                disputed_at: 0,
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
            arbiter: Some(arbiter.clone()),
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
        append_party_index(&env, &employer, ROLE_EMPLOYER, id);
        append_party_index(&env, &recipient, ROLE_RECIPIENT, id);
        append_party_index(&env, &arbiter, ROLE_ARBITER, id);

        MilestoneEscrowCreated {
            agreement_id: id,
            employer,
            recipient,
            arbiter,
            total_amount,
        }
        .publish(&env);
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

        MilestoneSubmitted {
            agreement_id,
            milestone_index,
            recipient: agreement.recipient,
        }
        .publish(&env);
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

        let (net_amount, fee) = disburse_with_fee(
            &env,
            &agreement.token,
            &agreement.recipient,
            &config.fee_collector,
            config.fee_bps,
            milestone.amount,
        )?;

        milestone.status = MilestoneStatus::Approved;
        agreement.milestones.set(milestone_index, milestone.clone());
        agreement.claimed_amount = agreement
            .claimed_amount
            .checked_add(milestone.amount)
            .ok_or(PayRailError::Overflow)?;
        if all_milestones_finalized(&agreement.milestones) {
            agreement.status = AgreementStatus::Completed;
        }
        write_agreement(&env, &agreement);
        bump_instance(&env);

        MilestoneApproved {
            agreement_id,
            milestone_index,
            net_amount,
            fee,
        }
        .publish(&env);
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
        milestone.disputed_at = env.ledger().timestamp();
        agreement.milestones.set(milestone_index, milestone);
        write_agreement(&env, &agreement);

        DisputeRaised {
            agreement_id,
            milestone_index,
            caller,
        }
        .publish(&env);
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

        let recipient_gross = milestone
            .amount
            .checked_mul(recipient_bps as i128)
            .ok_or(PayRailError::Overflow)?
            / BPS_DENOMINATOR;
        let employer_refund = milestone
            .amount
            .checked_sub(recipient_gross)
            .ok_or(PayRailError::Overflow)?;

        let mut recipient_net: i128 = 0;
        if recipient_gross > 0 {
            let (net, _fee) = disburse_with_fee(
                &env,
                &agreement.token,
                &agreement.recipient,
                &config.fee_collector,
                config.fee_bps,
                recipient_gross,
            )?;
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
        agreement.milestones.set(milestone_index, milestone);
        agreement.claimed_amount = agreement
            .claimed_amount
            .checked_add(recipient_gross)
            .ok_or(PayRailError::Overflow)?;
        if all_milestones_finalized(&agreement.milestones) {
            agreement.status = AgreementStatus::Completed;
        }
        write_agreement(&env, &agreement);
        bump_instance(&env);

        DisputeResolved {
            agreement_id,
            milestone_index,
            recipient_net,
            employer_refund,
        }
        .publish(&env);
        Ok((recipient_net, employer_refund))
    }

    /// Reclaim a disputed milestone back to the employer if the arbiter does not resolve within 14 days.
    pub fn cancel_expired_dispute(
        env: Env,
        agreement_id: u64,
        milestone_index: u32,
    ) -> Result<i128, PayRailError> {
        let _ = read_config(&env)?;
        let mut agreement = read_agreement(&env, agreement_id)?;
        ensure_active_milestone_agreement(&agreement)?;

        agreement.employer.require_auth();

        let mut milestone = agreement
            .milestones
            .get(milestone_index)
            .ok_or(PayRailError::InvalidMilestoneIndex)?;

        if milestone.status != MilestoneStatus::Disputed {
            return Err(PayRailError::InvalidMilestoneStatus);
        }

        let now = env.ledger().timestamp();
        if now < milestone.disputed_at.saturating_add(DISPUTE_TIMEOUT_SECS) {
            return Err(PayRailError::DisputeNotTimedOut);
        }

        let refund = milestone.amount;
        let token_client = token::Client::new(&env, &agreement.token);
        token_client.transfer(
            &env.current_contract_address(),
            &agreement.employer,
            &refund,
        );

        milestone.status = MilestoneStatus::Resolved;
        agreement.milestones.set(milestone_index, milestone);
        if all_milestones_finalized(&agreement.milestones) {
            agreement.status = AgreementStatus::Completed;
        }
        write_agreement(&env, &agreement);
        bump_instance(&env);

        DisputeExpired {
            agreement_id,
            milestone_index,
            employer_refund: refund,
        }
        .publish(&env);
        Ok(refund)
    }

    /// Fetch a single agreement by ID.
    pub fn get_agreement(env: Env, agreement_id: u64) -> Result<Agreement, PayRailError> {
        read_agreement(&env, agreement_id)
    }

    /// List agreement IDs created by an employer (up to 100 entries).
    pub fn get_employer_agreements(env: Env, employer: Address) -> Vec<u64> {
        read_party_agreements(&env, &employer, ROLE_EMPLOYER)
    }

    /// List agreement IDs assigned to a recipient (up to 100 entries).
    pub fn get_recipient_agreements(env: Env, recipient: Address) -> Vec<u64> {
        read_party_agreements(&env, &recipient, ROLE_RECIPIENT)
    }

    /// List agreement IDs assigned to an arbiter (up to 100 entries).
    pub fn get_arbiter_agreements(env: Env, arbiter: Address) -> Vec<u64> {
        read_party_agreements(&env, &arbiter, ROLE_ARBITER)
    }

    /// Paginated list of agreement IDs created by an employer.
    pub fn get_employer_agreements_page(
        env: Env,
        employer: Address,
        offset: u32,
        limit: u32,
    ) -> Vec<u64> {
        read_party_agreements_page(&env, &employer, ROLE_EMPLOYER, offset, limit)
    }

    /// Paginated list of agreement IDs assigned to a recipient.
    pub fn get_recipient_agreements_page(
        env: Env,
        recipient: Address,
        offset: u32,
        limit: u32,
    ) -> Vec<u64> {
        read_party_agreements_page(&env, &recipient, ROLE_RECIPIENT, offset, limit)
    }

    /// Paginated list of agreement IDs assigned to an arbiter.
    pub fn get_arbiter_agreements_page(
        env: Env,
        arbiter: Address,
        offset: u32,
        limit: u32,
    ) -> Vec<u64> {
        read_party_agreements_page(&env, &arbiter, ROLE_ARBITER, offset, limit)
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
    append_party_index(env, employer, ROLE_EMPLOYER, id);
    append_party_index(env, recipient, ROLE_RECIPIENT, id);
    id
}

fn compute_stream_claimable(agreement: &Agreement, now: u64) -> Result<i128, PayRailError> {
    if now < agreement.cliff_time {
        return Ok(0);
    }
    let vested = if now >= agreement.end_time {
        agreement.total_amount
    } else {
        let elapsed = (now - agreement.start_time) as i128;
        let duration = (agreement.end_time - agreement.start_time) as i128;
        agreement
            .total_amount
            .checked_mul(elapsed)
            .ok_or(PayRailError::Overflow)?
            / duration
    };
    let claimable = vested
        .checked_sub(agreement.claimed_amount)
        .ok_or(PayRailError::Overflow)?;
    Ok(if claimable > 0 { claimable } else { 0 })
}

fn disburse_with_fee(
    env: &Env,
    token: &Address,
    recipient: &Address,
    fee_collector: &Address,
    fee_bps: u32,
    gross_amount: i128,
) -> Result<(i128, i128), PayRailError> {
    let fee = gross_amount
        .checked_mul(fee_bps as i128)
        .ok_or(PayRailError::Overflow)?
        / BPS_DENOMINATOR;
    let net = gross_amount
        .checked_sub(fee)
        .ok_or(PayRailError::Overflow)?;
    let token_client = token::Client::new(env, token);
    let contract_addr = env.current_contract_address();

    if net > 0 {
        token_client.transfer(&contract_addr, recipient, &net);
    }
    if fee > 0 {
        token_client.transfer(&contract_addr, fee_collector, &fee);
    }
    Ok((net, fee))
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
