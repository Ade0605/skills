// The QRbD certification desk on the live engine. The assessor signs the assessment (certify.assess) in
// their own browser; a panel member, a different person with a different key, signs a decision; the
// engine's certify.decide applies the rules, and this server's issuer key signs the certificate and
// publishes it on its own demo register. A refusal is signed and kept with the case, not published.
import { useCallback, useEffect, useState } from 'react'
import { Gavel } from 'lucide-react'
import { toast } from 'sonner'
import { Badge, Button, Panel } from './components/common'
import { api, type Health } from './engine'
import { signFor } from './reviewer-key'
import { saveFile } from './save'
import { useReviewerKey } from './signoff-api'
import { KeyCard } from './signoff-live'

type ToSign = { payload: Record<string, unknown>; message: string; alg: string }
type Case = { id: string; created: string; applicant: string; scope: string[]; level_sought: number; level_met: number; assessor: string; date: string
  gaps: { level: number; requirement: string; detail: string }[]; evidence: { asset: string; bundle_id: string; as_of: string }[]
  assessor_signed: boolean; assessor_key: string | null
  appeal_of: { refused: string; refusing_panel: string; refusal_sha384: string } | null
  decision: { type: string; panel: string; decided: string; panel_key: string; certificate_id: string | null; level: number | null; level_name: string | null; expires: string | null; published: boolean } | null
  sign?: ToSign; document?: unknown }
