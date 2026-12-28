// Q-Device on the live engine: a real binary scan of a firmware update package, its migration order,
// and a real ML-DSA-65 update signature checked next to RSA-2048. Nothing here runs on a device.
import { useState } from 'react'
import { Check, Cpu, ExternalLink, KeyRound, Play, X } from 'lucide-react'
import { toast } from 'sonner'
import { Badge, Button, Panel } from './components/common'
import { api, type Health } from './engine'

type Signed = { file: string; bytes: number; sha384: string; algorithm: string; signature_bytes: number; public_key_bytes: number; verified: boolean; changed_rejected: boolean; rsa2048: { signature_bytes: number; public_key_bytes: number } }
type PlanItem = { label: string; stream: string; band: string; phase: string; needs: string[]; count: number }
type Binary = { path: string; bytes: number; unpacked: number; complete: boolean }
type DeviceRun = { id: string; bundle_id: string; key_id: string; verified: boolean; findings: number; bands: Record<string, number>; binaries: Binary[]; plan: PlanItem[]; update_signing: Signed[]; update_key_id: string }

const STREAM: Record<string, string> = { 'rotate-key': 'rotate exposed key', library: 'library', 'trust-anchor': 'trust anchor', protocol: 'protocol', code: 'code', firmware: 'firmware', investigate: 'investigate' }
const tone = (band: string) => band === 'Critical' ? 'critical' : band === 'High' || band === 'Medium' ? 'warn' : 'good'
const kb = (n: number) => n >= 1024 ? `${(n / 1024).toFixed(1)} KB` : `${n} B`

// It does not mark the illustrative trust chain verified: no TPM or secure boot is involved here.
export function LiveDevice({ health }: { health: Health }) {
  const [folder, setFolder] = useState(health.folders.find((f) => /firmware/i.test(f)) || health.folders[0] || '')
  const [busy, setBusy] = useState(false)
  const [run, setRun] = useState<DeviceRun | null>(null)
  const go = async () => {
    setBusy(true)
    try {
      const r = await api<DeviceRun>('./api/device', { path: folder })
      setRun(r)
      toast.success(`Firmware scanned and update signed: ${r.id}`)
    } catch (e) { toast.error(`Device run refused: ${(e as Error).message}`) } finally { setBusy(false) }
  }
  const order = run ? run.plan : []
  return <Panel title="Scan real firmware and sign an update with ML-DSA-65" eyebrow={`LIVE ENGINE · RISK MODEL ${health.model_version}`} action={<Badge tone="acid">ENGINE CONNECTED</Badge>}>
    <p className="panel-note">The node above is illustrative. This panel runs the engine's binary scanner on a firmware update package ({health.public ? 'a fictional sample' : 'a folder under the scan root'}), then signs the package with a real ML-DSA-65 key on this server and checks the signature.</p>
    <div className="live-controls">
      <label className="form-label" htmlFor="device-folder">Firmware folder</label>
      <select id="device-folder" className="select" value={folder} onChange={(e) => setFolder(e.target.value)}>{health.folders.map((f) => <option key={f}>{f}</option>)}</select>
      <Button onClick={go} disabled={busy || !folder}><Play size={16}/>{busy ? 'Scanning…' : 'Scan and sign'}</Button>
    </div>
    {run && <>
      <h3 className="live-sub"><Cpu size={15}/> What the scanner opened</h3>
      {run.binaries.length ? <ul className="device-bins">{run.binaries.map((b) => <li key={b.path}><code>{b.path}</code> · {kb(b.bytes)} · {b.unpacked} part{b.unpacked === 1 ? '' : 's'} unpacked{b.complete ? '' : ' · some content could not be opened, so the plan says to investigate it'}</li>)}</ul> : <p className="panel-note">No binaries in this folder; it was scanned as source.</p>}
      <div className="live-bands">{(['Critical', 'High', 'Medium', 'Low'] as const).map((b) => <div key={b}><strong>{run.bands[b] ?? 0}</strong><Badge tone={tone(b)}>{b}</Badge></div>)}</div>
      <p className="panel-note">{run.findings} findings in bundle {run.bundle_id}, signed with {run.key_id}: {run.verified ? <strong className="ok-text"><Check size={13}/> verifies</strong> : <strong className="bad-text">does not verify</strong>}.</p>
      <h3 className="live-sub">Migration order for this device</h3>
      <ol className="device-order">{order.map((p, i) => <li key={`${p.label}-${p.stream}-${i}`}><Badge tone={tone(p.band)}>{p.band}</Badge> <strong>{p.label}</strong> <span>({STREAM[p.stream] || p.stream})</span>{p.needs.length > 0 && <small>after {p.needs.join('; ')}</small>}</li>)}</ol>
      <h3 className="live-sub"><KeyRound size={15}/> Post-quantum update signature</h3>
      {run.update_signing.length ? run.update_signing.map((s) => <div className="device-sig" key={s.file}>
        <p><code>{s.file}</code> · {kb(s.bytes)} · SHA-384 <code>{s.sha384.slice(0, 24)}…</code></p>
        <div className="live-table" role="table" aria-label="Update signature sizes">
          <div className="live-row head" role="row"><span>Scheme</span><span>Signature</span><span>Public key</span><span>Checked</span></div>
          <div className="live-row" role="row"><strong>ML-DSA-65</strong><span className="mono">{s.signature_bytes.toLocaleString('en-GB')} B</span><span className="mono">{s.public_key_bytes.toLocaleString('en-GB')} B</span><span>{s.verified ? <strong className="ok-text"><Check size={13}/> verifies</strong> : <strong className="bad-text">fails</strong>}</span></div>
          <div className="live-row" role="row"><strong>RSA-2048, for size</strong><span className="mono">{s.rsa2048.signature_bytes} B</span><span className="mono">{s.rsa2048.public_key_bytes} B</span><span>broken by a quantum computer</span></div>
        </div>
        <p className="panel-note">{s.changed_rejected ? <><strong className="ok-text"><Check size={13}/> A one-bit change to the image digest is refused.</strong> </> : <><strong className="bad-text"><X size={13}/> A changed digest was not refused.</strong> </>}Signed with update key {run.update_key_id}. The signature covers a small manifest (name, size, SHA-384), as update systems usually sign. A device can check it only once its bootloader trusts a post-quantum update key, delivered by an update still signed the old way; that is why the plan puts the update-signing key first.</p>
      </div>) : <p className="panel-note">No update file (.zip, .img, .bin, .fw, .hex) at the top of this folder, so nothing was signed.</p>}
      <div className="live-links">{[['report', 'Report (PDF)'], ['plan', 'Migration plan (JSON)'], ['cbom', 'CBOM (CycloneDX)']].map(([k, label]) => <a key={k} href={`./api/scans/${encodeURIComponent(run.id)}/${k}`} target="_blank" rel="noreferrer">{label}<ExternalLink size={13}/></a>)}</div>
    </>}
  </Panel>
}
