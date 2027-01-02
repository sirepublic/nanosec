import { describe, expect, it } from 'vitest'
import {
  ALL_VALUE,
  clearCurrent,
  defaultTodoConditions,
  defaultWorkbenchState,
  isListView,
  runQuery,
  stateFilterValue,
  stateFromFilterValue,
  statsListConditions,
  switchPartition,
  todoQuery,
  visibleContents,
  visibleViews,
} from './workbenchFilters'

describe('workbench partitions', () => {
  it("keeps both partitions' conditions when switching", () => {
    let s = defaultWorkbenchState()
    s = { ...s, keyword: '示例甲', todo: { ...s.todo, priority: ['P1'], state: ['triaged'] } }
    s = { ...s, run: { state: 'completed' } }
    const there = switchPartition(s, 'run')
    const back = switchPartition(there, 'todo')
    expect(back.keyword).toBe('示例甲')
    expect(back.todo.priority).toEqual(['P1'])
    expect(back.todo.state).toEqual(['triaged'])
    expect(back.run.state).toBe('completed')
    expect(back.partition).toBe('todo')
  })

  it('clearCurrent resets only the current partition', () => {
    let s = switchPartition(defaultWorkbenchState(), 'run')
    s = { ...s, keyword: 'x', todo: { ...s.todo, priority: ['P0'], content: 'transferred' as const }, run: { state: 'completed' as const } }
    const todoCleared = clearCurrent(s, 'todo')
    expect(todoCleared.partition).toBe('run')
    expect(todoCleared.keyword).toBe('')
    expect(todoCleared.todo).toEqual({ content: 'transferred', state: [], priority: [], archived: 'exclude', sort: 'default' })
    expect(todoCleared.run.state).toBe('completed')
    const runCleared = clearCurrent(s, 'run')
    expect(runCleared.keyword).toBe('')
    expect(runCleared.run.state).toBe('running')
    expect(runCleared.todo).toEqual({ content: 'transferred', state: [], priority: ['P0'], archived: 'exclude', sort: 'default' })
    expect(runCleared.partition).toBe('run')
    const cronCleared = clearCurrent(s, 'cron')
    expect(cronCleared.keyword).toBe('')
    expect(cronCleared.todo).toEqual(s.todo)
    expect(cronCleared.run).toEqual(s.run)
  })

  it('todoQuery composes state, priority and keyword and clear resets them keeping the partition', () => {
    let s = switchPartition(defaultWorkbenchState(), 'run')
    s = {
      ...s,
      keyword: ' 叠甲 ',
      todo: { ...defaultTodoConditions(), state: ['schedulable'], priority: ['P1'] },
    }
    expect(todoQuery(s)).toEqual({ view: 'default', state: 'schedulable', priority: 'P1', q: '叠甲' })
    const cleared = clearCurrent(s, 'todo')
    expect(cleared.partition).toBe('run')
    expect(cleared.keyword).toBe('')
    expect(cleared.todo).toEqual({ content: 'default', state: [], priority: [], archived: 'exclude', sort: 'default' })
    expect(cleared.run.state).toBe('running')
  })

  it('keyword is shared, conditions stay apart', () => {
    const s = {
      ...defaultWorkbenchState(),
      keyword: '示例',
      todo: { ...defaultTodoConditions(), state: ['schedulable'], priority: ['P1'] },
      run: { state: 'completed' as const },
    }
    expect(todoQuery(s).q).toBe('示例')
    expect(runQuery(s).q).toBe('示例')
    expect(todoQuery(s).state).toBe('schedulable')
    expect(runQuery(s).state).toBe('completed')
    expect(clearCurrent(s, 'todo').run.state).toBe('completed')
    expect(clearCurrent(s, 'run').todo).toEqual(s.todo)
  })

  it('todoQuery emits the view', () => {
    const base = defaultWorkbenchState()
    const s = { ...base, todo: { ...base.todo, content: 'transferred' as const } }
    expect(todoQuery(s).view).toBe('transferred')
  })

  it('runQuery carries keyword and state but never priority or sort', () => {
    let s = defaultWorkbenchState()
    s = { ...s, keyword: ' bu-demo ', todo: { ...s.todo, priority: ['P1'] } }
    const rq = runQuery(s)
    expect(rq.q).toBe('bu-demo')
    expect(rq.priority).toBeUndefined()
    expect(rq.sort).toBeUndefined()
    expect(rq.state).toBe('running')
  })

  it('a run state of all is not sent', () => {
    const s = { ...defaultWorkbenchState(), run: { state: 'all' as const } }
    expect(runQuery(s).state).toBeUndefined()
  })

  it('visibleViews hides triage for members', () => {
    expect(visibleViews('owner')).toEqual(['default', 'triage', 'transferred'])
    expect(visibleViews('triage')).toEqual(['default', 'triage', 'transferred'])
    expect(visibleViews('member')).toEqual(['default', 'transferred'])
    expect(visibleViews('agent')).toEqual(['default', 'transferred'])
  })
})

