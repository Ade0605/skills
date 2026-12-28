// Q-Supply: a prime's view of its suppliers' QRbD standing, computed by the engine (qready/supply.py).
// Served by `qr serve --supply`, the view is recomputed for any date from a verified register; on a
// static host it is the engine's saved output for the sample date (supply-view.json).
/* eslint-disable react-refresh/only-export-components -- the view type and helpers sit with the panel that uses them */
import saved from './supply-view.json'

export type SupplierRow = {
  id: string; name: string; tier: number | null; parent: string | null; supplies: string[]; criticality: number
  certificate: string | null; status: string; certified_level: number; own_level: number; effective_level: number
  limited_by: string | null; expires: string | null; fix_by: string | null; reason: string | null; uncovered: string[]
  exemption: { applies: boolean; problem: string | null; reason?: string; approved_by?: string; review_by?: string }
  depth: number; standing: string; expiring: boolean; action: string
}
export type SupplyView = {
  prime: string; programme: string; as_of: string; sample_as_of: string; shared_bundles: string[]
  requirement_now: { level: number; by: string } | null; requirement_next: { level: number; by: string } | null
  register: { entries: number; head_sha384: string | null; issuer_key: string | null }
  summary: { suppliers: number; counted: number; exempt: number; meets_next: number; weighted_readiness: number; standing: Record<string, number>; status: Record<string, number> }
  suppliers: SupplierRow[]
  actions: { supplier: string; id: string; criticality: number; action: string }[]
  shared_crypto: { algorithm: string; suppliers: string[]; uses: number; critical: number }[]
}
export const SAVED_VIEW = saved as SupplyView

export const standingTone = (s: string) => s === 'non-compliant' ? 'critical' : s === 'at risk' || s === 'behind plan' ? 'warn' : s === 'meets' ? 'good' : 'neutral'
export const statusTone = (s: string) => s === 'active' ? 'good' : s === 'fix-window' ? 'warn' : s === 'uncertified' ? 'neutral' : 'critical'
