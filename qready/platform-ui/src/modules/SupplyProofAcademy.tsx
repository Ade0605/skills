import { useState } from 'react'
import { Award, BookOpen, Check, CheckCircle2, ChevronRight, CircleAlert, Clock3, FileJson, FileText, Fingerprint, GraduationCap, Mail, PackageCheck, RefreshCw, Send, ShieldCheck, Users, X } from 'lucide-react'
import { Pie, PieChart, Cell, ResponsiveContainer } from 'recharts'
import { toast } from 'sonner'
import { lessons, suppliers, LEVELS, assessedLevel } from '../data'
import { saveFile } from '../save'
import { useDemo } from '../DemoContext'
import { Badge, Button, Metric, Panel, ProgressBar, SectionHeading, Toggle } from '../components/common'

export function Supply() {
  const { state, update } = useDemo()
  const [selected, setSelected] = useState<typeof suppliers[number] | null>(null)
  const [filter, setFilter] = useState('All')
  const [sharing, setSharing] = useState<Record<string, boolean>>({ 'SUP-04': true, 'SUP-05': true, 'SUP-07': true })
  const request = (id: string) => {
    if (state.supplierRequests.includes(id)) return
    const next = [...state.supplierRequests, id]
    update({ supplierRequests: next }, { module: 'Q-Supply', text: `Evidence request issued to ${suppliers.find((s) => s.id === id)?.name}`, tone: 'info' })
    toast.success('Supplier evidence request recorded')
  }
  const requestCritical = () => {
    const ids = suppliers.filter((s) => s.criticality === 'Critical').map((s) => s.id)
    update({ supplierRequests: Array.from(new Set([...state.supplierRequests, ...ids])) }, { module: 'Q-Supply', text: 'Evidence requests issued to three critical suppliers', tone: 'good' })
    toast.success('Three critical supplier requests recorded')
  }
  const visible = suppliers.filter((s) => filter === 'All' || s.criticality === filter || s.passport === filter)
  return <div className="page-stack">
    <SectionHeading index="07 / SUPPLIER TRUST NETWORK" title="One passport. Many buyers. Visible gaps." description="Q-Supply combines scoped declarations, CBOM evidence and public-endpoint observations. Suppliers control sharing; customers see only the evidence they are authorised to access." action={<Button onClick={requestCritical}><Send size={16}/>Request 3 critical passports</Button>} />
    <div className="metrics-row"><Metric label="SUPPLIER NETWORK" value="40" detail="7 representative records"/><Metric label="CRITICAL AT LEVEL 0" value={String(Math.max(0, 3 - state.supplierRequests.length))} detail="Requests reduce unactioned gaps"/><Metric label="VERIFIED PASSPORTS" value="12" detail="Across synthetic network"/><Metric label="EVIDENCE REQUESTS" value={String(state.supplierRequests.length)} detail="Captured in Q-Proof"/></div>
    <Panel title="Supplier readiness register" eyebrow="PERMISSIONED EVIDENCE / ALBION SCOPE" action={<div className="filter-row">{['All', 'Critical', 'Verified', 'Missing'].map((item) => <button className={filter === item ? 'filter-chip active' : 'filter-chip'} onClick={() => setFilter(item)} key={item}>{item}</button>)}</div>}>
      <div className="supplier-table"><div className="table-head"><span>SUPPLIER</span><span>CRITICALITY</span><span>LEVEL</span><span>PASSPORT</span><span>ENDPOINT EVIDENCE</span><span>ACTION</span></div>{visible.map((supplier) => <div className="supplier-row" key={supplier.id}><button className="supplier-name" onClick={() => setSelected(supplier)}><span className="supplier-monogram">{supplier.name.split(' ').map((w) => w[0]).slice(0, 2).join('')}</span><span><strong>{supplier.name}</strong><small>{supplier.id} · {supplier.category}</small></span></button><Badge tone={supplier.criticality === 'Critical' ? 'critical' : 'neutral'}>{supplier.criticality}</Badge><div className="level-cell"><strong>L{supplier.level}</strong><ProgressBar value={supplier.score / 10} tone={supplier.level < 2 ? 'red' : 'acid'}/></div><Badge tone={supplier.passport === 'Verified' ? 'good' : supplier.passport === 'Missing' || supplier.passport === 'Expired' ? 'critical' : 'warn'}>{state.supplierRequests.includes(supplier.id) ? 'Requested' : supplier.passport}</Badge><span>{supplier.endpoints}</span>{supplier.criticality === 'Critical' && supplier.level === 0 ? <Button size="sm" variant="secondary" onClick={() => request(supplier.id)} disabled={state.supplierRequests.includes(supplier.id)}><Mail size={14}/>{state.supplierRequests.includes(supplier.id) ? 'Requested' : 'Request'}</Button> : <Button size="sm" variant="ghost" onClick={() => setSelected(supplier)}>Review<ChevronRight size={14}/></Button>}</div>)}</div>
    </Panel>
    <Panel title="Network effect" eyebrow="REUSABLE, NOT PUBLIC">
      <div className="network-map"><div className="network-hub"><ShieldCheck size={24}/><strong>Q-Supply</strong><small>Permissioned evidence</small></div>{['Albion Mutual', 'Northstar', 'Aster Identity', 'Meridian Cloud', 'Insurer', 'Assessor'].map((name, i) => <div className={`network-node node-${i + 1}`} key={name}><span>{name.slice(0, 2).toUpperCase()}</span><strong>{name}</strong></div>)}<div className="network-lines"/></div>
      <p className="panel-note">A supplier can reuse one current evidence profile across authorised buyers. No customer data is made public or shared across tenants by this demonstration.</p>
    </Panel>
    {selected && <div className="modal-backdrop" onClick={() => setSelected(null)}><aside className="detail-drawer" role="dialog" aria-modal="true" aria-label="Supplier passport" onClick={(e) => e.stopPropagation()}><div className="drawer-head"><div><div className="eyebrow">{selected.id} / SUPPLIER PASSPORT</div><h2>{selected.name}</h2></div><Button variant="ghost" aria-label="Close supplier detail" onClick={() => setSelected(null)}><X size={20}/></Button></div><div className="passport-score"><div><small>S-QRbD SCORE</small><strong>{selected.score}</strong></div><Badge tone={selected.level < 2 ? 'critical' : 'good'}>LEVEL {selected.level}</Badge></div><dl className="detail-list"><div><dt>Evidence status</dt><dd>{selected.evidence}</dd></div><div><dt>Endpoint observation</dt><dd>{selected.endpoints}</dd></div><div><dt>Contract renewal</dt><dd>{selected.renewal}</dd></div><div><dt>Evidence expiry</dt><dd>{selected.passport === 'Verified' ? '90 days remaining' : 'Not current'}</dd></div></dl><Toggle checked={!!sharing[selected.id]} onChange={(value) => { setSharing({ ...sharing, [selected.id]: value }); toast.success(value ? 'Buyer-scoped sharing enabled' : 'Sharing revoked') }} label="Share with Albion Mutual Bank" description="Synthetic permission control for this demo"/><Button onClick={() => request(selected.id)} disabled={state.supplierRequests.includes(selected.id)}><Send size={16}/>{state.supplierRequests.includes(selected.id) ? 'Evidence requested' : 'Request updated evidence'}</Button></aside></div>}
  </div>
}

