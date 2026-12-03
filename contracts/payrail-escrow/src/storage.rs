use soroban_sdk::{Address, Env, Vec};

use crate::types::{Agreement, DataKey, PayRailError, ProtocolConfig};

pub const ROLE_EMPLOYER: u32 = 0;
pub const ROLE_RECIPIENT: u32 = 1;
pub const ROLE_ARBITER: u32 = 2;

const DEFAULT_LIST_LIMIT: u32 = 100;
const INSTANCE_TTL_THRESHOLD: u32 = 100_000;
const INSTANCE_TTL_EXTEND: u32 = 518_400; // ~30 days at 5s/ledger
const PERSISTENT_TTL_THRESHOLD: u32 = 100_000;
const PERSISTENT_TTL_EXTEND: u32 = 1_036_800; // ~60 days at 5s/ledger

pub fn bump_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(INSTANCE_TTL_THRESHOLD, INSTANCE_TTL_EXTEND);
}

pub fn read_config(env: &Env) -> Result<ProtocolConfig, PayRailError> {
    env.storage()
        .instance()
        .get(&DataKey::Config)
        .ok_or(PayRailError::NotInitialized)
}

pub fn write_config(env: &Env, config: &ProtocolConfig) {
    env.storage().instance().set(&DataKey::Config, config);
    bump_instance(env);
}

pub fn read_agreement_count(env: &Env) -> u64 {
    env.storage()
        .instance()
        .get(&DataKey::AgreementCount)
        .unwrap_or(0)
}

pub fn next_agreement_id(env: &Env) -> u64 {
    let next = read_agreement_count(env) + 1;
    env.storage()
        .instance()
        .set(&DataKey::AgreementCount, &next);
    bump_instance(env);
    next
}

pub fn read_agreement(env: &Env, id: u64) -> Result<Agreement, PayRailError> {
    let key = DataKey::Agreement(id);
    let agreement: Agreement = env
        .storage()
        .persistent()
        .get(&key)
        .ok_or(PayRailError::AgreementNotFound)?;
    env.storage()
        .persistent()
        .extend_ttl(&key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_EXTEND);
    Ok(agreement)
}

pub fn write_agreement(env: &Env, agreement: &Agreement) {
    let key = DataKey::Agreement(agreement.id);
    env.storage().persistent().set(&key, agreement);
    env.storage()
        .persistent()
        .extend_ttl(&key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_EXTEND);
}

pub fn append_party_index(env: &Env, party: &Address, role: u32, agreement_id: u64) {
    let count_key = DataKey::PartyCount(party.clone(), role);
    let count: u64 = env.storage().persistent().get(&count_key).unwrap_or(0);

    let item_key = DataKey::PartyAgreement(party.clone(), role, count);
    env.storage().persistent().set(&item_key, &agreement_id);
    env.storage()
        .persistent()
        .extend_ttl(&item_key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_EXTEND);

    env.storage().persistent().set(&count_key, &(count + 1));
    env.storage()
        .persistent()
        .extend_ttl(&count_key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_EXTEND);
}

pub fn read_party_agreements_page(
    env: &Env,
    party: &Address,
    role: u32,
    offset: u32,
    limit: u32,
) -> Vec<u64> {
    let count_key = DataKey::PartyCount(party.clone(), role);
    let count: u64 = env.storage().persistent().get(&count_key).unwrap_or(0);
    if count > 0 {
        env.storage()
            .persistent()
            .extend_ttl(&count_key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_EXTEND);
    }

    let mut out = Vec::new(env);
    let start = offset as u64;
    if start >= count || limit == 0 {
        return out;
    }

    let end = start.saturating_add(limit as u64).min(count);
    for idx in start..end {
        let item_key = DataKey::PartyAgreement(party.clone(), role, idx);
        if let Some(id) = env.storage().persistent().get::<DataKey, u64>(&item_key) {
            env.storage()
                .persistent()
                .extend_ttl(&item_key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_EXTEND);
            out.push_back(id);
        }
    }
    out
}

pub fn read_party_agreements(env: &Env, party: &Address, role: u32) -> Vec<u64> {
    read_party_agreements_page(env, party, role, 0, DEFAULT_LIST_LIMIT)
}
