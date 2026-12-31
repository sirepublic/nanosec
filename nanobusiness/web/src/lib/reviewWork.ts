import { authorizedFetch } from './fetch'

export type ReviewWork = { asset: string; revision: number; space: string; id: string; seq: number }
export type ReviewSnapshot = { task_id: string; round: number; works: ReviewWork[] | null }

export function versionLink(work: ReviewWork) {
  if (!work.space.trim() || !work.id.trim() || !Number.isSafeInteger(work.seq) || work.seq <= 0) return null
  return `/artifacts?work=${encodeURIComponent(work.id)}&seq=${work.seq}`
}

export function reviewKey(taskId: string, snapshot?: ReviewSnapshot) {
  return JSON.stringify([taskId, snapshot?.task_id, snapshot?.round, snapshot?.works ?? []])
}

// Fetch the exact bytes through the library API. Never substitute current_version.
export async function readVersion(work: ReviewWork, signal?: AbortSignal) {
  if (!versionLink(work)) throw new Error('unversioned')
  const base = `/nanoartifacts/api/v1/artifacts/${encodeURIComponent(work.id)}`
  const opts = { signal, cache: 'no-store' as const, redirect: 'error' as const }
  const response = await authorizedFetch(base, opts)
  if (!response.ok) throw new Error('unavailable')
  const detail = await response.json() as { space_id?: string; artifact?: { id?: string }; versions?: { seq: number }[] }
  if (detail.artifact?.id !== work.id || detail.space_id !== work.space || !detail.versions?.some((v) => v.seq === work.seq)) throw new Error('mismatch')
  const body = await authorizedFetch(`${base}/versions/${work.seq}/raw`, opts)
  if (!body.ok || body.headers.get('content-type')?.split(';')[0] !== 'text/html') throw new Error('missing')
  return body.text()
}

export type PinnedWork = {
  taskId: string
  title: string
  identity: string
  work: ReviewWork
}

export function pinWork(taskId: string, title: string, snapshot: ReviewSnapshot, work: ReviewWork): PinnedWork {
  return { taskId, title, identity: reviewKey(taskId, snapshot), work: { ...work } }
}

export function pinMatches(pin: PinnedWork, taskId: string, snapshot?: ReviewSnapshot) {
  return pin.taskId === taskId && pin.identity === reviewKey(taskId, snapshot)
}
