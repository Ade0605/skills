import { useEffect, useRef, useState } from 'react'
import { ArrowDownToLine, Check, ChevronRight, Database, FileCode2, Filter, Play, Search, ShieldAlert, SlidersHorizontal, X } from 'lucide-react'
import { toast } from 'sonner'
import { cryptoAssets, type CryptoAsset } from '../data'
import { useDemo } from '../DemoContext'
import { LiveScan, api, useEngine } from '../engine'
import { LiveQueue } from '../risk-live'
import { LivePlan } from '../plan-live'
import { BASE, EXPOSURE, MODEL_VERSION, SCENARIO_YEAR, band, isoDay, pScore, scoreValues, urgency, yearsTo, type Exposure, type Scenario, type Status } from '../risk'
import { saveFile } from '../save'
import { Badge, Button, Metric, Panel, ProgressBar, SectionHeading } from '../components/common'

function downloadJson(filename: string, value: unknown) {
  return saveFile(filename, JSON.stringify(value, null, 2))
}

export function Scan() {
  const { state, update } = useDemo()
  const engine = useEngine()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('All')
  const [selected, setSelected] = useState<CryptoAsset | null>(null)
  const [scanLog, setScanLog] = useState<string[]>(['Scope authorised: albion.lab synthetic test range', 'Collectors ready: TLS / SSH / IPsec / PKI / CBOM'])
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)
  useEffect(() => () => { if (timer.current) clearInterval(timer.current) }, [])

  const runScan = () => {
    if (state.scanProgress > 0 && state.scanProgress < 100) return
    let progress = 0
    setScanLog(['Scope authorised: albion.lab synthetic test range', 'Resolving 12 lab endpoints…'])
    update({ scanProgress: 1, scanComplete: false })
    timer.current = setInterval(() => {
      progress += 5
      if (progress === 25) setScanLog((log) => [...log, 'TLS probe: certificate chains and negotiated groups captured'])
      if (progress === 45) setScanLog((log) => [...log, 'SSH / IPsec probes: legacy key exchange observations normalised'])
      if (progress === 65) setScanLog((log) => [...log, 'PKI import: 18 trust-chain dependencies linked'])
      if (progress === 85) setScanLog((log) => [...log, 'Evidence fusion: 7 source conflicts retained for review'])
      if (progress >= 100) {
        if (timer.current) clearInterval(timer.current)
        update({ scanProgress: 100, scanComplete: true }, { module: 'Q-Scan', text: 'Lab scan complete: 1,240 assets, 61% quantum-vulnerable, CBOM ready', tone: 'good' })
        setScanLog((log) => [...log, 'Complete: 1,240 assets · 756 vulnerable · 7 evidence conflicts'])
        toast.success('Discovery complete. CBOM and evidence graph updated.')
      } else update({ scanProgress: progress })
    }, 100)
  }

  const exportCbom = async () => {
    const done = await downloadJson('albion-mutual-bank-demo.cdx.json', {
      bomFormat: 'CycloneDX', specVersion: '1.6', serialNumber: 'urn:uuid:demo-albion-2026-12-27', version: 1,
      metadata: { timestamp: new Date().toISOString(), component: { type: 'application', name: 'Albion Mutual Bank — fictional demo' }, properties: [{ name: 'starrdam:demo', value: 'true' }] },
      components: cryptoAssets.map((asset) => ({ type: 'cryptographic-asset', 'bom-ref': asset.id, name: asset.asset, cryptoProperties: { assetType: asset.type.toLowerCase(), algorithmProperties: { primitive: asset.algorithm } }, properties: [{ name: 'service', value: asset.service }, { name: 'evidence', value: asset.evidence }, { name: 'status', value: asset.status }] })),
    })
    if (done !== 'saved') { toast.info(`CBOM ${done}`); return }
    update({}, { module: 'Q-Scan', text: 'CycloneDX CBOM exported for Albion demonstration scope', tone: 'info' })
    toast.success('CBOM downloaded')
  }

  const filtered = cryptoAssets.filter((asset) => (filter === 'All' || asset.status === filter) && `${asset.service} ${asset.asset} ${asset.algorithm}`.toLowerCase().includes(query.toLowerCase()))
  return <div className="page-stack">
    <SectionHeading index="02 / CRYPTOGRAPHIC DISCOVERY" title="See the estate. Preserve the unknowns." description="Fuse endpoint, certificate and imported CBOM evidence into a scoped cryptographic graph. This build scans only its synthetic lab dataset; no network traffic is generated." action={<><Button variant="secondary" onClick={exportCbom} disabled={!state.scanComplete}><ArrowDownToLine size={16}/>Export CBOM</Button><Button onClick={runScan} disabled={state.scanProgress > 0 && state.scanProgress < 100}><Play size={16}/>{state.scanComplete ? 'Run again' : 'Run authorised scan'}</Button></>} />
    <div className="metrics-row"><Metric label="TOTAL ASSETS" value={state.scanComplete ? '1,240' : '0'} detail="Across 8 evidence surfaces"/><Metric label="QUANTUM-VULNERABLE" value={state.scanComplete ? '61%' : '—'} detail="756 dependencies"/><Metric label="EVIDENCE COVERAGE" value={state.scanComplete ? '84%' : '0%'} detail="Unknowns remain visible"/><Metric label="SOURCE CONFLICTS" value={state.scanComplete ? '07' : '—'} detail="Never silently overwritten"/></div>
    {(state.scanProgress > 0 || state.scanComplete) && <Panel title={state.scanComplete ? 'Last discovery run' : 'Discovery in progress'} eyebrow="AUTHORISED SYNTHETIC LAB" action={<Badge tone={state.scanComplete ? 'good' : 'info'}>{state.scanComplete ? 'COMPLETE' : `${state.scanProgress}%`}</Badge>}><ProgressBar value={state.scanProgress}/><div className="scan-console">{scanLog.map((line, i) => <div key={`${i}-${line}`}><span>{String(i + 1).padStart(2, '0')}</span><Check size={13}/><code>{line}</code></div>)}</div></Panel>}
    {engine && <LiveScan health={engine}/>}
    <Panel title="Cryptographic asset register" eyebrow="REPRESENTATIVE RECORDS / 8 OF 1,240" action={<div className="search-field"><Search size={15}/><input aria-label="Search assets" placeholder="Search service, asset or algorithm" value={query} onChange={(e) => setQuery(e.target.value)}/></div>}>
      <div className="filter-row"><Filter size={14}/>{['All', 'Vulnerable', 'Hybrid', 'Ready', 'Unknown'].map((item) => <button key={item} className={filter === item ? 'filter-chip active' : 'filter-chip'} onClick={() => setFilter(item)}>{item}</button>)}</div>
      <div className="asset-table"><div className="table-head"><span>SERVICE / ASSET</span><span>TYPE</span><span>ALGORITHM</span><span>CRITICALITY</span><span>STATUS</span><span/></div>{filtered.map((asset) => <button className="asset-row" key={asset.id} onClick={() => setSelected(asset)}><div><strong>{asset.service}</strong><small>{asset.id} · {asset.asset}</small></div><span>{asset.type}</span><code>{asset.algorithm}</code><span>{asset.criticality}</span><Badge tone={asset.status === 'Vulnerable' ? 'critical' : asset.status === 'Hybrid' || asset.status === 'Ready' ? 'good' : 'warn'}>{asset.status}</Badge><ChevronRight size={16}/></button>)}{filtered.length === 0 && <div className="table-empty">No assets match this filter.</div>}</div>
    </Panel>
    {selected && <div className="modal-backdrop" onClick={() => setSelected(null)}><aside className="detail-drawer" role="dialog" aria-modal="true" aria-label="Asset evidence detail" onClick={(e) => e.stopPropagation()}><div className="drawer-head"><div><div className="eyebrow">{selected.id}</div><h2>{selected.service}</h2></div><Button variant="ghost" aria-label="Close asset detail" onClick={() => setSelected(null)}><X size={20}/></Button></div><code className="drawer-code">{selected.asset}</code><dl className="detail-list"><div><dt>Algorithm</dt><dd>{selected.algorithm}</dd></div><div><dt>Evidence</dt><dd>{selected.evidence}</dd></div><div><dt>Accountable owner</dt><dd>{selected.owner}</dd></div><div><dt>Data lifetime</dt><dd>{selected.shelfLife} years</dd></div><div><dt>Migration estimate</dt><dd>{selected.migration} years</dd></div><div><dt>Evidence confidence</dt><dd>{selected.status === 'Unknown' ? 'Low · declaration only' : 'High · corroborated'}</dd></div></dl><div className="drawer-note"><ShieldAlert size={18}/><p>This observation is scoped to the synthetic demonstration estate. A “not observed” result would not prove that cryptography is absent.</p></div></aside></div>}
  </div>
}

