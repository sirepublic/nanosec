// The running instance's graph, computed from the version it pins.
//
// The definition projection (`buGraph.ts`) draws the published spec; this one
// starts from that same projection and drops the transitions that do not join
// two tasks of the instance. The node comes from the instance task (its state
// is live), the title from the instance's title lookup and the role from the
// pinned spec's grant — the instance payload carries no role display name.

import type { GraphTask, GraphTransition } from './buGraph'

export type InstanceSpec = {
  tasks?: { id: string; title?: string; grant?: string }[]
  transitions?: { id?: string; on?: { type?: string; node?: string; outcome?: string }; activate?: string }[]
}

type Translate = (key: string, options?: Record<string, unknown>) => string

/** runEdges keeps only task-to-task transitions of tasks the instance shows. */
export function runEdges(spec: InstanceSpec | undefined, taskKeys: string[]): GraphTransition[] {
  const keys = new Set(taskKeys)
  const edges: GraphTransition[] = []
  const used = new Set<string>()
  const transitions = spec?.transitions ?? []
  transitions.forEach((tr, index) => {
    if (tr?.on?.type === 'workflow.started') return
    const from = (tr?.on?.node ?? '').trim()
    const to = (tr?.activate ?? '').trim()
    if (!from || !to || to === '$end') return
    if (!keys.has(from) || !keys.has(to)) return
    const base = (tr?.id ?? '').trim() || `t${index + 1}`
    let id = base
    for (let n = 2; used.has(id); n++) id = `${base}#${n}`
    used.add(id)
    edges.push({ id, from, to })
  })
  return edges
}

/** runNodes makes one node per instance task, whatever its state. */
export function runNodes(
  tasks: { key: string }[],
  titleByKey: ReadonlyMap<string, string>,
  spec: InstanceSpec | undefined,
): GraphTask[] {
  const grants = new Map<string, string>()
  for (const task of spec?.tasks ?? []) {
    if (task.id) grants.set(task.id, task.grant ?? '')
  }
  return tasks.map((task) => ({
    key: task.key,
    title: (titleByKey.get(task.key) ?? '').trim() || task.key,
    role: (grants.get(task.key) ?? '').replace(/^role:/, '').trim() || '—',
  }))
}

/** runNodeLine reads state first, then the current and the selected marker. */
export function runNodeLine(stateText: string, current: boolean, selected: boolean, t: Translate): string {
  return [
    stateText,
    current ? t('bu.panel.run.node.current') : '',
    selected ? t('bu.panel.run.node.selected') : '',
  ].filter(Boolean).join(' · ')
}

/** runNodeLabel is the one readable name: task, state and both markers. */
export function runNodeLabel(name: string, line: string): string {
  return `${name}，${line}`
}
