// Migration progress on the live engine (qready/progress.py, as `qr progress` runs it): what changed
// between dated signed scans of one product, and a straight-line projection. Nothing is predicted here.
import { useCallback, useEffect, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { toast } from 'sonner'
import { Badge, Button, Panel } from './components/common'
import { api, type Health } from './engine'
import { isoDay } from './risk'

type Row = { id: string; band: string; algorithm: string; path: string }
type Step = { from: string; to: string; fixed: Row[]; new: Row[]; pq_added: Row[]; pq_removed: Row[]; changed: number; items_done: string[]; items_opened: string[] }
type View = { asset: string; inputs_sha384: string
  scans: { scan: string; as_of: string; findings: number; urgent: number; open_items: number; bands: Record<string, number>; manifest_sha384: string }[]
  steps: Step[]
  projection: { urgent_start: number; urgent_now: number; per_90_days: number; zero_on: string | null; target: string | null; on_track: boolean | null; needed_per_90_days: number | null; note: string } }
type Progress = { asset: string; assets: string[]; dates: string[]; view: View | null; note: string | null }

const DEMO_ASSET = 'Albion web edge (fictional)'

export function LiveProgress({ health }: { health: Health }) {
  const [assets, setAssets] = useState<string[]>([])
  const [asset, setAsset] = useState('')
  const [target, setTarget] = useState('')
  const [p, setP] = useState<Progress | null>(null)
  const [busy, setBusy] = useState(false)
  const [folder, setFolder] = useState(health.folders[0] || '')
  const [asOf, setAsOf] = useState(isoDay(new Date()))
  const [name, setName] = useState('')
  const today = isoDay(new Date())
  const load = useCallback(async (a: string, t: string) => {
    if (!a) return
    try { setP(await api<Progress>(`./api/progress?${new URLSearchParams({ asset: a, ...(t ? { target: t } : {}) })}`)) } catch (e) { toast.error((e as Error).message); setP(null) }
  }, [])
  const refresh = useCallback(async (prefer?: string) => {
    const t = await api<{ scans: { asset: string }[] }>('./api/timeline').catch(() => ({ scans: [] }))
    const list = [...new Set(t.scans.map((s) => s.asset))].sort()
    setAssets(list)
    const a = prefer && list.includes(prefer) ? prefer : list.includes(asset) ? asset : list[0] || ''
    setAsset(a); if (!name) setName(a)
    await load(a, target)
  }, [asset, load, name, target])
  useEffect(() => { refresh() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const scan = async (path: string, as: string, date: string) =>
    api('./api/scans', { path, asset: as, as_of: date, exposure: 'external', impact: 4 })
  const addScan = async () => {
    if (!name.trim() || !folder || !asOf || asOf > today) { toast.error('Give a product name, a folder and an as-of date no later than today'); return }
    setBusy(true)
    try { await scan(folder, name.trim(), asOf); await refresh(name.trim()) } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  const canDemo = health.folders.includes('web-edge') && health.folders.includes('web-edge-fixed')
  const demo = async () => {
    setBusy(true)
    try {
      const earlier = new Date(); earlier.setMonth(earlier.getMonth() - 3)
      await scan('web-edge', DEMO_ASSET, isoDay(earlier)); await scan('web-edge-fixed', DEMO_ASSET, today); await refresh(DEMO_ASSET)
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  const v = p?.view
  return <Panel title="Migration progress, from dated signed scans" eyebrow={`LIVE ENGINE ${health.version} · QR PROGRESS`} action={<Badge tone="acid">ENGINE CONNECTED</Badge>}>
    <p className="panel-note">What changed between signed scans of one product on different dates: findings fixed, new ones (regressions), post-quantum uses added or removed, and migration work items done. One scan per date counts, the newest of that day; CI gate scans are left out. Each scan is verified against this server's key first. A scan's as-of date is declared by whoever ran it, and is signed with it.</p>
    <div className="progress-pick">
      <label className="form-label" htmlFor="prog-asset">Product</label>
      <select id="prog-asset" className="select" value={asset} onChange={(e) => { setAsset(e.target.value); load(e.target.value, target) }}>{assets.length ? assets.map((a) => <option key={a}>{a}</option>) : <option value="">No scans yet</option>}</select>
      <label className="form-label" htmlFor="prog-target">Target date (optional)</label>
      <input id="prog-target" className="input" type="date" min={today} value={target} onChange={(e) => { setTarget(e.target.value); load(asset, e.target.value) }}/>
    </div>
    {p && !v && <p className="panel-note">{p.note} {p.dates.length ? `Dated so far: ${p.dates.join(', ')}.` : ''}</p>}
    {v && <>
      <div className="chart-box progress-chart" aria-label="Findings per scan">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={v.scans.map((s) => ({ date: s.as_of, 'Critical or High': s.urgent, 'Other findings': s.findings - s.urgent }))} margin={{ top: 12, right: 8, left: -20, bottom: 0 }}>
            <CartesianGrid stroke="#294037" vertical={false}/><XAxis dataKey="date" stroke="#8da399" tickLine={false} axisLine={false}/><YAxis allowDecimals={false} stroke="#8da399" tickLine={false} axisLine={false}/>
            <Tooltip contentStyle={{ background: '#13261f', border: '1px solid #355044', color: '#f2ecdc' }}/><Legend/>
            <Bar dataKey="Critical or High" stackId="a" fill="#ff7a59"/><Bar dataKey="Other findings" stackId="a" fill="#5d7a6c"/>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="live-table progress-steps" role="table" aria-label="Changes between scans">
        <div className="live-row head" role="row"><span>Between</span><span>What changed</span></div>
        {v.steps.map((s) => <div className="live-row" role="row" key={s.from + s.to}><span className="mono">{s.from} → {s.to}</span><div>
          <strong>{s.fixed.length} fixed · {s.new.length} new{s.pq_added.length ? ` · ${s.pq_added.length} post-quantum added` : ''}{s.pq_removed.length ? ` · ${s.pq_removed.length} post-quantum REMOVED` : ''}{s.changed ? ` · ${s.changed} moved (still there)` : ''}</strong>
          {s.fixed.length > 0 && <code>Fixed: {s.fixed.map((f) => `${f.algorithm} (${f.path})`).join('; ')}</code>}
          {s.new.length > 0 && <code className="bad-text">New: {s.new.map((f) => `${f.algorithm} (${f.path})`).join('; ')}</code>}
          {s.pq_added.length > 0 && <code>Post-quantum added: {s.pq_added.map((f) => `${f.algorithm} (${f.path})`).join('; ')}</code>}
          {s.items_done.length > 0 && <code>Work items done: {s.items_done.join('; ')}</code>}
        </div></div>)}
      </div>
      <p className={v.projection.on_track === false ? 'panel-note bad-text' : 'panel-note'}>Critical or High: {v.projection.urgent_start} → {v.projection.urgent_now} ({v.projection.per_90_days} fewer per 90 days). {v.projection.note}{v.projection.target ? ` Target ${v.projection.target}: ${v.projection.on_track ? 'on track' : 'not on track'}${v.projection.needed_per_90_days !== null ? `; it needs ${v.projection.needed_per_90_days} fewer per 90 days` : ''}.` : ''}</p>
      <p className="panel-note">Scans used: {v.scans.map((s) => `${s.scan} (${s.as_of})`).join(', ')}. Inputs SHA-384 {v.inputs_sha384.slice(0, 16)}…: the same scans give the same answer.</p>
    </>}
    <details className="progress-add"><summary>Add a dated scan</summary>
      <div className="progress-pick">
        <label className="form-label" htmlFor="prog-name">Product</label><input id="prog-name" className="input" maxLength={120} value={name} onChange={(e) => setName(e.target.value)}/>
        <label className="form-label" htmlFor="prog-folder">Folder</label><select id="prog-folder" className="select" value={folder} onChange={(e) => setFolder(e.target.value)}>{health.folders.map((f) => <option key={f}>{f}</option>)}</select>
        <label className="form-label" htmlFor="prog-asof">As of</label><input id="prog-asof" className="input" type="date" max={today} value={asOf} onChange={(e) => setAsOf(e.target.value)}/>
      </div>
      <div className="pack-actions"><Button variant="secondary" disabled={busy} onClick={addScan}>{busy ? 'Scanning…' : 'Scan and sign'}</Button>
        {canDemo && <Button variant="secondary" disabled={busy} onClick={demo}>Example: the web edge, last quarter and today</Button>}</div>
      {canDemo && <p className="panel-note">The example scans the web-edge folder dated three months ago and the web-edge-fixed folder dated today, both as {DEMO_ASSET}: the before and after of its migration.</p>}
    </details>
  </Panel>
}
