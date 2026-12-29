export type ModuleId = 'overview' | 'sentinel' | 'scan' | 'risk' | 'code' | 'agile' | 'proof' | 'supply' | 'device' | 'academy'

export type DemoState = {
  scanComplete: boolean
  scanProgress: number
  prCreated: boolean
  prApproved: boolean
  policy: 'classical' | 'hybrid' | 'pqc-only'
  labValidated: boolean
  rollbackTested: boolean
  supplierRequests: string[]
  deviceVerified: boolean
  academyCompleted: string[]
  evidenceGenerated: boolean
  impactRuns: number
  activity: Activity[]
}

export type Activity = {
  id: string
  time: string
  module: string
  text: string
  tone?: 'good' | 'warn' | 'info'
}

export const initialState: DemoState = {
  scanComplete: false,
  scanProgress: 0,
  prCreated: false,
  prApproved: false,
  policy: 'classical',
  labValidated: false,
  rollbackTested: false,
  supplierRequests: [],
  deviceVerified: false,
  academyCompleted: [],
  evidenceGenerated: false,
  impactRuns: 0,
  activity: [
    { id: 'a0', time: '09:00:00', module: 'Q-Console', text: 'Albion Mutual Bank demonstration workspace opened', tone: 'info' },
  ],
}

export const modules: { id: ModuleId; name: string; short: string; description: string; group: string }[] = [
  { id: 'overview', name: 'Q-Console', short: 'Console', description: 'Executive mission control', group: 'Command' },
  { id: 'sentinel', name: 'Q-Sentinel', short: 'Sentinel', description: 'Threat and regulatory intelligence', group: 'Discover' },
  { id: 'scan', name: 'Q-Scan', short: 'Scan', description: 'Cryptographic discovery and CBOM', group: 'Discover' },
  { id: 'risk', name: 'Q-Risk', short: 'Risk', description: 'Exposure and migration priority', group: 'Discover' },
  { id: 'code', name: 'Q-Code', short: 'Code', description: 'Human-approved remediation agent', group: 'Transform' },
  { id: 'agile', name: 'Q-Agile + Q-Lab', short: 'Agile + Lab', description: 'Policy change and migration rehearsal', group: 'Transform' },
  { id: 'device', name: 'Q-Device', short: 'Device', description: 'Hardware-rooted firmware assurance', group: 'Transform' },
  { id: 'supply', name: 'Q-Supply', short: 'Supply', description: 'Supplier passports and evidence', group: 'Prove' },
  { id: 'proof', name: 'Q-Proof', short: 'Proof', description: 'Continuous score and evidence packs', group: 'Prove' },
  { id: 'academy', name: 'Q-Academy', short: 'Academy', description: 'Board and practitioner learning', group: 'Prove' },
]

export const demoSteps: { module: ModuleId; title: string; minute: string; action: string }[] = [
  { module: 'sentinel', title: 'Establish the clock', minute: '00–03', action: 'Review the regulatory and threat scenario' },
  { module: 'scan', title: 'Discover the estate', minute: '03–07', action: 'Run the authorised lab scan and export CBOM' },
  { module: 'risk', title: 'Rank what matters', minute: '07–09', action: 'Compare data lifetime with migration time' },
  { module: 'code', title: 'Approve remediation', minute: '09–12', action: 'Create and approve the payments service fix' },
  { module: 'agile', title: 'Prove crypto-agility', minute: '12–15', action: 'Switch to hybrid and run the full-path lab' },
  { module: 'supply', title: 'Close supplier gaps', minute: '15–17', action: 'Request critical supplier evidence' },
  { module: 'proof', title: 'Export the proof', minute: '17–20', action: 'Generate the regulator-ready evidence pack' },
]

export type CryptoAsset = {
  id: string
  service: string
  asset: string
  type: string
  algorithm: string
  owner: string
  criticality: 'Critical' | 'High' | 'Medium' | 'Low'
  status: 'Vulnerable' | 'Hybrid' | 'Ready' | 'Unknown'
  evidence: string
  shelfLife: number
  migration: number
}

