// Supplier requests (qready/supplier_requests.py): a draft letter for each supplier the programme says needs
// action, written to the supplier, with the engine's internal action beside it. Drafts only: nothing is sent.
import { useEffect, useState } from 'react'
import { Mail } from 'lucide-react'
import { toast } from 'sonner'
import { Badge, Button, Panel } from './components/common'
import { api } from './engine'
import { saveFile } from './save'

type Req = { id: string; name: string; via: string | null; supplies: string[]; standing: string; internal_action: string; asks: string[]; letter: string }
type Requests = { date: string; register_as_of: string; reply_by: string | null; requests: Req[]; no_request: { id: string; name: string; why: string }[]; note: string }
const tone = (s: string) => s === 'non-compliant' ? 'critical' : s === 'meets' ? 'acid' : 'warn'
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const ahead = (days: number) => { const d = new Date(); d.setDate(d.getDate() + days); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

export function LiveRequests() {
  const [replyBy, setReplyBy] = useState(ahead(30))
  const [data, setData] = useState<Requests | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    api<Requests>(`./api/supply/requests${replyBy ? `?reply_by=${replyBy}` : ''}`).then((d) => { setData(d); setErr(null) }).catch((e) => setErr((e as Error).message))
  }, [replyBy])
  if (!data) return null
  const copy = async (r: Req) => {
    try { await navigator.clipboard.writeText(r.letter); toast.success(`Letter to ${r.name} copied`) } catch { toast.error('Copy is blocked here: use Download instead') }
  }
  const download = async (r: Req) => {
    const done = await saveFile(`pqc-request-${slug(r.name)}-${data.date}.txt`, r.letter)
    if (done === 'saved') toast.success(`Letter to ${r.name} downloaded`); else toast.info(`Letter ${done}`)
  }
  const all = async () => {
    const done = await saveFile(`pqc-supplier-requests-${data.date}.json`, JSON.stringify(data, null, 2))
    if (done === 'saved') toast.success('All drafts downloaded'); else toast.info(`Drafts ${done}`)
  }
  return <Panel title="Requests to suppliers" eyebrow={`LIVE ENGINE · ${data.requests.length} DRAFTS · REGISTER AS OF ${data.register_as_of}`} action={<Badge tone="acid"><Mail size={12}/> DRAFTS, NOT SENT</Badge>}>
    <p className="panel-note">One draft letter for each supplier with something to act on, written to the supplier. The first asks restate the engine's action for that supplier in their terms; the questions after are the same for every supplier. A sub-supplier's letter goes through the supplier above it. Nothing is sent: review each draft and send it yourself.</p>
    <div className="live-controls"><label className="form-label" htmlFor="reply-by">Reply by</label>
      <input id="reply-by" className="input" type="date" min={ahead(0)} max={ahead(365)} value={replyBy} onChange={(e) => setReplyBy(e.target.value)}/>
      <Button variant="secondary" onClick={all}>Download all drafts (JSON)</Button></div>
    {err && <p className="panel-note bad-text" role="alert">{err}. The drafts are hidden until the date is fixed.</p>}
    {!err && <div className="request-list">{data.requests.map((r) => <div className="request-item" key={r.id}>
      <div className="request-head">
        <div><strong>{r.name}</strong><small>{r.via ? `through ${r.via} · ` : ''}{r.supplies.join(', ')}</small></div>
        <Badge tone={tone(r.standing)}>{r.standing.toUpperCase()}</Badge>
      </div>
      <small className="request-internal">For you (not in the letter): {r.internal_action}</small>
      <ul>{r.asks.map((a) => <li key={a}>{a}</li>)}</ul>
      <div className="pack-actions">
        <button className="link-button" onClick={() => setOpen(open === r.id ? null : r.id)} aria-expanded={open === r.id}>{open === r.id ? 'Hide letter' : 'Show letter'}</button>
        <button className="link-button" onClick={() => copy(r)}>Copy letter</button>
        <button className="link-button" onClick={() => download(r)}>Download (.txt)</button>
      </div>
      {open === r.id && <pre className="request-letter">{r.letter}</pre>}
    </div>)}</div>}
    {data.no_request.length > 0 && <p className="panel-note">No request: {data.no_request.map((n) => `${n.name} (${n.why})`).join('; ')}.</p>}
  </Panel>
}
