// The Q-Ready risk model, ported line for line from qready/risk.py (MODEL_VERSION must match).
// P = I x V x U: impact 1-5, V = quantum status x exposure, U = urgency from Mosca's X + Y - Z.
export const MODEL_VERSION = '2026.12.1'
export const SCENARIO_YEAR = { early: 2030, central: 2033, late: 2037 } as const
export type Scenario = keyof typeof SCENARIO_YEAR
export const BASE = { broken: 1.0, unknown: 0.7, weakened: 0.4, resistant: 0.05 } as const
export const EXPOSURE = { external: 1.0, internal: 0.7, offline: 0.4 } as const
export type Status = keyof typeof BASE
export type Exposure = keyof typeof EXPOSURE

/** Years from `today` to the start of `year`, as risk.years_to: day of year counted from 0, over 365. */
export function yearsTo(year: number, today: Date): number {
  const y = today.getFullYear()
  const dayIndex = Math.round((Date.UTC(y, today.getMonth(), today.getDate()) - Date.UTC(y, 0, 1)) / 86400000)
  return Math.max(0, year - (y + dayIndex / 365))
}
export const urgency = (x: number, y: number, z: number) => Math.min(2, Math.max(0, 1 + ((x + y) - z) / 5))
/** Python's round(v, 2) for v >= 0. toFixed rounds the exact binary value correctly, as Python does,
 *  except on exact ties, which Python breaks to even. An exact tie at 2 places is only possible when
 *  v is an odd multiple of 1/8 (v * 100 = 12.5 x odd), and then v * 100 is exact. */
export function round2(v: number): number {
  const e = v * 8
  if (Number.isInteger(e) && e % 2 === 1) { const f = Math.floor(v * 100); return (f % 2 === 0 ? f : f + 1) / 100 }
  return Number(v.toFixed(2))
}
export const pScore = (i: number, v: number, x: number, y: number, year: number, today: Date) => round2(i * v * urgency(x, y, yearsTo(year, today)))
export function scoreValues(i: number, v: number, x: number, y: number, today: Date): Record<Scenario, number> {
  return { early: pScore(i, v, x, y, SCENARIO_YEAR.early, today), central: pScore(i, v, x, y, SCENARIO_YEAR.central, today), late: pScore(i, v, x, y, SCENARIO_YEAR.late, today) }
}
export function band(p: number): 'Critical' | 'High' | 'Medium' | 'Low' {
  return p >= 4 ? 'Critical' : p >= 2 ? 'High' : p >= 1 ? 'Medium' : 'Low'
}
/** Today as a local calendar date, as YYYY-MM-DD. */
export function isoDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
