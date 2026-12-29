// Q-Sentinel on the live engine: when each quantum-vulnerable public-key use in this server's signed
// scans is deprecated and disallowed under NIST IR 8547, final (qready/timeline.py). Nothing is predicted.
import { useEffect, useState } from 'react'
import { CalendarClock } from 'lucide-react'
import { Badge, Metric, Panel } from './components/common'
import { api, type Health } from './engine'

type Use = { scan: string; asset: string; id: string; algorithm: string; band: string; path: string | null; line: number | null; strength: number | null; text: string }
type Impact = { source: string; assets: number; uses: Use[]; scans: { id: string; asset: string; as_of: string }[]
  totals: { already_disallowed: number; deprecated_after_2030: number; size_not_recorded: number; all: number } }

export function LiveImpact({ health }: { health: Health }) {
  const [t, setT] = useState<Impact | null>(null)
  const [all, setAll] = useState(false)
  useEffect(() => { api<Impact>('./api/timeline').then(setT).catch(() => setT(null)) }, [])
  if (!t) return null
  const groups = new Map<string, { text: string; strength: number | null; uses: Use[] }>()
  for (const u of t.uses) { const k = `${u.algorithm}|${u.text}`; const g = groups.get(k) || { text: u.text, strength: u.strength, uses: [] }; g.uses.push(u); groups.set(k, g) }
  const rows = [...groups.entries()].sort((a, b) => (a[1].strength ?? 999) - (b[1].strength ?? 999) || b[1].uses.length - a[1].uses.length)
  const shown = all ? rows : rows.slice(0, 8)
  return <Panel title="What NIST IR 8547 means for this estate" eyebrow={`LIVE ENGINE · ${t.assets} ASSET${t.assets === 1 ? '' : 'S'} · LATEST SIGNED SCANS`} action={<Badge tone="acid">ENGINE CONNECTED</Badge>}>
    <p className="panel-note">Every quantum-vulnerable public-key use in the latest signed scan of each asset on this server, with when it is deprecated and disallowed. {t.source}: every quantum-vulnerable public-key use at 112 bits or more (RSA, ECDSA, EdDSA, finite-field and elliptic-curve DH) is deprecated after 2030 and disallowed after 2035. This replaces the November 2024 draft, under which only 112-bit uses were to be deprecated after 2030. Deprecated means it may be used, with the risk accepted by the data owner; disallowed means no longer allowed. US federal high value assets, high impact systems and systems with highly sensitive data must move to quantum-resistant key establishment by 31 December 2030 (OMB M-26-15, as the report states). Symmetric algorithms and hashes are outside these tables.</p>
    {!t.totals.all ? <p className="panel-note">No quantum-vulnerable public-key use in the scans on this server{t.assets ? '' : ': run a scan in Q-Scan first'}.</p> : <>
      <div className="metrics-row">
        <Metric label="DEPRECATED AFTER 2030, DISALLOWED AFTER 2035" value={String(t.totals.deprecated_after_2030)} detail="uses at 112 bits or more"/>
        <Metric label="KEY SIZE NOT RECORDED" value={String(t.totals.size_not_recorded)} detail="same dates from 112 bits up; already disallowed below"/>
        <Metric label="ALREADY DISALLOWED" value={String(t.totals.already_disallowed)} detail="below 112 bits (SP 800-131A)"/>
      </div>
      <div className="live-table gate-items" role="table" aria-label="Uses by transition">
        <div className="live-row head" role="row"><span>Algorithm and where</span><span>Under IR 8547</span></div>
        {shown.map(([k, g]) => <div className="live-row" role="row" key={k}><div><strong>{g.uses[0].algorithm} · {g.uses.length} use{g.uses.length === 1 ? '' : 's'}</strong><code>{[...new Set(g.uses.map((u) => `${u.asset}: ${u.path}${u.line ? `:${u.line}` : ''}`))].slice(0, 3).join('; ')}{g.uses.length > 3 ? ` and ${g.uses.length - 3} more` : ''}</code></div><span>{g.text}</span></div>)}
      </div>
      {rows.length > 8 && <button className="link-button" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${rows.length} algorithms`}</button>}
      <p className="panel-note"><CalendarClock size={13}/> Scans used: {t.scans.map((s) => `${s.asset} (${s.id}, ${s.as_of})`).join('; ')}. Engine {health.version}. A key size the scan did not record is never guessed: from 112 bits up the dates are the same, and below 112 bits the use is already disallowed.</p>
    </>}
  </Panel>
}
