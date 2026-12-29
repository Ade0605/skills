// A reviewer's personal ML-DSA-65 signing key, made and kept in this browser. Only signatures and the
// public key leave it. Same format as the engine (qready.certify.sign_doc): a FIPS 204 ML-DSA-65 key
// from a 32-byte seed, signing the exact bytes the server returns; key id = "mldsa65:" + the first 16
// hex digits of SHA-384 over the raw public key.
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js'
import { sha384 } from '@noble/hashes/sha2.js'

const STORE = 'starrdam-reviewer-key-v1'
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
const unhex = (h: string) => Uint8Array.from(h.match(/../g) || [], (x) => parseInt(x, 16))
const b64 = (b: Uint8Array) => { let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s) }
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

export type ReviewerKey = { keyId: string; publicKey: string; created: string; saved: boolean; sign: (message: Uint8Array) => string }
let memory: { seed: string; created: string } | null = null  // if this browser will not store it

function load(): { seed: string; created: string } | null {
  try { const raw = localStorage.getItem(STORE); if (raw) return JSON.parse(raw) } catch { /* storage blocked */ }
  return memory
}

function open(stored: { seed: string; created: string }, saved: boolean): ReviewerKey {
  const { publicKey, secretKey } = ml_dsa65.keygen(unhex(stored.seed))
  return { keyId: `mldsa65:${hex(sha384(publicKey)).slice(0, 16)}`, publicKey: b64(publicKey), created: stored.created, saved,
    sign: (message) => b64(ml_dsa65.sign(message, secretKey)) }
}

export function existingKey(): ReviewerKey | null {
  const s = load()
  return s && /^[0-9a-f]{64}$/.test(s.seed) ? open(s, s !== memory) : null
}

export function createKey(): ReviewerKey {
  const seed = crypto.getRandomValues(new Uint8Array(32))
  const stored = { seed: hex(seed), created: new Date().toISOString().slice(0, 10) }
  try { localStorage.setItem(STORE, JSON.stringify(stored)); memory = null; return open(stored, true) } catch {
    memory = stored; return open(stored, false)
  }
}

export function forgetKey() {
  memory = null
  try { localStorage.removeItem(STORE) } catch { /* nothing stored */ }
}

export type Payload = { signer: string; role: 'reviewer' | 'checker'; date: string; scan_bundle_id: string; scan_manifest_sha384: string; sheet_sha384: string; decided: string[]; type: string }
export type Signoff = { payload: Payload; signature: { alg: string; role: string; key_id: string; public_key: string; value: string } }

// sorted keys at every level, every key kept: to compare what is signed with what is shown
const canonical = (v: unknown): string => Array.isArray(v) ? `[${v.map(canonical).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(',')}}`
  : JSON.stringify(v)

/** Sign the exact bytes the server sent, after checking they are the payload shown to the signer. */
export function signoff(key: ReviewerKey, got: { payload: Payload; message: string; alg: string }): Signoff {
  const message = unb64(got.message)
  if (canonical(JSON.parse(new TextDecoder().decode(message))) !== canonical(got.payload)) throw new Error('the bytes to sign do not match the payload shown')
  return { payload: got.payload, signature: { alg: got.alg, role: got.payload.role, key_id: key.keyId, public_key: key.publicKey, value: key.sign(message) } }
}

export type Signature = { alg: string; role: string; key_id: string; public_key: string; value: string }

/** Sign the server's exact bytes for a payload in the given role, after checking they decode to the payload shown. */
export function signFor(key: ReviewerKey, got: { payload: unknown; message: string; alg: string }, role: string): Signature {
  const message = unb64(got.message)
  if (canonical(JSON.parse(new TextDecoder().decode(message))) !== canonical(got.payload)) throw new Error('the bytes to sign do not match the payload shown')
  return { alg: got.alg, role, key_id: key.keyId, public_key: key.publicKey, value: key.sign(message) }
}
