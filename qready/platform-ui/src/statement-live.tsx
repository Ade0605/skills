// Statement of intent (UK NCSC guidance): the threat, the source's timelines, the engine's planned work and the
// organisation's own ambition and end state, signed with ML-DSA-65 by this server's collector key.
import { useEffect, useState } from 'react'
import { Megaphone } from 'lucide-react'
import { toast } from 'sonner'
import { Badge, Button, Panel } from './components/common'
import { api, type Health } from './engine'
import { saveFile } from './save'

type Statement = { payload: {
  generated: string; as_of: string; organisation: string; guidance: { text: string; source: string; url: string }
  recognition_of_the_threat: string
  timelines: { source: { authority: string; title: string; published: string; url: string }; milestones: { when: string; deadline: string | null; text: string; scope?: string }[] }
  proposed_responses: { rule: string; phases: { phase: string; due: string | null; deadline: string | null; work_items: number; findings: number; assets: string[] }[]; suppliers_not_yet_meeting_requirement: number | null }
  in_the_organisations_words: { level_of_ambition: string; desired_end_state: string }
  scans: { id: string; asset: string }[]; limitations: string[] }
  signature: { alg: string; key_id: string; value: string } }
type Verdict = { ok: boolean; signature_ok: boolean; problems: string[]; key_id: string; scans: { id: string; asset: string; state: string }[] }