// Albion's services (fictional). Exposure and status use the engine's categories, so these rank
// exactly as a scan of the same service would (P = I x V x U, model in ../risk.ts).
const riskSeeds: { name: string; shelf: number; migration: number; impact: number; exposure: Exposure; status: Status; owner: string }[] = [
  { name: 'Mortgage archive', shelf: 25, migration: 4, impact: 5, exposure: 'internal', status: 'broken', owner: 'Retail Platforms' },
  { name: 'Payments orchestration', shelf: 12, migration: 3, impact: 5, exposure: 'external', status: 'broken', owner: 'Payments Engineering' },
  { name: 'Customer identity', shelf: 15, migration: 5, impact: 5, exposure: 'external', status: 'broken', owner: 'Identity Services' },
  { name: 'Branch file transfer', shelf: 8, migration: 4, impact: 3, exposure: 'internal', status: 'broken', owner: 'Branch Technology' },
  { name: 'Public web edge', shelf: 2, migration: 1, impact: 3, exposure: 'external', status: 'broken', owner: 'Digital Channels' },
  { name: 'Marketing analytics', shelf: 1, migration: 1, impact: 1, exposure: 'internal', status: 'broken', owner: 'Data Platforms' },
]
/** Urgency 0-2 in five columns: 0-0.4, 0.4-0.8, ... (0 joins the first). */
const urgencyBin = (u: number) => Math.min(5, Math.max(1, Math.ceil(u / 0.4)))
const fmt1 = (n: number) => (Math.round(n * 10) / 10).toFixed(1)
const bandTone = (b: string) => b === 'Critical' ? 'red' : b === 'High' ? 'gold' : 'acid'

