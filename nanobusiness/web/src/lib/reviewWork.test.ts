import { afterEach, describe, expect, it, vi } from 'vitest'
import { pinWork, pinMatches, readVersion, reviewKey, versionLink } from './reviewWork'

const work = { asset: 'ui', id: 'w', space: 's', seq: 2, revision: 8 }
afterEach(() => vi.unstubAllGlobals())

describe('submitted version', () => {
  it('loads the submitted work, not the latest draft or the BU revision', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ artifact: { id: 'w', current_version: 3 }, space_id: 's', versions: [{ seq: 3 }, { seq: 2 }] }))
      .mockResolvedValueOnce(new Response('version two', { headers: { 'Content-Type': 'text/html; charset=utf-8' } }))
    vi.stubGlobal('fetch', fetch)
    expect(await readVersion(work)).toBe('version two')
    expect(fetch.mock.calls[1][0]).toBe('/nanoartifacts/api/v1/artifacts/w/versions/2/raw')
    expect(versionLink(work)).toBe('/artifacts?work=w&seq=2')
    expect(versionLink({ ...work, seq: 0 })).toBeNull()
  })
  it('does not fall back after revocation, deletion or wrong space', async () => {
    for (const response of [new Response('', { status: 404 }), Response.json({ artifact: { id: 'w' }, space_id: 's', versions: [{ seq: 3 }] }), Response.json({ artifact: { id: 'w' }, space_id: 'other', versions: [{ seq: 2 }] })]) {
      const fetch = vi.fn().mockResolvedValue(response)
      vi.stubGlobal('fetch', fetch)
      await expect(readVersion(work)).rejects.toThrow()
      expect(fetch).toHaveBeenCalledTimes(1)
    }
  })
  it('invalidates preview when the task, round or submitted asset changes', () => {
    const snapshot = { task_id: 'run:A', round: 1, works: [work] }
    const key = reviewKey('a', snapshot)
    expect(reviewKey('b', snapshot)).not.toBe(key)
    expect(reviewKey('a', { ...snapshot, round: 2 })).not.toBe(key)
    expect(reviewKey('a', { ...snapshot, works: [{ ...work, revision: 9 }] })).not.toBe(key)
  })
})


it('keeps a copy of the pinned version; cannot approve across tasks, rounds or revisions', () => {
  const snapshot = { task_id: 'run:A', round: 1, works: [{ ...work }] }
  const pin = pinWork('run:A', 'Design', snapshot, snapshot.works[0])
  expect(pinMatches(pin, 'run:A', snapshot)).toBe(true)
  expect(pinMatches(pin, 'run:B', snapshot)).toBe(false)
  expect(pinMatches(pin, 'run:A', { ...snapshot, round: 2 })).toBe(false)
  snapshot.works[0].seq = 3
  expect(pin.work.seq).toBe(2)
  expect(pinMatches(pin, 'run:A', snapshot)).toBe(false)
  expect(pinMatches(pin, 'run:B', undefined)).toBe(false)
})
