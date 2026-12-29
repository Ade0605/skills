// Signed review sign-off on the live engine. Each person signs with their own ML-DSA-65 key, made and
// kept in their own browser (reviewer-key.ts); the server builds what is signed, checks every signature
// and applies the review only when every decision is signed for, with a second person (checker) for a
// false positive or accepted risk on a Critical or High finding (signoff.py, the two-person rule).
import { useCallback, useEffect, useState } from 'react'
import { Check, FileSignature, KeyRound, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Badge, Button } from './components/common'
import { api } from './engine'
import { signoff, type Signoff } from './reviewer-key'
import type { DraftItem, DraftState, Made, Prepared, useReviewerKey } from './signoff-api'

const DECISION: Record<string, string> = { confirm: 'Confirmed', 'false-positive': 'False positive', 'accept-risk': 'Risk accepted' }
const tone = (band: string | null) => band === 'Critical' ? 'critical' : band === 'High' || band === 'Medium' ? 'warn' : 'good'

export function KeyCard({ k }: { k: ReturnType<typeof useReviewerKey> }) {
  return <div className="key-card">
    <KeyRound size={16}/>
    {k.key ? <div><strong>Your signing key {k.key.keyId}</strong><small>ML-DSA-65, made in this browser on {k.key.created} and {k.key.saved ? 'kept in it' : 'held only until this page closes (this browser will not store it)'}. Only signatures and the public key leave it. Anyone can make a key under any name: names are bound to keys, not checked against an identity, unless the assessor pins them in a roster.</small></div>
      : <div><strong>No signing key in this browser</strong><small>Make one to sign reviews as yourself. It is made here and never sent to the server.</small></div>}
    {k.key ? <span className="key-actions">
        <button className="link-button" onClick={async () => { try { await navigator.clipboard.writeText(k.key!.publicKey); toast.success('Public key copied: send it to whoever pins keys in the roster') } catch { window.prompt('Your public key (copy it):', k.key!.publicKey) } }}>Copy my public key</button>
        <button className="link-button" onClick={() => { if (window.confirm('Forget this signing key? Sign-offs already made stay valid, but you will sign future reviews with a new key.')) k.forget() }}>Forget key</button></span>
      : <Button onClick={k.create}><KeyRound size={15}/>Make my signing key</Button>}
  </div>
}

