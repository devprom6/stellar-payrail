#![cfg(test)]

use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token, vec, Address, Env, String,
};

use crate::{
    AgreementStatus, BatchStreamItem, MilestoneInput, MilestoneStatus, PayRailError,
    PayRailEscrowContract, PayRailEscrowContractClient,
};

struct TestFixture<'a> {
    env: Env,
    client: PayRailEscrowContractClient<'a>,
    admin: Address,
    fee_collector: Address,
    employer: Address,
    recipient: Address,
    arbiter: Address,
    token_id: Address,
    token: token::Client<'a>,
}

fn setup_fixture<'a>() -> TestFixture<'a> {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_000);

    let contract_id = env.register(PayRailEscrowContract, ());
    let client = PayRailEscrowContractClient::new(&env, &contract_id);

    let admin = Address::generate(&env);
    let fee_collector = Address::generate(&env);
    let employer = Address::generate(&env);
    let recipient = Address::generate(&env);
    let arbiter = Address::generate(&env);

    let token_admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(token_admin);
    let token_id = sac.address();
    let token_admin_client = token::StellarAssetClient::new(&env, &token_id);
    let token = token::Client::new(&env, &token_id);

    token_admin_client.mint(&employer, &100_000_0000000);

    // 50 bps = 0.50%
    client.initialize(&admin, &fee_collector, &50);

    TestFixture {
        env,
        client,
        admin,
        fee_collector,
        employer,
        recipient,
        arbiter,
        token_id,
        token,
    }
}

#[test]
fn test_initialize_validation_and_fee_cap() {
    let f = setup_fixture();

    let dup = f
        .client
        .try_initialize(&f.admin, &f.fee_collector, &50);
    assert_eq!(dup, Err(Ok(PayRailError::AlreadyInitialized)));

    let high_fee = f.client.try_update_fee(&f.fee_collector, &501);
    assert_eq!(high_fee, Err(Ok(PayRailError::FeeTooHigh)));

    f.client.update_fee(&f.fee_collector, &100);
    let cfg = f.client.get_protocol_config();
    assert_eq!(cfg.fee_bps, 100);
}

#[test]
fn test_linear_stream_with_cliff_and_completion() {
    let f = setup_fixture();

    // 1000 USDC (7 decimals = 10_000_000_000)
    let total = 10_000_000_000i128;
    let id = f.client.create_stream(
        &f.employer,
        &f.recipient,
        &f.token_id,
        &total,
        &1_000,
        &1_200,
        &2_000,
        &true,
    );

    // Before cliff (t = 1100): 0 claimable
    f.env.ledger().set_timestamp(1_100);
    assert_eq!(f.client.get_claimable(&id), 0);
    assert_eq!(
        f.client.try_claim_stream(&id),
        Err(Ok(PayRailError::NothingToClaim))
    );

    // At 50% duration (t = 1500): 500 USDC vested, 0.5% fee = 2.5 USDC, net = 497.5 USDC
    f.env.ledger().set_timestamp(1_500);
    assert_eq!(f.client.get_claimable(&id), 5_000_000_000);
    let net_first = f.client.claim_stream(&id);
    assert_eq!(net_first, 4_975_000_000);
    assert_eq!(f.token.balance(&f.recipient), 4_975_000_000);
    assert_eq!(f.token.balance(&f.fee_collector), 25_000_000);

    // Past end_time (t = 2500): remaining 500 USDC vested & agreement completes
    f.env.ledger().set_timestamp(2_500);
    let net_second = f.client.claim_stream(&id);
    assert_eq!(net_second, 4_975_000_000);

    let agreement = f.client.get_agreement(&id);
    assert_eq!(agreement.status, AgreementStatus::Completed);
    assert_eq!(agreement.claimed_amount, total);
}

#[test]
fn test_cancel_stream_and_non_cancellable() {
    let f = setup_fixture();
    let initial_employer_bal = f.token.balance(&f.employer);

    let total = 10_000_000_000i128;
    let id = f.client.create_stream(
        &f.employer,
        &f.recipient,
        &f.token_id,
        &total,
        &1_000,
        &1_000,
        &2_000,
        &true,
    );

    // Cancel at 40% elapsed (t = 1400): 400 USDC accrued, 600 USDC refunded
    f.env.ledger().set_timestamp(1_400);
    let (recipient_net, refund) = f.client.cancel_stream(&id);
    assert_eq!(recipient_net, 3_980_000_000);
    assert_eq!(refund, 6_000_000_000);
    assert_eq!(f.token.balance(&f.employer), initial_employer_bal - 4_000_000_000);

    let agreement = f.client.get_agreement(&id);
    assert_eq!(agreement.status, AgreementStatus::Cancelled);

    // Non-cancellable stream rejects cancellation
    let locked_id = f.client.create_stream(
        &f.employer,
        &f.recipient,
        &f.token_id,
        &total,
        &1_400,
        &1_400,
        &2_400,
        &false,
    );
    assert_eq!(
        f.client.try_cancel_stream(&locked_id),
        Err(Ok(PayRailError::NotCancellable))
    );
}

