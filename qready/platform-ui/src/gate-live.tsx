// Q-Agile on the live engine: the CI gate (`qr gate`) between two versions of one product. It stops new
// quantum-vulnerable cryptography, and a post-quantum use that disappears (a rollback), before it merges.
import { useState } from 'react'
import { ArrowDownToLine, Check, GitPullRequest, Play, X } from 'lucide-react'
import { toast } from 'sonner'
import { Badge, Button, Panel } from './components/common'
import { api, type Health } from './engine'
import { saveFile } from './save'

type Violation = { id: string; band: string; algorithm: string; path: string | null; line: number | null; rule_id: string; why: string }
type GateRun = { summary: string[]; vulnerable_removed: { algorithm: string; band: string; path: string | null; line: number | null }[]; baseline_scan: string; candidate_scan: string; sarif: unknown
  result: { passed: boolean; asset: string; on: string; violations: Violation[]; new: string[]; pq_added: number; edited: number; open_by_band: Record<string, number>; scan: { bundle_id: string }; baseline: { bundle_id: string } | null } }

const PRESETS = [
  { label: 'The migration', baseline: 'web-edge', candidate: 'web-edge-fixed', note: 'the edge as found, then with the fixes the findings ask for' },
  { label: 'A rollback', baseline: 'web-edge-fixed', candidate: 'web-edge-rollback', note: 'a later change drops the hybrid group to get an old health check connecting' },
]
const WHY: Record<string, string> = { new: 'new quantum-vulnerable use', 'post-quantum use removed': 'post-quantum use removed', 'open (no baseline)': 'open, no baseline' }
const tone = (band: string) => band === 'Critical' ? 'critical' : band === 'High' || band === 'Medium' ? 'warn' : 'good'

export function LiveGate({ health }: { health: Health }) {
  const has = (f: string) => health.folders.includes(f)
  const ready = PRESETS.filter((p) => has(p.baseline) && has(p.candidate))
  const [baseline, setBaseline] = useState(ready[0]?.baseline || health.folders[0] || '')
  const [candidate, setCandidate] = useState(ready[0]?.candidate || health.folders[1] || '')
  const [busy, setBusy] = useState(false)
  const [run, setRun] = useState<GateRun | null>(null)
  const go = async (b = baseline, c = candidate) => {
    setBusy(true); setBaseline(b); setCandidate(c)
    try { setRun(await api<GateRun>('./api/gate', { baseline: b, candidate: c })) } catch (e) { toast.error(`Gate refused: ${(e as Error).message}`) } finally { setBusy(false) }
  }
  const r = run?.result
  return <Panel title="CI gate: stop a quantum-vulnerable change before it merges" eyebrow={`LIVE ENGINE · QR GATE · RISK MODEL ${health.model_version}`} action={<Badge tone="acid">ENGINE CONNECTED</Badge>}>
    <p className="panel-note">The engine scans two versions of the same product, signs both scans, and applies the default gate policy: fail on any new Critical or High quantum-vulnerable use, and on any post-quantum use that disappears. A pull request would show the result as code-scanning alerts (SARIF). The folders are fictional samples.</p>
    {ready.length > 0 && <div className="gate-presets">{ready.map((p) => <button key={p.label} className="draft-row" disabled={busy} onClick={() => go(p.baseline, p.candidate)}><strong>{p.label}</strong><span><code>{p.baseline}</code> → <code>{p.candidate}</code>: {p.note}</span></button>)}</div>}
    <div className="live-controls">
      <label className="form-label" htmlFor="gate-base">Baseline (main branch)</label>
      <select id="gate-base" className="select" value={baseline} onChange={(e) => setBaseline(e.target.value)}>{health.folders.map((f) => <option key={f}>{f}</option>)}</select>
      <label className="form-label" htmlFor="gate-cand">Change</label>
      <select id="gate-cand" className="select" value={candidate} onChange={(e) => setCandidate(e.target.value)}>{health.folders.map((f) => <option key={f}>{f}</option>)}</select>
      <Button onClick={() => go()} disabled={busy || !baseline || !candidate || baseline === candidate}><Play size={16}/>{busy ? 'Scanning both…' : 'Run gate'}</Button>
    </div>
    {run && r && <div className="gate-result">
      <div className={r.passed ? 'gate-verdict pass' : 'gate-verdict fail'}>{r.passed ? <Check size={22}/> : <X size={22}/>}<div><strong>{r.passed ? 'PASS: the change can merge' : 'FAIL: the change is blocked'}</strong><small>{run.summary[0]}</small></div></div>
      {r.violations.length > 0 && <div className="live-table gate-items" role="table" aria-label="Gate violations">
        <div className="live-row head" role="row"><span>Finding and place</span><span>Why it blocks</span></div>
        {r.violations.map((v) => <div className="live-row" role="row" key={`${v.id}-${v.why}`}><div><Badge tone={tone(v.band)}>{v.band}</Badge><strong>{v.algorithm}</strong><code>{v.path}{v.line ? `:${v.line}` : ''}</code></div><span>{WHY[v.why] || v.why}</span></div>)}
      </div>}
      <p className="panel-note">{run.vulnerable_removed.length ? `Removed by the change: ${run.vulnerable_removed.map((x) => `${x.algorithm} at ${x.path}${x.line ? `:${x.line}` : ''}`).join('; ')}. ` : ''}{r.new.length} new quantum-vulnerable use{r.new.length === 1 ? '' : 's'}, {r.pq_added} post-quantum use{r.pq_added === 1 ? '' : 's'} added, {r.edited} edited line{r.edited === 1 ? '' : 's'} keeping the same use. Still open in the change: {(['Critical', 'High', 'Medium', 'Low'] as const).map((b) => `${r.open_by_band[b] ?? 0} ${b}`).join(', ')}{r.passed && (r.open_by_band.Critical || r.open_by_band.High) ? '. The gate blocks what is new; what was already there stays in the migration plan' : ''}. Signed scans <code>{run.baseline_scan}</code> and <code>{run.candidate_scan}</code>.</p>
      <div className="live-controls"><Button variant="secondary" onClick={() => saveFile(`gate-${run.candidate_scan}.sarif`, JSON.stringify(run.sarif, null, 2))}><ArrowDownToLine size={16}/>SARIF for the pull request</Button><span className="panel-note"><GitPullRequest size={13}/> In CI: <code>qr gate SCAN --baseline MAIN_SCAN --out gate/</code>, exit code 1 on fail.</span></div>
    </div>}
  </Panel>
}