type Reg = { verified: boolean; entries: number; issuer_key_id: string; head_sha384: string | null; certificates: { certificate_id: string; applicant: string; scope: string[]; level: number; level_name: string; status: string; fix_by: string | null; reason: string | null; open_findings: number; history: string[]; panel: string; assessor: string; expires: string }[] }
const appealBy = (decided: string) => { const d = new Date(`${decided}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 30); return d.toISOString().slice(0, 10) }
type Roster = { enforced: boolean; sha384: string | null; people: { name: string; roles: string[]; key_id: string }[] }
type Surveyed = { certificate_id: string; event: string; at: string; findings: string[]; fix_by: string | null; scans: string[]; status: string | null }
const TONE: Record<string, 'good' | 'warn' | 'critical' | 'info'> = { active: 'good', 'fix-window': 'warn', overdue: 'critical', suspended: 'critical', expired: 'info', withdrawn: 'info' }
const EVENT: Record<string, string> = { surveyed: 'Surveyed: no new critical weakness', 'fix-window-opened': 'New critical weakness: fix window opened', 'fix-window-closed': 'Fixed: fix window closed', suspended: 'Suspended', reinstated: 'Reinstated' }

const LEVEL_NAMES = ['', 'Aware', 'Inventoried', 'Agile', 'Migrated', 'Quantum-native']

export function LiveDesk({ health }: { health: Health }) {
  const k = useReviewerKey()
  const [cases, setCases] = useState<Case[]>([])
  const [reg, setReg] = useState<Reg | null>(null)
  const [roster, setRoster] = useState<Roster | null>(null)
  const [f, setF] = useState({ assessor: '', applicant: 'Albion Mutual Bank (fictional)', level: 2, owner: 'Head of Cryptography, Albion', policy: 'Albion crypto migration policy v1' })
  const [panel, setPanel] = useState({ name: '', decision: 'approve', level: '' })
  const [open, setOpen] = useState<{ id: string; sign: ToSign } | null>(null)
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [surveyed, setSurveyed] = useState<Surveyed | null>(null)
  const refresh = useCallback(async () => {
    const [c, r, ro] = await Promise.all([api<Case[]>('./api/desk'), api<Reg>('./api/desk/register'), api<Roster>('./api/desk/roster')])
    setCases(c); setReg(r); setRoster(ro)
  }, [])
  useEffect(() => { refresh().catch(() => undefined) }, [refresh])
  const act = async (fn: () => Promise<void>) => { setBusy(true); try { await fn(); await refresh() } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) } }
  const openCase = (appealOf?: Case) => act(async () => {
    const t = await api<{ scans: { id: string }[] }>('./api/timeline')
    if (!t.scans.length) throw new Error('No signed scans yet: run one in Q-Scan')
    const c = await api<Case>('./api/desk', { scans: t.scans.map((s) => s.id).slice(0, 10), level_sought: f.level, owner: f.owner, policy: f.policy, assessor: f.assessor, applicant: appealOf ? appealOf.applicant : f.applicant, monitoring: false, ...(appealOf ? { appeal_of: appealOf.id } : {}) })
    setOpen({ id: c.id, sign: c.sign! }); setShow(false)
  })
  const resume = (c: Case) => act(async () => { const full = await api<Case>(`./api/desk/${c.id}`); setOpen({ id: c.id, sign: full.sign! }); setShow(false) })
  const signAssessment = () => act(async () => {
    if (!k.key || !open) throw new Error('Make your signing key first')
    await api(`./api/desk/${open.id}/assessment`, { signature: signFor(k.key, open.sign, 'assessor') })
    toast.success(`Assessment signed as ${String(open.sign.payload.assessor)}`); setOpen(null)
  })
  const decide = (c: Case) => act(async () => {
    if (!k.key) throw new Error('Make your signing key first')
    const d = { panel: panel.name, decision: panel.decision, level: panel.decision === 'approve' && panel.level ? Number(panel.level) : null }
    const to = await api<ToSign>(`./api/desk/${c.id}/panel-payload`, d)
    const r = await api<Case>(`./api/desk/${c.id}/decision`, { decision: d, signature: signFor(k.key, to, 'panel') })
    toast.success(r.decision?.published ? `Certificate ${r.decision.certificate_id} issued and published` : 'Refusal signed')
  })
  const save = async (c: Case, name: string) => {
    try {
      const doc = (await api<Case>(`./api/desk/${c.id}`)).document
      const done = await saveFile(name, JSON.stringify(doc, null, 2))
      if (done === 'saved') toast.success('Downloaded'); else toast.info(done)
    } catch (e) { toast.error((e as Error).message) }
  }
  const surveil = (id: string) => act(async () => { setSurveyed(await api<Surveyed>(`./api/desk/register/${encodeURIComponent(id)}/surveil`, {})) })
  const mine = (key: string | null) => k.key && key === k.key.keyId
  return <Panel title="Certification desk" eyebrow={`LIVE ENGINE ${health.version} · ASSESSOR, PANEL, ISSUER`} action={<Badge tone="acid">ENGINE CONNECTED</Badge>}>
    <p className="panel-note">How a level is awarded under QRbD 4.1.1, with the engine's own rules. An assessor runs the assessment on the latest signed scans and signs it in their browser. A panel member, a different person with a different key, signs a decision. The engine then refuses a panel member who is the assessor or advised the applicant, and any level above what the assessment met. On approval this server's issuer key signs the certificate and publishes it on this server's demo register; a refusal is signed and kept with the case. Without a roster, names are bound to keys but not checked against an identity; with one, only keys the certification body pinned may sign.</p>
    <KeyCard k={k}/>
    {roster && (roster.enforced
      ? <div className="desk-roster ok-text"><strong>Roster enforced</strong><span>Only these keys may sign, each for its roles (roster SHA-384 {roster.sha384?.slice(0, 16)}…, recorded in every certificate):</span>
          {roster.people.map((p) => <span key={p.key_id}>· {p.name}: {p.roles.join(' and ')} · {p.key_id}{k.key?.keyId === p.key_id ? ' · this browser' : ''}</span>)}</div>
      : <div className="desk-roster"><strong>No roster: demonstration mode</strong><span>Any key is accepted under any name. The server's operator pins real assessors' and panel members' keys with <code>qr desk-roster add NAME --role assessor --public-key …</code>; from then on only those keys may sign.</span></div>)}
    <div className="desk-step"><strong>1 · Assessor</strong>
      <div className="progress-pick desk-form">
        <label className="form-label" htmlFor="desk-assessor">Your name</label><input id="desk-assessor" className="input" maxLength={80} value={f.assessor} onChange={(e) => setF({ ...f, assessor: e.target.value })} placeholder="e.g. Ada Obi"/>
        <label className="form-label" htmlFor="desk-level">Level sought</label><select id="desk-level" className="select" value={f.level} onChange={(e) => setF({ ...f, level: Number(e.target.value) })}>{[1, 2, 3, 4, 5].map((l) => <option key={l} value={l}>{l} · {LEVEL_NAMES[l]}</option>)}</select>
        <label className="form-label" htmlFor="desk-owner">Owner</label><input id="desk-owner" className="input" maxLength={120} value={f.owner} onChange={(e) => setF({ ...f, owner: e.target.value })}/>
        <label className="form-label" htmlFor="desk-policy">Policy</label><input id="desk-policy" className="input" maxLength={120} value={f.policy} onChange={(e) => setF({ ...f, policy: e.target.value })}/>
      </div>
      <div className="pack-actions"><Button disabled={busy || !f.assessor.trim()} onClick={() => openCase()}><Gavel size={15}/>Assess the latest scans</Button></div>
      {open && <div className="desk-sign">
        <span>Case {open.id.slice(0, 8)}: the engine's assessment for {String(open.sign.payload.assessor)}, level {String(open.sign.payload.level_met)} met. Signing it makes it yours; it is not kept as signed until you do.</span>
        <div className="pack-actions"><Button disabled={busy || !k.key} onClick={signAssessment}>Sign as assessor</Button><button className="link-button" onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show exactly what you sign'}</button></div>
        {show && <pre className="desk-json">{JSON.stringify(open.sign.payload, null, 2)}</pre>}
      </div>}
    </div>
    {cases.length > 0 && <div className="live-table desk-cases" role="table" aria-label="Cases">
      <div className="live-row head" role="row"><span>Case</span><span>Assessment</span><span>Decision</span></div>
      {cases.map((c) => <div className="live-row" role="row" key={c.id}>
        <div><strong>{c.applicant}</strong><code>{c.scope.join(', ')} · case {c.id.slice(0, 8)} · {c.date}</code>{c.appeal_of && <small>Appeal of the refusal by {c.appeal_of.refusing_panel} on {c.appeal_of.refused}: {c.appeal_of.refusing_panel} may not decide it</small>}</div>
        <div><span>Level {c.level_met} met of {c.level_sought} sought</span><small>{c.assessor_signed ? `Signed by ${c.assessor} (${c.assessor_key})${mine(c.assessor_key) ? ' · your key' : ''}` : 'Not signed'}</small>
          {c.gaps.length > 0 && <small>Gaps: {c.gaps.map((g) => `L${g.level} ${g.requirement}`).join('; ')}</small>}</div>
        <div>{c.decision ? <>
            <Badge tone={c.decision.published ? 'good' : 'critical'}>{c.decision.published ? `CERTIFIED LEVEL ${c.decision.level}` : 'REFUSED'}</Badge>
            <small>By {c.decision.panel} ({c.decision.panel_key}) on {c.decision.decided}{c.decision.certificate_id ? ` · ${c.decision.certificate_id}, expires ${c.decision.expires}` : ''}</small>
            <button className="link-button" onClick={() => save(c, `${c.decision!.certificate_id || `refusal-${c.id.slice(0, 8)}`}.json`)}>Download signed {c.decision.published ? 'certificate' : 'refusal'}</button>
            {!c.decision.published && <><small>The applicant may appeal within 30 days of the refusal, until {appealBy(c.decision.decided)}: a fresh assessment on the latest scans, decided by a panel member who did not refuse it. The assessor's details above are used.</small>
              <button className="link-button" disabled={busy || !f.assessor.trim()} onClick={() => openCase(c)}>Open an appeal</button></>}
          </> : c.assessor_signed ? <div className="desk-decide">
            <small>Panel member: sign in your own browser, with your own key.{mine(c.assessor_key) ? ' This browser holds the assessor’s key, so the engine will refuse it.' : ''}</small>
            <input className="input" aria-label="Panel member name" placeholder="Panel member name" maxLength={80} value={panel.name} onChange={(e) => setPanel({ ...panel, name: e.target.value })}/>
            <select className="select" aria-label="Decision" value={panel.decision} onChange={(e) => setPanel({ ...panel, decision: e.target.value })}><option value="approve">Approve</option><option value="refuse">Refuse</option></select>
            {panel.decision === 'approve' && <select className="select" aria-label="Level to award" value={panel.level} onChange={(e) => setPanel({ ...panel, level: e.target.value })}><option value="">As the assessment supports</option>{[1, 2, 3, 4, 5].map((l) => <option key={l} value={l}>Level {l}</option>)}</select>}
            <Button variant="secondary" disabled={busy || !k.key || !panel.name.trim()} onClick={() => decide(c)}>Sign decision</Button>
          </div> : <><small>Not yet signed by the assessor</small><button className="link-button" onClick={() => resume(c)}>Review and sign as assessor</button></>}</div>
      </div>)}
    </div>}
    {reg && reg.entries > 0 && <div className="desk-step"><strong>2 · After issue: surveillance</strong>
      <p className="panel-note">This server's demo register: {reg.entries} signed entr{reg.entries === 1 ? 'y' : 'ies'}, chain {reg.verified ? 'verifies' : 'BROKEN'}, issuer key {reg.issuer_key_id}. Surveillance compares the latest signed scan of each product in scope with the certified baseline: a new critical weakness opens a 90-day fix window; unfixed by then, the certificate is suspended; fixed, the window closes. No fresh evidence for 120 days also suspends it. Every run is recorded on the register.</p>
      <div className="live-table register-items desk-reg" role="table" aria-label="Certificates on this server's register">
        <div className="live-row head" role="row"><span>Certificate</span><span>Level</span><span>Status today</span><span/></div>
        {reg.certificates.map((c) => <div className="live-row" role="row" key={c.certificate_id}>
          <div><strong>{c.applicant}</strong><code>{c.certificate_id} · {c.scope.join(', ')} · assessor {c.assessor}, panel {c.panel} · expires {c.expires}</code><small>{c.history.join(' → ')}</small></div>
          <span>{c.level} · {c.level_name}</span>
          <div><Badge tone={TONE[c.status] || 'info'}>{c.status.toUpperCase()}</Badge><small>{c.fix_by ? `${c.open_findings} to fix by ${c.fix_by}` : c.reason || ''}</small></div>
          <span className="register-actions"><button className="link-button" disabled={busy || ['withdrawn', 'expired'].includes(c.status)} onClick={() => surveil(c.certificate_id)}>Run surveillance on the latest scans</button></span>
        </div>)}
      </div>
      {surveyed && <div className={surveyed.event === 'fix-window-opened' || surveyed.event === 'suspended' ? 'pack-verdict bad-text' : 'pack-verdict ok-text'} role="status">
        <strong>{surveyed.certificate_id}: {EVENT[surveyed.event] || surveyed.event}</strong>
        <span>On {surveyed.at}, from {surveyed.scans.join(', ')}.{surveyed.findings.length ? ` ${surveyed.findings.length} critical finding${surveyed.findings.length === 1 ? '' : 's'} not in the certified baseline.` : ''}{surveyed.fix_by ? ` Fix by ${surveyed.fix_by}.` : ''} Status now: {surveyed.status}.</span>
      </div>}
    </div>}
  </Panel>
}