export function SignoffDrafts({ refreshKey, focus, onApplied, k }: { refreshKey: number; focus: string | null; onApplied: (id: string) => void; k: ReturnType<typeof useReviewerKey> }) {
  const [drafts, setDrafts] = useState<DraftState[]>([])
  const [sel, setSel] = useState<string | null>(focus)
  const [items, setItems] = useState<DraftItem[]>([])
  const [name, setName] = useState('')
  const [role, setRole] = useState<'reviewer' | 'checker'>('checker')
  const [prepared, setPrepared] = useState<Prepared | null>(null)
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => api<DraftState[]>('./api/drafts').then(setDrafts).catch(() => setDrafts([])), [])
  useEffect(() => { load() }, [load, refreshKey])
  useEffect(() => { if (focus) setSel(focus) }, [focus])
  useEffect(() => {
    setPrepared(null)
    if (!sel) { setItems([]); return }
    api<DraftState & { items: DraftItem[] }>(`./api/drafts/${sel}`).then((d) => setItems(d.items)).catch(() => { setSel(null); setItems([]) })
  }, [sel, refreshKey])
  const draft = drafts.find((d) => d.id === sel) || null
  const run = async (what: string, f: () => Promise<void>) => { setBusy(true); try { await f() } catch (e) { toast.error(`${what}: ${(e as Error).message}`) } finally { setBusy(false) } }
  const prepare = () => run('Could not prepare the sign-off', async () => setPrepared(await api<Prepared>(`./api/drafts/${sel}/payload`, { name, role })))
  const sign = () => run('Sign-off refused', async () => {
    if (!k.key || !prepared) return
    const doc: Signoff = signoff(k.key, prepared)
    await api<DraftState>(`./api/drafts/${sel}/signoffs`, { signoff: doc })
    setPrepared(null); await load(); toast.success(`Signed as ${prepared.payload.role} with ${k.key.keyId}`)
  })
  const apply = () => run('Review not applied', async () => {
    const made = await api<Made>(`./api/drafts/${sel}/apply`, {})
    setSel(null); await load(); onApplied(made.id); toast.success(`Signed review applied: new bundle ${made.id}`)
  })
  const discard = () => run('Could not discard', async () => {
    if (!window.confirm('Discard this draft? Its decisions and sign-offs are deleted.')) return
    const r = await fetch(`./api/drafts/${sel}`, { method: 'DELETE' }); if (!r.ok) throw new Error(`HTTP ${r.status}`)
    setSel(null); await load()
  })

  return <div className="signoff">
    <h3 className="live-sub"><FileSignature size={15}/> Reviews awaiting sign-off</h3>
    {!drafts.length ? <p className="panel-note">None. A review signed with "Sign and submit" waits here while a second person must check it.</p> :
      <div className="draft-list">{drafts.map((d) => <button key={d.id} className={d.id === sel ? 'draft-row active' : 'draft-row'} onClick={() => setSel(d.id === sel ? null : d.id)}>
        <strong>{d.asset}</strong><span>{d.decisions} decision{d.decisions === 1 ? '' : 's'} by {d.reviewers.join(', ')} · {d.created.slice(0, 16).replace('T', ' ')} UTC</span>
        <span>{d.signers.length} signature{d.signers.length === 1 ? '' : 's'}{d.two_person.required ? ` · two-person ${d.two_person.met}/${d.two_person.required}` : ''}</span>
        <Badge tone={d.ready ? 'good' : 'warn'}>{d.ready ? 'READY TO APPLY' : 'NEEDS SIGNATURES'}</Badge>
      </button>)}</div>}
    {draft && <div className="draft-detail">
      <p className="panel-note">Draft of a review of <code>{draft.scan}</code>. Sheet SHA-384 <code>{draft.sheet_sha384.slice(0, 24)}…</code>: every signature covers exactly this sheet.</p>
      <div className="live-table draft-items" role="table" aria-label="Decisions in this draft">
        <div className="live-row head" role="row"><span>Finding</span><span>Decision</span><span>Reviewer</span></div>
        {items.map((i) => <div className="live-row" role="row" key={i.id}><div><Badge tone={tone(i.band)}>{i.band || '?'}</Badge> <strong>{i.label}</strong><code>{i.path}</code>{i.note && <small>Note: {i.note}</small>}</div><span>{DECISION[i.decision] || (i.exposure ? `exposure: ${i.exposure}` : '')}</span><span>{i.reviewer}</span></div>)}
      </div>
      <ul className="signer-list">{draft.signers.map((s) => <li key={`${s.name}-${s.role}-${s.key_id}`}><Check size={13} className="ok-text"/> {s.name}, {s.role}, {s.key_id}, {s.date}</li>)}
        {draft.problems.slice(0, 4).map((p) => <li key={p}><X size={13} className="bad-text"/> {p}</li>)}
        {draft.problems.length > 4 && <li>and {draft.problems.length - 4} more</li>}</ul>
      {!k.key && <KeyCard k={k}/>}
      {k.key && <div className="live-controls">
        <label className="form-label" htmlFor="signoff-name">Your name</label>
        <input id="signoff-name" className="input" maxLength={80} value={name} placeholder="As in the sheet, if you decided findings" onChange={(e) => { setName(e.target.value); setPrepared(null) }}/>
        <select className="select" aria-label="Sign as" value={role} onChange={(e) => { setRole(e.target.value as 'reviewer' | 'checker'); setPrepared(null) }}><option value="checker">as checker (second person)</option><option value="reviewer">as reviewer (I made decisions)</option></select>
        <Button onClick={prepare} disabled={busy || !name.trim()}>Show what I sign</Button>
      </div>}
      {prepared && k.key && <div className="signing">
        <p className="panel-note"><strong>You are signing:</strong> {prepared.payload.signer} signs as {prepared.payload.role} on {prepared.payload.date}, for scan bundle {prepared.payload.scan_bundle_id.slice(0, 8)}… and sheet {prepared.payload.sheet_sha384.slice(0, 16)}…{prepared.payload.role === 'reviewer' ? `, the ${prepared.payload.decided.length} decision${prepared.payload.decided.length === 1 ? '' : 's'} made under this name` : ', having checked the decisions above'}.</p>
        <Button onClick={sign} disabled={busy}><FileSignature size={15}/>Sign with {k.key.keyId}</Button>
      </div>}
      <div className="live-controls">
        <Button onClick={apply} disabled={busy || !draft.ready}><Check size={15}/>Apply signed review</Button>
        <button className="link-button" onClick={discard} disabled={busy}><Trash2 size={13}/> Discard draft</button>
      </div>
    </div>}
  </div>
}
