// Live connection to the Q-Ready engine (`qr serve`). On a static host there is no API, so the
// demo stays on its synthetic data; served by `qr serve`, Q-Scan and Q-Lab run for real.
/* eslint-disable react-refresh/only-export-components -- the hook, API helper and panels share one module, as DemoContext does */
import { useEffect, useState } from 'react'
import { Check, ExternalLink, FlaskConical, Play, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { Badge, Button, Panel } from './components/common'

export type Health = { ok: true; version: string; model_version: string; folders: string[]; public: boolean; scans: number; supply?: boolean }

export type LabCell = {
  kex: string; kex_kind: string; cert: string; cert_label: string; cert_bytes: number; error?: string
  client_hello_bytes: number; client_hello_segments: number; client_hello_segments_ts?: number
  server_bytes: number; handshake_ms_median: number; handshake_ms_p95: number
}
export type LabResult = { openssl: string; measured_at: string; rounds: number; mss: number; mss_timestamps?: number; cells: LabCell[] }
export type LabRun = { bundle_id: string; key_id: string; verified: boolean; result: LabResult }

let healthPromise: Promise<Health | null> | null = null

export function getHealth(): Promise<Health | null> {
  if (!healthPromise) {
    healthPromise = (async () => {
      if (!/^https?:$/.test(location.protocol)) return null
      try {
        const r = await fetch('./api/health', { headers: { Accept: 'application/json' } })
        if (!r.ok || !(r.headers.get('content-type') || '').includes('json')) return null
        const h = await r.json()
        return h && h.ok === true ? h as Health : null
      } catch { return null }
    })()
  }
  return healthPromise
}

export function useEngine() {
  const [health, setHealth] = useState<Health | null>(null)
  useEffect(() => { let live = true; getHealth().then((h) => { if (live) setHealth(h) }); return () => { live = false } }, [])
  return health
}

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(path, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error((j as { error?: string }).error || `HTTP ${r.status}`)
  return j as T
}

const num = (n: number) => n.toLocaleString('en-GB')

/* ---------------- Q-Scan ---------------- */
type ScanSummary = { id: string; asset: string; as_of: string; bundle_id: string; key_id: string; findings: number; vulnerable: number; verified: boolean; bands: Record<'Critical' | 'High' | 'Medium' | 'Low', number>; skipped?: { path: string; reason: string }[] }
type ScanItem = { id: string; label: string; band: string; path: string | null; line: number | null; confidence: string; dismissed: boolean; scores: { central: number } }
type ScanDetail = ScanSummary & { items: ScanItem[] }

const tone = (band: string) => band === 'Critical' ? 'critical' : band === 'High' || band === 'Medium' ? 'warn' : 'good'

export function LiveScan({ health }: { health: Health }) {
  const [folder, setFolder] = useState(health.folders[0] || '')
  const [busy, setBusy] = useState(false)
  const [detail, setDetail] = useState<ScanDetail | null>(null)
  const run = async () => {
    setBusy(true)
    try {
      const made = await api<ScanSummary>('./api/scans', { path: folder, asset: `Albion ${folder.replace(/-/g, ' ')} (fictional)`, exposure: 'external', impact: 4 })
      setDetail(await api<ScanDetail>(`./api/scans/${encodeURIComponent(made.id)}`))
      toast.success(`Signed scan ${made.id}: ${made.findings} findings`)
    } catch (e) { toast.error(`Scan refused: ${(e as Error).message}`) } finally { setBusy(false) }
  }
  const base = detail ? `./api/scans/${encodeURIComponent(detail.id)}` : ''
  const rows = detail ? detail.items.filter((i) => !i.dismissed).slice(0, 12) : []
  return <Panel title="Scan real files with the Q-Ready engine" eyebrow={`LIVE ENGINE · RISK MODEL ${health.model_version}`} action={<Badge tone="acid">ENGINE CONNECTED</Badge>}>
    <p className="panel-note">The register above is illustrative. This panel runs the real scanner on {health.public ? 'a fictional sample estate' : 'folders under the scan root'} and signs the result with ML-DSA-65.</p>
    <div className="live-controls">
      <label className="form-label" htmlFor="live-folder">Folder</label>
      <select id="live-folder" className="select" value={folder} onChange={(e) => setFolder(e.target.value)}>{health.folders.map((f) => <option key={f}>{f}</option>)}</select>
      <Button onClick={run} disabled={busy || !folder}><Play size={16}/>{busy ? 'Scanning…' : 'Run real scan'}</Button>
    </div>
    {detail && <>
      <div className="live-bands">{(['Critical', 'High', 'Medium', 'Low'] as const).map((b) => <div key={b}><strong>{detail.bands[b]}</strong><Badge tone={tone(b)}>{b}</Badge></div>)}</div>
      <p className="panel-note">{detail.vulnerable} of {detail.findings} findings are quantum-broken or of unknown status. Bundle {detail.bundle_id}, signed with {detail.key_id}: {detail.verified ? <strong className="ok-text"><Check size={13}/> signature and hashes verify</strong> : <strong className="bad-text">does not verify</strong>}.</p>
      <div className="live-links">{[['report', 'Report (PDF)'], ['cbom', 'CBOM (CycloneDX)'], ['plan', 'Migration plan'], ['manifest', 'Signed manifest']].map(([k, label]) => <a key={k} href={`${base}/${k}`} target="_blank" rel="noreferrer">{label}<ExternalLink size={13}/></a>)}</div>
      <div className="live-table" role="table" aria-label="Scan findings">
        <div className="live-row head" role="row"><span>Band</span><span>Finding</span><span>Where</span><span>Score, 2033</span></div>
        {rows.map((r) => <div className="live-row" role="row" key={r.id}><span><Badge tone={tone(r.band)}>{r.band}</Badge></span><strong>{r.label}</strong><code>{r.path}{r.line ? `:${r.line}` : ''}</code><span className="mono">{r.scores.central.toFixed(2)}</span></div>)}
      </div>
      {detail.findings > rows.length && <p className="panel-note">Showing {rows.length} of {detail.findings}; the report and CBOM hold all of them.</p>}
      {detail.skipped && detail.skipped.length > 0 && <p className="panel-note" data-testid="not-scanned"><strong>Not scanned:</strong> {detail.skipped.slice(0, 8).map((s, i) => <span key={s.path}>{i > 0 && '; '}<code>{s.path}</code> ({s.reason})</span>)}{detail.skipped.length > 8 && `; and ${detail.skipped.length - 8} more, listed in the signed manifest`}. Findings inside these are not in this scan.</p>}
    </>}
  </Panel>
}

/* ---------------- Q-Lab ---------------- */
// A real run on OpenSSL 3.5.9, kept so the static demo shows measured numbers, not invented ones.
export const REFERENCE_LAB: { openssl: string; cells: Record<string, { hello: number; server: number; ms: number }> } = {
  openssl: 'OpenSSL 3.5.9, loopback, 40 handshakes',
  cells: {
    'X25519/ecdsa': { hello: 217, server: 679, ms: 1.35 },
    'X25519MLKEM768/ecdsa': { hello: 1393, server: 1765, ms: 1.64 },
    'MLKEM768/mldsa65': { hello: 1361, server: 10098, ms: 2.43 },
  },
}

export function LiveLab({ health, onResult }: { health: Health; onResult: (r: LabRun) => void }) {
  const [busy, setBusy] = useState(false)
  const [run, setRun] = useState<LabRun | null>(null)
  useEffect(() => { api<LabRun | null>('./api/lab').then((r) => { if (r) { setRun(r); onResult(r) } }).catch(() => {}) }, [onResult])
  const go = async () => {
    setBusy(true)
    try { const r = await api<LabRun>('./api/lab', { rounds: 20 }); setRun(r); onResult(r); toast.success('Q-Lab run signed and added') }
    catch (e) { toast.error(`Lab refused: ${(e as Error).message}`) } finally { setBusy(false) }
  }
  const r = run?.result
  const base = r?.cells.find((c) => c.kex === 'X25519' && c.cert === 'ecdsa' && !c.error)
  const segs = (c: { client_hello_segments: number; client_hello_segments_ts?: number }) => {
    const a = c.client_hello_segments, t = c.client_hello_segments_ts ?? a
    return a === t ? `${a} segment${a > 1 ? 's' : ''}` : `${a} segment${a > 1 ? 's' : ''}, ${t} with timestamps`
  }
  return <Panel title="Real handshakes on this server" eyebrow={`LIVE Q-LAB · ENGINE ${health.version}`} action={<Button onClick={go} disabled={busy}><FlaskConical size={16}/>{busy ? 'Running…' : 'Run Q-Lab'}</Button>}>
    <p className="panel-note">Three key exchanges against three certificate types, using this server's OpenSSL. Bytes are read from the wire. Times are over loopback, so they show computing cost only, with no network delay.</p>
    {r ? <>
      <div className="live-table lab" role="table" aria-label="Q-Lab results">
        <div className="live-row head" role="row"><span>Key exchange</span><span>Certificate</span><span>ClientHello</span><span>Server sent</span><span>Median</span></div>
        {r.cells.map((c) => c.error
          ? <div className="live-row" role="row" key={`${c.kex}-${c.cert}`}><strong>{c.kex}</strong><span>{c.cert_label}</span><span className="bad-text">Failed: {c.error}</span><span/><span/></div>
          : <div className="live-row" role="row" key={`${c.kex}-${c.cert}`}><span><strong>{c.kex}</strong><small>{c.kex_kind}</small></span><span>{c.cert_label}<small>{num(c.cert_bytes)} B certificate</small></span><span>{num(c.client_hello_bytes)} B<small>{segs(c)}</small></span><span>{num(c.server_bytes)} B<small>{base ? (c === base ? 'baseline' : `+${num(c.server_bytes - base.server_bytes)} B`) : ''}</small></span><span className="mono">{c.handshake_ms_median.toFixed(2)} ms</span></div>)}
      </div>
      <p className="panel-note">{r.openssl} · {r.rounds} handshakes per cell · measured {r.measured_at.replace('T', ' ').replace('+00:00', ' UTC')}. A TCP segment carries {num(r.mss)} bytes, or {num(r.mss_timestamps ?? 1448)} with TCP timestamps, which Linux turns on by default. Result {run!.bundle_id}, signed with {run!.key_id}: {run!.verified ? <strong className="ok-text"><ShieldCheck size={13}/> verifies</strong> : <strong className="bad-text">does not verify</strong>}.</p>
    </> : <p className="panel-note">No run yet on this server. Run Q-Lab to measure.</p>}
  </Panel>
}
