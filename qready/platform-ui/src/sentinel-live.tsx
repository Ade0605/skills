// Q-Sentinel on the live engine: when each quantum-vulnerable public-key use in this server's signed
// scans is deprecated and disallowed under the NIST IR 8547 draft tables (qready/timeline.py). Nothing is predicted.
import { useEffect, useState } from 'react'
import { CalendarClock } from 'lucide-react'
import { Badge, Metric, Panel } from './components/common'
import { api, type Health } from './engine'

type Use = { scan: string; asset: string; id: string; algorithm: string; band: string; path: string | null; line: number | null; strength: number | null; text: string }
type Impact = { source: string; assets: number; uses: Use[]; scans: { id: string; asset: string; as_of: string }[]
  totals: { already_disallowed: number; deprecated_after_2030: number; deprecated_after_2030_if_112_bit: number; disallowed_after_2035: number; all: number } }

export function LiveImpact({ health }: { health: Health }) {
  const [t, setT] = useState<Impact | null>(null)
  const [all, setAll] = useState(false)
  useEffect(() => { api<Impact>('./api/timeline').then(setT).catch(() => setT(null)) }, [])
  if (!t) return null
  const groups = new Map<string, { text: string; strength: number | null; uses: Use[] }>()
  for (const u of t.uses) { const k = `${u.algorithm}|${u.text}`; const g = groups.get(k) || { text: u.text, strength: u.strength, uses: [] }; g.uses.push(u); groups.set(k, g) }
  const rows = [...groups.entries()].sort((a, b) => (a[1].strength ?? 999) - (b[1].strength ?? 999) || b[1].uses.length - a[1].uses.length)
  const shown = all ? rows : rows.slice(0, 8)
  return <Panel title="What the NIST IR 8547 draft tables mean for this estate" eyebrow={`LIVE ENGINE · ${t.assets} ASSET${t.assets === 1 ? '' : 'S'} · LATEST SIGNED SCANS`} action={<Badge tone="acid">ENGINE CONNECTED</Badge>}>
    <p className="panel-note">Every quantum-vulnerable public-key use in the latest signed scan of each asset on this server, with when it is deprecated and disallowed. {t.source}: 112-bit strength (RSA-2048, P-224, 2048-bit DH) deprecated after 2030 and disallowed after 2035; 128-bit and above disallowed after 2035. Deprecated means usable only with the risk accepted; disallowed means not to be used. Symmetric algorithms and hashes are outside these tables.</p>
    {!t.totals.all ? <p className="panel-note">No quantum-vulnerable public-key use in the scans on this server{t.assets ? '' : ': run a scan in Q-Scan first'}.</p> : <>
      <div className="metrics-row">
        <Metric label="DEPRECATED AFTER 2030" value={String(t.totals.deprecated_after_2030)} detail={`112-bit uses${t.totals.deprecated_after_2030_if_112_bit ? `; ${t.totals.deprecated_after_2030_if_112_bit} more if 112-bit (size not recorded)` : ''}`}/>
        <Metric label="DISALLOWED AFTER 2035" value={String(t.totals.disallowed_after_2035)} detail="every quantum-vulnerable public-key use found"/>
        <Metric label="ALREADY DISALLOWED" value={String(t.totals.already_disallowed)} detail="below 112 bits (SP 800-131A)"/>
      </div>
      <div className="live-table gate-items" role="table" aria-label="Uses by transition">
        <div className="live-row head" role="row"><span>Algorithm and where</span><span>Under the IR 8547 draft</span></div>
        {shown.map(([k, g]) => <div className="live-row" role="row" key={k}><div><strong>{g.uses[0].algorithm} · {g.uses.length} use{g.uses.length === 1 ? '' : 's'}</strong><code>{[...new Set(g.uses.map((u) => `${u.asset}: ${u.path}${u.line ? `:${u.line}` : ''}`))].slice(0, 3).join('; ')}{g.uses.length > 3 ? ` and ${g.uses.length - 3} more` : ''}</code></div><span>{g.text}</span></div>)}
      </div>
      {rows.length > 8 && <button className="link-button" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${rows.length} algorithms`}</button>}
      <p className="panel-note"><CalendarClock size={13}/> Scans used: {t.scans.map((s) => `${s.asset} (${s.id}, ${s.as_of})`).join('; ')}. Engine {health.version}. A use whose key size the scan did not record is never guessed: it is shown as "deprecated after 2030 if 112-bit".</p>
    </>}
  </Panel>
}
