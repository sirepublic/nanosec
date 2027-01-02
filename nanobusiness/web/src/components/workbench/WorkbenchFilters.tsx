import type { Partition, TodoConditions } from '../../lib/workbenchFilters'
import { ALL_VALUE } from '../../lib/workbenchFilters'
import { SelectField, type UiKit } from '../SelectField'
import { TodoFilterPopover } from './TodoFilterPopover'

type Props = {
  ui: UiKit
  partition: Partition
  todo: TodoConditions
  runState: string
  onTodo: (patch: Partial<TodoConditions>) => void
  onRunState: (value: string) => void
  onClear: () => void
  t: (key: string, options?: Record<string, unknown>) => string
}

// The three partitions share one filter area in the header's first row. The
// widths are a budget, not a preference (L-2): backlog 68 + 32 + 32 + 8 = 140,
// runs 96 + 32 + 4 = 132, and the worst-case English header only fits one row
// with exactly these. The status union, archive scope and sort order live in
// one popover behind a 32×32 named button; the clear control is a 32×32 icon
// button named by bu.panel.clear: its text form was 44px wider than the row
// could give.
const FILTERS_CLASS = 'flex shrink-0 items-center gap-1 max-sm:order-3 max-sm:basis-full'

export function WorkbenchFilters({
  ui, partition, todo, runState, onTodo, onRunState, onClear, t,
}: Props) {
  if (partition === 'cron') return null

  const clear = (
    <ui.Button
      data-workbench-clear=""
      size="icon"
      variant="ghost"
      className="h-8 w-8 shrink-0"
      aria-label={t('bu.panel.clear')}
      title={t('bu.panel.clear')}
      onClick={onClear}
    >
      <span aria-hidden="true">×</span>
    </ui.Button>
  )

  if (partition === 'todo') {
    return (
      <div data-workbench-filters="" className={FILTERS_CLASS}>
        <SelectField
          ui={ui}
          data-todo-priority=""
          className="w-[68px]"
          ariaLabel={t('bu.todo.filter.priority')}
          value={todo.priority[0] ?? ALL_VALUE}
          options={[
            { value: ALL_VALUE, label: t('bu.todo.filter.all') },
            ...['P0', 'P1', 'P2', 'P3'].map((p) => ({ value: p, label: t(`bu.todo.priority.${p}`) })),
            { value: 'unset', label: t('bu.todo.filter.unset') },
          ]}
          onChange={(value: string) => onTodo({ priority: value === ALL_VALUE ? [] : [value] })}
        />
        <TodoFilterPopover ui={ui} todo={todo} onTodo={onTodo} t={t} />
        {clear}
      </div>
    )
  }

  return (
    <div data-workbench-filters="" className={FILTERS_CLASS}>
      <SelectField
        ui={ui}
        data-run-filter="state"
        className="w-24"
        ariaLabel={t('bu.panel.filter.label')}
        value={runState}
        options={[
          { value: 'running', label: t('bu.panel.filter.running') },
          { value: 'completed', label: t('bu.panel.filter.completed') },
          { value: 'cancelled', label: t('bu.panel.filter.cancelled') },
          { value: 'all', label: t('bu.panel.filter.all') },
        ]}
        onChange={(value) => onRunState(value)}
      />
      {clear}
    </div>
  )
}
