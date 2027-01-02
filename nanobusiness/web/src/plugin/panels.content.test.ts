// The workbench panel's todo contents: the three management panes mounted in
// the todo pane, wired to the same APIs and components the standalone page uses
// (AC-2..AC-13, AC-24, AC-26, AC-29). No DOM here, so the wiring is pinned
// against the source.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const source = readFileSync(fileURLToPath(new URL('./panels.tsx', import.meta.url)), 'utf8')
const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')

const batchesSource = read('../components/todo/TodoBatches.tsx')
const membersSource = read('../components/todo/TodoMembers.tsx')
const tabsSource = read('../components/workbench/TodoContentTabs.tsx')

describe('todo content branches', () => {
  it('the todo pane renders four content branches', () => {
    for (const marker of ['data-todo-pane="batches"', 'data-todo-pane="stats"', 'data-todo-pane="members"']) {
      expect(source).toContain(marker)
    }
    for (const component of ['<TodoBatches', '<TodoStats', '<TodoMembers']) {
      expect(source).toContain(component)
    }
    for (const branch of ["state.todo.content === 'batches'", "state.todo.content === 'stats'", "state.todo.content === 'members'"]) {
      expect(source).toContain(branch)
    }
    expect(source).toContain('isListView(state.todo.content)')
    expect((source.match(/<TodoPartition/g) ?? []).length).toBe(1)
  })

  it('content tabs drive the todo pane through onTodo', () => {
    expect(tabsSource).toContain('onContent(item)')
    expect(source).toContain('onContent={(content) => onTodoConditions({ content })}')
    expect(source).toContain('<TodoContentTabs')
    const handler = source.slice(source.indexOf('const onTodoConditions'), source.indexOf('const onSwitch'))
    expect(handler).toContain('setTodoPage(0)')
    expect(handler).not.toContain('partition')
  })

  it('the panel does not mount the standalone page', () => {
    expect(source).not.toContain('TodoShell')
    expect(source).not.toMatch(/import\s+\{[^}]*\bTodoPage\b/)
    expect(source).not.toContain('data-todo-page')
  })
})

describe('batches pane', () => {
  it('batches pane is the shared TodoBatches fed by the unit batches', () => {
    expect(source).toContain('<TodoBatches')
    expect(source).toContain('batches={batches}')
    expect(source).toContain('todoApi.batches({ org: unit.org_id, bu: unit.bu_id })')
    expect(batchesSource).toContain('batch.name')
    expect(batchesSource).toContain('batchStateLabelKey(batch.state)')
    expect(batchesSource).toContain("t('bu.todo.batch.members'")
    expect(batchesSource).toContain('#{member.number} {member.title}')
  })

  it('batch create posts through todoApi.createBatch and reloads', () => {
    const create = source.indexOf('const onBatchCreate')
    const slice = source.slice(create, source.indexOf('const onBatchAct'))
    expect(slice).toContain('todoApi.createBatch(')
    expect(slice.slice(slice.indexOf('todoApi.createBatch('))).toContain('reloadBatches()')
    expect(slice).toContain('setBusy(true)')
    expect(batchesSource).toContain("t('bu.todo.batch.create')")
    expect(batchesSource).toContain('canManage ?')
  })

  it('batch act reloads batches and the todo list', () => {
    const act = source.indexOf('const onBatchAct')
    const slice = source.slice(act, act + 500)
    expect(slice).toContain('todoApi.batchAct(')
    const afterAct = slice.slice(slice.indexOf('todoApi.batchAct('))
    expect(afterAct).toContain('reloadBatches()')
    expect(afterAct).toContain('todos.reload()')
    expect(batchesSource).toContain('batchActions(batch)')
    expect(batchesSource).toContain("actions.includes('add')")
    expect(batchesSource).toContain('<MemberPicker')
    expect(batchesSource).toContain("t('bu.todo.batch.addSelected')")
  })

  it('batch start reuses the shared start dialog and the delivery run', () => {
    expect(source).toContain('onStart={setLaunch}')
    expect(source).toContain('<StartRunDialog')
    expect(source).toContain('batch={launch}')
    const started = source.slice(source.indexOf('onStarted={(id)'))
    expect(started.slice(0, started.indexOf('}}'))).toContain('setLinkedRun(')
    expect(batchesSource).toContain("t('bu.todo.batch.start')")
    expect(batchesSource).toContain("t('bu.todo.deliver.view')")
  })

  it('batch and member management are owner-only', () => {
    expect((source.match(/canManage=\{unit\?\.role === 'owner'\}/g) ?? []).length).toBe(2)
    expect(source).toContain('canManage={unit?.role === \'owner\'}')
    expect(source).not.toContain("role !== 'owner'")
    expect(source).not.toContain("role === 'triage'")
    expect((batchesSource.match(/canManage \?/g) ?? []).length).toBe(2)
    expect(batchesSource.indexOf('bu.todo.deliver.view')).toBeLessThan(
      batchesSource.indexOf('canManage ?', batchesSource.indexOf('bu.todo.deliver.view')),
    )
  })
})

