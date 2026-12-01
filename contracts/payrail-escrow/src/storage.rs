use soroban_sdk::{Address, Env, Vec};

use crate::types::{Agreement, DataKey, PayRailError, ProtocolConfig};

const INSTANCE_TTL_THRESHOLD: u32 = 100_000;
const INSTANCE_TTL_EXTEND: u32 = 518_400; // ~30 days at 5s/ledger
const PERSISTENT_TTL_THRESHOLD: u32 = 100_000;
const PERSISTENT_TTL_EXTEND: u32 = 1_036_800; // ~60 days at 5s/ledger

pub fn bump_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(INSTANCE_TTL_THRESHOLD, INSTANCE_TTL_EXTEND);
}

pub fn has_config(env: &Env) -> bool {
    env.storage().instance().has(&DataKey::Config)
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

pub fn read_address_agreements(env: &Env, key: &DataKey) -> Vec<u64> {
    if let Some(ids) = env.storage().persistent().get::<DataKey, Vec<u64>>(key) {
        env.storage()
            .persistent()
            .extend_ttl(key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_EXTEND);
        ids
    } else {
        Vec::new(env)
    }
}

pub fn append_party_indexes(env: &Env, employer: &Address, recipient: &Address, id: u64) {
    let emp_key = DataKey::EmployerAgreements(employer.clone());
    let mut emp_ids = read_address_agreements(env, &emp_key);
    emp_ids.push_back(id);
    env.storage().persistent().set(&emp_key, &emp_ids);
    env.storage()
        .persistent()
        .extend_ttl(&emp_key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_EXTEND);

    let rec_key = DataKey::RecipientAgreements(recipient.clone());
    let mut rec_ids = read_address_agreements(env, &rec_key);
    rec_ids.push_back(id);
    env.storage().persistent().set(&rec_key, &rec_ids);
    env.storage()
        .persistent()
        .extend_ttl(&rec_key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_EXTEND);
}