export const cryptoAssets: CryptoAsset[] = [
  { id: 'AST-001', service: 'Mortgage archive', asset: 'archive-api.albion.lab:443', type: 'TLS', algorithm: 'RSA-2048 / ECDSA', owner: 'Retail Platforms', criticality: 'Critical', status: 'Vulnerable', evidence: 'Live TLS + CBOM', shelfLife: 25, migration: 4 },
  { id: 'AST-002', service: 'Payments orchestration', asset: 'payments-core / auth.go', type: 'Source code', algorithm: 'RSA key transport', owner: 'Payments Engineering', criticality: 'Critical', status: 'Vulnerable', evidence: 'Repository + runtime', shelfLife: 12, migration: 3 },
  { id: 'AST-003', service: 'Customer identity', asset: 'idp.albion.lab signing key', type: 'Private PKI', algorithm: 'ECDSA P-256', owner: 'Identity Services', criticality: 'Critical', status: 'Vulnerable', evidence: 'PKI connector', shelfLife: 15, migration: 5 },
  { id: 'AST-004', service: 'Partner gateway', asset: 'partner-vpn-02.albion.lab', type: 'IPsec', algorithm: 'IKEv2 / DH group 14', owner: 'Network Operations', criticality: 'High', status: 'Unknown', evidence: 'Supplier declaration', shelfLife: 10, migration: 6 },
  { id: 'AST-005', service: 'Software releases', asset: 'release-signer-01', type: 'Code signing', algorithm: 'RSA-3072', owner: 'Platform Security', criticality: 'High', status: 'Vulnerable', evidence: 'CI/CD connector', shelfLife: 20, migration: 3 },
  { id: 'AST-006', service: 'Public web edge', asset: 'www.albion.lab:443', type: 'TLS', algorithm: 'X25519MLKEM768', owner: 'Digital Channels', criticality: 'Medium', status: 'Hybrid', evidence: 'Two independent probes', shelfLife: 2, migration: 1 },
  { id: 'AST-007', service: 'Branch file transfer', asset: 'sftp-branch-04.albion.lab:22', type: 'SSH', algorithm: 'curve25519-sha256', owner: 'Branch Technology', criticality: 'High', status: 'Vulnerable', evidence: 'Authorised lab probe', shelfLife: 8, migration: 4 },
  { id: 'AST-008', service: 'Marketing analytics', asset: 'campaign-export-key', type: 'Application data', algorithm: 'AES-256-GCM', owner: 'Data Platforms', criticality: 'Low', status: 'Ready', evidence: 'KMS metadata', shelfLife: 1, migration: 1 },
]

// The S-QRbD ladder is QRbD v0.9. A level is awarded only by an assessor; the score shows progress
// between levels and never awards one (QRbD 4.1.1). Albion's last assessment found Level 1.
export const LEVELS = ['No level', 'Aware', 'Inventoried', 'Agile', 'Migrated', 'Quantum-native'] as const
export const assessedLevel = 1

// Public facts: every row re-read from its primary source on 29 Dec 2026. Asset counts are Albion's fictional demo data.
export const intelligence = [
  { severity: 'Action', date: '26 NOV 2026', title: 'Bank of England: "The immediate financial stability priority is an orderly transition to quantum-resistant cryptography"', source: 'Bank of England Financial Stability Report, November 2026 (section 5.3)', url: 'https://www.bankofengland.co.uk/financial-stability-report/2026/november-2026', impact: 'Compare the roadmap with the FPC expectation; brief the board', affected: 1240 },
  { severity: 'Action', date: '27 OCT 2026', title: 'NIST IR 8547 final: all quantum-vulnerable public-key algorithms deprecated after 2030, disallowed after 2035', source: 'NIST', url: 'https://doi.org/10.6028/NIST.IR.8547', impact: 'RSA and ECC of 128 bits or more now deprecated after 2030 too (the 2024 draft deprecated only 112-bit)', affected: 482 },
  { severity: 'Watch', date: '13 JAN 2026', title: 'G7 Cyber Expert Group roadmap for the financial sector', source: 'G7 CEG statement (HM Treasury, GOV.UK)', url: 'https://www.gov.uk/government/publications/advancing-a-coordinated-roadmap-for-the-transition-to-post-quantum-cryptography-in-the-financial-sector', impact: 'Not prescriptive: most critical systems by 2030-32 as an example; 2035 as an overall target', affected: 0 },
  { severity: 'Research', date: 'MAR 2025', title: 'NIST IR 8545: HQC to be standardised, "to augment its key-establishment portfolio"', source: 'NIST IR 8545 (March 2025)', url: 'https://csrc.nist.gov/pubs/ir/8545/final', impact: 'Preserve algorithm agility; no deployment change required', affected: 0 },
]

