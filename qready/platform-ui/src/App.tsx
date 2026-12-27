import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, Boxes, CircleHelp, Code2, Cpu, FileCheck2, Gauge, Menu, Radar, RotateCcw, ScanLine, Search, ShieldCheck, SlidersHorizontal, Sparkles, Users, X } from 'lucide-react'
import { Toaster, toast } from 'sonner'
import { DemoProvider, useDemo } from './DemoContext'
import { LEVELS, assessedLevel, demoSteps, modules, type ModuleId } from './data'
import { Button } from './components/common'
import { Overview, Sentinel } from './modules/OverviewSentinel'
import { Scan, Risk } from './modules/ScanRisk'
import { Agile, Code, Device } from './modules/CodeAgileDevice'
import { Academy, Proof, Supply } from './modules/SupplyProofAcademy'

const icons: Record<ModuleId, typeof Gauge> = {
  overview: Gauge, sentinel: Radar, scan: ScanLine, risk: SlidersHorizontal, code: Code2,
  agile: Boxes, device: Cpu, supply: Users, proof: FileCheck2, academy: BookOpen,
}

function Platform() {
  const { state, score, reset } = useDemo()
  const [active, setActive] = useState<ModuleId>('overview')
  const [mobileNav, setMobileNav] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [resetOpen, setResetOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [demoIndex, setDemoIndex] = useState<number | null>(null)
  const mainRef = useRef<HTMLElement>(null)

  const navigate = (id: ModuleId) => {
    setActive(id); setMobileNav(false); setSearchOpen(false); setQuery('')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const startDemo = () => { setDemoIndex(0); navigate(demoSteps[0].module) }
  const nextDemo = () => {
    if (demoIndex === null) return
    if (demoIndex >= demoSteps.length - 1) { setDemoIndex(null); navigate('overview'); toast.success('Guided demonstration complete'); return }
    const next = demoIndex + 1; setDemoIndex(next); navigate(demoSteps[next].module)
  }
  const previousDemo = () => { if (demoIndex !== null && demoIndex > 0) { const prev = demoIndex - 1; setDemoIndex(prev); navigate(demoSteps[prev].module) } }

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); setSearchOpen((open) => !open) }
      if (event.key === 'Escape') { setSearchOpen(false); setResetOpen(false); setMobileNav(false) }
    }
    window.addEventListener('keydown', keydown); return () => window.removeEventListener('keydown', keydown)
  }, [])

  const searchResults = useMemo(() => modules.filter((module) => `${module.name} ${module.description}`.toLowerCase().includes(query.toLowerCase())), [query])
  const current = modules.find((module) => module.id === active)!
  const renderModule = () => {
    switch (active) {
      case 'overview': return <Overview navigate={navigate} startDemo={startDemo}/>
      case 'sentinel': return <Sentinel/>
      case 'scan': return <Scan/>
      case 'risk': return <Risk/>
      case 'code': return <Code/>
      case 'agile': return <Agile/>
      case 'device': return <Device/>
      case 'supply': return <Supply/>
      case 'proof': return <Proof/>
      case 'academy': return <Academy/>
    }
  }

  return <div className="app-shell">
    <a className="skip-link" href="#main-content">Skip to content</a>
    {mobileNav && <button className="nav-scrim" aria-label="Close navigation" onClick={() => setMobileNav(false)}/>}
    <aside className={mobileNav ? 'sidebar open' : 'sidebar'}>
      <button className="brand" onClick={() => navigate('overview')} aria-label="Starrdam Q-Console home"><span className="brand-mark"><ShieldCheck size={24}/><i/></span><span><strong>STARRDAM</strong><small>Q-PLATFORM</small></span></button>
      <div className="tenant-switch"><span className="tenant-logo">AM</span><span><strong>Albion Mutual Bank</strong><small>Demonstration tenant</small></span></div>
      <nav className="main-nav" aria-label="Platform modules">{['Command', 'Discover', 'Transform', 'Prove'].map((group) => <div className="nav-group" key={group}><div className="nav-label">{group}</div>{modules.filter((m) => m.group === group).map((module) => { const Icon = icons[module.id]; return <button key={module.id} className={active === module.id ? 'nav-item active' : 'nav-item'} onClick={() => navigate(module.id)} aria-current={active === module.id ? 'page' : undefined}><Icon size={17}/><span>{module.name}</span>{module.id === 'scan' && state.scanComplete && <i className="nav-status"/>}{module.id === 'proof' && state.evidenceGenerated && <i className="nav-status"/>}</button>})}</div>)}</nav>
      <div className="sidebar-score"><div><span>PROGRESS SCORE</span><strong>{score}</strong></div><div className="mini-track"><span style={{ width: `${score / 10}%` }}/></div><small>{`Assessed level ${assessedLevel} · ${LEVELS[assessedLevel]}`}</small></div>
      <button className="sidebar-help" onClick={() => { navigate('academy'); toast.info('Open a lesson for platform guidance') }}><CircleHelp size={17}/><span>Methodology & academy</span><ArrowRight size={14}/></button>
    </aside>

    <div className="workspace">
      <header className="topbar"><div className="topbar-left"><Button variant="ghost" className="mobile-menu" onClick={() => setMobileNav(true)} aria-label="Open navigation"><Menu size={20}/></Button><div className="breadcrumb"><span>Q-PLATFORM</span><strong>{current.name}</strong></div></div><div className="topbar-actions"><button className="search-trigger" onClick={() => setSearchOpen(true)} aria-label="Search modules"><Search size={16}/><span>Search modules</span><kbd>⌘ K</kbd></button><span className="live-chip"><i/>SYNTHETIC LAB</span><button className="icon-btn" onClick={() => setResetOpen(true)} aria-label="Reset demonstration" title="Reset demonstration"><RotateCcw size={17}/></button><button className="avatar" onClick={() => toast.info('Demo assessor · no authentication connected')} aria-label="Demo assessor profile">AK</button></div></header>
      <div className="demo-notice"><span><Sparkles size={14}/>FULL-SERVICE PRODUCT DEMONSTRATION</span><p>Fictional customer · browser-local state · synthetic measurements · no production network scanning</p></div>
      <main id="main-content" ref={mainRef}>{renderModule()}<footer className="app-footer"><span>STARRDAM S-QRbD · Framework v0.9 demo</span><span>Evidence without overclaiming.</span></footer></main>
    </div>

    {demoIndex !== null && <div className="guided-bar"><div className="guided-progress"><span style={{ width: `${(demoIndex + 1) / demoSteps.length * 100}%` }}/></div><div className="guided-content"><div className="guided-step"><span>MIN {demoSteps[demoIndex].minute}</span><div><strong>{demoSteps[demoIndex].title}</strong><small>{demoSteps[demoIndex].action}</small></div></div><div className="guided-controls"><Button size="sm" variant="ghost" onClick={previousDemo} disabled={demoIndex === 0}><ArrowLeft size={15}/>Back</Button><span>{demoIndex + 1} / {demoSteps.length}</span><Button size="sm" onClick={nextDemo}>{demoIndex === demoSteps.length - 1 ? 'Finish' : 'Next'}<ArrowRight size={15}/></Button><Button size="sm" variant="ghost" onClick={() => setDemoIndex(null)} aria-label="Exit guided demo"><X size={16}/></Button></div></div></div>}

    {searchOpen && <div className="modal-backdrop" onClick={() => setSearchOpen(false)}><div className="command-dialog" role="dialog" aria-modal="true" aria-label="Search modules" onClick={(e) => e.stopPropagation()}><div className="command-input"><Search size={18}/><input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a platform module…" aria-label="Search modules"/><kbd>ESC</kbd></div><div className="command-results">{searchResults.map((module) => { const Icon = icons[module.id]; return <button key={module.id} onClick={() => navigate(module.id)}><Icon size={18}/><span><strong>{module.name}</strong><small>{module.description}</small></span><ArrowRight size={15}/></button>})}{searchResults.length === 0 && <div className="table-empty">No matching modules.</div>}</div></div></div>}
    {resetOpen && <div className="modal-backdrop" onClick={() => setResetOpen(false)}><div className="confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="reset-title" onClick={(e) => e.stopPropagation()}><div className="confirm-icon"><RotateCcw size={24}/></div><h2 id="reset-title">Reset the Albion demonstration?</h2><p>This clears scan progress, approvals, lab results, supplier requests, learning progress and evidence events stored in this browser.</p><div><Button variant="secondary" onClick={() => setResetOpen(false)}>Keep workspace</Button><Button variant="danger" onClick={() => { reset(); setResetOpen(false); setDemoIndex(null); navigate('overview'); toast.success('Demonstration reset') }}>Reset everything</Button></div></div></div>}
    <Toaster position="bottom-right" theme="dark" toastOptions={{ style: { background: '#13261f', border: '1px solid #355044', color: '#f2ecdc' } }}/>
  </div>
}

export default function App() { return <DemoProvider><Platform/></DemoProvider> }
