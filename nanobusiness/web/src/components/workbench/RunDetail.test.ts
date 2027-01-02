import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const source = readFileSync(fileURLToPath(new URL('./RunDetail.tsx', import.meta.url)), 'utf8')
const list = readFileSync(fileURLToPath(new URL('./RunTaskList.tsx', import.meta.url)), 'utf8')

describe('workbench run detail', () => {
  it('sections come in title, status, fields, tasks, detail order', () => {
    const order = [
      'data-run-title',
      'data-run-statusbar',
      'data-run-fields',
      'data-run-section="tasks"',
      'data-run-task-detail',
    ].map((marker) => source.indexOf(marker))
    for (const at of order) expect(at).toBeGreaterThan(-1)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    expect(source).toContain('{run.done ?? 0}/{run.total ?? 0}')
    expect((source.match(/data-run-field=/g) ?? []).length).toBeGreaterThanOrEqual(2)
    // The task list marker lives on the shared list itself (L-17).
    expect(list).toContain('<ul data-run-tasks=""')
  })

  it('the task area splits on the run state: history keeps the list, a live run draws the graph', () => {
    expect(source).toContain('const history = isHistory(run.state)')
    expect(source).not.toContain('<StageStrip')
    const tasksAt = source.indexOf('data-run-section="tasks"')
    const section = source.slice(tasksAt, source.indexOf('</section>', tasksAt))
    const splitAt = section.indexOf('{history ? (')
    expect(splitAt).toBeGreaterThan(-1)
    const listAt = section.indexOf('<RunTaskList')
    const graphAt = section.indexOf('<RunFlowGraph')
    expect(listAt).toBeGreaterThan(splitAt)
    expect(graphAt).toBeGreaterThan(listAt)
    expect(section.slice(listAt, graphAt)).toContain(') : (')
    expect(source.indexOf('data-run-task-detail')).toBeGreaterThan(source.indexOf('</section>', tasksAt))
  })

  it('running keeps the graph, the picked task wiring and the task detail', () => {
    expect(source).toContain('<RunFlowGraph')
    expect(source).toContain('onPick={onPickTask}')
    expect(source).toContain('<TaskDetail')
    expect(source).toContain('variant="workbench"')
    expect(source).toContain("t('bu.panel.run.pickTask')")
  })

  it('passes current and active task to the graph', () => {
    const start = source.indexOf('<RunFlowGraph')
    const graph = source.slice(start, source.indexOf('/>', start))
    expect(graph).toContain('tasks={tasks}')
    expect(graph).toContain('titleByKey={titleByKey}')
    expect(graph).toContain('spec={instance?.version?.spec}')
    expect(graph).toContain('currentId={current?.id}')
    expect(graph).toContain('activeId={activeTask}')
    expect(graph).toContain('onPick={onPickTask}')
  })

  it('field labels are unconditional and identical', () => {
    for (const field of ['started', 'ended', 'currentTask', 'lastActivity']) {
      expect(source, field).toContain(`data-run-field="${field}"`)
    }
    expect(source).toContain("t('bu.panel.run.field.started')")
    expect(source).toContain("t('bu.panel.run.field.ended')")
    expect(source).toContain("t('bu.panel.run.field.currentTask')")
    expect(source).toContain("t('bu.panel.run.field.lastActivity')")
    expect(source).toContain("t('bu.task.none')")
    expect(source).toContain('return text === \'—\' ? none : text')
  })
})

it('only the selected task can submit, never the pinned preview', () => {
  expect(source.match(/<TaskDetail\s/g)).toHaveLength(1)
  expect(source).toContain('taskId={activeTask}')
  expect(source).not.toContain('taskId={pin')
  expect(source).not.toContain('<ReviewPreview')
})