describe('cron partition', () => {
  it('switching to cron only changes partition and keeps both work conditions', () => {
    let s = defaultWorkbenchState()
    s = { ...s, keyword: 'x', todo: { ...s.todo, priority: ['P1'] }, run: { state: 'completed' } }
    const cron = switchPartition(s, 'cron')
    expect(cron.partition).toBe('cron')
    expect(cron.keyword).toBe('x')
    expect(cron.todo.priority).toEqual(['P1'])
    expect(cron.run.state).toBe('completed')
    expect(todoQuery(cron)).toEqual(todoQuery(s))
    expect(runQuery(cron)).toEqual(runQuery(s))
    // The default partition is still the backlog.
    expect(defaultWorkbenchState().partition).toBe('todo')
  })
})

describe('workbench todo query state', () => {
  it('todoQuery omits state by default and carries reviewed', () => {
    const base = defaultWorkbenchState()
    expect(todoQuery(base)).toEqual({ view: 'default' })
    const reviewed = { ...base, todo: { ...base.todo, state: ['reviewed'] } }
    expect(todoQuery(reviewed)).toEqual({ view: 'default', state: 'reviewed' })
  })

  it('all maps to no state while done and reviewed map to explicit state', () => {
    expect(ALL_VALUE).toBe('all')
    expect(stateFromFilterValue('all')).toEqual([])
    expect(stateFilterValue([])).toBe('all')
    expect(stateFromFilterValue('done')).toEqual(['done'])
    expect(stateFromFilterValue('reviewed')).toEqual(['reviewed'])

    const done = { ...defaultWorkbenchState(), todo: { ...defaultTodoConditions(), state: stateFromFilterValue('done') } }
    expect(todoQuery(done).state).toBe('done')
    const reviewed = { ...done, todo: { ...done.todo, state: stateFromFilterValue('reviewed') } }
    expect(todoQuery(reviewed).state).toBe('reviewed')
    const all = { ...done, todo: { ...done.todo, state: stateFromFilterValue('all') } }
    expect(todoQuery(all)).toEqual({ view: 'default' })
    expect('state' in todoQuery(all)).toBe(false)
  })

  it('defaultTodoConditions has every condition at its default', () => {
    expect(defaultTodoConditions()).toEqual({
      content: 'default', state: [], priority: [], archived: 'exclude', sort: 'default',
    })
  })
})

