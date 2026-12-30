import type { ApiChange } from './todoApi'

export type DeliveryMember = { id: string; number: number; title?: string; rev?: number }
export type DeliveryScope = { batch_id: string; goal: string; members: DeliveryMember[] }
export type DeliveryResult = { todo_id: string; result: 'delivered' | 'remaining'; evidence: string }
export type DeliveryDraft = Record<string, Partial<DeliveryResult>>

export function resultRows(scope: DeliveryScope, drafts: DeliveryDraft): DeliveryResult[] | null {
  const rows: DeliveryResult[] = []
  for (const member of scope.members) {
    const draft = drafts[member.id]
    const evidence = draft?.evidence?.trim()
    if (!draft?.result || !evidence) return null
    rows.push({ todo_id: member.id, result: draft.result, evidence })
  }
  return rows.length ? rows : null
}

type Attempt = {
  instance: string
  batch: string
  workflow?: string
  started?: string
  ended?: string
  result?: string
  evidence?: string
  goal?: string
  task?: string
}

function text(value: unknown) {
  return typeof value === 'string' && value ? value : undefined
}

// Older settle entries only carry a batch id. Never infer links from a close comment.
export function deliveryHistory(changes: ApiChange[]): Attempt[] {
  const attempts = new Map<string, Attempt>()
  const byBatch = new Map<string, string>()
  for (const change of [...changes].sort((a, b) => a.seq - b.seq)) {
    if (change.kind !== 'batch' || (change.action !== 'start' && change.action !== 'settle')) continue
    const data = change.detail ?? {}
    const batch = text(data.batch_id)
    if (!batch) continue
    const instance = text(data.instance_id) ?? byBatch.get(batch)
    if (!instance) continue
    const row = attempts.get(instance) ?? { instance, batch }
    if (row.batch !== batch) continue
    row.goal = text(data.goal) ?? row.goal
    row.workflow = text(data.workflow_id) ?? row.workflow
    if (change.action === 'start') {
      row.started = change.at
      byBatch.set(batch, instance)
    } else {
      row.ended = change.at
      row.result = text(data.result) ?? (change.to === 'done' ? 'completed' : 'unconfirmed')
      row.evidence = text(data.evidence)
      row.task = text(data.task_id)
    }
    attempts.set(instance, row)
  }
  return [...attempts.values()].reverse()
}
