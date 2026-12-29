// Certificates valid past a milestone (qready/cert_horizon.py): each certificate's own last valid day
// against the chosen source's milestones. A quantum-vulnerable one valid past a milestone stays in use
// after it unless it is replaced early.
import { useEffect, useState } from 'react'
import { CalendarClock } from 'lucide-react'
import { Badge, Panel } from './components/common'
import { api } from './engine'

type Cert = { asset: string; id: string; algorithm: string; quantum_vulnerable: boolean; path: string; not_after: string | null; date_from: string; expired: boolean; subject: string | null; valid_past: string[] }
type Horizon = { as_of: string; source: { id: string; authority: string; title: string; url: string; deadline_note: string }
  milestones: { when: string; deadline: string; kind: string; text: string; certificates_valid_past: number }[]
  totals: { certificates: number; quantum_vulnerable: number; valid_past_any: number; expired: number; date_unknown: number }; certificates: Cert[]; notes: string[] }

export function LiveCertificates() {
  const [sources, setSources] = useState<{ id: string; country: string }[]>([])
  const [pick, setPick] = useState('us-nist')
  const [h, setH] = useState<Horizon | null>(null)
  useEffect(() => { api<{ sources: { id: string; country: string }[] }>('./api/deadlines').then((d) => setSources(d.sources)).catch(() => undefined) }, [])
  useEffect(() => { api<Horizon>(`./api/certificates?source=${pick}`).then(setH).catch(() => setH(null)) }, [pick])
  if (!sources.length || !h) return null
  return <Panel title="Certificates valid past a milestone" eyebrow={`LIVE ENGINE · ${h.totals.certificates} CERTIFICATE${h.totals.certificates === 1 ? '' : 'S'} IN THE LATEST SCANS`} action={<Badge tone={h.totals.valid_past_any ? 'warn' : 'acid'}><CalendarClock size={12}/> {h.totals.valid_past_any} PAST A MILESTONE</Badge>}>
    <p className="panel-note">A certificate's validity is fixed when it is issued. One with a quantum-vulnerable key whose last valid day falls after a milestone will still be in use after it unless it is replaced early. Each date below is read from the certificate itself.</p>
    <div className="deadline-tabs" role="tablist" aria-label="Milestones from">
      {sources.map((s) => <button key={s.id} role="tab" aria-selected={s.id === pick} className={s.id === pick ? 'deadline-tab active' : 'deadline-tab'} onClick={() => setPick(s.id)}>{s.country}</button>)}
    </div>
    <div className="metric-strip cert-metrics">
      {h.milestones.map((m) => <div key={m.when}><strong>{m.certificates_valid_past}</strong><span>valid past “{m.when}” ({m.deadline}){m.kind === 'priority' ? ', high-priority systems only' : ''}</span></div>)}
      <div><strong>{h.totals.quantum_vulnerable}</strong><span>with a quantum-vulnerable key, of {h.totals.certificates}</span></div>
    </div>
    {h.certificates.length > 0 ? <div className="live-table cert-table" role="table" aria-label="Certificates">
      <div className="live-row head" role="row"><span>Certificate</span><span>Last valid day</span><span>Valid past</span></div>
      {h.certificates.map((c) => <div className="live-row" role="row" key={`${c.asset}|${c.id}`}>
        <div><strong>{c.subject ?? c.path}</strong><small>{c.asset} · {c.path} · {c.algorithm}{c.quantum_vulnerable ? '' : ' (not quantum-vulnerable)'}</small></div>
        <div><span>{c.not_after ?? 'not recorded'}</span><small>{c.expired ? 'expired' : c.date_from === 'certificate' ? '' : `from the ${c.date_from}`}</small></div>
        <div>{c.valid_past.length ? c.valid_past.map((w) => <Badge key={w} tone="warn">{w.toUpperCase()}</Badge>) : <small>none</small>}</div>
      </div>)}
    </div> : <p className="panel-note">No certificates in the latest scans on this server.</p>}
    <p className="panel-note">Milestones from <a className="source-link" href={h.source.url} target="_blank" rel="noreferrer">{h.source.title}</a> ({h.source.authority}). {h.notes.join(' ')} {h.source.deadline_note}</p>
  </Panel>
}
