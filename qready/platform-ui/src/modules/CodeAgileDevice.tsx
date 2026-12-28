import { useCallback, useEffect, useState } from 'react'
import { ArrowDownToLine, ArrowRight, Check, CheckCircle2, ChevronRight, CircleAlert, Code2, Cpu, FileDiff, GitPullRequest, KeyRound, LockKeyhole, Play, RotateCcw, ShieldCheck, Terminal, X } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { toast } from 'sonner'
import { useDemo } from '../DemoContext'
import { LiveLab, REFERENCE_LAB, useEngine, type LabRun } from '../engine'
import { LiveCode } from '../code-live'
import { LiveDevice } from '../device-live'
import { LiveGate } from '../gate-live'
import { saveFile } from '../save'
import { Badge, Button, Metric, Panel, ProgressBar, SectionHeading } from '../components/common'

const findings = [
  { id: 'QCD-014', severity: 'Critical', file: 'services/payments/auth.go', line: 84, title: 'RSA key transport in payment session setup', rule: 'go.crypto.rsa-key-transport', effort: '2–3 days', owner: 'Payments Engineering' },
  { id: 'QCD-022', severity: 'High', file: 'libs/identity/signer.go', line: 131, title: 'Hard-coded ECDSA signature profile', rule: 'go.crypto.ecdsa-static', effort: '1–2 days', owner: 'Identity Services' },
  { id: 'QCD-031', severity: 'High', file: '.github/workflows/release.yml', line: 46, title: 'Release signing has no algorithm policy input', rule: 'ci.crypto.agility', effort: '1 day', owner: 'Platform Security' },
  { id: 'QCD-044', severity: 'Medium', file: 'services/archive/client.go', line: 57, title: 'TLS configuration permits silent classical fallback', rule: 'go.tls.downgrade', effort: '3–4 days', owner: 'Retail Platforms' },
]