type EngineRisk = { model_version: string; scores: Record<Scenario, number> }

export function Risk() {
  const engine = useEngine()
  const [threatYear, setThreatYear] = useState(2033)
  const [selected, setSelected] = useState('Mortgage archive')
  const [check, setCheck] = useState<{ key: string; agrees: boolean; version: string } | null>(null)
  const today = new Date()
  const z = yearsTo(threatYear, today)
  const assets = riskSeeds.map((a) => {
    const v = BASE[a.status] * EXPOSURE[a.exposure]
    const u = urgency(a.shelf, a.migration, z)
    const p = pScore(a.impact, v, a.shelf, a.migration, threatYear, today)
    return { ...a, v, u, p, band: band(p), slack: a.shelf + a.migration - z, scenarios: scoreValues(a.impact, v, a.shelf, a.migration, today) }
  })
  const current = assets.find((a) => a.name === selected)!
  const late = current.slack > 0
  const sorted = [...assets].sort((a, b) => b.p - a.p || a.name.localeCompare(b.name))
  const asOf = isoDay(today)
  const key = `${current.name}|${asOf}`
  useEffect(() => {
    if (!engine) return
    const q = new URLSearchParams({ status: current.status, exposure: current.exposure, impact: String(current.impact), secrecy_years: String(current.shelf), migration_years: String(current.migration), as_of: asOf })
    let live = true
    api<EngineRisk>(`./api/risk?${q}`).then((r) => {
      if (!live) return
      const mine = current.scenarios
      setCheck({ key, version: r.model_version, agrees: r.model_version === MODEL_VERSION && (['early', 'central', 'late'] as Scenario[]).every((s) => r.scores[s] === mine[s]) })
    }).catch(() => live && setCheck(null))
    return () => { live = false }
  }, [engine, key]) // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="page-stack">
    <SectionHeading index="03 / EXPOSURE DECISION ENGINE" title="Rank migration by consequence and time." description="P = impact × vulnerability × urgency, the same model the scanner uses. Urgency comes from Mosca: protection lifetime (X) plus migration time (Y) against the years until a failure scenario (Z). Z is a scenario, not a forecast." />
    <div className="risk-layout">
      <Panel title="Scenario controls" eyebrow={`MODEL ${MODEL_VERSION} · AS OF ${asOf}`}>
        <label className="slider-label"><span>Scenario failure year (Z)</span><strong>{threatYear}</strong></label><input className="range" type="range" min="2030" max="2045" value={threatYear} onChange={(e) => setThreatYear(Number(e.target.value))}/><div className="range-marks"><span>2030 · early</span><span>2033 · central</span><span>2037 · late</span></div>
        <label className="form-label" htmlFor="risk-asset">Business service</label><select id="risk-asset" className="select" value={selected} onChange={(e) => setSelected(e.target.value)}>{assets.map((asset) => <option key={asset.name}>{asset.name}</option>)}</select>
        <div className="equation"><div><span>X</span><strong>{current.shelf}</strong><small>protection years</small></div><b>+</b><div><span>Y</span><strong>{current.migration}</strong><small>migration years</small></div><b>−</b><div><span>Z</span><strong>{fmt1(z)}</strong><small>years available</small></div><b>=</b><div className={late ? 'equation-result late' : 'equation-result'}><strong>{late ? '+' : ''}{fmt1(current.slack)}</strong><small>{late ? 'late in scenario' : 'within scenario'}</small></div></div>
        <div className="risk-p"><span>P = {current.impact} × {current.v.toFixed(2)} × {current.u.toFixed(3)} = <strong>{current.p.toFixed(2)}</strong></span><Badge tone={current.band === 'Critical' ? 'critical' : current.band === 'High' ? 'warn' : 'good'}>{current.band.toUpperCase()}</Badge></div>
        <div className="risk-scenarios">{(['early', 'central', 'late'] as Scenario[]).map((s) => <div key={s}><span>{s} · {SCENARIO_YEAR[s]}</span><strong>{current.scenarios[s].toFixed(2)}</strong><small>{band(current.scenarios[s])}</small></div>)}</div>
        {engine && check && check.key === key && <p className={check.agrees ? 'ok-text risk-check' : 'bad-text risk-check'}>{check.agrees ? `Checked against the engine (model ${check.version}): identical scores.` : `The engine (model ${check.version}) gives different scores; trust the engine.`}</p>}
        <div className={late ? 'risk-verdict critical' : 'risk-verdict good'}>{late ? <ShieldAlert size={22}/> : <Check size={22}/>}<div><strong>{late ? 'Already late in this scenario' : 'Action window remains positive'}</strong><p>{late ? `${current.name} needs protection for ${fmt1(current.slack)} more year(s) than the scenario leaves once migration is done, so data taken today could be read.` : 'Retain the evidence and retest when assumptions or dependencies change.'}</p></div></div>
      </Panel>
      <Panel title="Migration priority queue" eyebrow="P = I × V × U · NOT A PROBABILITY" className="risk-queue">
        <div className="priority-list">{sorted.map((asset, i) => <button key={asset.name} onClick={() => setSelected(asset.name)} className={selected === asset.name ? 'priority-item selected' : 'priority-item'}><span className="priority-rank">0{i + 1}</span><div><strong>{asset.name}</strong><small>{asset.owner} · X {asset.shelf}y / Y {asset.migration}y · {asset.exposure} · {asset.band}</small><ProgressBar value={asset.p * 10} tone={bandTone(asset.band)}/></div><span className="priority-score">{asset.p.toFixed(2)}</span></button>)}</div>
      </Panel>
    </div>
    {engine && <LiveQueue health={engine}/>}
    {engine && <LivePlan/>}
    <Panel title="Exposure matrix" eyebrow="BUSINESS IMPACT × URGENCY (U, 0 TO 2)">
      <div className="risk-matrix"><div className="matrix-y">BUSINESS IMPACT →</div><div className="matrix-grid">{[5, 4, 3, 2, 1].flatMap((impact) => [1, 2, 3, 4, 5].map((bin) => <div className={`matrix-cell heat-${Math.min(5, Math.ceil((impact + bin) / 2))}`} key={`${impact}-${bin}`}>{assets.filter((asset) => asset.impact === impact && urgencyBin(asset.u) === bin).map((asset) => <button key={asset.name} onClick={() => setSelected(asset.name)} title={asset.name}><Database size={13}/><span>{asset.name}</span></button>)}</div>))}</div><div className="matrix-x">URGENCY U →</div></div>
    </Panel>
    <div className="proof-strip"><SlidersHorizontal size={20}/><div><strong>No single “Q-Day” is hidden inside the score</strong><span>Changing Z reorders priorities; the scanner reports all three scenarios so the assumptions stay open to board challenge.</span></div><FileCode2 size={18}/></div>
  </div>
}