describe('workbench todo contents (AC-2, AC-32)', () => {
  it('visibleContents lists six contents in the management page order', () => {
    expect(visibleContents('owner')).toEqual([
      'default', 'triage', 'transferred', 'batches', 'stats', 'members',
    ])
  })

  it('visibleContents hides triage for members', () => {
    expect(visibleContents('member')).toEqual(['default', 'transferred', 'batches', 'stats', 'members'])
    expect(visibleContents('agent')).toEqual(['default', 'transferred', 'batches', 'stats', 'members'])
    expect(visibleContents('owner')).toContain('triage')
    expect(visibleContents('triage')).toContain('triage')
    expect(visibleContents('member')).not.toContain('triage')
  })

  it('isListView is true for the three views only', () => {
    for (const content of ['default', 'triage', 'transferred'] as const) {
      expect(isListView(content), content).toBe(true)
    }
    for (const content of ['batches', 'stats', 'members'] as const) {
      expect(isListView(content), content).toBe(false)
    }
  })

  it('switch keeps content and conditions', () => {
    let s = defaultWorkbenchState()
    s = { ...s, todo: { ...s.todo, content: 'batches', sort: 'priority' as const } }
    const away = switchPartition(s, 'run')
    const back = switchPartition(away, 'todo')
    expect(back.partition).toBe('todo')
    expect(back.todo.content).toBe('batches')
    expect(back.todo.sort).toBe('priority')
    expect(visibleContents('owner')).toContain('default')
    expect(visibleContents('owner')).toContain('triage')
    expect(visibleContents('owner')).toContain('transferred')
  })
})

describe('workbench todo list conditions (AC-11, AC-17..AC-20)', () => {
  it('statistics opens the list with the archive included', () => {
    const current = { ...defaultTodoConditions(), content: 'stats' as const, state: ['done'], priority: ['P1'], sort: 'priority' as const }
    const next = statsListConditions(current)
    expect(next).toEqual({ content: 'default', state: [], priority: [], archived: 'include', sort: 'default' })
    const s = { ...defaultWorkbenchState(), todo: next }
    expect(todoQuery(s).archived).toBe('include')
    expect(todoQuery(s).view).toBe('default')
  })

  it('archived mode joins the list query', () => {
    const base = defaultWorkbenchState()
    expect(todoQuery(base).archived).toBeUndefined()
    const only = { ...base, todo: { ...base.todo, archived: 'only' as const } }
    expect(todoQuery(only).archived).toBe('only')
    expect(todoQuery({ ...base, todo: { ...base.todo, archived: 'exclude' as const } }).archived).toBeUndefined()
  })

  it('sort joins the list query only when it is priority', () => {
    const base = defaultWorkbenchState()
    expect(todoQuery(base).sort).toBeUndefined()
    const byPriority = { ...base, todo: { ...base.todo, sort: 'priority' as const } }
    expect(todoQuery(byPriority).sort).toBe('priority')
    expect(defaultTodoConditions()).toEqual({
      content: 'default', state: [], priority: [], archived: 'exclude', sort: 'default',
    })
  })

  it('several states become one comma union', () => {
    const base = defaultWorkbenchState()
    const two = { ...base, todo: { ...base.todo, state: ['done', 'reviewed'] } }
    expect(todoQuery(two).state).toBe('done,reviewed')
    const one = { ...base, todo: { ...base.todo, state: ['reviewed'] } }
    expect(todoQuery(one).state).toBe('reviewed')
    expect('state' in todoQuery(base)).toBe(false)
  })

  it('clear resets every condition and keeps the content', () => {
    let s = defaultWorkbenchState()
    s = {
      ...s,
      keyword: 'x',
      todo: { content: 'default', state: ['done'], priority: ['P1'], archived: 'only', sort: 'priority' },
    }
    const cleared = clearCurrent(s, 'todo')
    expect(cleared.keyword).toBe('')
    expect(cleared.todo).toEqual({ content: 'default', state: [], priority: [], archived: 'exclude', sort: 'default' })
    const onBatches = { ...s, todo: { ...s.todo, content: 'batches' as const } }
    expect(clearCurrent(onBatches, 'todo').todo).toEqual({
      content: 'batches', state: [], priority: [], archived: 'exclude', sort: 'default',
    })
    const withRun = { ...onBatches, partition: 'run' as const }
    const runCleared = clearCurrent(withRun, 'run')
    expect(runCleared.partition).toBe('run')
    expect(runCleared.todo.content).toBe('batches')
  })
})