// Public facts: every row re-read from its primary source on 29 Dec 2026 (the URL given).
export const deadlines = [
  { year: '2026', date: '31 DEC', title: 'National PQC transition roadmaps; First Steps done', scope: 'EU coordinated roadmap (Member States)', status: 'Coordinated roadmap', url: 'https://digital-strategy.ec.europa.eu/en/library/coordinated-implementation-roadmap-transition-post-quantum-cryptography' },
  { year: '2027', date: '15 MAR', title: 'Public TLS certificates: 100-day maximum validity', scope: 'CA/Browser Forum Baseline Requirements 6.3.2 (v2.3.2)', status: 'Industry rule', url: 'https://github.com/cabforum/servercert/blob/main/docs/BR.md' },
  { year: '2027', date: 'MID', title: 'PQC roadmap "drawn up by mid-2027 at the latest", from a board-adopted strategy', scope: 'FINMA supervised institutions (Guidance 05/2026)', status: 'Recommendation', url: 'https://www.finma.ch/en/news/2026/07/20260709-mm-am-05-26/' },
  { year: '2027', date: '11 DEC', title: 'EU Cyber Resilience Act: "main obligations" apply', scope: 'Products with digital elements (European Commission)', status: 'Law', url: 'https://digital-strategy.ec.europa.eu/en/policies/cyber-resilience-act' },
  { year: '2028', date: 'BY', title: 'Discovery, assessment and an initial migration plan', scope: 'UK NCSC timeline', status: 'Guidance', url: 'https://www.ncsc.gov.uk/guidance/pqc-migration-timelines' },
  { year: '2029', date: '15 MAR', title: 'Public TLS certificates: 47-day maximum validity', scope: 'CA/Browser Forum Baseline Requirements 6.3.2 (v2.3.2)', status: 'Industry rule', url: 'https://github.com/cabforum/servercert/blob/main/docs/BR.md' },
  { year: '2030', date: '31 DEC', title: 'High-risk use cases migrated to PQC', scope: 'EU coordinated roadmap (Member States)', status: 'Coordinated roadmap', url: 'https://digital-strategy.ec.europa.eu/en/library/coordinated-implementation-roadmap-transition-post-quantum-cryptography' },
  { year: '2030', date: '31 DEC', title: 'Quantum-resistant key establishment for high value and high impact systems', scope: 'US federal agencies: OMB M-26-15, as NIST IR 8547 states', status: 'Federal requirement', url: 'https://doi.org/10.6028/NIST.IR.8547' },
  { year: '2030', date: 'AFTER', title: 'All quantum-vulnerable public-key algorithms deprecated', scope: 'NIST IR 8547 (final, October 2026)', status: 'Guidance', url: 'https://doi.org/10.6028/NIST.IR.8547' },
  { year: '2031', date: 'BY', title: 'Highest-priority migrations complete', scope: 'UK NCSC timeline', status: 'Guidance', url: 'https://www.ncsc.gov.uk/guidance/pqc-migration-timelines' },
  { year: '2031', date: 'END', title: 'High-priority systems migrated', scope: 'Government of Canada (ITSM.40.001)', status: 'Government roadmap', url: 'https://www.cyber.gc.ca/en/guidance/roadmap-migration-post-quantum-cryptography-government-canada-itsm40001' },
  { year: '2035', date: 'BY', title: 'Complete migration to PQC', scope: 'UK NCSC timeline · Government of Canada (end of 2035) · EU: medium-risk use cases', status: 'Guidance', url: 'https://www.ncsc.gov.uk/guidance/pqc-migration-timelines' },
  { year: '2035', date: 'AFTER', title: 'All quantum-vulnerable public-key algorithms disallowed', scope: 'NIST IR 8547 (final, October 2026)', status: 'Guidance', url: 'https://doi.org/10.6028/NIST.IR.8547' },
]

export const lessons = [
  { id: 'L1', title: 'The board’s cryptographic accountability', duration: '8 min', audience: 'Board', summary: 'Distinguish quantum uncertainty from present governance duties and assign accountable ownership.', question: 'What should a board approve first?', options: ['A secret Q-Day date', 'A scoped roadmap with owners and evidence', 'A proprietary encryption algorithm'], answer: 1 },
  { id: 'L2', title: 'From CBOM to business-service exposure', duration: '12 min', audience: 'CISO', summary: 'Understand why an inventory needs scope, provenance, confidence and business-service context.', question: 'What does an absent scan observation prove?', options: ['The asset is safe', 'No cryptography exists', 'Only that the method did not observe it'], answer: 2 },
  { id: 'L3', title: 'Hybrid migration without false assurance', duration: '15 min', audience: 'Engineering', summary: 'Test the full path, authentication, compatibility, silent fallback and rollback—not just a handshake.', question: 'What makes a hybrid migration verified?', options: ['A selected algorithm name', 'Full-path tests and closure evidence', 'A supplier roadmap'], answer: 1 },
  { id: 'L4', title: 'Procuring crypto-agility from suppliers', duration: '10 min', audience: 'Procurement', summary: 'Turn cryptographic change into measurable contractual outcomes with test rights and evidence expiry.', question: 'Which clause is most useful?', options: ['Supplier is permanently quantum-safe', 'Current CBOM, upgrade SLA and test rights', 'No cryptographic disclosure'], answer: 1 },
]
