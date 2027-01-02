import { describe, expect, it } from 'vitest'
import { runEdges, runNodeLabel, runNodeLine, runNodes, type InstanceSpec } from './runGraph'

// The PRD-delivery shape the design walks through: eleven tasks, a startup
// transition, an end transition and four rework back edges. It is a fixture,
// not the live definition — the properties asserted are the ones the design
// freezes (C-2, C-3).
const TASKS = [
  { key: 'R1', id: 'R1' }, { key: 'R2', id: 'R2' }, { key: 'R3', id: 'R3' },
  { key: 'D1', id: 'D1' }, { key: 'D2', id: 'D2' }, { key: 'D3', id: 'D3' },
  { key: 'I1', id: 'I1' }, { key: 'I2', id: 'I2' },
  { key: 'T1', id: 'T1' }, { key: 'T2', id: 'T2' }, { key: 'T3', id: 'T3' },
]
const TITLES = new Map([
  ['R1', '需求分析'], ['R2', '需求评审'], ['R3', '需求返工'],
  ['D1', '方案设计'], ['D2', '设计评审'], ['D3', '设计返工'],
  ['I1', '编码实现'], ['I2', '实现返工'],
  ['T1', '测试验证'], ['T2', '验收确认'], ['T3', '交付收尾'],
])
const GRANTS: Record<string, string> = {
  R1: 'role:analyst', R2: 'role:reviewer', R3: 'role:analyst',
  D1: 'role:architect', D2: 'role:reviewer', D3: 'role:architect',
  I1: 'role:developer', I2: 'role:developer',
  T1: 'role:qa', T2: 'role:reviewer', T3: 'role:owner',
}
const SPEC: InstanceSpec = {
  tasks: TASKS.map((task) => ({ id: task.id, title: TITLES.get(task.key), grant: GRANTS[task.key] })),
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
const KEYS = TASKS.map((task) => task.key)

const t = (key: string) =>
  ({
    'bu.panel.run.node.current': '当前',
    'bu.panel.run.node.selected': '选中',
  } as Record<string, string>)[key] ?? key

describe('runEdges keeps only task-to-task transitions', () => {
  it('draws one edge per task transition of the pinned version, back edges included', () => {
    const edges = runEdges(SPEC, KEYS)
    expect(edges).toHaveLength(14)
    for (const back of [
      { from: 'R3', to: 'R2' },
      { from: 'D3', to: 'D2' },
      { from: 'I2', to: 'I1' },
      { from: 'T3', to: 'I1' },
    ]) {
      expect(edges).toContainEqual(expect.objectContaining(back))
    }
    // The startup and the $end transition are not drawn.
    expect(edges.map((edge) => edge.id)).not.toContain('t01')
    expect(edges.map((edge) => edge.id)).not.toContain('t15')
    for (const edge of edges) {
      expect(edge.to).not.toBe('$end')
      expect(edge.from).not.toBe('workflow.started')
    }
  })

  it('drops startup, $end and unknown endpoints', () => {
    const spec: InstanceSpec = {
      transitions: [
        { id: 'a', on: { type: 'workflow.started', node: 'A' }, activate: 'A' },
        { id: 'b', on: { node: 'A' }, activate: '$end' },
        { id: 'c', on: { node: 'A' }, activate: '   ' },
        { id: 'd', on: { node: '   ' }, activate: 'B' },
        { id: 'e', on: { node: 'A' }, activate: 'Z' },
        { id: 'f', on: { node: 'A' }, activate: 'B' },
      ],
    }
    expect(runEdges(spec, ['A', 'B'])).toEqual([{ id: 'f', from: 'A', to: 'B' }])
  })

  it('names an unnamed transition by its position and keeps colliding ids apart', () => {
    const spec: InstanceSpec = {
      transitions: [
        { on: { node: 'A' }, activate: 'B' },
        { id: '', on: { node: 'A' }, activate: 'B' },
        { id: 'dup', on: { node: 'A' }, activate: 'B' },
        { id: 'dup', on: { node: 'B' }, activate: 'A' },
      ],
    }
    expect(runEdges(spec, ['A', 'B'])).toEqual([
      { id: 't1', from: 'A', to: 'B' },
      { id: 't2', from: 'A', to: 'B' },
      { id: 'dup', from: 'A', to: 'B' },
      { id: 'dup#2', from: 'B', to: 'A' },
    ])
  })

  it('keeps parallel transitions instead of merging them', () => {
    const spec: InstanceSpec = {
      transitions: [
        { id: 'p1', on: { node: 'A', outcome: 'approved' }, activate: 'B' },
        { id: 'p2', on: { node: 'A', outcome: 'rejected' }, activate: 'B' },
      ],
    }
    const edges = runEdges(spec, ['A', 'B'])
    expect(edges).toHaveLength(2)
    expect(edges.map((edge) => edge.id)).toEqual(['p1', 'p2'])
  })

  it('a single-task flow has no edges', () => {
    const spec: InstanceSpec = {
      tasks: [{ id: 'A', title: '唯一任务' }],
      transitions: [
        { id: 't1', on: { type: 'workflow.started' }, activate: 'A' },
        { id: 't2', on: { node: 'A' }, activate: '$end' },
      ],
    }
    expect(runEdges(spec, ['A'])).toEqual([])
  })

  it('a missing spec draws nothing and a one-way pair yields one edge', () => {
    expect(runEdges(undefined, ['A', 'B'])).toEqual([])
    const oneWay: InstanceSpec = { transitions: [{ id: 'x', on: { node: 'A' }, activate: 'B' }] }
    expect(runEdges(oneWay, ['A', 'B'])).toHaveLength(1)
  })
})

describe('runNodes keeps every instance task', () => {
  it('makes one node per task, whatever the state, in the instance order', () => {
    const nodes = runNodes(TASKS, TITLES, SPEC)
    expect(nodes).toHaveLength(11)
    expect(nodes.map((node) => node.key)).toEqual(KEYS)
    expect(nodes[0]).toEqual({ key: 'R1', title: '需求分析', role: 'analyst' })
  })

  it('falls back to the key without a title and to an em dash without a grant', () => {
    const titles = new Map([['A', '   '], ['B', '有标题']])
    const nodes = runNodes([{ key: 'A' }, { key: 'B' }, { key: 'C' }], titles, { tasks: [{ id: 'B', grant: 'role:qa ' }] })
    expect(nodes.map((node) => node.title)).toEqual(['A', '有标题', 'C'])
    expect(nodes.map((node) => node.role)).toEqual(['—', 'qa', '—'])
  })

  it('a missing spec still makes every node', () => {
    const nodes = runNodes(TASKS, new Map(), undefined)
    expect(nodes).toHaveLength(11)
    expect(nodes.every((node) => node.role === '—')).toBe(true)
  })
})

describe('runNodeLine / runNodeLabel compose state and markers', () => {
  it('reads state first, then current, then selected', () => {
    expect(runNodeLine('已完成', false, false, t)).toBe('已完成')
    expect(runNodeLine('已完成', true, false, t)).toBe('已完成 · 当前')
    expect(runNodeLine('已完成', false, true, t)).toBe('已完成 · 选中')
    expect(runNodeLine('已完成', true, true, t)).toBe('已完成 · 当前 · 选中')
  })

  it('joins name and line into one readable name', () => {
    expect(runNodeLabel('需求分析', '已完成 · 当前')).toBe('需求分析，已完成 · 当前')
  })
})
