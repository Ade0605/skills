// Official post-quantum migration deadlines by country or body (qready/deadlines.py): each milestone is
// quoted from its source, with the source's date and link. An asset's signed scans can be projected to a
// milestone with the engine's progress view (/api/progress?target=). Nothing is estimated here.
import { useEffect, useState } from 'react'
import { Globe2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge, Panel } from './components/common'
import { api } from './engine'

type Milestone = { when: string; deadline: string | null; kind: string; text: string; passed: boolean; scope?: string }
type Source = { id: string; authority: string; country: string; title: string; published: string; status: string; applies_to: string; url: string; milestones: Milestone[]; deadline_note: string }
type Deadlines = { retrieved: string; as_of: string; sources: Source[]; not_listed: string }
type Projection = { urgent_start: number; urgent_now: number; per_90_days: number; zero_on: string | null; target: string | null; on_track: boolean | null; needed_per_90_days: number | null; note: string }
type Progress = { asset: string; dates: string[]; view: { projection: Projection } | null; note: string | null }
const KIND: Record<string, string> = { plan: 'Plan', report: 'Report', priority: 'Priority systems', deprecate: 'Deprecated', complete: 'Complete migration' }

export function LiveDeadlines() {
  const [d, setD] = useState<Deadlines | null>(null)
  const [pick, setPick] = useState('uk-ncsc')
  const [assets, setAssets] = useState<string[]>([])
  const [asset, setAsset] = useState('')
  const [proj, setProj] = useState<{ key: string; p: Progress } | null>(null)
  useEffect(() => {
    api<Deadlines>('./api/deadlines').then(setD).catch(() => setD(null))
    api<{ scans: { asset: string }[] }>('./api/timeline').then((t) => { const a = [...new Set(t.scans.map((s) => s.asset))].sort(); setAssets(a); setAsset(a[0] || '') }).catch(() => undefined)
  }, [])
  if (!d) return null
  const src = d.sources.find((s) => s.id === pick) || d.sources[0]
  const project = async (m: Milestone) => {
    try { setProj({ key: `${src.id}|${m.when}|${asset}`, p: await api<Progress>(`./api/progress?asset=${encodeURIComponent(asset)}&target=${m.deadline}`) }) }
    catch (e) { toast.error((e as Error).message) }
  }
  return <Panel title="Official migration deadlines" eyebrow={`LIVE ENGINE · ${d.sources.length} SOURCES · READ ${d.retrieved}`} action={<Badge tone="acid"><Globe2 size={12}/> BY COUNTRY</Badge>}>
    <p className="panel-note">Each milestone is quoted from the official source named with it, read on {d.retrieved}. Where a source's milestones could not be read, none are shown. {d.not_listed}</p>
    <div className="deadline-tabs" role="tablist" aria-label="Country or body">
      {d.sources.map((s) => <button key={s.id} role="tab" aria-selected={s.id === src.id} className={s.id === src.id ? 'deadline-tab active' : 'deadline-tab'} onClick={() => { setPick(s.id); setProj(null) }}>{s.country}</button>)}
    </div>
    <div className="deadline-source">
      <strong><a className="source-link" href={src.url} target="_blank" rel="noreferrer">{src.title}</a></strong>
      <small>{src.authority} · published {src.published} · {src.status}</small>
      <small>Applies to: {src.applies_to}</small>
    </div>
    {src.milestones.length > 0 ? <div className="live-table deadline-table" role="table" aria-label={`${src.country} milestones`}>
      <div className="live-row head" role="row"><span>When</span><span>What the source says</span><span/></div>
      {src.milestones.map((m) => { const key = `${src.id}|${m.when}|${asset}`; return <div className="live-row" role="row" key={m.when}>
        <div><strong>{m.when}</strong><small>{KIND[m.kind] || m.kind}{m.passed ? ' · date passed' : ''}</small></div>
        <div><span>“{m.text}”</span>{m.scope && <small>Scope: {m.scope}</small>}
          {proj && proj.key === key && <small className={proj.p.view?.projection.on_track === false ? 'bad-text' : proj.p.view?.projection.on_track ? 'ok-text' : ''}>
            {proj.p.view ? (() => { const p = proj.p.view!.projection; return `${asset}: Critical or High findings ${p.urgent_start} → ${p.urgent_now} over its scans (${p.per_90_days} fewer per 90 days). ${p.note} Against ${p.target}: ${p.on_track ? 'on track' : 'not on track'}${p.needed_per_90_days !== null ? `; it needs ${p.needed_per_90_days} fewer per 90 days` : ''}. A straight line through Critical and High findings only, not a forecast.` })() : `${asset}: ${proj.p.note}`}
          </small>}</div>
        <span>{m.deadline && !m.passed && asset && ['priority', 'complete'].includes(m.kind) && <button className="link-button" onClick={() => project(m)}>Project {asset}’s Critical and High findings to {m.deadline}</button>}</span>
      </div> })}
    </div> : <p className="panel-note">No milestones shown.</p>}
    <p className="panel-note">{src.deadline_note}</p>
    {assets.length > 1 && <label className="deadline-asset">Asset to project <select className="select" value={asset} onChange={(e) => { setAsset(e.target.value); setProj(null) }}>{assets.map((a) => <option key={a}>{a}</option>)}</select></label>}
  </Panel>
}
