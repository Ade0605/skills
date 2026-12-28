// Q-Code on the live engine: the signed migration plan of a real scan, and the assessor review that
// writes a new signed bundle (`qr apply-review`). Nothing here edits code or opens a pull request.
import { useCallback, useEffect, useState } from 'react'
import { Check, ExternalLink, FileSignature, GitBranch, Play, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { Badge, Button, Panel } from './components/common'
import { KeyCard, SignoffDrafts } from './signoff-live'
import { signAndSubmit, useReviewerKey } from './signoff-api'
import { api, type Health } from './engine'

type Review = { decision: string; reviewer: string; note: string } | null
type Item = { id: string; label: string; band: string; path: string | null; line: number | null; confidence: string; dismissed: boolean; fix_hint: string | null; review: Review; scores: { central: number } }
type Summary = { id: string; gate?: boolean; asset: string; as_of: string; bundle_id: string; key_id: string; findings: number; verified: boolean; parent: { bundle_id: string } | null; review: Record<string, number | boolean> | null; bands: Record<string, number> }
type Detail = Summary & { items: Item[] }
type PlanItem = { label: string; stream: string; count: number; files: number; band: string; phase: string; fix: string | null; needs: string[]; moved_up: string | null; accepted: number }

const STREAM: Record<string, string> = { 'rotate-key': 'Rotate exposed key', library: 'Library upgrade', 'trust-anchor': 'Certificates and trust anchors', protocol: 'Protocol settings', code: 'Application code', firmware: 'Firmware', investigate: 'Investigate' }
const DECISION: Record<string, string> = { confirm: 'Confirm', 'false-positive': 'False positive', 'accept-risk': 'Accept risk' }
const tone = (band: string) => band === 'Critical' ? 'critical' : band === 'High' || band === 'Medium' ? 'warn' : 'good'
const enc = encodeURIComponent

export function LiveCode({ health }: { health: Health }) {
  const [scans, setScans] = useState<Summary[] | null>(null)
  const [sid, setSid] = useState('')
  const [detail, setDetail] = useState<Detail | null>(null)
  const [plan, setPlan] = useState<PlanItem[]>([])
  const [choice, setChoice] = useState<Record<string, { decision: string; note: string }>>({})
  const [reviewer, setReviewer] = useState('')
  const [busy, setBusy] = useState(false)
  const [all, setAll] = useState(false)
  const k = useReviewerKey()
  const [drafts, setDrafts] = useState(0)
  const [focus, setFocus] = useState<string | null>(null)

  const refresh = useCallback(async (pick?: string) => {
    const list = await api<Summary[]>('./api/scans')
    setScans(list)
    setSid((cur) => pick || (list.some((s) => s.id === cur) ? cur : list[0]?.id || ''))
  }, [])
  useEffect(() => { refresh().catch(() => setScans([])) }, [refresh])
  useEffect(() => {
    if (!sid) { setDetail(null); setPlan([]); return }
    let live = true
    Promise.all([api<Detail>(`./api/scans/${enc(sid)}`), api<{ items: PlanItem[] }>(`./api/scans/${enc(sid)}/plan`)])
      .then(([d, p]) => { if (live) { setDetail(d); setPlan(p.items); setChoice({}) } })
      .catch((e) => toast.error(`Could not load ${sid}: ${(e as Error).message}`))
    return () => { live = false }
  }, [sid])

  const scanFirst = async () => {
    setBusy(true)
    try {
      const f = health.folders[0]
      const made = await api<Summary>('./api/scans', { path: f, asset: `Albion ${f.replace(/-/g, ' ')} (fictional)`, exposure: 'external', impact: 4 })
      await refresh(made.id); toast.success(`Signed scan ${made.id}`)
    } catch (e) { toast.error(`Scan refused: ${(e as Error).message}`) } finally { setBusy(false) }
  }
  const pending = Object.entries(choice).filter(([, c]) => c.decision)
  const apply = async () => {
    setBusy(true)
    try {
      const made = await api<Summary>(`./api/scans/${enc(sid)}/review`, { reviewer, decisions: pending.map(([id, c]) => ({ id, decision: c.decision, note: c.note })) })
      await refresh(made.id)
      toast.success(`Review applied: new signed bundle ${made.id}`)
    } catch (e) { toast.error(`Review refused: ${(e as Error).message}`) } finally { setBusy(false) }
  }
  const signed = async () => {
    if (!k.key) return
    setBusy(true)
    try {
      const { draft, made } = await signAndSubmit(sid, reviewer.trim(), pending.map(([id, c]) => ({ id, decision: c.decision, note: c.note })), k.key)
      if (made) { await refresh(made.id); toast.success(`Signed review applied: new bundle ${made.id}`) }
      else { setFocus(draft.id); setDrafts((n) => n + 1); toast.message(`Signed by ${reviewer.trim()}. A second person must sign as checker before it applies.`) }
    } catch (e) { toast.error(`Signed review refused: ${(e as Error).message}`) } finally { setBusy(false) }
  }

  if (scans === null) return null
  const items = detail ? detail.items : []
  const shown = all ? items : items.slice(0, 10)
  const phases = [...new Set(plan.map((p) => p.phase))]
  return <Panel title="Remediation plan and assessor review, from a real scan" eyebrow={`LIVE ENGINE · RISK MODEL ${health.model_version}`} action={<Badge tone="acid">ENGINE CONNECTED</Badge>}>
    <p className="panel-note">The walkthrough above is illustrative. This panel uses a signed scan from this server: the engine's migration plan, then a person's decisions on its findings, applied as a new signed bundle that names the scan it reviewed. Nothing changes code; the owner's engineers do that.</p>
    {!scans.length ? <div className="live-controls"><span className="panel-note">No scan yet.</span><Button onClick={scanFirst} disabled={busy || !health.folders.length}><Play size={16}/>{busy ? 'Scanning…' : `Scan ${health.folders[0] || 'a folder'}`}</Button></div> : <>
      <div className="live-controls">
        <label className="form-label" htmlFor="code-scan">Scan</label>
        <select id="code-scan" className="select" value={sid} onChange={(e) => setSid(e.target.value)}>{scans.map((s) => <option key={s.id} value={s.id}>{s.id}{s.parent ? ' (reviewed)' : ''}{s.gate ? ' (CI gate change)' : ''} · {s.findings} findings</option>)}</select>
      </div>
      {detail && <>
        <p className="panel-note">Bundle {detail.bundle_id}{detail.parent ? <>, reviewing {detail.parent.bundle_id}</> : null}, signed with {detail.key_id}: {detail.verified ? <strong className="ok-text"><Check size={13}/> verifies</strong> : <strong className="bad-text">does not verify</strong>}.{detail.review ? ` Review so far: ${detail.review.confirm || 0} confirmed, ${detail.review['false-positive'] || 0} false positive, ${detail.review['accept-risk'] || 0} risk accepted.` : ''}</p>
        <h3 className="live-sub"><GitBranch size={15}/> Migration plan, in the order to do it</h3>
        {phases.map((ph) => <div key={ph} className="plan-phase"><span className="plan-phase-name">{ph}</span>
          {plan.filter((p) => p.phase === ph).map((p, i) => <div className="plan-item" key={`${p.label}-${p.stream}-${i}`}>
            <div className="plan-head"><Badge tone={tone(p.band)}>{p.band}</Badge><strong>{p.label}</strong><span>{STREAM[p.stream] || p.stream} · {p.count} finding{p.count === 1 ? '' : 's'} in {p.files} file{p.files === 1 ? '' : 's'}{p.accepted ? ` · ${p.accepted} risk accepted` : ''}</span></div>
            {p.fix && <p>{p.fix}</p>}
            {p.needs.length > 0 && <small>First: {p.needs.join('; ')}</small>}
            {p.moved_up && <small>Moved up: {p.moved_up}</small>}
          </div>)}
        </div>)}
        <h3 className="live-sub"><ShieldCheck size={15}/> Assessor review</h3>
        <div className="live-table review" role="table" aria-label="Findings to review">
          <div className="live-row head" role="row"><span>Band</span><span>Finding and place</span><span>Decision</span><span>Note</span></div>
          {shown.map((r) => <div className="live-row" role="row" key={r.id}>
            <span><Badge tone={r.dismissed ? 'neutral' : tone(r.band)}>{r.dismissed ? 'Dismissed' : r.band}</Badge></span>
            <div><strong>{r.label}</strong><code>{r.path}{r.line ? `:${r.line}` : ''}</code>{r.review && <small>{DECISION[r.review.decision]} by {r.review.reviewer}{r.review.note ? `: ${r.review.note}` : ''}</small>}</div>
            <select className="select" aria-label={`Decision for ${r.label} at ${r.path}`} value={choice[r.id]?.decision || ''} onChange={(e) => setChoice((c) => ({ ...c, [r.id]: { decision: e.target.value, note: c[r.id]?.note || '' } }))}>
              <option value="">{r.review ? 'Keep' : 'No decision'}</option>{Object.entries(DECISION).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <input className="input" aria-label={`Note for ${r.label}`} maxLength={300} placeholder="Why" value={choice[r.id]?.note || ''} disabled={!choice[r.id]?.decision} onChange={(e) => setChoice((c) => ({ ...c, [r.id]: { decision: c[r.id]?.decision || '', note: e.target.value } }))}/>
          </div>)}
        </div>
        {items.length > 10 && <button className="link-button" onClick={() => setAll(!all)}>{all ? 'Show the first 10' : `Show all ${items.length} findings`}</button>}
        <div className="live-controls">
          <label className="form-label" htmlFor="code-reviewer">Reviewer</label>
          <input id="code-reviewer" className="input" maxLength={80} placeholder="Name of the person deciding" value={reviewer} onChange={(e) => setReviewer(e.target.value)}/>
          <Button onClick={signed} disabled={busy || !k.key || !pending.length || !reviewer.trim()}><FileSignature size={16}/>{busy ? 'Working…' : 'Sign and submit'}</Button>
          <button className="link-button" onClick={apply} disabled={busy || !pending.length || !reviewer.trim()}>Apply unsigned</button>
        </div>
        <KeyCard k={k}/>
        <p className="panel-note">A false positive scores 0 and leaves the plan; accepted risk stays scored and is marked; a confirmation raises confidence to high. "Sign and submit" signs your decisions with your own key; a false positive or accepted risk on a Critical or High finding then waits below for a second person to sign as checker. "Apply unsigned" records the name as typed, and QRbD v0.9 shows the assessor that the review is not signed.</p>
        <SignoffDrafts refreshKey={drafts} focus={focus} k={k} onApplied={(id) => { refresh(id) }}/>
        <div className="live-links">{[['plan', 'Migration plan (JSON)'], ['report', 'Report (PDF)'], ...(detail.parent ? [['reviews', 'Review sheet (CSV)']] : []), ['manifest', 'Signed manifest']].map(([k, label]) => <a key={k} href={`./api/scans/${enc(detail.id)}/${k}`} target="_blank" rel="noreferrer">{label}<ExternalLink size={13}/></a>)}</div>
      </>}
    </>}
  </Panel>
}
