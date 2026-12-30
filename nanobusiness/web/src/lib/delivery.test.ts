import { describe, expect, it } from 'vitest'
import { deliveryHistory, resultRows, type DeliveryScope } from './delivery'
import { toTaskView, type ApiTaskDetail } from './buData'
import type { ApiChange } from './todoApi'
const scope: DeliveryScope = { batch_id: 'b', goal: 'accepted on dev', members: [{ id: 'a', number: 1 }, { id: 'b', number: 2 }] }
const good = { result: 'delivered' as const, evidence: ' AC-1 passed ' }
const left = { result: 'remaining' as const, evidence: 'AC-2 failed' }
const entry = (seq: number, id: string, result: 'delivered' | 'remaining'): ApiChange => ({ seq, kind: 'batch', action: 'settle', actor: 'engine', at: `time-${seq}`, detail: { batch_id: 'b', instance_id: id, workflow_id: 'flow', task_id: `${id}:final`, result, evidence: `proof-${id}` } })
describe('per-todo delivery', () => {
 it('requires a result and evidence for every scoped member in frozen order', () => { expect(resultRows(scope, {})).toBeNull(); expect(resultRows(scope, { a: good, b: { ...left, evidence: ' ' } })).toBeNull(); expect(resultRows(scope, { a: good, b: { evidence: 'x' } })).toBeNull(); expect(resultRows(scope, { a: good, b: left })).toEqual([{ todo_id: 'a', result: 'delivered', evidence: 'AC-1 passed' }, { todo_id: 'b', ...left }]) })
 it('maps task scope and results', () => { const detail: ApiTaskDetail = { task: { id: 'wf:final', workflow_id: 'wf', task_key: 'final', state: 'completed', attempts: 1, updated_at: '', delivery_results: [{ todo_id: 'a', ...good }, { todo_id: 'b', ...left }] }, workflow: { id: 'wf', bu_id: 'bu', workflow_id: 'flow', state: 'completed', started_at: '', delivery_scope: scope }, delivery_outcomes: ['done'] }; const view = toTaskView(detail); expect(view.deliveryScope).toEqual(scope); expect(view.deliveryOutcomes).toEqual(['done']); expect(view.deliveryResults?.[1].result).toBe('remaining'); expect(toTaskView({ ...detail, task: { ...detail.task, covered_todos: ['a'] } }).coveredTodos).toEqual(['a']) })
 it('retains distinct attempts and ignores unlinked prose', () => { const history = deliveryHistory([entry(5, 'wf2', 'delivered'), { seq: 4, kind: 'batch', action: 'start', actor: 'u', at: 't4', detail: { batch_id: 'b', instance_id: 'wf2', workflow_id: 'flow' } }, entry(3, 'wf1', 'remaining'), { seq: 2, kind: 'batch', action: 'start', actor: 'u', at: 't2', detail: { batch_id: 'b', instance_id: 'wf1', workflow_id: 'flow' } }]); expect(history).toHaveLength(2); expect(history[0]).toMatchObject({ instance: 'wf2', task: 'wf2:final', result: 'delivered' }); expect(history[1]).toMatchObject({ instance: 'wf1', result: 'remaining', evidence: 'proof-wf1' }); expect(deliveryHistory([{ seq: 1, kind: 'batch', action: 'close', actor: 'u', at: 't', reason: 'wf_fake', detail: {} }])).toEqual([]) })
})

it('joins a legacy settlement to its start only through the batch ID', () => {
  const settle: ApiChange = { seq: 2, kind: 'batch', action: 'settle', actor: 'engine', at: 'end', to: 'done', detail: { batch_id: 'old' } }
  const start: ApiChange = { seq: 1, kind: 'batch', action: 'start', actor: 'u', at: 'start', detail: { batch_id: 'old', instance_id: 'wf1' } }
  expect(deliveryHistory([settle, start])).toMatchObject([{ instance: 'wf1', result: 'completed', started: 'start', ended: 'end' }])
  expect(deliveryHistory([settle])).toEqual([])
})

it('rejects a missing result even if another todo is submitted instead', () => {
  expect(resultRows(scope, { a: good, other: left })).toBeNull()
})