export function LiveStatement({ health }: { health: Health }) {
  const [sources, setSources] = useState<{ id: string; country: string }[]>([])
  const [form, setForm] = useState({ organisation: '', source: 'uk-ncsc', ambition: '', end_state: '' })
  const [doc, setDoc] = useState<Statement | null>(null)
  const [busy, setBusy] = useState(false)
  const [verdict, setVerdict] = useState<{ what: string; v: Verdict } | null>(null)
  useEffect(() => { api<{ sources: { id: string; country: string }[] }>('./api/deadlines').then((d) => setSources(d.sources)).catch(() => undefined) }, [])
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value })
  const make = async () => {
    setBusy(true); setVerdict(null)
    try { setDoc(await api<Statement>('./api/statement', form)) } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  const check = async (d: unknown, what: string) => {
    try { setVerdict({ what, v: await api<Verdict>('./api/statement/verify', { statement: d }) }) } catch (e) { toast.error((e as Error).message) }
  }
  const edited = () => {  // the same statement with a bolder end state, as a hopeful editor might write it
    if (!doc) return
    const copy: Statement = JSON.parse(JSON.stringify(doc))
    copy.payload.in_the_organisations_words.desired_end_state = 'Migration already complete.'
    check(copy, 'an edited copy (end state changed to "Migration already complete.")')
  }
  const download = async () => {
    if (!doc) return
    const done = await saveFile(`pqc-statement-of-intent-${doc.payload.as_of}.json`, JSON.stringify(doc, null, 2))
    if (done === 'saved') toast.success('Signed statement downloaded'); else toast.info(`Statement ${done}`)
  }
  const upload = async (file: File | undefined) => {
    if (!file) return
    if (file.size > 60_000) { toast.error('That file is too large to be a statement'); return }
    try { check(JSON.parse(await file.text()), file.name) } catch { toast.error('That file is not JSON') }
  }
  const p = doc?.payload
  const ready = form.organisation.trim() && form.ambition.trim() && form.end_state.trim()
  return <Panel title="Statement of intent" eyebrow={`LIVE ENGINE ${health.version} · ML-DSA-65`} action={<Badge tone="acid"><Megaphone size={12}/> FOR SUPPLIERS AND CUSTOMERS</Badge>}>
    <p className="panel-note">The UK NCSC suggests publishing a statement of intent so suppliers and customers can see you are acting on the quantum threat. The engine fills in the facts (the threat, the timelines quoted from the source you pick, and your planned work from the migration plan). You write the ambition and the end state; they are marked as yours, and the engine does not check them. The statement is then signed, so a reader can check that nothing in it changed. It is not a certificate and awards no level.</p>
    <div className="statement-form">
      <label className="form-label" htmlFor="st-org">Organisation</label>
      <input id="st-org" className="input" maxLength={120} value={form.organisation} placeholder="e.g. Albion Mutual Bank (fictional)" onChange={set('organisation')}/>
      <label className="form-label" htmlFor="st-src">Timelines from</label>
      <select id="st-src" className="input" value={form.source} onChange={set('source')}>{sources.map((s) => <option key={s.id} value={s.id}>{s.country}</option>)}</select>
      <label className="form-label" htmlFor="st-amb">Level of ambition, in your words</label>
      <textarea id="st-amb" className="input" rows={3} maxLength={600} value={form.ambition} placeholder="e.g. Customer-facing payment services first, then internal systems." onChange={set('ambition')}/>
      <label className="form-label" htmlFor="st-end">Desired end state, in your words</label>
      <textarea id="st-end" className="input" rows={3} maxLength={600} value={form.end_state} placeholder="e.g. No quantum-vulnerable public-key cryptography in production." onChange={set('end_state')}/>
      <Button onClick={make} disabled={busy || !ready}><Megaphone size={16}/>{busy ? 'Signing…' : 'Build and sign statement'}</Button>
    </div>
    {p && doc && <div className="statement-doc">
      <h4>{p.organisation}: statement of intent on post-quantum cryptography</h4>
      <small>As of {p.as_of}</small>
      <h5>Recognition of the quantum threat</h5><p>{p.recognition_of_the_threat}</p>
      <h5>Timelines</h5>
      <p>From <a className="source-link" href={p.timelines.source.url} target="_blank" rel="noreferrer">{p.timelines.source.title}</a> ({p.timelines.source.authority}, {p.timelines.source.published}):</p>
      <ul>{p.timelines.milestones.map((m) => <li key={m.when + m.text}><strong>{m.when}</strong>: “{m.text}”{m.scope ? ` (scope: ${m.scope})` : ''}</li>)}</ul>
      <h5>Proposed responses</h5>
      <ul>{p.proposed_responses.phases.filter((x) => x.due).map((x) => <li key={x.phase}>{x.phase === 'priority' ? 'Priority work' : 'Complete migration'} ({x.due}): {x.work_items} work item{x.work_items === 1 ? '' : 's'} ({x.findings} finding{x.findings === 1 ? '' : 's'}){x.assets.length ? ` in ${x.assets.join(', ')}` : ''}</li>)}
        {p.proposed_responses.suppliers_not_yet_meeting_requirement !== null && <li>{p.proposed_responses.suppliers_not_yet_meeting_requirement} supplier(s) not yet meeting the programme's requirement</li>}</ul>
      <small>{p.proposed_responses.rule}</small>
      <h5>Level of ambition <em>(the organisation's words)</em></h5><p>{p.in_the_organisations_words.level_of_ambition}</p>
      <h5>Desired end state <em>(the organisation's words)</em></h5><p>{p.in_the_organisations_words.desired_end_state}</p>
      <small>Signed {p.generated} · {doc.signature.alg} · key {doc.signature.key_id}. {p.limitations.join(' ')}</small>
    </div>}
    {doc && <div className="pack-actions">
      <Button variant="secondary" onClick={download}>Download signed statement (JSON)</Button>
      <Button variant="secondary" onClick={() => check(doc, 'this statement')}>Verify this statement</Button>
      <Button variant="secondary" onClick={edited}>Verify an edited copy</Button>
    </div>}
    <label className="pack-upload"><span>Verify a statement file</span><input type="file" accept="application/json,.json" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = '' }}/></label>
    {verdict && <div className={verdict.v.ok ? 'pack-verdict ok-text' : 'pack-verdict bad-text'} role="status">
      <strong>{verdict.v.ok ? `Verified: ${verdict.what}` : `Refused: ${verdict.what}`}</strong>
      <span>{verdict.v.signature_ok ? `Signature verifies against this server's key ${verdict.v.key_id}.` : `Signature: ${verdict.v.problems.join('; ')} against this server's key ${verdict.v.key_id}.`}</span>
      {verdict.v.scans.map((s) => <span key={s.id}>· {s.asset} ({s.id}): {s.state}</span>)}
    </div>}
  </Panel>
}
