// Initial migration plan (qready/estate_plan.py): the engine's work items for the latest signed scan of
// each asset, due by one source's priority or completion milestone, with supplier dependencies and the
// pace each phase needs. The priority rule is the engine's, and the panel says so.
import { useEffect, useState } from 'react'
import { ListChecks } from 'lucide-react'
import { toast } from 'sonner'
import { Badge, Panel } from './components/common'
import { api } from './engine'
import { saveFile } from './save'

type Item = { asset: string; scan: string; label: string; stream: string; workstream: string; band: string; engine_phase: string; score_central: number; findings: number; files: number; accepted: number; needs: string[]; fix: string; firmware: boolean; why: string; kind: string }
type Milestone = { when: string; deadline: string; text: string; scope?: string }
type Phase = { phase: string; milestone: Milestone | null; items: Item[]; count: number; findings: number; assets: string[]; days_left: number | null; needed_per_90_days: number | null }
type Plan = { as_of: string; source: { id: string; authority: string; country: string; title: string; published: string; applies_to: string; url: string; deadline_note: string }
  rule: string; phases: Phase[]; suppliers: { id: string; name: string; supplies: string[]; standing: string; action: string }[]; suppliers_loaded: boolean; scans: { id: string; asset: string; as_of: string | null }[]; limitations: string[] }
const TITLE: Record<string, string> = { priority: 'Priority work', complete: 'Complete migration' }

const csvCell = (v: unknown) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
function planCsv(p: Plan): string {
  const head = ['phase', 'due', 'asset', 'item', 'kind', 'workstream', 'engine_phase', 'band', 'score_central', 'findings', 'files', 'accepted', 'needs', 'why', 'fix', 'scan']
  const rows = p.phases.flatMap((ph) => ph.items.map((i) => [ph.phase, ph.milestone?.deadline ?? '', i.asset, i.label, i.kind, i.workstream, i.engine_phase, i.band, i.score_central, i.findings, i.files, i.accepted, i.needs.join('; '), i.why, i.fix, i.scan]))
  return [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

export function LivePlan() {
  const [sources, setSources] = useState<{ id: string; country: string }[]>([])
  const [pick, setPick] = useState('uk-ncsc')
  const [plan, setPlan] = useState<Plan | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => { api<{ sources: { id: string; country: string }[] }>('./api/deadlines').then((d) => setSources(d.sources)).catch(() => undefined) }, [])
  useEffect(() => { api<Plan>(`./api/plan?source=${pick}`).then((p) => { setPlan(p); setErr(null) }).catch((e) => { setPlan(null); setErr((e as Error).message) }) }, [pick])
  if (!sources.length) return null
  const save = async (kind: 'json' | 'csv') => {
    if (!plan) return
    const name = `initial-migration-plan-${plan.source.id}-${plan.as_of}.${kind}`
    const done = await saveFile(name, kind === 'json' ? JSON.stringify(plan, null, 2) : planCsv(plan))
    if (done === 'saved') toast.success(`${name} downloaded`); else toast.info(`Plan ${done}`)
  }
  const total = plan ? plan.phases.reduce((n, ph) => n + ph.count, 0) : 0
  return <Panel title="Initial migration plan" eyebrow={plan ? `LIVE ENGINE · ${plan.scans.length} ASSET${plan.scans.length === 1 ? '' : 'S'} · AS OF ${plan.as_of}` : 'LIVE ENGINE'} action={<Badge tone="acid"><ListChecks size={12}/> PLAN</Badge>}>
    <p className="panel-note">What has to change, in what order, and by when, measured against one official source's milestones. Built from the engine's work items for the latest signed scan of each asset (prerequisites first), the source's dates as quoted in the deadlines panel, and the supply programme's register. The UK NCSC asks for exactly this by 2028: “Build an initial plan for migration”.</p>
    <div className="deadline-tabs" role="tablist" aria-label="Milestones from">
      {sources.map((s) => <button key={s.id} role="tab" aria-selected={s.id === pick} className={s.id === pick ? 'deadline-tab active' : 'deadline-tab'} onClick={() => setPick(s.id)}>{s.country}</button>)}
    </div>
    {err && <p className="panel-note bad-text">{err}</p>}
    {plan && <>
      <p className="panel-note">Milestones from <a className="source-link" href={plan.source.url} target="_blank" rel="noreferrer">{plan.source.title}</a> ({plan.source.authority}, {plan.source.published}). Applies to: {plan.source.applies_to}. <strong>{plan.rule}</strong></p>
      {!total ? <p className="panel-note">Nothing quantum-vulnerable or broken in the latest scans on this server{plan.scans.length ? '' : ': run a scan in Q-Scan first'}.</p> : plan.phases.map((ph) => ph.milestone && <div className="plan-phase" key={ph.phase}>
        <div className="plan-phase-head">
          <div><strong>{TITLE[ph.phase]}: {ph.milestone.when}</strong><small>“{ph.milestone.text}”</small>{ph.milestone.scope && <small className="warn-text">Scope: {ph.milestone.scope}. Items here are due by this date under the engine's rule, not because the source says so.</small>}</div>
          <div className="plan-pace"><strong>{ph.count}</strong><small>work item{ph.count === 1 ? '' : 's'} ({ph.findings} finding{ph.findings === 1 ? '' : 's'}){ph.count ? ` · ${ph.days_left} days to ${ph.milestone.deadline} · ${ph.needed_per_90_days} items per 90 days` : ''}</small></div>
        </div>
        {ph.items.length > 0 && <div className="live-table plan-table" role="table" aria-label={`${TITLE[ph.phase]} items`}>
          <div className="live-row head" role="row"><span>Work item</span><span>Why now</span><span>Change</span></div>
          {ph.items.map((i) => <div className="live-row" role="row" key={`${i.asset}|${i.label}|${i.stream}`}>
            <div><strong>{i.label}</strong><small>{i.asset} · {i.workstream} · {i.findings} finding{i.findings === 1 ? '' : 's'} in {i.files} file{i.files === 1 ? '' : 's'}{i.accepted ? ` · ${i.accepted} risk-accepted` : ''}</small><small className={i.kind === 'quantum-vulnerable public key' ? '' : 'warn-text'}>{i.kind}</small></div>
            <div><Badge tone={i.band === 'Critical' ? 'critical' : i.band === 'High' ? 'warn' : 'neutral'}>{i.band.toUpperCase()}</Badge><small>{i.why}{i.needs.length ? ` · after: ${i.needs.join(', ')}` : ''}</small></div>
            <small>{i.fix}</small>
          </div>)}
        </div>}
      </div>)}
      {plan.suppliers_loaded && <div className="plan-phase">
        <div className="plan-phase-head"><div><strong>Supplier dependencies</strong><small>Suppliers in the programme that neither meet its requirement nor hold a sound exemption.</small></div><div className="plan-pace"><strong>{plan.suppliers.length}</strong><small>supplier{plan.suppliers.length === 1 ? '' : 's'}</small></div></div>
        {plan.suppliers.map((s) => <p className="panel-note" key={s.id}><strong>{s.name}</strong> ({s.supplies.join(', ')}) · {s.standing}: {s.action}</p>)}
      </div>}
      <p className="panel-note">{plan.limitations.join(' ')} {plan.source.deadline_note}</p>
      <div className="pack-actions"><button className="link-button" onClick={() => save('csv')}>Download as CSV</button><button className="link-button" onClick={() => save('json')}>Download as JSON</button></div>
    </>}
  </Panel>
}
