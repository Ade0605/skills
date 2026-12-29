// The Overview on the live engine: the estate as this server's signed evidence shows it, gathered from the
// engine's own endpoints (scans, IR 8547 timeline, sign-off drafts, supply programme). Nothing estimated.
import { useEffect, useState } from 'react'
import { ArrowRight, CircleAlert } from 'lucide-react'
import { Badge, Metric, Panel } from './components/common'
import { api, type Health } from './engine'
import type { ModuleId } from './data'

type Summary = { id: string; asset: string; as_of: string; findings: number; vulnerable: number; verified: boolean; bands: Record<string, number>; parent: { bundle_id: string } | null; review: { reviewed?: number; total?: number; signed?: boolean } | null }
type Timeline = { scans: { id: string }[]; totals: { deprecated_after_2030: number; size_not_recorded: number; already_disallowed: number } }
type Draft = { id: string; asset: string; ready: boolean }
type Supply = { as_of: string; requirement_next: { level: number; by: string } | null; summary: { counted: number; meets_next: number; standing: Record<string, number> } }
type Live = { latest: Summary[]; timeline: Timeline; drafts: Draft[]; supply: Supply | null }

export function LiveOverview({ health, navigate }: { health: Health; navigate: (id: ModuleId) => void }) {
  const [d, setD] = useState<Live | null>(null)
  useEffect(() => {
    Promise.all([api<Summary[]>('./api/scans'), api<Timeline>('./api/timeline'), api<Draft[]>('./api/drafts'),
      health.supply ? api<Supply>('./api/supply') : Promise.resolve(null)])
      .then(([scans, timeline, drafts, supply]) => {
        const ids = new Set(timeline.scans.map((s) => s.id))  // the latest scan of each asset, as the engine picks it
        setD({ latest: scans.filter((s) => ids.has(s.id)).sort((a, b) => a.asset.localeCompare(b.asset)), timeline, drafts, supply })
      }).catch(() => setD(null))
  }, [health.supply])
  if (!d) return null
  const sum = (f: (s: Summary) => number) => d.latest.reduce((n, s) => n + f(s), 0)
  const urgent = sum((s) => (s.bands.Critical || 0) + (s.bands.High || 0))
  const reviewed = d.latest.filter((s) => s.review && s.review.reviewed === s.review.total)
  const signed = d.latest.filter((s) => s.review?.signed)
  const unreviewed = d.latest.filter((s) => !(s.review && s.review.reviewed === s.review.total))
  const t = d.timeline.totals
  const sup = d.supply
  const queue: { text: string; detail: string; to: ModuleId }[] = [
    ...(d.drafts.length ? [{ text: `${d.drafts.length} review${d.drafts.length === 1 ? '' : 's'} awaiting sign-off`, detail: d.drafts.map((x) => `${x.asset}${x.ready ? ' (ready to apply)' : ''}`).join('; '), to: 'code' as ModuleId }] : []),
    ...(unreviewed.length ? [{ text: `${unreviewed.length} asset${unreviewed.length === 1 ? '' : 's'} not fully reviewed`, detail: unreviewed.map((s) => `${s.asset}: ${s.review?.reviewed ?? 0}/${s.review?.total ?? s.findings} reviewed`).join('; '), to: 'code' as ModuleId }] : []),
    ...(sup && sup.summary.standing['non-compliant'] ? [{ text: `${sup.summary.standing['non-compliant']} supplier${sup.summary.standing['non-compliant'] === 1 ? '' : 's'} non-compliant`, detail: `Programme view on ${sup.as_of}`, to: 'supply' as ModuleId }] : []),
  ]
  return <Panel title="The estate, from signed evidence" eyebrow={`LIVE ENGINE ${health.version} · LATEST SIGNED SCAN OF EACH ASSET`} action={<Badge tone="acid">ENGINE CONNECTED</Badge>}>
    <p className="panel-note">Counted from this server's signed scans, reviews and supply register. The score, trajectory, pillars and dependency map elsewhere on this page are the demonstration's illustrative story.</p>
    {!d.latest.length ? <p className="panel-note">No signed scans yet. <button className="link-button" onClick={() => navigate('scan')}>Run one in Q-Scan</button>.</p> : <>
      <div className="metrics-row">
        <Metric label="ASSETS WITH EVIDENCE" value={String(d.latest.length)} detail={`${d.latest.filter((s) => s.verified).length} of ${d.latest.length} latest scans verify`}/>
        <Metric label="VULNERABLE OR UNKNOWN USES" value={String(sum((s) => s.vulnerable))} detail={`${urgent} Critical or High, of ${sum((s) => s.findings)} open findings`}/>
        <Metric label="REVIEWED / SIGNED" value={`${reviewed.length} / ${signed.length}`} detail="assets fully reviewed / review signed"/>
        <Metric label="NIST IR 8547" value={String(t.deprecated_after_2030 + t.size_not_recorded)} detail={`uses deprecated after 2030, disallowed after 2035${t.size_not_recorded ? ` (${t.size_not_recorded} with key size not recorded)` : ''}${t.already_disallowed ? `; ${t.already_disallowed} already disallowed` : ''}`}/>
        {sup && <Metric label="SUPPLIERS MEETING NEXT" value={`${sup.summary.meets_next}/${sup.summary.counted}`} detail={sup.requirement_next ? `Level ${sup.requirement_next.level} by ${sup.requirement_next.by}` : 'no later requirement'}/>}
      </div>
      {queue.length > 0 && <div className="decision-list live-queue">{queue.map((q) => <button key={q.text} onClick={() => navigate(q.to)}><CircleAlert size={17}/><span><strong>{q.text}</strong><small>{q.detail}</small></span><ArrowRight size={15}/></button>)}</div>}
    </>}
  </Panel>
}
