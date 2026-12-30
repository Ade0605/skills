import { LiveProgress } from '../progress-live'
import { Activity, ArrowRight, Check, ChevronRight, CircleAlert, FileCheck2, Play, Radar, RotateCcw, ShieldCheck } from 'lucide-react'
import { Area, AreaChart, CartesianGrid, PolarAngleAxis, PolarGrid, Radar as RadarShape, RadarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { LEVELS, assessedLevel, deadlines, intelligence, type ModuleId } from '../data'
import { useDemo } from '../DemoContext'
import { useEngine } from '../engine'
import { LiveImpact } from '../sentinel-live'
import { LiveDeadlines } from '../deadlines-live'
import { LiveCertificates } from '../certs-live'
import { LiveKeys } from '../keys-live'
import { LiveOverview } from '../overview-live'
import { Badge, Button, Metric, Panel, ProgressBar, SectionHeading } from '../components/common'

const scoreHistory = [
  { week: 'W1', score: 236 }, { week: 'W2', score: 251 }, { week: 'W3', score: 268 },
  { week: 'W4', score: 284 }, { week: 'W5', score: 297 }, { week: 'W6', score: 310 },
]

export function Overview({ navigate, startDemo }: { navigate: (id: ModuleId) => void; startDemo: () => void }) {
  const engine = useEngine()
  const { state, score } = useDemo()
  const completed = [state.scanComplete, state.prApproved, state.labValidated, state.supplierRequests.length >= 3].filter(Boolean).length
  const radarData = [
    { pillar: 'See', value: state.scanComplete ? 76 : 32 }, { pillar: 'Rank', value: state.scanComplete ? 72 : 48 },
    { pillar: 'Design', value: state.prApproved ? 74 : 40 }, { pillar: 'Agile', value: state.labValidated ? 82 : 35 },
    { pillar: 'Anchor', value: state.deviceVerified ? 78 : 44 }, { pillar: 'Prove', value: state.evidenceGenerated ? 88 : 52 },
    { pillar: 'Sustain', value: state.rollbackTested ? 80 : 46 },
  ]
  return <div className="page-stack">
    <SectionHeading index="ALBION MUTUAL BANK / DEMONSTRATION TENANT" title="Cryptographic transition, under control." description="A single evidence chain from external signals to verified migration. All customer names, infrastructure and measurements in this workspace are fictional lab data." action={<Button onClick={startDemo}><Play size={16} />Start 20-minute demo</Button>} />

    {engine && <LiveOverview health={engine} navigate={navigate}/>}
    {engine && <LiveProgress health={engine}/>}
    <div className="command-grid">
      <Panel className="score-panel">
        <div className="score-top"><div><div className="eyebrow">S-QRbD PROGRESS SCORE / CURRENT SCOPE</div><div className="score-number">{score}<span>/1000</span></div></div><Badge tone="warn">ASSESSED LEVEL {assessedLevel} · {LEVELS[assessedLevel].toUpperCase()}</Badge></div>
        <ProgressBar value={score / 10} />
        <div className="score-foot"><span>Baseline 310</span><span>Target 750 · Q3 2027</span></div>
      </Panel>
      <Metric label="CRYPTO ASSETS" value={state.scanComplete ? '1,240' : '—'} detail={state.scanComplete ? 'Authorised lab discovery complete' : 'Run Q-Scan to establish coverage'} />
      <Metric label="PRIORITY EXPOSURES" value={state.scanComplete ? '18' : '—'} detail="Long-life data + migration constraints" />
      <Metric label="VERIFIED CLOSURES" value={`${completed}/4`} detail="This demonstration workflow" />
    </div>

    <div className="dashboard-grid">
      <Panel title="Verified readiness trajectory" eyebrow="SCORE MOVEMENT" className="span-2">
        <div className="chart-box">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={[...scoreHistory, { week: 'NOW', score }]} margin={{ top: 20, right: 16, left: -20, bottom: 0 }}>
              <defs><linearGradient id="scoreFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#c8f547" stopOpacity={0.28}/><stop offset="100%" stopColor="#c8f547" stopOpacity={0}/></linearGradient></defs>
              <CartesianGrid stroke="#294037" vertical={false} /><XAxis dataKey="week" stroke="#8da399" tickLine={false} axisLine={false}/><YAxis domain={[250, 800]} stroke="#8da399" tickLine={false} axisLine={false}/><Tooltip contentStyle={{ background: '#13261f', border: '1px solid #355044', color: '#f2ecdc' }} />
              <Area type="monotone" dataKey="score" stroke="#c8f547" strokeWidth={2} fill="url(#scoreFill)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </Panel>
      <Panel title="Seven-pillar posture" eyebrow="FRAMEWORK COVERAGE">
        <div className="chart-box"><ResponsiveContainer width="100%" height="100%"><RadarChart data={radarData} outerRadius="67%"><PolarGrid stroke="#355044"/><PolarAngleAxis dataKey="pillar" tick={{ fill: '#b8c7bf', fontSize: 12 }}/><RadarShape dataKey="value" stroke="#f3c13a" fill="#f3c13a" fillOpacity={0.18}/></RadarChart></ResponsiveContainer></div>
      </Panel>
    </div>

    <Panel title="The migration evidence chain" eyebrow="LIVE WORKFLOW" action={<Badge tone="info">{completed}/4 CONTROL GATES CLOSED</Badge>}>
      <div className="workflow-track">
        {[
          { label: 'Discover', detail: '1,240 assets', done: state.scanComplete, module: 'scan' as ModuleId },
          { label: 'Remediate', detail: 'Human-approved PR', done: state.prApproved, module: 'code' as ModuleId },
          { label: 'Rehearse', detail: 'Hybrid full-path test', done: state.labValidated, module: 'agile' as ModuleId },
          { label: 'Supply', detail: '3 critical requests', done: state.supplierRequests.length >= 3, module: 'supply' as ModuleId },
          { label: 'Prove', detail: 'Integrity-sealed pack', done: state.evidenceGenerated, module: 'proof' as ModuleId },
        ].map((step, i) => <button className={`workflow-step ${step.done ? 'done' : ''}`} key={step.label} onClick={() => navigate(step.module)}><span className="workflow-index">{step.done ? <Check size={15}/> : `0${i + 1}`}</span><span><strong>{step.label}</strong><small>{step.detail}</small></span><ChevronRight size={16}/></button>)}
      </div>
    </Panel>

    <div className="dashboard-grid">
      <Panel title="Active dependency view" eyebrow="CRITICAL SERVICE / MORTGAGE ARCHIVE" className="span-2">
        <div className="dependency-map" aria-label="Mortgage archive dependency map">
          <div className="dep-node dep-core"><ShieldCheck size={20}/><strong>Mortgage archive</strong><small>25-year data lifetime</small></div>
          <div className="dep-line line-a"/><div className="dep-line line-b"/><div className="dep-line line-c"/>
          <button className="dep-node dep-a" onClick={() => navigate('scan')}><span>ARCHIVE API</span><strong>RSA-2048</strong><Badge tone="critical">EXPOSED</Badge></button>
          <button className="dep-node dep-b" onClick={() => navigate('supply')}><span>CORE SUPPLIER</span><strong>Northstar</strong><Badge tone="warn">LEVEL 0</Badge></button>
          <button className="dep-node dep-c" onClick={() => navigate('proof')}><span>EVIDENCE</span><strong>2 sources</strong><Badge tone="good">CURRENT</Badge></button>
        </div>
      </Panel>
      <Panel title="Decision queue" eyebrow="HUMAN ACCOUNTABILITY" action={<Activity size={18}/>}>
        <div className="decision-list">
          <button onClick={() => navigate('code')}><CircleAlert size={17}/><span><strong>Payments remediation</strong><small>{state.prApproved ? 'Approved and sealed' : state.prCreated ? 'Awaiting cryptographic sign-off' : 'Agent proposal not yet created'}</small></span><ArrowRight size={15}/></button>
          <button onClick={() => navigate('supply')}><CircleAlert size={17}/><span><strong>Three critical suppliers</strong><small>{state.supplierRequests.length}/3 evidence requests issued</small></span><ArrowRight size={15}/></button>
          <button onClick={() => navigate('agile')}><CircleAlert size={17}/><span><strong>Legacy gateway exception</strong><small>{state.rollbackTested ? 'Rollback rehearsed' : 'Rollback evidence required'}</small></span><ArrowRight size={15}/></button>
        </div>
      </Panel>
    </div>

    <Panel title="Recent evidence events" eyebrow="HASH-LINKED ACTIVITY / DEMO">
      <div className="activity-table">{state.activity.slice(0, 6).map((item) => <div className="activity-row" key={item.id}><span className={`activity-dot ${item.tone || 'info'}`}/><time>{item.time}</time><Badge>{item.module}</Badge><span>{item.text}</span></div>)}</div>
    </Panel>
  </div>
}

export function Sentinel() {
  const engine = useEngine()
  const { state, update } = useDemo()
  const runImpact = () => update({ impactRuns: state.impactRuns + 1 }, { module: 'Q-Sentinel', text: `NIST timeline impact analysis #${state.impactRuns + 1}: 482 dependencies queued for policy review`, tone: 'warn' })
  return <div className="page-stack">
    <SectionHeading index="01 / THREAT + REGULATORY INTELLIGENCE" title="A clock for decisions, not fear." description="Curated intelligence connects each signal to affected assets, policy owners and a proportionate response. The demo does not predict a fixed Q-Day." action={<Button onClick={runImpact}><Radar size={16}/>Run impact analysis</Button>} />
    <div className="metrics-row"><Metric label="CURATED SIGNALS" value="24" detail="Last 90 days · demo figure"/><Metric label="POLICY CHANGES" value="03" detail="Require owner review"/><Metric label="AFFECTED DEPENDENCIES" value="482" detail="NIST timeline scenario"/><Metric label="IMPACT RUNS" value={String(state.impactRuns)} detail="Evidence events generated"/></div>
    <div className="sentinel-layout">
      <Panel title="Threat-clock scenarios" eyebrow="MOSCA MODEL / UNCERTAIN Z" className="sentinel-clock">
        <div className="clock-visual">
          <div className="clock-ring ring-outer"><span>2037</span></div><div className="clock-ring ring-mid"><span>2033</span></div><div className="clock-ring ring-inner"><span>2030</span></div>
          <div className="clock-center"><small>PLANNING HORIZON</small><strong>4–11</strong><span>YEARS</span></div>
          <div className="clock-hand"/>
        </div>
        <div className="clock-legend"><span><i className="legend-critical"/>Early · 2030</span><span><i className="legend-warn"/>Central · 2033</span><span><i className="legend-good"/>Late · 2037</span></div>
        <p className="panel-note">The three scenarios of Q-Risk model 2026.12.1. They support migration planning and are not a statistical forecast of a cryptographically relevant quantum computer.</p>
      </Panel>
      <Panel title="Regulatory trajectory" eyebrow="SELECTED MILESTONES" className="deadline-panel">
        <div className="deadline-list">{deadlines.map((item, i) => <div className="deadline-item" key={`${item.year}-${item.title}`}><div className="deadline-year"><strong>{item.year}</strong><span>{item.date}</span></div><div><strong><a className="source-link" href={item.url} target="_blank" rel="noreferrer">{item.title}</a></strong><small>{item.scope}</small></div><Badge tone={i < 2 ? 'warn' : 'neutral'}>{item.status}</Badge></div>)}</div>
      </Panel>
    </div>
    {engine && <LiveImpact health={engine}/>}
    {engine && <LiveDeadlines/>}
    {engine && <LiveCertificates/>}
    {engine && <LiveKeys/>}
    <Panel title="Curated intelligence queue" eyebrow="PUBLIC SOURCES · ASSET COUNTS ARE ALBION DEMO DATA" action={<Badge tone="good">PRIMARY SOURCES · CHECKED 29 DEC 2026</Badge>}>
      <div className="intel-table"><div className="table-head"><span>SEVERITY</span><span>DATE</span><span>SIGNAL</span><span>OPERATIONAL IMPACT</span><span>ASSETS</span></div>{intelligence.map((item) => <div className="intel-row" key={item.title}><Badge tone={item.severity === 'Action' ? 'critical' : item.severity === 'Watch' ? 'warn' : 'info'}>{item.severity}</Badge><time>{item.date}</time><div><strong><a className="source-link" href={item.url} target="_blank" rel="noreferrer">{item.title}</a></strong><small>{item.source}</small></div><p>{item.impact}</p><span className="mono">{item.affected || '—'}</span></div>)}</div>
    </Panel>
    <div className="proof-strip"><FileCheck2 size={20}/><div><strong>Claims governance built in</strong><span>Every regulatory item carries scope and legal status. Proposed rules are never represented as enacted law.</span></div><RotateCcw size={18}/></div>
  </div>
}
