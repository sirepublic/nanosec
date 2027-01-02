// The running run's graph renders server-side: the markup the browser receives
// is asserted directly — one button per task, one path per task transition, the
// current and the picked markers, and the accessible name of each node.

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { InstanceTask } from '../../lib/buApi'
import { buildGraph } from '../../lib/buGraph'
import { layoutGraph } from '../../lib/buGraphLayout'
import { runEdges, runNodeLabel, runNodeLine, runNodes, type InstanceSpec } from '../../lib/runGraph'
import { taskStateLabel } from '../../lib/buStatus'
import { RunFlowGraph } from './RunFlowGraph'

const KEYS = ['R1', 'R2', 'R3', 'D1', 'D2', 'D3', 'I1', 'I2', 'T1', 'T2', 'T3']
const TITLES = new Map([
  ['R1', '需求分析'], ['R2', '需求评审'], ['R3', '需求返工'],
  ['D1', '方案设计'], ['D2', '设计评审'], ['D3', '设计返工'],
  ['I1', '编码实现'], ['I2', '实现返工'],
  ['T1', '测试验证'], ['T2', '验收确认'],
])
const STATES: Record<string, string> = {
  R1: 'completed', R2: 'in_progress', R3: 'pending',
  D1: 'pending', D2: 'pending', D3: 'pending',
  I1: 'pending', I2: 'pending',
  T1: 'pending', T2: 'pending', T3: 'skipped',
}
const GRANTS: Record<string, string> = { R1: 'role:analyst', R2: 'role:reviewer' }

const TASKS: InstanceTask[] = KEYS.map((key) => ({
  id: `id-${key}`,
  key,
  state: STATES[key],
  updated_at: '2027-01-02T10:00:00Z',
}))

const SPEC: InstanceSpec = {
  tasks: KEYS.map((id) => ({ id, title: TITLES.get(id), grant: GRANTS[id] })),
  transitions: [
    { id: 't01', on: { type: 'workflow.started', node: '' }, activate: 'R1' },
    { id: 't02', on: { node: 'R1' }, activate: 'R2' },
    { id: 't03', on: { node: 'R2' }, activate: 'R3' },
    { id: 't04', on: { node: 'R3' }, activate: 'R2' },
    { id: 't05', on: { node: 'R2' }, activate: 'D1' },
    { id: 't06', on: { node: 'D1' }, activate: 'D2' },
    { id: 't07', on: { node: 'D2' }, activate: 'D3' },
    { id: 't08', on: { node: 'D3' }, activate: 'D2' },
    { id: 't09', on: { node: 'D2' }, activate: 'I1' },
    { id: 't10', on: { node: 'I1' }, activate: 'I2' },
    { id: 't11', on: { node: 'I2' }, activate: 'I1' },
    { id: 't12', on: { node: 'I2' }, activate: 'T1' },
    { id: 't13', on: { node: 'T1' }, activate: 'T2' },
    { id: 't14', on: { node: 'T2' }, activate: 'T3' },
    { id: 't15', on: { node: 'T3' }, activate: '$end' },
    { id: 't16', on: { node: 'T3' }, activate: 'I1' },
  ],
}

const WORDS: Record<string, string> = {
  'bu.panel.run.graph.label': '流程节点图',
  'bu.panel.run.node.current': '当前',
  'bu.panel.run.node.selected': '选中',
  'bu.taskState.completed': '已完成',
  'bu.taskState.pending': '未激活',
  'bu.taskState.in_progress': '进行中',
  'bu.taskState.stalled': '已停摆',
  'bu.taskState.skipped': '已跳过',
}
const t = (key: string) => WORDS[key] ?? key

type Props = {
  tasks?: InstanceTask[]
  titleByKey?: Map<string, string>
  spec?: InstanceSpec | null
  currentId?: string
  activeId?: string
  onPick?: (taskId: string) => void
}

