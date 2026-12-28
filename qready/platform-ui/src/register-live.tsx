// The programme's QRbD certificate register on the live engine: the hash chain re-verified against the
// pinned issuer key, each certificate's status replayed for a date, and a check for a certificate someone
// presents (signed by the issuer, the same document the register published, its status on the date).
import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Badge, Panel } from './components/common'
import { api, type Health } from './engine'
import { saveFile } from './save'

type Cert = { certificate_id: string; applicant: string; scope: string[]; level: number; level_name: string; issued: string; expires: string; status: string; fix_by: string | null; reason: string | null; open_findings: number; history: string[]; standard: string }
type Register = { on: string; verified: boolean; problems: string[]; entries: number; head_sha384: string | null; issuer_key_id: string; certificates: Cert[] }
type Check = { certificate_id: string; on: string; signature_ok: boolean; problems: string[]; issuer_key_id: string; on_register: string; status: string | null; fix_by: string | null; reason: string | null; valid: boolean }
type Doc = { payload: { certificate_id: string; level: number; level_name: string; applicant: string } & Record<string, unknown>; signature: Record<string, string> }

const TONE: Record<string, 'good' | 'warn' | 'critical' | 'info'> = { active: 'good', 'fix-window': 'warn', overdue: 'critical', suspended: 'critical', expired: 'info', withdrawn: 'info' }

export function LiveRegister({ health }: { health: Health }) {
  const [on, setOn] = useState('')
  const [r, setR] = useState<Register | null>(null)
  const [check, setCheck] = useState<{ what: string; c: Check } | null>(null)
  const load = useCallback((d: string) => api<Register>(`./api/register${d ? `?on=${d}` : ''}`).then((x) => { setR(x); setOn(x.on) }).catch((e) => toast.error((e as Error).message)), [])
  useEffect(() => { load('') }, [load])
  const fetchDoc = (id: string) => api<Doc>(`./api/register/${encodeURIComponent(id)}`)
  const run = async (doc: unknown, what: string) => {
    try { setCheck({ what, c: await api<Check>('./api/register/check', { certificate: doc, on }) }) } catch (e) { toast.error((e as Error).message) }
  }
  const download = async (id: string) => {
    const done = await saveFile(`${id}.json`, JSON.stringify(await fetchDoc(id), null, 2))
    if (done === 'saved') toast.success('Certificate downloaded'); else toast.info(`Certificate ${done}`)
  }
  const inflate = async (c: Cert) => {  // a copy that claims one level higher, as a doctored certificate might
    const doc = await fetchDoc(c.certificate_id)
    doc.payload.level = c.level + 1
    run(doc, `a copy of ${c.certificate_id} edited to claim level ${c.level + 1}`)
  }
  const upload = async (file: File | undefined) => {
    if (!file) return
    if (file.size > 60_000) { toast.error('That file is too large to be a certificate'); return }
    try { run(JSON.parse(await file.text()), file.name) } catch { toast.error('That file is not JSON') }
  }
  if (!health.supply || !r) return null
  return <Panel title="QRbD certificate register" eyebrow={`LIVE ENGINE ${health.version} · ${r.entries} SIGNED ENTRIES`} action={<Badge tone={r.verified ? 'acid' : 'critical'}>{r.verified ? 'CHAIN VERIFIES' : 'CHAIN BROKEN'}</Badge>}>
    <p className="panel-note">The register is an append-only chain of entries, each signed with ML-DSA-65 by the certification body (the issuer) and linked to the one before by its SHA-384 hash. The engine re-checks the whole chain against the programme's pinned issuer key, then replays each certificate's entries to give its status on the date you choose: active, in a fix window, overdue, suspended (including for want of fresh evidence), expired or withdrawn. All the companies are fictional.</p>
    {!r.verified && <p className="bad-text">{r.problems.join('; ')}</p>}
    <div className="progress-pick register-pick">
      <label className="form-label" htmlFor="reg-on">Status on</label>
      <input id="reg-on" className="input" type="date" min="2025-01-01" max="2035-12-31" value={on} onChange={(e) => { setCheck(null); if (e.target.value) load(e.target.value) }}/>
      <span className="panel-note">Issuer key {r.issuer_key_id} · chain head SHA-384 {r.head_sha384?.slice(0, 16)}…</span>
    </div>
    <div className="live-table register-items" role="table" aria-label="Certificates">
      <div className="live-row head" role="row"><span>Certificate</span><span>Level</span><span>Status on {r.on}</span><span/></div>
      {r.certificates.map((c) => <div className="live-row" role="row" key={c.certificate_id}>
        <div><strong>{c.applicant}</strong><code>{c.certificate_id} · {c.scope.join(', ')} · issued {c.issued}, expires {c.expires}</code></div>
        <span>{c.level} · {c.level_name}</span>
        <div><Badge tone={TONE[c.status] || 'info'}>{c.status.toUpperCase()}</Badge><small>{c.fix_by ? `${c.open_findings} finding${c.open_findings === 1 ? '' : 's'} to fix by ${c.fix_by}` : c.reason || ''}</small></div>
        <span className="register-actions"><button className="link-button" onClick={() => download(c.certificate_id)}>Download</button><button className="link-button" onClick={async () => run(await fetchDoc(c.certificate_id), `${c.certificate_id} as published`)}>Check</button><button className="link-button" onClick={() => inflate(c)}>Check a doctored copy</button></span>
      </div>)}
    </div>
    <label className="pack-upload"><span>Check a certificate file someone sent you</span><input type="file" accept="application/json,.json" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = '' }}/></label>
    {check && <div className={check.c.valid ? 'pack-verdict ok-text' : 'pack-verdict bad-text'} role="status">
      <strong>{check.c.valid ? `Stands on ${check.c.on}: ${check.what}` : `Does not stand on ${check.c.on}: ${check.what}`}</strong>
      <span>Signature: {check.c.signature_ok ? `made by the issuer key ${check.c.issuer_key_id}` : `${check.c.problems.join('; ')} against the issuer key ${check.c.issuer_key_id}`}.</span>
      <span>Register: {check.c.on_register}.</span>
      {check.c.status && <span>{check.c.signature_ok && check.c.on_register === 'matches the published certificate' ? 'Status' : `The register's own record of ${check.c.certificate_id} (not this copy)`}: {check.c.status}{check.c.fix_by ? `, findings to fix by ${check.c.fix_by}` : ''}{check.c.reason ? ` (${check.c.reason})` : ''}.</span>}
    </div>}
  </Panel>
}
