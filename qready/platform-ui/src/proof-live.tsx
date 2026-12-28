// Q-Proof on the live engine: the QRbD v0.9 level checks (certify.assess) run on this server's signed
// scans and the bank's declarations. A readiness check, not an assessment: nothing is signed and no
// level is awarded; only an assessor and a panel do that (QRbD 4.1.1).
import { useEffect, useState } from 'react'
import { Check, CircleAlert, ClipboardCheck, Info, X } from 'lucide-react'
import { toast } from 'sonner'
import { Badge, Button, Panel } from './components/common'
import { api, type Health } from './engine'
import { LEVELS } from './data'

type Scan = { id: string; gate?: boolean; asset: string; as_of: string; findings: number; parent: { bundle_id: string } | null; review: Record<string, number | boolean> | null }
type CheckRow = { level: number; id: string; requirement: string; met: boolean; detail: string; advisory?: boolean }
type Result = { standard: string; date: string; level_sought: number; level_met: number; level_name: string | null; checks: CheckRow[]; gaps: CheckRow[]; evidence: { asset: string; bundle_id: string; as_of: string; findings: number; reviewed: number }[]; samples: { asset: string; rescanned: number; not_in_evidence: number }[]; note: string }

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

export function LiveAssess({ health }: { health: Health }) {
  const [scans, setScans] = useState<Scan[] | null>(null)
  const [picked, setPicked] = useState<string[]>([])
  const [f, setF] = useState({ owner: 'Head of Cryptography, Albion', policy: 'Albion crypto migration policy v1', className: 'Payments data', years: 10, abstraction: '', swapRef: '', swapDate: '', swapPassed: true, monitoring: false, level: 2, resample: true })
  const [busy, setBusy] = useState(false)
  const [res, setRes] = useState<Result | null>(null)
  useEffect(() => {
    api<Scan[]>('./api/scans').then((list) => {
      setScans(list)
      // per asset: the latest date, then the highest review revision (-rN), so -r10 beats -r9
      const rev = (id: string) => Number(/-r(\d+)$/.exec(id)?.[1] ?? 0)
      const best = new Map<string, Scan>()
      for (const s of list) {
        if (s.gate) continue  // scans of proposed changes made by the CI gate are not the estate
        const b = best.get(s.asset)
        if (!b || s.as_of > b.as_of || (s.as_of === b.as_of && rev(s.id) > rev(b.id))) best.set(s.asset, s)
      }
      setPicked([...best.values()].map((s) => s.id).slice(0, 10))
    }).catch(() => setScans([]))
  }, [])
  const set = (k: keyof typeof f, v: string | number | boolean) => setF((o) => ({ ...o, [k]: v }))
  const run = async () => {
    setBusy(true)
    try {
      const body = { scans: picked, owner: f.owner, policy: f.policy, level_sought: f.level, monitoring: f.monitoring, resample: f.resample,
        data_classes: f.className.trim() ? [{ name: f.className, secrecy_years: f.years }] : [],
        agility: { abstraction: f.abstraction, ...(f.swapRef.trim() && f.swapDate ? { swap_test: { ref: f.swapRef, date: f.swapDate, passed: f.swapPassed } } : {}) } }
      setRes(await api<Result>('./api/assess', body))
    } catch (e) { toast.error(`Check refused: ${(e as Error).message}`) } finally { setBusy(false) }
  }
  if (scans === null) return null
  return <Panel title="QRbD readiness check on real evidence" eyebrow={`LIVE ENGINE · QRBD V0.9 LEVEL RULES`} action={<Badge tone="acid">ENGINE CONNECTED</Badge>}>
    <p className="panel-note">The score above is the demo's progress measure. This runs the engine's level checks, the same ones an assessor's <code>qr assess</code> runs, on signed scans from this server and the bank's declarations below, including the assessor's sample rescan of each scan's source. Nothing is signed and no level is awarded: only an assessor and a panel do that (QRbD 4.1.1).</p>
    {!scans.length ? <p className="panel-note">No signed scans yet. Run one in Q-Scan, review it in Q-Code, then come back.</p> : <>
      <fieldset className="assess-scans"><legend className="form-label">Evidence (signed scans)</legend>
        {scans.slice(0, 12).map((s) => <label key={s.id} className="check-row"><input type="checkbox" checked={picked.includes(s.id)} onChange={(e) => setPicked((p) => e.target.checked ? [...p, s.id].slice(0, 10) : p.filter((x) => x !== s.id))}/><span><strong>{s.asset}</strong> <code>{s.id}</code> · {s.as_of} · {s.findings} findings{s.parent ? ` · reviewed (${s.review?.reviewed ?? 0} decisions)` : ' · not reviewed'}</span></label>)}
      </fieldset>
      <div className="assess-grid">
        <label><span className="form-label">Level sought</span><select className="select" value={f.level} onChange={(e) => set('level', Number(e.target.value))}>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} · {LEVELS[n]}</option>)}</select></label>
        <label><span className="form-label">Named owner (L1)</span><input className="input" maxLength={120} value={f.owner} onChange={(e) => set('owner', e.target.value)}/></label>
        <label><span className="form-label">Migration policy (L1)</span><input className="input" maxLength={120} value={f.policy} onChange={(e) => set('policy', e.target.value)}/></label>
        <label><span className="form-label">Data class (L2)</span><input className="input" maxLength={60} value={f.className} onChange={(e) => set('className', e.target.value)}/></label>
        <label><span className="form-label">Its secrecy life, years (L2)</span><input className="input" type="number" min={0} max={100} value={f.years} onChange={(e) => set('years', Math.max(0, Math.min(100, Math.round(Number(e.target.value) || 0))))}/></label>
        <label><span className="form-label">Crypto abstraction layer (L3)</span><input className="input" maxLength={200} placeholder="e.g. one crypto interface, algorithms in config" value={f.abstraction} onChange={(e) => set('abstraction', e.target.value)}/></label>
        <label><span className="form-label">Algorithm swap test report (L3)</span><input className="input" maxLength={120} placeholder="Report reference" value={f.swapRef} onChange={(e) => set('swapRef', e.target.value)}/></label>
        <label><span className="form-label">Swap test date (L3)</span><input className="input" type="date" max={today()} value={f.swapDate} onChange={(e) => set('swapDate', e.target.value)}/></label>
      </div>
      <div className="assess-toggles">
        <label className="check-row"><input type="checkbox" checked={f.swapPassed} onChange={(e) => set('swapPassed', e.target.checked)}/><span>Swap test passed</span></label>
        <label className="check-row"><input type="checkbox" checked={f.monitoring} onChange={(e) => set('monitoring', e.target.checked)}/><span>Enrolled in continuous surveillance (L5)</span></label>
        <label className="check-row"><input type="checkbox" checked={f.resample} onChange={(e) => set('resample', e.target.checked)}/><span>Run the assessor's sample rescan (L2)</span></label>
      </div>
      <Button onClick={run} disabled={busy || !picked.length}><ClipboardCheck size={16}/>{busy ? 'Checking…' : 'Run readiness check'}</Button>
      {res && <div className="assess-result">
        <div className="assess-verdict"><span>Evidence supports</span><strong>{res.level_met ? `Level ${res.level_met} · ${res.level_name}` : 'No level'}</strong><small>sought: level {res.level_sought} · {res.standard} · checked {res.date}</small></div>
        <p className="panel-note">{res.note} {res.gaps.length ? `${res.gaps.length} gap${res.gaps.length === 1 ? '' : 's'} up to level ${res.level_sought}.` : `No gaps up to level ${res.level_sought}.`}</p>
        {[1, 2, 3, 4, 5].map((lvl) => <div key={lvl} className="assess-level"><span className="plan-phase-name">Level {lvl} · {LEVELS[lvl]}</span>
          {res.checks.filter((c) => c.level === lvl).map((c) => <div key={c.id} className="assess-check">{c.met ? <Check size={15} className="ok-text"/> : c.advisory ? <Info size={15} className="warn-text"/> : lvl <= res.level_sought ? <X size={15} className="bad-text"/> : <CircleAlert size={15} className="muted-icon"/>}<div><strong>{c.requirement}</strong>{c.advisory && <small>Advisory in v0.9 (proposed for v1.0)</small>}{c.detail && <small>{c.detail}</small>}</div></div>)}
        </div>)}
        <p className="panel-note">Evidence: {res.evidence.map((e) => `${e.asset} (bundle ${e.bundle_id.slice(0, 8)}, ${e.as_of}, ${e.reviewed}/${e.findings} reviewed)`).join('; ')}.{res.samples.length ? ` Sample rescan: ${res.samples.map((x) => `${x.asset}, ${x.rescanned} uses found, ${x.not_in_evidence} missing from the evidence`).join('; ')}.` : ''}</p>
      </div>}
    </>}
    <p className="panel-note">Engine {health.version}, risk model {health.model_version}.</p>
  </Panel>
}