describe('statistics and members panes', () => {
  it('stats pane reads todoApi.stats for the unit', () => {
    expect(source).toContain('todoApi.stats(')
    const statsLoader = source.slice(source.indexOf('const stats = useBuResource'), source.indexOf('const members = useBuResource'))
    expect(statsLoader).toContain("state.todo.content === 'stats'")
    expect(statsLoader).toContain('Promise.resolve(null)')
    expect(source).toContain('<TodoStats')
    expect(source).toContain('stats={stats.data}')
  })

  it('the full-list notice shows only when archived is include', () => {
    expect(source).toContain("state.partition === 'todo' && isListView(state.todo.content) && state.todo.archived === 'include'")
    expect(source).toContain("t('bu.todo.filter.fullNotice')")
    expect(source).toContain('data-todo-full-notice')
    expect(source).toContain('statsListConditions(current.todo)')
  })

  it('opening the list from statistics clears the keyword and the input', () => {
    const at = source.indexOf('onOpenList={()')
    const slice = source.slice(at, source.indexOf('t={t}', at))
    expect(slice).toContain('statsListConditions(current.todo)')
    expect(slice).toContain("keyword: ''")
    expect(slice).toContain("setQueryInput('')")
    expect(slice).toContain('setTodoPage(0)')
  })

  it('members pane is the shared TodoMembers', () => {
    expect(source).toContain('<TodoMembers')
    expect(source).toContain('members={members.data?.members ?? []}')
    expect(membersSource).toContain('member.principal')
    expect(membersSource).toContain('t(`bu.todo.role.${member.role}`)')
  })

  it('member mutations go through the three todoApi member routes and reload', () => {
    for (const call of ['todoApi.addMember(', 'todoApi.removeMember(', 'todoApi.setTriage(']) {
      const at = source.indexOf(call)
      expect(at, call).toBeGreaterThan(-1)
      expect(source.slice(at, at + 220), call).toContain('.then(() => members.reload())')
    }
  })
})

describe('todo detail wiring', () => {
  it('the todo detail keeps the shared TodoDetail with act, edit and delete', () => {
    expect(source).toContain('<TodoDetail')
    expect(source).toContain('todoApi.act(')
    expect(source).toContain('todoApi.edit(')
    expect(source).toContain('todoApi.remove(')
    const detail = source.slice(source.indexOf('const todoDetail ='))
    expect(detail).toContain('<TodoDetail')
  })

  it('deliver from the detail refreshes the batch list', () => {
    const deliver = source.slice(source.indexOf('const onDeliver'), source.indexOf('const onAct'))
    expect(deliver).toContain('todoApi.createBatch(')
    expect(deliver).toContain('setLaunch(created)')
    expect(deliver).toContain('reloadBatches()')
    expect(deliver).toContain('todos.reload()')
  })
})
