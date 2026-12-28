// The Risk page on the live engine: the estate's own findings ranked by P = I × V × U, as the engine scored
// them when it scanned (each finding carries its score for all three scenarios). Nothing is recomputed here.
import { useEffect, useState } from 'react'
import { Badge, Panel } from './components/common'
import { api, type Health } from './engine'
import { band, SCENARIO_YEAR, type Scenario } from './risk'

type Item = { id: string; label: string; band: string; scores: Record<Scenario, number>; quantum_status: string; path: string; line: number | null; dismissed: boolean; review: { decision: string } | null }
type Detail = { id: string; asset: string; as_of: string; asset_profile: { exposure: string; impact: number; secrecy_years: number; component_kind: string } | null; items: Item[] }
type Row = Item & { asset: string; scan: string }

const TONE: Record<string, 'critical' | 'warn' | 'info' | 'good'> = { Critical: 'critical', High: 'warn', Medium: 'info', Low: 'good' }

export function LiveQueue({ health }: { health: Health }) {
  const [scans, setScans] = useState<Detail[] | null>(null)
  const [scenario, setScenario] = useState<Scenario>('central')
  const [all, setAll] = useState(false)
  useEffect(() => {
    api<{ scans: { id: string }[] }>('./api/timeline')  // the latest estate scan of each asset, as the engine picks it
      .then((t) => Promise.all(t.scans.map((s) => api<Detail>(`./api/scans/${encodeURIComponent(s.id)}`))))
      .then((d) => setScans(d.sort((a, b) => a.asset.localeCompare(b.asset)))).catch(() => setScans(null))
  }, [])
  if (!scans) return null
  const rows: Row[] = scans.flatMap((s) => s.items.filter((i) => !i.dismissed).map((i) => ({ ...i, asset: s.asset, scan: s.id })))
  const at = (r: Row) => r.scores[scenario] ?? 0
  const ranked = [...rows].sort((a, b) => at(b) - at(a) || a.asset.localeCompare(b.asset) || a.path.localeCompare(b.path) || (a.line ?? 0) - (b.line ?? 0))
  const count = (s: Scenario, b: string) => rows.filter((r) => band(r.scores[s] ?? 0) === b).length
  const shown = all ? ranked : ranked.slice(0, 10)
  return <Panel title="The estate's own findings, ranked" eyebrow={`LIVE ENGINE ${health.version} · LATEST SIGNED SCAN OF EACH ASSET`} action={<Badge tone="acid">ENGINE CONNECTED</Badge>}>
    <p className="panel-note">Every open finding in the latest signed scan of each asset, ranked by the score the engine gave it when it scanned, for the scenario you pick. Findings dismissed as false positives in a signed review are left out. The score is a priority, not a probability.</p>
    {!rows.length ? <p className="panel-note">No signed scans with open findings on this server yet: run a scan in Q-Scan.</p> : <>
      <div className="scenario-pick" role="radiogroup" aria-label="Scenario">
        {(['early', 'central', 'late'] as Scenario[]).map((s) => <button key={s} role="radio" aria-checked={scenario === s} className={scenario === s ? 'scenario-chip active' : 'scenario-chip'} onClick={() => setScenario(s)}>
          <strong>{s} · {SCENARIO_YEAR[s]}</strong><small>{count(s, 'Critical')} Critical · {count(s, 'High')} High</small></button>)}
      </div>
      <div className="live-table queue-items" role="table" aria-label="Findings by priority">
        <div className="live-row head" role="row"><span>#</span><span>Finding and where</span><span>P</span></div>
        {shown.map((r, i) => <div className="live-row" role="row" key={`${r.scan}/${r.id}`}><span className="priority-rank">{String(i + 1).padStart(2, '0')}</span>
          <div><strong>{r.label}</strong><code>{r.asset}: {r.path}{r.line ? `:${r.line}` : ''}</code></div>
          <span className="queue-p"><strong>{at(r).toFixed(2)}</strong><Badge tone={TONE[band(at(r))]}>{band(at(r)).toUpperCase()}</Badge></span></div>)}
      </div>
      {ranked.length > 10 && <button className="link-button" onClick={() => setAll(!all)}>{all ? 'Show the top 10' : `Show all ${ranked.length} findings`}</button>}
      <p className="panel-note">Scans used: {scans.map((s) => `${s.asset} (${s.id}, scored as of ${s.as_of}${s.asset_profile ? `; impact ${s.asset_profile.impact}, ${s.asset_profile.exposure}, protect for ${s.asset_profile.secrecy_years} years` : ''})`).join('; ')}.</p>
    </>}
  </Panel>
}
