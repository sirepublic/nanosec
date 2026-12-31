import type { ApiBatch, ApiTodo } from './todoApi'
import type { AssetBinding } from './buApi'

export function deliveryBrief(batch: ApiBatch) {
  return (batch.members ?? []).map((m) => `#${m.number} ${m.title ?? ''}`.trim()).join('\n')
}

export function scopeText(members: ApiTodo[]) {
  if (members.some((member) => member.restricted)) return ''
  return members.map((m) => [`#${m.number} ${m.title}`, m.problem, m.details].filter(Boolean).join('\n')).join('\n\n')
}

export function batchPayload(batch: ApiBatch, members: ApiTodo[], workflow: string, parameters: Record<string, unknown>, bindings: Record<string, AssetBinding>) {
  return {
    workflow_id: workflow, parameters, bindings, expected_rev: batch.rev,
    member_revs: Object.fromEntries(members.map((member) => [member.id, member.rev])),
  }
}
