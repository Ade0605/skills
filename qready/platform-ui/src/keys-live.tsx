// The estate's keys (qready/key_inventory.py): every key in the latest scans, matched across assets and
// formats by the SHA-256 of its SubjectPublicKeyInfo. Shared and exposed keys come first.
import { useEffect, useState } from 'react'
import { KeyRound } from 'lucide-react'
import { Badge, Panel } from './components/common'
import { api } from './engine'

type Use = { asset: string; path: string; line: number | null; kind: string; private: boolean; expires: string | null }
type Key = { key_id: string; algorithm: string; quantum_status: string; uses: Use[]; assets: string[]; formats: string[]; shared: boolean; private_exposed: boolean; latest_expiry: string | null }
type Inventory = { keys: Key[]; unidentified: (Use & { algorithm: string })[]; assets: number; limits: string[]
  totals: { keys: number; quantum_vulnerable: number; shared_between_assets: number; in_more_than_one_format: number; private_exposed: number; uses: number; unidentified_uses: number } }

const SHOWN = 12

function download(inv: Inventory) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(inv, null, 2)], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = 'key-inventory.json'
  a.click()
  URL.revokeObjectURL(url)
}

export function LiveKeys() {
  const [inv, setInv] = useState<Inventory | null>(null)
  const [all, setAll] = useState(false)
  useEffect(() => { api<Inventory>('./api/keys').then(setInv).catch(() => setInv(null)) }, [])
  if (!inv) return null
  const t = inv.totals
  const rows = all ? inv.keys : inv.keys.slice(0, SHOWN)
  return <Panel title="Key inventory" eyebrow={`LIVE ENGINE · ${t.keys} KEY${t.keys === 1 ? '' : 'S'} ACROSS ${inv.assets} ASSET${inv.assets === 1 ? '' : 'S'}`} action={<Badge tone={t.private_exposed || t.shared_between_assets ? 'warn' : 'acid'}><KeyRound size={12}/> {t.shared_between_assets} SHARED · {t.private_exposed} EXPOSED</Badge>}>
    <p className="panel-note">Every certificate, SSH, JSON Web Key, OpenPGP and firmware key in the latest scans, matched by its public key, so one key found in several places and formats is one row. A key shared by several assets is reached by one compromise, and they all have to move together when it is replaced.</p>
    <div className="metric-strip cert-metrics">
      <div><strong>{t.quantum_vulnerable}</strong><span>quantum-vulnerable, of {t.keys}</span></div>
      <div><strong>{t.shared_between_assets}</strong><span>used by more than one asset</span></div>
      <div><strong>{t.in_more_than_one_format}</strong><span>found in more than one format</span></div>
      <div><strong>{t.private_exposed}</strong><span>private part found in a file</span></div>
    </div>
    {rows.length > 0 ? <div className="live-table keys-table" role="table" aria-label="Keys">
      <div className="live-row head" role="row"><span>Key</span><span>Where</span><span>Status</span></div>
      {rows.map((k) => <div className="live-row" role="row" key={k.key_id}>
        <div><strong>{k.algorithm}</strong><small title={k.key_id}>{k.key_id.slice(0, 23)}…</small></div>
        <div>{k.uses.map((u, i) => <small key={i}>{u.asset} · {u.path}{u.line ? `:${u.line}` : ''} · {u.kind}{u.expires ? ` · expires ${u.expires}` : ''}</small>)}</div>
        <div>
          {k.private_exposed && <Badge tone="critical">PRIVATE PART EXPOSED</Badge>}
          {k.shared && <Badge tone="warn">{k.assets.length} ASSETS</Badge>}
          {k.formats.length > 1 && <Badge tone="info">{k.formats.length} FORMATS</Badge>}
          <Badge tone={k.quantum_status === 'broken' ? 'warn' : 'acid'}>{k.quantum_status === 'broken' ? 'QUANTUM-VULNERABLE' : k.quantum_status.toUpperCase()}</Badge>
        </div>
      </div>)}
    </div> : <p className="panel-note">No keys in the latest scans on this server.</p>}
    <div className="pack-actions">
      {inv.keys.length > SHOWN && <button className="link-button" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${inv.keys.length}`}</button>}
      <button className="link-button" onClick={() => download(inv)}>Download JSON</button>
    </div>
    {t.unidentified_uses > 0 && <p className="panel-note">{t.unidentified_uses} key use{t.unidentified_uses === 1 ? '' : 's'} could not be matched by public key (see the limits below), and {t.unidentified_uses === 1 ? 'is' : 'are'} in the download.</p>}
    <p className="panel-note">{inv.limits.join(' ')}</p>
  </Panel>
}