async function manifestHash(manifest: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(manifest))
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

export function Proof() {
  const { state, score, update } = useDemo()
  const [pack, setPack] = useState('Bank of England FPC: PQC an immediate priority')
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
      <Panel title="Evidence pack" eyebrow="GENERATE FROM CURRENT STATE"><label className="form-label" htmlFor="pack">Regulatory mapping</label><select id="pack" className="select" value={pack} onChange={(e) => { setPack(e.target.value); setSeal(''); setSealedManifest(null); if (state.evidenceGenerated) update({ evidenceGenerated: false }) }}>{['Bank of England FPC: PQC an immediate priority', 'PCI DSS 12.3.3 cryptographic inventory', 'DORA ICT risk: cryptographic controls', 'FINMA PQC roadmap (reported)', 'EU CRA by-design evidence', 'UK NCSC 2028 discovery and plan'].map((item) => <option key={item}>{item}</option>)}</select><Button onClick={generate} disabled={generating}><Fingerprint size={16}/>{generating ? 'Sealing evidence…' : state.evidenceGenerated ? 'Regenerate pack' : 'Generate evidence pack'}</Button>{seal && <div className="hash-box"><span>SHA-256 DEMO INTEGRITY SEAL</span><code>{seal}</code></div>}</Panel>
    </div>
    <Panel title="Control closure matrix" eyebrow="SCOPE / ALBION CRITICAL SERVICE DEMO">
      <div className="control-grid">{gates.map((gate) => <div className={gate.done ? 'control-item done' : 'control-item'} key={gate.name}>{gate.done ? <CheckCircle2 size={18}/> : <CircleAlert size={18}/>}<span><strong>{gate.name}</strong><small>Weight {gate.weight}% · {gate.done ? 'Evidence current' : 'Action required'}</small></span><Badge tone={gate.done ? 'good' : 'warn'}>{gate.done ? 'CLOSED' : 'OPEN'}</Badge></div>)}</div>
    </Panel>
    <div className="metrics-row"><Metric label="EVIDENCE OBJECTS" value={String(18 + state.activity.length)} detail="Scoped to current demo"/><Metric label="CURRENT / TOTAL" value={`${gates.filter((g) => g.done).length}/${gates.length}`} detail="Control gates"/><Metric label="SUPPLIER REQUESTS" value={String(state.supplierRequests.length)} detail="Third-party evidence"/><Metric label="SIGNATURE STATUS" value="DEMO" detail="SHA-256 integrity, not ML-DSA"/></div>
    <Panel title="Audit lineage" eyebrow="APPEND-ONLY VIEW / BROWSER-PERSISTED"><div className="audit-list">{state.activity.map((item, i) => <div className="audit-item" key={item.id}><div className="audit-line"><span className={i === 0 ? 'audit-node latest' : 'audit-node'}/></div><time>{item.time}</time><Badge>{item.module}</Badge><span>{item.text}</span><Fingerprint size={14}/></div>)}</div></Panel>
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
