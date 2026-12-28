// The calls behind signed review sign-off (signoff-live.tsx), and the browser's signing key as React state.
import { useState } from 'react'
import { api } from './engine'
import { createKey, existingKey, forgetKey, signoff, type Payload, type ReviewerKey } from './reviewer-key'

export type DraftState = { id: string; scan: string; asset: string; created: string; sheet_sha384: string; decisions: number; reviewers: string[]; signers: { name: string; role: string; key_id: string; date: string }[]; two_person: { required: number; met: number }; problems: string[]; ready: boolean }
export type DraftItem = { id: string; decision: string; exposure: string; note: string; reviewer: string; band: string | null; label: string | null; path: string | null }
export type Prepared = { payload: Payload; message: string; alg: string }
export type Made = { id: string }

const enc = encodeURIComponent

/** Create a draft for these decisions, sign it as their reviewer, and apply it if nobody else must sign. */
export async function signAndSubmit(scan: string, reviewer: string, decisions: { id: string; decision: string; note: string }[], key: ReviewerKey): Promise<{ draft: DraftState; made: Made | null }> {
  const draft = await api<DraftState>(`./api/scans/${enc(scan)}/drafts`, { reviewer, decisions })
  const prepared = await api<Prepared>(`./api/drafts/${draft.id}/payload`, { name: reviewer, role: 'reviewer' })
  const state = await api<DraftState>(`./api/drafts/${draft.id}/signoffs`, { signoff: signoff(key, prepared) })
  if (!state.ready) return { draft: state, made: null }
  return { draft: state, made: await api<Made>(`./api/drafts/${draft.id}/apply`, {}) }
}

export function useReviewerKey() {
  const [key, setKey] = useState<ReviewerKey | null>(() => existingKey())
  return { key, create: () => setKey(createKey()), forget: () => { forgetKey(); setKey(null) } }
}