export function Code() {
  const engine = useEngine()
  const { state, update } = useDemo()
  const [selected, setSelected] = useState(findings[0])
  const [agentRunning, setAgentRunning] = useState(false)
  const createPr = () => {
    setAgentRunning(true)
    window.setTimeout(() => {
      setAgentRunning(false)
      update({ prCreated: true }, { module: 'Q-Code', text: 'Agent created draft PR #184 for payments crypto policy abstraction', tone: 'info' })
      toast.success('Draft PR #184 created. Human approval is required.')
    }, 900)
  }
  const approve = () => {
    update({ prApproved: true }, { module: 'Q-Code', text: 'Cryptographer approved PR #184; remediation evidence sealed', tone: 'good' })
    toast.success('Remediation approved and added to the evidence chain')
  }
  const reject = () => {
    update({ prCreated: false, prApproved: false }, { module: 'Q-Code', text: 'PR #184 returned to agent for revision', tone: 'warn' })
    toast.info('Draft returned for revision')
  }
  return <div className="page-stack">
    <SectionHeading index="04 / HUMAN-APPROVED REMEDIATION" title="Machine-speed fixes. Accountable approval." description="The walkthrough shows the planned agent: it drafts a change for a person to approve and never merges or deploys. Today the engine produces the signed migration plan and records the assessor’s review of each finding; drafting patches is still to come." action={<Button onClick={createPr} disabled={agentRunning || state.prApproved}>{agentRunning ? <><span className="spinner"/>Agent working</> : <><GitPullRequest size={16}/>{state.prCreated ? 'Recreate draft PR' : 'Create draft fix PR'}</>}</Button>} />
    <div className="metrics-row"><Metric label="REPOSITORIES" value="28" detail="Synthetic Albion code estate"/><Metric label="ACTIONABLE FINDINGS" value="146" detail="4 representative records"/><Metric label="DRAFT PR" value={state.prCreated || state.prApproved ? '#184' : '—'} detail={state.prApproved ? 'Approved by A. Cryptographer' : 'Human gate not yet passed'}/><Metric label="AUTONOMOUS MERGES" value="00" detail="Prohibited by demo policy"/></div>
    <div className="code-layout">
      <Panel title="Findings queue" eyebrow="ILLUSTRATIVE · ALBION SAMPLE" className="findings-panel">
        <div className="finding-list">{findings.map((finding) => <button key={finding.id} className={selected.id === finding.id ? 'finding-item selected' : 'finding-item'} onClick={() => setSelected(finding)}><Badge tone={finding.severity === 'Critical' ? 'critical' : finding.severity === 'High' ? 'warn' : 'info'}>{finding.severity}</Badge><div><strong>{finding.title}</strong><small>{finding.id} · {finding.file}:{finding.line}</small></div><ChevronRight size={16}/></button>)}</div>
      </Panel>
      <Panel title="Proposed code change" eyebrow={`${selected.id} / ${selected.rule}`} className="diff-panel" action={<Badge tone={state.prApproved ? 'good' : state.prCreated ? 'warn' : 'neutral'}>{state.prApproved ? 'APPROVED' : state.prCreated ? 'REVIEW REQUIRED' : 'PROPOSED'}</Badge>}>
        <div className="code-file"><FileDiff size={15}/><span>{selected.file}</span><span>+18 −6</span></div>
        <pre className="diff" aria-label="Code diff"><code><span className="diff-muted">  79  func establishSession(ctx context.Context) error {'{'}</span>{'\n'}<span className="diff-del">− 80    key, err := rsa.GenerateKey(rand.Reader, 2048)</span>{'\n'}<span className="diff-del">− 81    encrypted := rsa.EncryptPKCS1v15(rand.Reader, peer, secret)</span>{'\n'}<span className="diff-add">+ 80    profile := cryptoPolicy.FromContext(ctx)</span>{'\n'}<span className="diff-add">+ 81    session, err := broker.Negotiate(ctx, peer,</span>{'\n'}<span className="diff-add">+ 82      profile.KeyEstablishment, // hybrid approved</span>{'\n'}<span className="diff-add">+ 83      broker.WithNoSilentFallback(),</span>{'\n'}<span className="diff-add">+ 84      broker.WithEvidenceHook(auditRecorder),</span>{'\n'}<span className="diff-add">+ 85    )</span>{'\n'}<span className="diff-muted">  86    return err</span>{'\n'}<span className="diff-muted">  87  {'}'}</span></code></pre>
        <div className="review-checks"><div><CheckCircle2 size={16}/><span>Static analysis passed</span><small>0 new findings</small></div><div><CheckCircle2 size={16}/><span>Unit and compatibility tests</span><small>42 / 42 passed</small></div><div><CheckCircle2 size={16}/><span>No silent fallback</span><small>Policy assertion included</small></div><div><LockKeyhole size={16}/><span>Cryptographer approval</span><small>{state.prApproved ? 'Signed · demo identity' : 'Required before merge'}</small></div></div>
        <div className="review-actions"><Button variant="danger" onClick={reject} disabled={!state.prCreated || state.prApproved}><X size={16}/>Request revision</Button><Button onClick={approve} disabled={!state.prCreated || state.prApproved}><Check size={16}/>{state.prApproved ? 'Approved and sealed' : 'Approve remediation'}</Button></div>
      </Panel>
    </div>
    {engine && <LiveCode health={engine}/>}
    <Panel title="Agent execution boundary" eyebrow="POLICY-CONSTRAINED WORKFORCE">
      <div className="agent-boundary">{['Read authorised repository', 'Explain finding and owner', 'Propose tested patch', 'Human cryptographic review', 'Customer merges and deploys'].map((step, i) => <div key={step}><span>{i === 3 ? <KeyRound size={16}/> : <Code2 size={16}/>}</span><strong>{step}</strong>{i < 4 && <ArrowRight size={16}/>}</div>)}</div>
    </Panel>
  </div>
}

// Byte counts and times from a real Q-Lab run (REFERENCE_LAB); a live engine replaces them with its own.
// Compatibility percentages are synthetic: they stand for a customer pilot's client tests.
const profiles = {
  classical: { label: 'Classical', group: 'X25519', signature: 'ECDSA P-256', cell: 'X25519/ecdsa', success: 100, fallback: 'Allowed', color: '#8da399' },
  hybrid: { label: 'Hybrid PQC', group: 'X25519MLKEM768', signature: 'ECDSA P-256', cell: 'X25519MLKEM768/ecdsa', success: 98.6, fallback: 'Blocked', color: '#c8f547' },
  'pqc-only': { label: 'PQC-only', group: 'MLKEM768', signature: 'ML-DSA-65', cell: 'MLKEM768/mldsa65', success: 91.2, fallback: 'Blocked', color: '#f3c13a' },
}

export function Agile() {
  const { state, update } = useDemo()
  const [running, setRunning] = useState(false)
  const [testProgress, setTestProgress] = useState(0)
  const [runs, setRuns] = useState(0)
  const engine = useEngine()
  const [live, setLive] = useState<LabRun | null>(null)
  const onLive = useCallback((r: LabRun) => setLive(r), [])
  const measure = (cell: string) => {
    const [kex, cert] = cell.split('/')
    const c = live?.result.cells.find((x) => x.kex === kex && x.cert === cert && !x.error)
    return c ? { hello: c.client_hello_bytes, server: c.server_bytes, ms: c.handshake_ms_median, source: `Live Q-Lab · ${live!.result.openssl.split(' ').slice(0, 2).join(' ')}` }
      : { ...REFERENCE_LAB.cells[cell], source: `Q-Lab reference · ${REFERENCE_LAB.openssl}` }
  }
  const current = { ...profiles[state.policy], ...measure(profiles[state.policy].cell) }
  useEffect(() => {
    if (!running) return
    let progress = 0
    const timer = window.setInterval(() => {
      progress += 10
      setTestProgress(progress)
      if (progress >= 100) {
        window.clearInterval(timer)
        setRunning(false); setRuns((r) => r + 1)
        update({ labValidated: true }, { module: 'Q-Lab', text: `${current.label} full-path test passed with rollback evidence`, tone: 'good' })
        toast.success('Full-path test complete. Results added to Q-Proof.')
      }
    }, 90)
    return () => window.clearInterval(timer)
  }, [running, current.label, update])
  const setPolicy = (policy: typeof state.policy) => {
    update({ policy, labValidated: false }, { module: 'Q-Agile', text: `Policy changed to ${profiles[policy].label}; validation required`, tone: 'warn' })
  }
  const runLab = () => { setTestProgress(0); setRunning(true) }
  const rollback = () => {
    update({ rollbackTested: true, policy: 'hybrid', labValidated: true }, { module: 'Q-Lab', text: 'Rollback to classical baseline and restoration to validated hybrid target rehearsed', tone: 'good' })
    toast.success('Rollback rehearsal passed')
  }
  const exportResults = async () => {
    const data = { demo: true, measurements: current.source, compatibilityIsSynthetic: true, profile: current, runs, timestamp: new Date().toISOString(), path: ['Client', 'Edge proxy', 'Service mesh', 'Payments API'], assertions: ['Negotiated group matches policy', 'No silent fallback', 'Rollback available'] }
    const done = await saveFile('q-lab-results.json', JSON.stringify(data, null, 2))
    if (done === 'saved') toast.success('Lab results downloaded'); else toast.info(`Lab results ${done}`)
  }
  const comparison = Object.entries(profiles).map(([id, p]) => { const m = measure(p.cell); return { name: p.label, latency: m.ms, hello: m.hello, fill: id === state.policy ? '#c8f547' : '#426557' } })
  return <div className="page-stack">
    <SectionHeading index="05 / CRYPTO-AGILITY + MIGRATION REHEARSAL" title="Flip policy. Test the whole path." description="Q-Agile controls the intended cryptographic profile. Q-Lab proves negotiation, compatibility, performance, fallback and rollback across the synthetic service path." action={<><Button variant="secondary" onClick={exportResults}><ArrowDownToLine size={16}/>Export results</Button><Button onClick={runLab} disabled={running}><Play size={16}/>{running ? `Testing ${testProgress}%` : 'Run full-path test'}</Button></>} />
    <Panel title="Cryptographic policy" eyebrow="Q-AGILE / APPROVED DEMO PROFILES" action={<Badge tone={state.labValidated ? 'good' : 'warn'}>{state.labValidated ? 'VERIFIED' : 'VALIDATION REQUIRED'}</Badge>}>
      <div className="policy-options">{(Object.keys(profiles) as (keyof typeof profiles)[]).map((id) => <button key={id} className={state.policy === id ? 'policy-option active' : 'policy-option'} onClick={() => setPolicy(id)}><span className="radio-node"/><div><strong>{profiles[id].label}</strong><small>{profiles[id].group}</small></div><code>{profiles[id].signature}</code></button>)}</div>
      {state.policy === 'pqc-only' && <div className="inline-warning"><CircleAlert size={17}/><span>PQC-only is an experimental demonstration profile. Compatibility and algorithm suitability require expert review.</span></div>}
    </Panel>
    <div className="lab-path" aria-label="Synthetic service path">{['Test client', 'Edge proxy', 'Service mesh', 'Payments API'].map((node, i) => <div key={node} className="lab-node-wrap"><div className={state.labValidated ? 'lab-node verified' : 'lab-node'}><span>{i === 0 ? <Terminal size={18}/> : i === 3 ? <Code2 size={18}/> : <ShieldCheck size={18}/>}</span><strong>{node}</strong><small>{state.labValidated ? current.group : 'Awaiting validation'}</small></div>{i < 3 && <div className={running ? 'lab-link running' : 'lab-link'}><ArrowRight size={16}/></div>}</div>)}</div>
    {running && <ProgressBar value={testProgress} label="Running handshake, MTU, certificate, fallback and rollback assertions"/>}
    <div className="metrics-row"><Metric label="MEDIAN HANDSHAKE" value={`${current.ms.toFixed(2)} ms`} detail={current.source}/><Metric label="CLIENTHELLO" value={`${current.hello.toLocaleString('en-GB')} B`} detail={`Server sent ${current.server.toLocaleString('en-GB')} B`}/><Metric label="COMPATIBILITY" value={`${current.success}%`} detail="72 synthetic client paths"/><Metric label="SILENT FALLBACK" value={current.fallback} detail="Policy assertion"/></div>
    {engine && <LiveLab health={engine} onResult={onLive}/>}
    {engine && <LiveGate health={engine}/>}
    <div className="dashboard-grid">
      <Panel title="Handshake comparison" eyebrow="MEDIAN HANDSHAKE, MILLISECONDS · LOOPBACK, COMPUTING COST ONLY" className="span-2"><div className="chart-box"><ResponsiveContainer width="100%" height="100%"><BarChart data={comparison} margin={{ top: 20, right: 20, left: -10, bottom: 0 }}><CartesianGrid stroke="#294037" vertical={false}/><XAxis dataKey="name" stroke="#8da399" tickLine={false}/><YAxis stroke="#8da399" tickLine={false}/><Tooltip contentStyle={{ background: '#13261f', border: '1px solid #355044', color: '#f2ecdc' }}/><Bar dataKey="latency" radius={[3, 3, 0, 0]}>{comparison.map((entry) => <Cell key={entry.name} fill={entry.fill}/>)}</Bar></BarChart></ResponsiveContainer></div></Panel>
      <Panel title="Migration gates" eyebrow="CLOSURE CRITERIA"><div className="gate-list">{[['Negotiated group matches policy', state.labValidated], ['No silent weaker fallback', state.labValidated], ['Legacy client failure documented', state.labValidated], ['Rollback path rehearsed', state.rollbackTested]].map(([label, done]) => <div key={String(label)} className={done ? 'gate done' : 'gate'}>{done ? <CheckCircle2 size={17}/> : <CircleAlert size={17}/>}<span>{label}</span><Badge tone={done ? 'good' : 'warn'}>{done ? 'CLOSED' : 'OPEN'}</Badge></div>)}</div><Button variant="secondary" onClick={rollback} disabled={!state.labValidated}><RotateCcw size={16}/>Rehearse rollback</Button></Panel>
    </div>
    <div className="proof-strip"><CircleAlert size={20}/><div><strong>Handshake bytes and times are measured; the service path and compatibility figures are illustrative</strong><span>Loopback times show computing cost only. A production pilot measures the customer’s actual clients, middleboxes, certificates, hardware and network.</span></div><Badge tone="warn">PARTLY SYNTHETIC</Badge></div>
  </div>
}

async function sha256(text: string) {
  const bytes = new TextEncoder().encode(text)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

export function Device() {
  const engine = useEngine()
  const { state, update } = useDemo()
  const [version, setVersion] = useState('firmware-2.4.1')
  const [hash, setHash] = useState('')
  const [running, setRunning] = useState(false)
  const verify = async () => {
    setRunning(true)
    const digest = await sha256(`${version}:albion-synthetic-device:2026-12-27`)
    window.setTimeout(() => {
      setHash(digest); setRunning(false)
      update({ deviceVerified: true }, { module: 'Q-Device', text: `${version} integrity chain verified in synthetic TPM lab`, tone: 'good' })
      toast.success('Device trust chain verified')
    }, 700)
  }
  return <div className="page-stack">
    <SectionHeading index="06 / HARDWARE-ROOTED TRUST" title="Prove what the device is allowed to trust." description="A synthetic Raspberry Pi + TPM scenario demonstrates firmware identity, secure boot and verification evidence. The integrity digest is real SHA-256; ML-DSA signing is represented, not executed." action={<Button onClick={verify} disabled={running || !version.trim()}><Cpu size={16}/>{running ? 'Verifying…' : 'Sign & verify demo firmware'}</Button>} />
    <div className="device-layout">
      <Panel title="Q-Device reference node" eyebrow="SYNTHETIC RASPBERRY PI / TPM 2.0">
        <div className="device-visual"><div className="board"><div className="chip chip-main"><Cpu size={38}/><span>ARM64</span></div><div className="chip chip-tpm"><LockKeyhole size={24}/><span>TPM 2.0</span></div><div className="board-port p1"/><div className="board-port p2"/><div className="board-trace t1"/><div className="board-trace t2"/></div><div className="device-led"><span className={state.deviceVerified ? 'led on' : 'led'}/><span>{state.deviceVerified ? 'ATTESTED DEMO NODE' : 'AWAITING VERIFICATION'}</span></div></div>
        <label className="form-label" htmlFor="firmware">Firmware image</label><input id="firmware" className="input mono" value={version} onChange={(e) => { setVersion(e.target.value); setHash(''); if (state.deviceVerified) update({ deviceVerified: false }) }}/>
        {hash && <div className="hash-box"><span>SHA-256 INTEGRITY DIGEST</span><code>{hash}</code></div>}
      </Panel>
      <Panel title="Measured trust chain" eyebrow="EVIDENCE AT EACH GATE" className="trust-chain-panel"><div className="trust-chain">{[
        ['Hardware root', 'TPM endorsement identity', true], ['Secure boot', 'Boot policy matched', state.deviceVerified], ['Firmware manifest', `${version} digest bound`, state.deviceVerified], ['PQC signature profile', 'ML-DSA-65 · represented in demo', state.deviceVerified], ['Continuous evidence', 'Attestation exported to Q-Proof', state.deviceVerified],
      ].map(([title, detail, done], i) => <div className={done ? 'trust-step done' : 'trust-step'} key={String(title)}><span className="trust-index">{done ? <Check size={15}/> : i + 1}</span><div><strong>{title}</strong><small>{detail}</small></div><Badge tone={done ? 'good' : 'neutral'}>{done ? 'VERIFIED' : 'PENDING'}</Badge></div>)}</div></Panel>
    </div>
    <div className="metrics-row"><Metric label="DEVICE LIFETIME" value="15 years" detail="Synthetic OT planning input"/><Metric label="BOOT POLICY" value="v3.2" detail="Versioned evidence"/><Metric label="FIRMWARE PROFILE" value="ML-DSA-65" detail="Represented, not executed"/><Metric label="TRUST CHAIN" value={state.deviceVerified ? '5/5' : '1/5'} detail="Verified demo gates"/></div>
    {engine && <LiveDevice health={engine}/>}
    <div className="proof-strip"><ShieldCheck size={20}/><div><strong>No false cryptographic claim</strong><span>This browser demo proves workflow and SHA-256 integrity binding. Production firmware requires vetted ML-DSA implementations, real hardware and measured boot attestation.</span></div><Badge tone="info">HONEST LAB BOUNDARY</Badge></div>
  </div>
}