#[test]
fn test_batch_streams_atomic_funding_and_claims() {
    let f = setup_fixture();
    let rec2 = Address::generate(&f.env);
    let rec3 = Address::generate(&f.env);
    let start_bal = f.token.balance(&f.employer);

    let items = vec![
        &f.env,
        BatchStreamItem {
            recipient: f.recipient.clone(),
            total_amount: 1_000_000_000,
            start_time: 1_000,
            cliff_time: 1_000,
            end_time: 2_000,
            cancellable: true,
        },
        BatchStreamItem {
            recipient: rec2.clone(),
            total_amount: 2_000_000_000,
            start_time: 1_000,
            cliff_time: 1_000,
            end_time: 2_000,
            cancellable: true,
        },
        BatchStreamItem {
            recipient: rec3.clone(),
            total_amount: 3_000_000_000,
            start_time: 1_000,
            cliff_time: 1_000,
            end_time: 2_000,
            cancellable: false,
        },
    ];

    let ids = f.client.create_batch_streams(&f.employer, &f.token_id, &items);
    assert_eq!(ids.len(), 3);
    assert_eq!(f.token.balance(&f.employer), start_bal - 6_000_000_000);

    f.env.ledger().set_timestamp(2_000);
    f.client.claim_stream(&ids.get(0).unwrap());
    f.client.claim_stream(&ids.get(1).unwrap());
    f.client.claim_stream(&ids.get(2).unwrap());

    assert_eq!(f.token.balance(&f.recipient), 995_000_000);
    assert_eq!(f.token.balance(&rec2), 1_990_000_000);
    assert_eq!(f.token.balance(&rec3), 2_985_000_000);
    assert_eq!(f.client.get_employer_agreements(&f.employer).len(), 3);
}

#[test]
fn test_milestone_escrow_lifecycle() {
    let f = setup_fixture();

    let milestones = vec![
        &f.env,
        MilestoneInput {
            description: String::from_str(&f.env, "Architecture & Spec"),
            amount: 4_000_000_000,
        },
        MilestoneInput {
            description: String::from_str(&f.env, "Mainnet Deployment"),
            amount: 6_000_000_000,
        },
    ];

    let id = f.client.create_milestone_escrow(
        &f.employer,
        &f.recipient,
        &f.arbiter,
        &f.token_id,
        &milestones,
    );

    f.client.submit_milestone(&id, &0);
    let ag_after_sub = f.client.get_agreement(&id);
    assert_eq!(
        ag_after_sub.milestones.get(0).unwrap().status,
        MilestoneStatus::Submitted
    );

    let net0 = f.client.approve_milestone(&id, &0);
    assert_eq!(net0, 3_980_000_000);

    f.client.submit_milestone(&id, &1);
    let net1 = f.client.approve_milestone(&id, &1);
    assert_eq!(net1, 5_970_000_000);

    let final_ag = f.client.get_agreement(&id);
    assert_eq!(final_ag.status, AgreementStatus::Completed);
    assert_eq!(f.token.balance(&f.recipient), 9_950_000_000);
    assert_eq!(f.token.balance(&f.fee_collector), 50_000_000);
}

#[test]
fn test_dispute_and_arbiter_split_resolution() {
    let f = setup_fixture();
    let start_employer = f.token.balance(&f.employer);

    let milestones = vec![
        &f.env,
        MilestoneInput {
            description: String::from_str(&f.env, "Security Audit"),
            amount: 10_000_000_000,
        },
    ];

    let id = f.client.create_milestone_escrow(
        &f.employer,
        &f.recipient,
        &f.arbiter,
        &f.token_id,
        &milestones,
    );

    f.client.submit_milestone(&id, &0);
    f.client.raise_dispute(&id, &0, &f.employer);

    // 70% to recipient (700 USDC gross -> 696.5 net, 3.5 fee), 30% refunded to employer (300 USDC)
    let (rec_net, emp_refund) = f.client.resolve_dispute(&id, &0, &7_000);
    assert_eq!(rec_net, 6_965_000_000);
    assert_eq!(emp_refund, 3_000_000_000);
    assert_eq!(f.token.balance(&f.recipient), 6_965_000_000);
    assert_eq!(f.token.balance(&f.employer), start_employer - 7_000_000_000);

    let ag = f.client.get_agreement(&id);
    assert_eq!(ag.status, AgreementStatus::Completed);
    assert_eq!(ag.milestones.get(0).unwrap().status, MilestoneStatus::Resolved);
}

#[test]
fn test_unauthorized_and_invalid_states() {
    let f = setup_fixture();
    let outsider = Address::generate(&f.env);

    let milestones = vec![
        &f.env,
        MilestoneInput {
            description: String::from_str(&f.env, "Deliverable"),
            amount: 1_000_000_000,
        },
    ];
    let id = f.client.create_milestone_escrow(
        &f.employer,
        &f.recipient,
        &f.arbiter,
        &f.token_id,
        &milestones,
    );

    let res = f.client.try_raise_dispute(&id, &0, &outsider);
    assert_eq!(res, Err(Ok(PayRailError::Unauthorized)));

    // Verify auth enforcement when mock_all_auths is disabled
    let env_strict = Env::default();
    let cid = env_strict.register(PayRailEscrowContract, ());
    let strict_client = PayRailEscrowContractClient::new(&env_strict, &cid);
    let admin = Address::generate(&env_strict);
    let fc = Address::generate(&env_strict);
    strict_client.initialize(&admin, &fc, &50);

    let auth_err = strict_client.try_update_fee(&fc, &100);
    assert!(auth_err.is_err());
}
