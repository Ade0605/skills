// Q-Proof on the live engine: a signed evidence pack. The server lists the latest signed scan of each asset
// (manifest hash, signature check, findings, review state) with the NIST IR 8547 counts, and signs it with
// ML-DSA-65 under its collector key. Verify checks a pack's signature and each scan it lists against this server.
import { useState } from 'react'
import { FileCheck2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge, Button, Panel } from './components/common'
import { api, type Health } from './engine'
import { saveFile } from './save'

type PackScan = { id: string; asset: string; as_of: string; manifest_sha384: string; signature_verified: boolean; open_findings: number; vulnerable_or_unknown: number; bands: Record<string, number>; review: { reviewed?: number; total?: number; signed?: boolean } | null }
type Pack = { payload: { type: string; generated: string; purpose: string | null; scans: PackScan[]; ir8547: { source: string; deprecated_after_2030: number; size_not_recorded: number; already_disallowed: number }; limitations: string[] }
  signature: { alg: string; role: string; key_id: string; public_key: string; value: string } }
type Verdict = { ok: boolean; signature_ok: boolean; problems: string[]; key_id: string; scans: { id: string; asset: string; state: string }[] }

export function LivePack({ health }: { health: Health }) {
  const [purpose, setPurpose] = useState('')
  const [pack, setPack] = useState<Pack | null>(null)
  const [busy, setBusy] = useState(false)
  const [verdict, setVerdict] = useState<{ what: string; v: Verdict } | null>(null)
  const make = async () => {
    setBusy(true); setVerdict(null)
    try { setPack(await api<Pack>('./api/pack', { purpose })) } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  const check = async (doc: unknown, what: string) => {
    try { setVerdict({ what, v: await api<Verdict>('./api/pack/verify', { pack: doc }) }) } catch (e) { toast.error((e as Error).message) }
  }
  const edited = () => {  // the same pack with one figure changed, as someone tidying a report might
    if (!pack) return
    const copy: Pack = JSON.parse(JSON.stringify(pack))
    const s = copy.payload.scans[0]; s.vulnerable_or_unknown = s.vulnerable_or_unknown > 0 ? s.vulnerable_or_unknown - 1 : 1
    check(copy, `an edited copy (${s.asset}: vulnerable uses changed to ${s.vulnerable_or_unknown})`)
  }
  const upload = async (file: File | undefined) => {
    if (!file) return
    if (file.size > 60_000) { toast.error('That file is too large to be a pack'); return }
    try { check(JSON.parse(await file.text()), file.name) } catch { toast.error('That file is not JSON') }
  }
  const download = async () => {
    if (!pack) return
    const done = await saveFile(`q-proof-evidence-pack-${pack.payload.generated.slice(0, 10)}.json`, JSON.stringify(pack, null, 2))
    if (done === 'saved') toast.success('Signed pack downloaded'); else toast.info(`Pack ${done}`)
  }
  const p = pack?.payload
  return <Panel title="Signed evidence pack" eyebrow={`LIVE ENGINE ${health.version} · ML-DSA-65`} action={<Badge tone="acid">ENGINE CONNECTED</Badge>}>
    <p className="panel-note">The engine lists the latest signed scan of each asset, with each scan's manifest hash, whether its signature verifies, its open findings and review state, and the NIST IR 8547 counts, then signs the list with ML-DSA-65 under this server's collector key. Anyone can then check that the pack is unchanged and came from this server. It is a record of evidence, not a certificate: it awards no level.</p>
    <div className="pack-form">
      <label className="form-label" htmlFor="pack-purpose">Purpose (optional)</label>
      <input id="pack-purpose" className="input" maxLength={120} value={purpose} placeholder="e.g. Quarterly board review" onChange={(e) => setPurpose(e.target.value)}/>
      <Button onClick={make} disabled={busy}><FileCheck2 size={16}/>{busy ? 'Signing…' : 'Build and sign pack'}</Button>
    </div>
    {p && pack && <>
      <div className="live-table pack-items" role="table" aria-label="Scans in the pack">
        <div className="live-row head" role="row"><span>Asset and scan</span><span>Findings</span><span>Review</span></div>
        {p.scans.map((s) => <div className="live-row" role="row" key={s.id}>
          <div><strong>{s.asset}</strong><code>{s.id} · {s.as_of} · manifest SHA-384 {s.manifest_sha384.slice(0, 16)}… · {s.signature_verified ? 'verifies' : 'DOES NOT VERIFY'}</code></div>
          <span>{s.open_findings} open · {s.vulnerable_or_unknown} vulnerable or unknown · {s.bands.Critical ?? 0} Critical</span>
          <span>{s.review ? `${s.review.reviewed ?? 0}/${s.review.total ?? 0} reviewed${s.review.signed ? ', signed' : ''}` : 'not reviewed'}</span></div>)}
      </div>
      <p className="panel-note">{p.ir8547.source}: {p.ir8547.deprecated_after_2030} uses deprecated after 2030 and disallowed after 2035, {p.ir8547.size_not_recorded} with the key size not recorded, {p.ir8547.already_disallowed} already disallowed.</p>
      <p className="panel-note">Signed {p.generated}{p.purpose ? ` for "${p.purpose}"` : ''} · {pack.signature.alg} · key {pack.signature.key_id} · signature {atob(pack.signature.value).length} bytes. Limits stated in the pack: {p.limitations.join(' ')}</p>
      <div className="pack-actions">
        <Button variant="secondary" onClick={download}>Download signed pack (JSON)</Button>
        <Button variant="secondary" onClick={() => check(pack, 'this pack')}>Verify this pack</Button>
        <Button variant="secondary" onClick={edited}>Verify an edited copy</Button>
      </div>
    </>}
    <label className="pack-upload"><span>Verify a pack file</span><input type="file" accept="application/json,.json" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = '' }}/></label>
    {verdict && <div className={verdict.v.ok ? 'pack-verdict ok-text' : 'pack-verdict bad-text'} role="status">
      <strong>{verdict.v.ok ? `Verified: ${verdict.what}` : `Refused: ${verdict.what}`}</strong>
      <span>{verdict.v.signature_ok ? `Signature verifies against this server's key ${verdict.v.key_id}.` : `Signature: ${verdict.v.problems.join('; ')} against this server's key ${verdict.v.key_id}.`}</span>
      <span>{verdict.v.signature_ok ? 'Scans it lists, against this server:' : 'Scans it names (the pack itself cannot be trusted), against this server:'}</span>
      {verdict.v.scans.map((s) => <span key={s.id}>· {s.asset} ({s.id}): {s.state}</span>)}
    </div>}
  </Panel>
}
