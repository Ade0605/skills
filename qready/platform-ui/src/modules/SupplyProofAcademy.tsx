import { LiveDesk } from '../desk-live'
import { LiveRegister } from '../register-live'
import { LiveRequests } from '../requests-live'
import { LivePack } from '../pack-live'
import { LiveStatement } from '../statement-live'
import { useCallback, useEffect, useState } from 'react'
import { LiveAssess } from '../proof-live'
import { Award, BookOpen, Check, CheckCircle2, ChevronRight, CircleAlert, Clock3, FileJson, FileText, Fingerprint, GraduationCap, Mail, PackageCheck, RefreshCw, Send, Users, X } from 'lucide-react'
import { Pie, PieChart, Cell, ResponsiveContainer } from 'recharts'
import { toast } from 'sonner'
import { lessons, LEVELS, assessedLevel } from '../data'
import { api, useEngine } from '../engine'
import { SAVED_VIEW, standingTone, statusTone, type SupplyView } from '../supply-live'
import { saveFile } from '../save'
import { useDemo } from '../DemoContext'
import { Badge, Button, Metric, Panel, ProgressBar, SectionHeading } from '../components/common'

export function Supply() {
  const { state, update } = useDemo()
  const engine = useEngine()
  const [view, setView] = useState<SupplyView>(SAVED_VIEW)
  const [live, setLive] = useState(false)
  const [day, setDay] = useState(SAVED_VIEW.sample_as_of)
  const [busy, setBusy] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [filter, setFilter] = useState('All')
  const load = useCallback(async (on: string) => {
    setBusy(true)
    try { setView(await api<SupplyView>(`./api/supply?on=${encodeURIComponent(on)}`)); setLive(true) }
    catch (e) { toast.error(`Supply view refused: ${(e as Error).message}`) } finally { setBusy(false) }
  }, [])
  useEffect(() => { if (engine?.supply) void load(SAVED_VIEW.sample_as_of) }, [engine, load])
  const rows = view.suppliers
  const byId = Object.fromEntries(rows.map((r) => [r.id, r]))
  const selected = selectedId ? byId[selectedId] : null
  const urgent = view.actions.filter((a) => a.criticality >= 4).slice(0, 3)
  const request = (id: string) => {
    if (state.supplierRequests.includes(id)) return
    update({ supplierRequests: [...state.supplierRequests, id] }, { module: 'Q-Supply', text: `Evidence request issued to ${byId[id]?.name}`, tone: 'info' })
    toast.success('Supplier evidence request recorded')
  }
  const requestCritical = () => {
    update({ supplierRequests: Array.from(new Set([...state.supplierRequests, ...urgent.map((a) => a.id)])) }, { module: 'Q-Supply', text: `Evidence requests issued to ${urgent.map((a) => a.supplier).join(', ')}`, tone: 'good' })
    toast.success(`${urgent.length} critical supplier requests recorded`)
  }
  const visible = rows.filter((r) => filter === 'All' || (filter === 'Non-compliant' && r.standing === 'non-compliant') || (filter === 'Critical' && r.criticality >= 4) || (filter === 'Certified' && (r.status === 'active' || r.status === 'fix-window')))
  const lvl = (n: number) => `L${n} ${LEVELS[n] ?? ''}`.trim()
  const nowReq = view.requirement_now, nextReq = view.requirement_next
  const stale = Math.round((Date.parse(view.as_of) - Date.parse(view.sample_as_of)) / 86400000)
  const s = view.summary
  const nonCompliant = s.standing['non-compliant'] || 0
  return <div className="page-stack">
    <SectionHeading index="07 / SUPPLIER TRUST NETWORK" title="Every supplier's standing, computed, not claimed." description="Q-Supply checks each supplier's certificate on the signed QRbD register, whether its scope covers what it supplies, and the weakest supplier beneath it, which caps its level (QRbD principle 6). It then ranks what the bank should chase." action={<Button onClick={requestCritical} disabled={!urgent.length || urgent.every((a) => state.supplierRequests.includes(a.id))}><Send size={16}/>Request {urgent.length} critical suppliers</Button>} />
    <div className="metrics-row"><Metric label="MEET THE NEXT REQUIREMENT" value={`${s.meets_next} / ${s.counted}`} detail={nextReq ? `Level ${nextReq.level} by ${nextReq.by}` : 'No further requirement'}/><Metric label="WEIGHTED READINESS" value={`${Math.round(s.weighted_readiness * 100)}%`} detail="Weighted by criticality"/><Metric label="NON-COMPLIANT NOW" value={String(nonCompliant)} detail={nowReq ? `Below level ${nowReq.level}, required since ${nowReq.by}` : 'No requirement yet'}/><Metric label="EVIDENCE REQUESTS" value={String(state.supplierRequests.length)} detail="Captured in Q-Proof"/></div>
    <Panel title="Supplier standing" eyebrow={`${view.programme.toUpperCase()} · AS OF ${view.as_of}`} action={<div className="filter-row">{['All', 'Non-compliant', 'Critical', 'Certified'].map((item) => <button className={filter === item ? 'filter-chip active' : 'filter-chip'} onClick={() => setFilter(item)} key={item}>{item}</button>)}</div>}>
      <p className="panel-note">{live ? 'Computed now by the engine' : `The engine's output for ${view.sample_as_of}, saved with the demo`} from a register of {view.register.entries} signed entries (issuer {view.register.issuer_key}), checked against the pinned issuer key. Suppliers, products and the register are fictional; certificates were issued through the full Q-Ready flow, not typed in.</p>
      {engine?.supply && <div className="live-controls"><label className="form-label" htmlFor="supply-day">View on date</label><input id="supply-day" className="input" type="date" min="2025-01-01" max="2035-12-31" value={day} onChange={(e) => setDay(e.target.value)}/><Button variant="secondary" onClick={() => load(day)} disabled={busy || !day}>{busy ? 'Computing…' : 'Recompute'}</Button>{[view.sample_as_of, nextReq?.by].filter((d): d is string => !!d && d !== day).map((d) => <Button key={d} size="sm" variant="ghost" onClick={() => { setDay(d); void load(d) }}>{d}</Button>)}</div>}
      {stale > 0 && <p className="panel-note warn-text">This sample register holds no evidence after {view.sample_as_of}. By {view.as_of}, {stale > 120 ? 'every certificate has gone more than 120 days without fresh evidence, so each counts as suspended (QRbD v0.9 7.4)' : `${stale} days have passed since then; any certificate whose own latest evidence is over 120 days old counts as suspended (QRbD v0.9 7.4)`}. In a running programme, suppliers' surveillance scans keep their certificates current.</p>}
      <div className="supplier-table"><div className="table-head"><span>SUPPLIER</span><span>CRITICALITY</span><span>CERTIFICATE</span><span>EFFECTIVE LEVEL</span><span>STANDING</span><span>ACTION</span></div>{visible.map((r) => <div className="supplier-row" key={r.id}><button className="supplier-name" style={{ paddingLeft: r.depth * 18 }} onClick={() => setSelectedId(r.id)}><span className="supplier-monogram">{r.name.split(' ').map((w) => w[0]).slice(0, 2).join('')}</span><span><strong>{r.name}</strong><small>{r.id} · {r.supplies.join(', ')}</small></span></button><Badge tone={r.criticality >= 5 ? 'critical' : r.criticality >= 4 ? 'warn' : 'neutral'}>{r.criticality} / 5</Badge><Badge tone={statusTone(r.status)}>{r.status === 'uncertified' ? 'None' : `${r.status} · L${r.certified_level}`}</Badge><div className="level-cell"><strong>{r.standing === 'exempt' ? '—' : lvl(r.effective_level)}</strong>{r.limited_by && <small>held by {byId[r.limited_by]?.name}</small>}</div><Badge tone={standingTone(r.standing)}>{r.standing}</Badge>{r.standing === 'non-compliant' && r.criticality >= 4 ? <Button size="sm" variant="secondary" onClick={() => request(r.id)} disabled={state.supplierRequests.includes(r.id)}><Mail size={14}/>{state.supplierRequests.includes(r.id) ? 'Requested' : 'Request'}</Button> : <Button size="sm" variant="ghost" onClick={() => setSelectedId(r.id)}>Review<ChevronRight size={14}/></Button>}</div>)}</div>
    </Panel>
    <Panel title="What to chase, most urgent first" eyebrow="ENGINE ACTIONS">
      <ol className="supply-actions">{view.actions.map((a) => <li key={a.id}><strong>{a.supplier}</strong><span>{a.action}</span></li>)}</ol>
      {view.shared_crypto.length > 0 && <p className="panel-note">From the Q-Ready evidence {view.shared_bundles.length} suppliers chose to share: {view.shared_crypto.map((c) => `${c.algorithm} (${c.suppliers.join(', ')})`).join('; ')} still in use.</p>}
    </Panel>
    {engine?.supply && <LiveRequests/>}
    {engine?.supply && <LiveRegister health={engine}/>}
    {selected && <div className="modal-backdrop" onClick={() => setSelectedId(null)}><aside className="detail-drawer" role="dialog" aria-modal="true" aria-label="Supplier detail" onClick={(e) => e.stopPropagation()}><div className="drawer-head"><div><div className="eyebrow">{selected.id} / SUPPLIER STANDING</div><h2>{selected.name}</h2></div><Button variant="ghost" aria-label="Close supplier detail" onClick={() => setSelectedId(null)}><X size={20}/></Button></div>
      <div className="passport-score"><div><small>EFFECTIVE LEVEL</small><strong>{selected.standing === 'exempt' ? '—' : selected.effective_level}</strong></div><Badge tone={standingTone(selected.standing)}>{selected.standing.toUpperCase()}</Badge></div>
      <dl className="detail-list">
        <div><dt>Supplies</dt><dd>{selected.supplies.join(', ')}</dd></div>
        <div><dt>Certificate</dt><dd>{selected.certificate ? `${selected.certificate}: ${selected.status}, level ${selected.certified_level}${selected.reason ? ` (${selected.reason})` : ''}` : 'None'}</dd></div>
        {selected.expires && <div><dt>Expires</dt><dd>{selected.expires}{selected.expiring ? ' · re-certify soon' : ''}</dd></div>}
        {selected.fix_by && <div><dt>Fix window</dt><dd>Open critical weakness to fix by {selected.fix_by}</dd></div>}
        {selected.uncovered.length > 0 && <div><dt>Not covered by scope</dt><dd>{selected.uncovered.join(', ')}</dd></div>}
        {selected.limited_by && <div><dt>Capped by</dt><dd>{byId[selected.limited_by]?.name}, a sub-supplier at level {byId[selected.limited_by]?.effective_level}</dd></div>}
        {selected.exemption.reason && <div><dt>No-cryptography exemption</dt><dd>{selected.exemption.reason}. Approved by {selected.exemption.approved_by}; review by {selected.exemption.review_by}.</dd></div>}
        <div><dt>Shared Q-Ready evidence</dt><dd>{view.shared_bundles.includes(selected.id) ? 'Yes, by the supplier’s choice; verified against the collector key' : 'Not shared'}</dd></div>
        <div><dt>Action</dt><dd>{selected.action}</dd></div>
      </dl>
      {selected.standing !== 'exempt' && <Button onClick={() => request(selected.id)} disabled={state.supplierRequests.includes(selected.id)}><Send size={16}/>{state.supplierRequests.includes(selected.id) ? 'Evidence requested' : 'Request updated evidence'}</Button>}
    </aside></div>}
  </div>
}

async function manifestHash(manifest: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(manifest))
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

export function Proof() {
  const engine = useEngine()
  const { state, score, update } = useDemo()
  const [pack, setPack] = useState('Bank of England FSR Nov 2026: orderly transition to quantum-resistant cryptography')
  const [seal, setSeal] = useState('')
  const [generating, setGenerating] = useState(false)
  const gates = [
    { name: 'Scoped inventory', done: state.scanComplete, weight: 20 }, { name: 'Risk-ranked roadmap', done: state.scanComplete, weight: 15 },
    { name: 'Human-approved remediation', done: state.prApproved, weight: 15 }, { name: 'Hybrid full-path validation', done: state.labValidated, weight: 20 },
    { name: 'Rollback rehearsal', done: state.rollbackTested, weight: 10 }, { name: 'Critical supplier requests', done: state.supplierRequests.length >= 3, weight: 10 },
    { name: 'Device trust evidence', done: state.deviceVerified, weight: 10 },
  ]
  const coverage = Math.round(gates.reduce((sum, gate) => sum + (gate.done ? gate.weight : 0), 0))
  const manifest = {
    demo: true, tenant: 'Albion Mutual Bank — fictional', framework: 'S-QRbD v0.9 demo', generatedAt: new Date().toISOString(), pack, progressScore: score, assessedLevel, assessedLevelName: LEVELS[assessedLevel], levelNote: 'The progress score is informative and never awards a level (QRbD 4.1.1).',
    coveragePercent: coverage, controls: gates, supplierRequests: state.supplierRequests, policy: state.policy,
    limitations: ['Synthetic lab data only', 'SHA-256 integrity seal; not ML-DSA', 'No legal compliance determination', 'Evidence coverage is not universal estate coverage'],
    activity: state.activity,
  }
  const [sealedManifest, setSealedManifest] = useState<typeof manifest | null>(null)
  const generate = async () => {
    setGenerating(true)
    const frozen = { ...manifest, generatedAt: new Date().toISOString() }
    const digest = await manifestHash(frozen)
    window.setTimeout(() => {
      setSealedManifest(frozen); setSeal(digest); setGenerating(false)
      update({ evidenceGenerated: true }, { module: 'Q-Proof', text: `${pack} generated with SHA-256 demo integrity seal`, tone: 'good' })
      toast.success('Evidence pack sealed and ready to export')
    }, 600)
  }
  const exportJson = async () => {
    if (!sealedManifest) return
    const done = await saveFile('albion-q-proof-demo.json', JSON.stringify({ ...sealedManifest, integrity: { algorithm: 'SHA-256', digest: seal, note: 'Demo integrity seal — not a digital signature' } }, null, 2))
    if (done === 'saved') toast.success('Demo manifest downloaded'); else toast.info(`Manifest ${done}`)
  }
  const exportPdf = async () => {
    if (!sealedManifest) return
    const evidence = sealedManifest
    const { jsPDF } = await import('jspdf')
    const doc = new jsPDF({ unit: 'mm', format: 'a4' })
    doc.setFillColor(14, 42, 34); doc.rect(0, 0, 210, 52, 'F'); doc.setTextColor(200, 245, 71); doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text('STARRDAM / Q-PROOF', 18, 18); doc.setTextColor(242, 236, 220); doc.setFontSize(24); doc.text('Cryptographic Transition Evidence', 18, 35)
    doc.setTextColor(14, 42, 34); doc.setFontSize(16); doc.text('Albion Mutual Bank — fictional demonstration', 18, 67); doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.text(`Framework: S-QRbD v0.9 demo    Pack: ${evidence.pack}`, 18, 76); doc.text(`Generated: ${new Date(evidence.generatedAt).toLocaleString('en-GB')}`, 18, 83)
    doc.setFont('helvetica', 'bold'); doc.setFontSize(34); doc.text(`${evidence.progressScore}`, 18, 105); doc.setFontSize(11); doc.text('/ 1000', 48, 105); doc.text(`Evidence coverage: ${evidence.coveragePercent}%`, 110, 105); doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.text(`Progress score. Assessed level: ${evidence.assessedLevel} (${evidence.assessedLevelName}); only an assessor awards a level.`, 18, 111)
    doc.setDrawColor(180, 190, 182); doc.line(18, 115, 192, 115); doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.text('Control closure', 18, 126)
    let y = 139; doc.setFontSize(10)
    evidence.controls.forEach((gate) => { doc.setFont('helvetica', 'bold'); doc.text(gate.done ? '[CLOSED]' : '[OPEN]', 18, y); doc.setFont('helvetica', 'normal'); doc.text(gate.name, 48, y); y += 9 })
    y += 4; doc.setFont('helvetica', 'bold'); doc.text('Integrity and limitations', 18, y); y += 9; doc.setFont('helvetica', 'normal'); doc.text(`SHA-256: ${seal.slice(0, 44)}...`, 18, y); y += 8
    evidence.limitations.forEach((line) => { doc.text(`• ${line}`, 18, y); y += 7 })
    doc.setFontSize(8); doc.setTextColor(80, 90, 84); doc.text('DEMONSTRATION ONLY — not a legal compliance opinion or a production cryptographic attestation.', 18, 278)
    const done = await saveFile('albion-q-proof-demo.pdf', doc.output('blob'))
    if (done === 'saved') toast.success('Evidence PDF downloaded'); else toast.info(`PDF ${done}`)
  }
  const chartData = [{ name: 'Closed', value: coverage }, { name: 'Open', value: 100 - coverage }]
  return <div className="page-stack">
    <SectionHeading index="08 / CONTINUOUS EVIDENCE + ASSURANCE" title="Turn migration into portable proof." description="Q-Proof preserves control closure, assumptions, exceptions and evidence lineage. This build creates a real SHA-256 manifest digest and PDF; production ML-DSA signing is explicitly not simulated as fact." action={<><Button variant="secondary" onClick={exportJson} disabled={!sealedManifest}><FileJson size={16}/>JSON</Button><Button onClick={exportPdf} disabled={!sealedManifest}><FileText size={16}/>Export PDF</Button></>} />
    <div className="proof-hero">
      <Panel className="proof-score"><div><div className="eyebrow">S-QRbD PROGRESS SCORE</div><div className="score-number">{score}<span>/1000</span></div><p>{`Assessed level ${assessedLevel} · ${LEVELS[assessedLevel]}`}</p><small className="score-caveat">The score shows progress between levels; only an assessor awards a level (QRbD 4.1.1).</small></div><div className="proof-donut"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={chartData} innerRadius={55} outerRadius={72} startAngle={90} endAngle={-270} dataKey="value" stroke="none"><Cell fill="#c8f547"/><Cell fill="#294037"/></Pie></PieChart></ResponsiveContainer><div><strong>{coverage}%</strong><span>CONTROL CLOSURE</span></div></div></Panel>
      <Panel title="Evidence pack" eyebrow="GENERATE FROM CURRENT STATE"><label className="form-label" htmlFor="pack">Regulatory mapping</label><select id="pack" className="select" value={pack} onChange={(e) => { setPack(e.target.value); setSeal(''); setSealedManifest(null); if (state.evidenceGenerated) update({ evidenceGenerated: false }) }}>{['Bank of England FSR Nov 2026: orderly transition to quantum-resistant cryptography', 'FINMA Guidance 05/2026: PQC roadmap by mid-2027', 'UK NCSC: initial migration plan by 2028', 'G7 Cyber Expert Group roadmap (January 2026)'].map((item) => <option key={item}>{item}</option>)}</select><Button onClick={generate} disabled={generating}><Fingerprint size={16}/>{generating ? 'Sealing evidence…' : state.evidenceGenerated ? 'Regenerate pack' : 'Generate evidence pack'}</Button>{seal && <div className="hash-box"><span>SHA-256 DEMO INTEGRITY SEAL</span><code>{seal}</code></div>}</Panel>
    </div>
    <Panel title="Control closure matrix" eyebrow="SCOPE / ALBION CRITICAL SERVICE DEMO">
      <div className="control-grid">{gates.map((gate) => <div className={gate.done ? 'control-item done' : 'control-item'} key={gate.name}>{gate.done ? <CheckCircle2 size={18}/> : <CircleAlert size={18}/>}<span><strong>{gate.name}</strong><small>Weight {gate.weight}% · {gate.done ? 'Evidence current' : 'Action required'}</small></span><Badge tone={gate.done ? 'good' : 'warn'}>{gate.done ? 'CLOSED' : 'OPEN'}</Badge></div>)}</div>
    </Panel>
    <div className="metrics-row"><Metric label="EVIDENCE OBJECTS" value={String(18 + state.activity.length)} detail="Scoped to current demo"/><Metric label="CURRENT / TOTAL" value={`${gates.filter((g) => g.done).length}/${gates.length}`} detail="Control gates"/><Metric label="SUPPLIER REQUESTS" value={String(state.supplierRequests.length)} detail="Third-party evidence"/><Metric label="SIGNATURE STATUS" value="DEMO" detail="SHA-256 integrity, not ML-DSA"/></div>
    <Panel title="Audit lineage" eyebrow="APPEND-ONLY VIEW / BROWSER-PERSISTED"><div className="audit-list">{state.activity.map((item, i) => <div className="audit-item" key={item.id}><div className="audit-line"><span className={i === 0 ? 'audit-node latest' : 'audit-node'}/></div><time>{item.time}</time><Badge>{item.module}</Badge><span>{item.text}</span><Fingerprint size={14}/></div>)}</div></Panel>
    {engine && <LiveAssess health={engine}/>}
    {engine && <LivePack health={engine}/>}
    {engine && <LiveStatement health={engine}/>}
    {engine && <LiveDesk health={engine}/>}
    <div className="proof-strip"><CircleAlert size={20}/><div><strong>Evidence supports scrutiny; it does not guarantee compliance</strong><span>Legal status, scope and limitations remain attached to every export. Production packs require qualified review and real ML-DSA signing.</span></div><Badge tone="warn">DEMONSTRATION</Badge></div>
  </div>
}

export function Academy() {
  const { state, update } = useDemo()
  const [active, setActive] = useState(lessons[0])
  const [answer, setAnswer] = useState<number | null>(null)
  const [submitted, setSubmitted] = useState(false)
  const chooseLesson = (lesson: typeof lessons[number]) => { setActive(lesson); setAnswer(null); setSubmitted(false) }
  const complete = () => {
    if (answer !== active.answer) { setSubmitted(true); return }
    const next = Array.from(new Set([...state.academyCompleted, active.id]))
    update({ academyCompleted: next }, { module: 'Q-Academy', text: `Lesson completed: ${active.title}`, tone: 'good' })
    setSubmitted(true); toast.success('Lesson passed and added to learning record')
  }
  const progress = Math.round(state.academyCompleted.length / lessons.length * 100)
  return <div className="page-stack">
    <SectionHeading index="09 / ROLE-BASED ACADEMY" title="Build the judgement to use the proof." description="Interactive board and practitioner lessons turn the S-QRbD framework into accountable decisions. Completion contributes to the demonstration readiness score." action={<Badge tone="acid">{progress}% CERTIFICATE PROGRESS</Badge>} />
    <div className="academy-layout">
      <Panel title="Albion executive pathway" eyebrow="4 LESSONS / 43 MINUTES" className="lesson-list-panel"><ProgressBar value={progress}/><div className="lesson-list">{lessons.map((lesson, i) => <button key={lesson.id} className={active.id === lesson.id ? 'lesson-item active' : 'lesson-item'} onClick={() => chooseLesson(lesson)}><span className="lesson-status">{state.academyCompleted.includes(lesson.id) ? <Check size={15}/> : String(i + 1).padStart(2, '0')}</span><div><Badge tone="info">{lesson.audience}</Badge><strong>{lesson.title}</strong><small><Clock3 size={12}/>{lesson.duration}</small></div><ChevronRight size={16}/></button>)}</div></Panel>
      <Panel title={active.title} eyebrow={`${active.audience.toUpperCase()} / ${active.duration}`} className="lesson-content">
        <div className="lesson-visual"><div className="lesson-orbit"><BookOpen size={34}/><span/><span/><span/></div><div><small>LEARNING OBJECTIVE</small><h3>{active.summary}</h3></div></div>
        <div className="lesson-body"><h3>Knowledge check</h3><p>{active.question}</p><div className="quiz-options">{active.options.map((option, i) => <button key={option} className={`quiz-option ${answer === i ? 'selected' : ''} ${submitted && i === active.answer ? 'correct' : ''} ${submitted && answer === i && answer !== active.answer ? 'wrong' : ''}`} onClick={() => { setAnswer(i); setSubmitted(false) }} disabled={state.academyCompleted.includes(active.id)}><span>{String.fromCharCode(65 + i)}</span>{option}{submitted && i === active.answer && <Check size={16}/>}</button>)}</div>{submitted && <div className={answer === active.answer ? 'quiz-feedback good' : 'quiz-feedback wrong'}>{answer === active.answer ? <CheckCircle2 size={18}/> : <CircleAlert size={18}/>}<span>{answer === active.answer ? 'Correct. This decision is consistent with evidence-led S-QRbD governance.' : 'Not quite. Review the learning objective and choose the answer that preserves accountable evidence.'}</span></div>}<Button onClick={complete} disabled={answer === null || state.academyCompleted.includes(active.id)}><GraduationCap size={16}/>{state.academyCompleted.includes(active.id) ? 'Lesson completed' : 'Submit answer'}</Button></div>
      </Panel>
    </div>
    <div className="academy-stats"><div><Users size={20}/><strong>24</strong><span>Board members trained</span></div><div><Award size={20}/><strong>{state.academyCompleted.length}</strong><span>Lessons completed here</span></div><div><PackageCheck size={20}/><strong>86%</strong><span>Synthetic assessment pass rate</span></div><div><RefreshCw size={20}/><strong>Annual</strong><span>Evidence-based refresher</span></div></div>
  </div>
}
