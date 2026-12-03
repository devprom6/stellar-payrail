use soroban_sdk::{contracterror, contracttype, Address, String, Vec};

pub const MAX_FEE_BPS: u32 = 500; // 5.00%
pub const BPS_DENOMINATOR: i128 = 10_000;
pub const DISPUTE_TIMEOUT_SECS: u64 = 14 * 86_400; // 14 days

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum PayRailError {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    Unauthorized = 3,
    InvalidAmount = 4,
    InvalidTimeRange = 5,
    FeeTooHigh = 6,
    AgreementNotFound = 7,
    InvalidAgreementType = 8,
    NotCancellable = 9,
    AgreementInactive = 10,
    NothingToClaim = 11,
    InvalidMilestoneIndex = 12,
    InvalidMilestoneStatus = 13,
    EmptyBatch = 14,
    InvalidSplitBps = 15,
    Overflow = 16,
    ContractPaused = 17,
    DisputeNotTimedOut = 18,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ProtocolConfig {
    pub admin: Address,
    pub fee_collector: Address,
    pub fee_bps: u32,
    pub paused: bool,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum AgreementKind {
    Stream = 0,
    Milestone = 1,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum AgreementStatus {
    Active = 0,
    Completed = 1,
    Cancelled = 2,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum MilestoneStatus {
    Pending = 0,
    Submitted = 1,
    Approved = 2,
    Disputed = 3,
    Resolved = 4,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Milestone {
    pub description: String,
    pub amount: i128,
    pub status: MilestoneStatus,
    pub disputed_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MilestoneInput {
    pub description: String,
    pub amount: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct BatchStreamItem {
    pub recipient: Address,
    pub total_amount: i128,
    pub start_time: u64,
    pub cliff_time: u64,
    pub end_time: u64,
    pub cancellable: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Agreement {
    pub id: u64,
    pub kind: AgreementKind,
    pub status: AgreementStatus,
    pub employer: Address,
    pub recipient: Address,
    pub arbiter: Option<Address>,
    pub token: Address,
    pub total_amount: i128,
    pub claimed_amount: i128,
    pub start_time: u64,
    pub cliff_time: u64,
    pub end_time: u64,
    pub cancellable: bool,
    pub milestones: Vec<Milestone>,
    pub created_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    Config,
    AgreementCount,
    Agreement(u64),
    PartyCount(Address, u32),
    PartyAgreement(Address, u32, u64),
}
