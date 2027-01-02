// The three-partition workbench's pure state.
//
// A partition switch may only change `partition`: nothing else here is derived
// from it, which is what keeps "switching does not refetch" (AC-40/41) a
// property of the shape rather than of a component's effect deps. The cron
// partition is account-wide and never reads the unit selector.

export type Partition = 'todo' | 'run' | 'cron'
export type TodoView = 'default' | 'triage' | 'transferred'
// The six contents the backlog partition can show, in the management page's
// order: the three views are the list read with a different `view`, the other
// three are the shared management panes (batches, statistics, members).
export type TodoContent = TodoView | 'batches' | 'stats' | 'members'
export type ArchivedScope = 'exclude' | 'only' | 'include'
export type TodoSort = 'default' | 'priority'

export type TodoConditions = {
  content: TodoContent
  state: string[]
  // Priority is a backlog-only condition: the run partition keeps it but never
  // applies it, and `runQuery` does not read it (FR-20).
  priority: string[]
  archived: ArchivedScope
  sort: TodoSort
}

/** ALL_VALUE is the select sentinel for "no condition": Radix SelectItem
 *  refuses an empty value, and the query builder omits the parameter. */
export const ALL_VALUE = 'all'

export function stateFilterValue(state: string[]): string {
  return state[0] ?? ALL_VALUE
}

export function stateFromFilterValue(value: string): string[] {
  return value === ALL_VALUE ? [] : [value]
}

export type RunState = 'running' | 'completed' | 'cancelled' | 'all'
export type RunConditions = { state: RunState }

export type WorkbenchState = {
  partition: Partition
  keyword: string
  todo: TodoConditions
  run: RunConditions
}

export function defaultTodoConditions(content: TodoContent = 'default'): TodoConditions {
  return { content, state: [], priority: [], archived: 'exclude', sort: 'default' }
}

export function defaultWorkbenchState(): WorkbenchState {
  return { partition: 'todo', keyword: '', todo: defaultTodoConditions(), run: { state: 'running' } }
}

export function switchPartition(s: WorkbenchState, p: Partition): WorkbenchState {
  return { ...s, partition: p }
}

/** clearCurrent resets the keyword and the current partition's conditions only:
 *  the other partition keeps what was chosen there, and so does the partition
 *  itself (C-16). The backlog keeps its content: clearing the filters must not
 *  bounce a person off the batches, statistics or members pane (D-4). */
export function clearCurrent(s: WorkbenchState, partition: Partition): WorkbenchState {
  if (partition === 'todo') return { ...s, keyword: '', todo: defaultTodoConditions(s.todo.content) }
  if (partition === 'run') return { ...s, keyword: '', run: { state: 'running' } }
  return { ...s, keyword: '' }
}

export function todoQuery(s: WorkbenchState): Record<string, string> {
  const q: Record<string, string> = {}
  if (isListView(s.todo.content)) q.view = s.todo.content
  if (s.todo.state.length) q.state = s.todo.state.join(',')
  if (s.todo.priority.length) q.priority = s.todo.priority.join(',')
  if (s.todo.archived !== 'exclude') q.archived = s.todo.archived
  if (s.todo.sort !== 'default') q.sort = s.todo.sort
  const keyword = s.keyword.trim()
  if (keyword) q.q = keyword
  return q
}

export function runQuery(s: WorkbenchState): Record<string, string> {
  const q: Record<string, string> = {}
  if (s.run.state !== 'all') q.state = s.run.state
  const keyword = s.keyword.trim()
  if (keyword) q.q = keyword
  return q
}

/** The triage view is owner/triage only; a member still sees the default and
 *  the handed-over views (FR-17). */
export function visibleViews(role: string): TodoView[] {
  if (role === 'owner' || role === 'triage') return ['default', 'triage', 'transferred']
  return ['default', 'transferred']
}

/** The backlog partition's content tabs: the visible views first, then the
 *  three management panes every role that may open the unit can see (D-2). */
export function visibleContents(role: string): TodoContent[] {
  return [...visibleViews(role), 'batches', 'stats', 'members']
}

/** Only the three views read the todo list; the other contents are separate
 *  reads, so they neither send the list query nor split the panel in two. */
export function isListView(content: TodoContent): boolean {
  return content === 'default' || content === 'triage' || content === 'transferred'
}

/** What "open the list from statistics" sets: the archive is included and every
 *  other condition is defaulted, so the footer total equals the statistics total
 *  (D-5, the same shape as the management page's statsFilter). */
export function statsListConditions(_current: TodoConditions): TodoConditions {
  return { ...defaultTodoConditions(), archived: 'include' }
}