function render(overrides: Props = {}): string {
  return renderToStaticMarkup(
    createElement(RunFlowGraph, {
      tasks: TASKS,
      titleByKey: TITLES,
      spec: SPEC,
      currentId: 'id-R2',
      activeId: 'id-R2',
      onPick: () => {},
      t,
      ...overrides,
    }),
  )
}

const source = readFileSync(fileURLToPath(new URL('./RunFlowGraph.tsx', import.meta.url)), 'utf8')
const markup = render()

function nodeBlock(markupText: string, key: string): string {
  const match = new RegExp(`<button[^>]*data-run-node="${key}"[^>]*>.*?</button>`).exec(markupText)
  if (!match) throw new Error(`no node ${key}`)
  return match[0]
}

function tag(text: string): string {
  return text.slice(0, text.indexOf('>') + 1)
}

function attr(text: string, name: string): string | undefined {
  return new RegExp(`${name}="([^"]*)"`).exec(tag(text))?.[1]
}

function spanText(block: string, marker: string): string {
  const match = new RegExp(`<span[^>]*${marker}=""[^>]*>([^<]*)</span>`).exec(block)
  return match?.[1] ?? ''
}

const nodeCount = (markupText: string) => (markupText.match(/data-run-node="/g) ?? []).length
const edgeTags = (markupText: string) => [...markupText.matchAll(/<path[^>]*data-run-edge="[^"]+"[^>]*>/g)].map((m) => m[0])

describe('one node per task, name falls back to the key', () => {
  it('draws every instance task once and reads its title', () => {
    expect(nodeCount(markup)).toBe(11)
    for (const key of KEYS) {
      expect((markup.match(new RegExp(`data-run-node="${key}"`, 'g')) ?? []).length).toBe(1)
    }
    expect(spanText(nodeBlock(markup, 'R1'), 'data-run-node-name')).toBe('需求分析')
    // T3 has no title: the key is the name.
    expect(spanText(nodeBlock(markup, 'T3'), 'data-run-node-name')).toBe('T3')
  })

  it('no task list in the graph', () => {
    expect(markup).not.toContain('<ul')
  })
})

describe('state text matches the task detail label', () => {
  it('reads each state through taskStateLabel, stalled included', () => {
    expect(spanText(nodeBlock(markup, 'R1'), 'data-run-node-state')).toContain(t(taskStateLabel('completed', undefined)))
    expect(spanText(nodeBlock(markup, 'R3'), 'data-run-node-state')).toContain(t(taskStateLabel('pending', undefined)))
    expect(spanText(nodeBlock(markup, 'T3'), 'data-run-node-state')).toContain(t(taskStateLabel('skipped', undefined)))
    const stalled = render({
      tasks: TASKS.map((task) => (task.key === 'R2' ? { ...task, stalled: true } : task)),
    })
    expect(spanText(nodeBlock(stalled, 'R2'), 'data-run-node-state')).toContain(t(taskStateLabel('in_progress', true)))
  })

  it('state text follows the latest props', () => {
    const next = render({
      tasks: TASKS.map((task) => (task.key === 'R3' ? { ...task, state: 'ready' } : task)),
    })
    expect(spanText(nodeBlock(markup, 'R3'), 'data-run-node-state')).toContain('未激活')
    expect(spanText(nodeBlock(next, 'R3'), 'data-run-node-state')).toContain('bu.taskState.ready')
    expect(attr(nodeBlock(next, 'R3'), 'data-task-state')).toBe('ready')
  })
})

describe('only the current node is marked current', () => {
  it('flags the current task once, by attribute, ARIA and word', () => {
    expect((markup.match(/data-task-current="true"/g) ?? []).length).toBe(1)
    const current = nodeBlock(markup, 'R2')
    expect(attr(current, 'data-task-current')).toBe('true')
    expect(attr(current, 'aria-current')).toBe('step')
    expect((markup.match(/aria-current="step"/g) ?? []).length).toBe(1)
    expect(attr(current, 'aria-label')).toContain('当前')
    expect(attr(current, 'title')).toContain('当前')
    expect(spanText(current, 'data-run-node-state')).toContain('当前')
    for (const key of KEYS.filter((k) => k !== 'R2')) {
      const block = nodeBlock(markup, key)
      expect(attr(block, 'data-task-current')).toBeUndefined()
      expect(attr(block, 'aria-current')).toBeUndefined()
      expect(spanText(block, 'data-run-node-state')).not.toContain('当前')
    }
  })
})

describe('one path per transition with both endpoints', () => {
  it('draws the fourteen task transitions of the pinned version', () => {
    const edges = edgeTags(markup)
    expect(edges).toHaveLength(14)
    for (const edge of edges) {
      const from = attr(edge, 'data-edge-from') as string
      const to = attr(edge, 'data-edge-to') as string
      expect(KEYS).toContain(from)
      expect(KEYS).toContain(to)
    }
    const pairs = edges.map((edge) => `${attr(edge, 'data-edge-from')}->${attr(edge, 'data-edge-to')}`)
    expect(pairs).toContain('R3->R2')
    expect(pairs).toContain('I2->I1')
    expect(pairs.some((pair) => pair.includes('$end'))).toBe(false)
    expect(pairs.some((pair) => pair.includes('—'))).toBe(false)
  })

  it('every edge carries the arrow marker', () => {
    for (const edge of edgeTags(markup)) {
      expect(edge).toContain('marker-end="url(#bu-run-arrow)"')
      expect(edge).toContain('class="bu-edge"')
    }
    expect(markup).toContain('id="bu-run-arrow"')
    expect(markup).toContain('class="bu-arrow-tip"')
  })
})

describe('lone node without edges', () => {
  it('renders one button and no path', () => {
    const lone: InstanceTask[] = [{ id: 'id-only', key: 'only', state: 'ready', updated_at: '2027-01-02T10:00:00Z' }]
    const view = render({
      tasks: lone,
      titleByKey: new Map([['only', '唯一任务']]),
      spec: {
        tasks: [{ id: 'only', title: '唯一任务', grant: 'role:owner' }],
        transitions: [
          { id: 't1', on: { type: 'workflow.started' }, activate: 'only' },
          { id: 't2', on: { node: 'only' }, activate: '$end' },
        ],
      },
      currentId: 'id-only',
      activeId: 'id-only',
    })
    expect(nodeCount(view)).toBe(1)
    expect(edgeTags(view)).toHaveLength(0)
    expect(view).toContain('<button')
    expect(spanText(nodeBlock(view, 'only'), 'data-run-node-name')).toBe('唯一任务')
  })
})

describe('picked node is pressed, the current node stays current', () => {
  it('moves only the pressed marker and names the picked node', () => {
    const view = render({ activeId: 'id-D1' })
    expect((view.match(/aria-pressed="true"/g) ?? []).length).toBe(1)
    const picked = nodeBlock(view, 'D1')
    expect(attr(picked, 'aria-pressed')).toBe('true')
    expect(attr(picked, 'aria-label')).toContain('选中')
    expect(spanText(picked, 'data-run-node-state')).toContain('选中')
    for (const key of KEYS.filter((k) => k !== 'D1')) {
      expect(attr(nodeBlock(view, key), 'aria-pressed')).toBe('false')
    }
    const current = nodeBlock(view, 'R2')
    expect(attr(current, 'data-task-current')).toBe('true')
    expect(attr(current, 'aria-current')).toBe('step')
    expect(attr(current, 'aria-pressed')).toBe('false')
    expect(attr(current, 'aria-label')).not.toContain('选中')
    expect(source).toContain('onClick={() => onPick(task.id)}')
  })
})

describe('completed and pending nodes are clickable', () => {
  it('turns every task, whatever its state, into a button', () => {
    expect((markup.match(/<button/g) ?? []).length).toBe(TASKS.length)
    expect(markup).toContain('data-task-state="completed"')
    expect(markup).toContain('data-task-state="pending"')
    expect(markup).toContain('data-task-state="skipped"')
    expect(source).not.toContain('.filter(')
  })
})

describe('the graph only picks', () => {
  it('picking stays in the panel', () => {
    expect(source).not.toContain('window.open')
    expect(source).not.toContain('href')
    expect(source).not.toContain('navigate')
    expect(source).not.toContain('location')
    expect(source).toContain('onClick={() => onPick(task.id)}')
  })

  it('never writes or refetches', () => {
    expect(source).not.toContain('buApi')
    expect(source).not.toContain('fetch')
    expect(source).not.toContain('onChanged')
    expect(source).not.toContain('reload')
  })
})

describe('nodes are native buttons with an accessible name', () => {
  it('gives each node one readable name covering task, state and markers', () => {
    expect((markup.match(/<button type="button"/g) ?? []).length).toBe(TASKS.length)
    const picked = render({ activeId: 'id-D1' })
    for (const [view, current, selected] of [
      [markup, 'R2', 'R2'],
      [picked, 'R2', 'D1'],
    ] as const) {
      for (const key of KEYS) {
        const task = TASKS.find((item) => item.key === key) as InstanceTask
        const name = TITLES.get(key) || key
        const line = runNodeLine(
          t(taskStateLabel(task.state, task.stalled)),
          task.id === `id-${current}`,
          task.id === `id-${selected}`,
          t,
        )
        const block = nodeBlock(view, key)
        expect(attr(block, 'aria-label')).toBe(runNodeLabel(name, line))
        expect(attr(block, 'title')).toBe(runNodeLabel(name, line))
        expect(attr(block, 'aria-label')).toContain(name)
      }
    }
  })
})

describe('opening selects the current node', () => {
  it('starts with the current task pressed and named selected', () => {
    const current = nodeBlock(markup, 'R2')
    expect(attr(current, 'aria-pressed')).toBe('true')
    expect(attr(current, 'aria-label')).toContain('选中')
    expect(spanText(current, 'data-run-node-state')).toContain('选中')
    for (const key of KEYS.filter((k) => k !== 'R2')) {
      expect(attr(nodeBlock(markup, key), 'aria-pressed')).toBe('false')
    }
  })
})

describe('11-task flow boxes stay inside the layout', () => {
  it('places every box inside the canvas without overlapping', () => {
    const graph = buildGraph(runNodes(TASKS, TITLES, SPEC), runEdges(SPEC, KEYS))
    const layout = layoutGraph(graph)
    expect(layout.boxes).toHaveLength(11)
    for (const box of layout.boxes) {
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.y).toBeGreaterThanOrEqual(0)
      expect(box.x + box.w).toBeLessThanOrEqual(layout.width)
      expect(box.y + box.h).toBeLessThanOrEqual(layout.height)
    }
    for (let i = 0; i < layout.boxes.length; i++) {
      for (let j = i + 1; j < layout.boxes.length; j++) {
        const a = layout.boxes[i]
        const b = layout.boxes[j]
        const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y
        expect(apart, `${a.key} vs ${b.key}`).toBe(true)
      }
    }
    expect(markup).toContain('overflow-auto')
    expect(markup).toContain('max-h-96')
  })
})

describe('fixed node size, no scaling', () => {
  it('uses the layout boxes as pixels and scrolls inside the container', () => {
    expect(source).not.toContain('fitScale')
    expect(source).not.toContain('transform')
    expect(source).not.toContain('viewBox')
    expect(nodeBlock(markup, 'R1')).toContain('width:132px;height:30px')
    expect(markup).toContain('overflow-auto')
    expect(markup).toContain('min-w-0')
  })
})

describe('the container is a named group', () => {
  it('carries the DOM contract attributes', () => {
    expect(markup).toContain('data-run-flow=""')
    expect(markup).toContain('role="group"')
    expect(markup).toContain('aria-label="流程节点图"')
    expect(edgeTags(markup).every((edge) => edge.includes('data-run-edge="'))).toBe(true)
  })
})
