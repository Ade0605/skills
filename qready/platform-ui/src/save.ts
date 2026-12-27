// One way to hand the viewer a file. On a claude.ai page the frame may not download directly, so
// the `downloads` capability saves it (the viewer confirms); anywhere else a normal download runs.
type Downloads = { save: (r: { filename: string; data: Blob | string }) => Promise<{ status: string }> }
type Host = { use: (name: string) => Promise<unknown> }

let downloads: Promise<Downloads | null> | null = null
const host = () => (window as unknown as { claude?: Host }).claude

function capability(): Promise<Downloads | null> {
  if (!downloads) {
    const c = host()
    downloads = c?.use ? (c.use('downloads') as Promise<Downloads | null>).catch(() => null) : Promise.resolve(null)
  }
  return downloads
}
// Ask early, so a click does not wait for the platform's answer.
if (typeof window !== 'undefined') setTimeout(() => { if (host()) void capability() }, 0)

/** Resolves 'saved', or a short reason the file was not saved. */
export async function saveFile(filename: string, data: Blob | string): Promise<'saved' | string> {
  if (host()) {
    const d = await capability()
    if (!d) return 'downloads are not available in this view'
    try { await d.save({ filename, data }); return 'saved' } catch (e) {
      const code = (e as { code?: string }).code
      return code === 'declined' ? 'save cancelled' : `not saved (${code || 'unavailable'})`
    }
  }
  const blob = typeof data === 'string' ? new Blob([data], { type: 'application/json' }) : data
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a'); a.href = url; a.download = filename; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return 'saved'
}
