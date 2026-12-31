import { describe, expect, it } from 'vitest'
import { batchPayload, deliveryBrief, scopeText } from './batchLaunch'
import { batchActions } from './todoData'
import type { ApiBatch, ApiTodo } from './todoApi'
const members = [{ id: 't1', number: 108, rev: 4, title: 'Search', problem: 'Keep search visible', details: 'Desktop' }, { id: 't2', number: 109, rev: 2, title: 'Preview', problem: 'Fix refresh' }] as ApiTodo[]
const batch: ApiBatch = { id: 'b', name: 'scope', state: 'open', org_id: 'org', bu_id: 'site', rev: 7, members }
describe('batch delivery', () => {
 it('separates concise description and editable source contents', () => { expect(deliveryBrief(batch)).toBe('#108 Search\n#109 Preview'); expect(scopeText(members)).toBe('#108 Search\nKeep search visible\nDesktop\n\n#109 Preview\nFix refresh'); expect(scopeText([{ ...members[0], restricted: true }])).toBe('') })
 it('freezes the exact members and their revisions', () => { const bindings = { request: { asset: 'request', read: { type: 'inline' as const, text: 'edited' } } }; expect(batchPayload(batch, members, 'delivery', { project_name: 'demo' }, bindings)).toEqual({ workflow_id: 'delivery', parameters: { project_name: 'demo' }, bindings, expected_rev: 7, member_revs: { t1: 4, t2: 2 } }) })
 it('does not restart running batches', () => { expect(batchActions(batch)).toContain('start'); expect(batchActions({ ...batch, state: 'running' })).not.toContain('start') })
})

it('does not copy a restricted member into a mixed batch brief', () => {
  expect(scopeText([members[0], { ...members[1], restricted: true }])).toBe('')
})
