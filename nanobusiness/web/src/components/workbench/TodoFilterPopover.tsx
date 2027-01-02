import type { ArchivedScope, TodoConditions, TodoSort } from '../../lib/workbenchFilters'
import { toggleValue } from '../../lib/todoFilter'
import { LIST_STATUS_FILTERS } from '../../lib/todoStatus'
import type { UiKit } from '../SelectField'

type Props = {
  ui: UiKit
  todo: TodoConditions
  onTodo: (patch: Partial<TodoConditions>) => void
  t: (key: string, options?: Record<string, unknown>) => string
}

const GROUP_CLASS = 'space-y-1'
const LABEL_CLASS = 'text-[11px] font-medium text-muted-foreground'
const CHIP_ON = 'rounded bg-primary px-2 py-0.5 text-xs text-primary-foreground'
const CHIP_OFF = 'rounded border border-border px-2 py-0.5 text-xs'

// The filters the header row could not fit (U-3): the status union, the archive
// scope and the sort order live in one popover opened from a 32px named button.
// Every control is a native button so the popover is reachable by Tab once it
// is open (AC-31).
export function TodoFilterPopover({ ui, todo, onTodo, t }: Props) {
  return (
    <ui.Popover
      align="end"
      className="w-60 p-2"
      trigger={
        <ui.Button
          data-workbench-filters-more=""
          size="icon"
          variant="outline"
          className="h-8 w-8 shrink-0"
          aria-label={t('bu.panel.filters.open')}
          title={t('bu.panel.filters.open')}
        >
          <span aria-hidden="true">⋯</span>
        </ui.Button>
      }
    >
      <div data-todo-more-filters="" className="space-y-2">
        <div role="group" aria-label={t('bu.todo.field.status')} className={GROUP_CLASS}>
          <span className={LABEL_CLASS}>{t('bu.todo.field.status')}</span>
          <div className="flex flex-wrap gap-1">
            {LIST_STATUS_FILTERS.map((status) => (
              <button
                key={status}
                type="button"
                data-todo-status-multi={status}
                aria-pressed={todo.state.includes(status)}
                onClick={() => onTodo({ state: toggleValue(todo.state, status) })}
                className={todo.state.includes(status) ? CHIP_ON : CHIP_OFF}
              >
                {t(`bu.todo.status.${status}`)}
              </button>
            ))}
          </div>
        </div>
        <div role="group" aria-label={t('bu.todo.filter.archived.label')} className={GROUP_CLASS}>
          <span className={LABEL_CLASS}>{t('bu.todo.filter.archived.label')}</span>
          <div className="flex flex-wrap gap-1">
            {(['exclude', 'only'] as ArchivedScope[]).map((archived) => (
              <button
                key={archived}
                type="button"
                data-todo-archived={archived}
                aria-pressed={todo.archived === archived}
                onClick={() => onTodo({ archived })}
                className={todo.archived === archived ? CHIP_ON : CHIP_OFF}
              >
                {t(`bu.todo.filter.archived.${archived}`)}
              </button>
            ))}
          </div>
        </div>
        <div role="group" aria-label={t('bu.todo.sort.label')} className={GROUP_CLASS}>
          <span className={LABEL_CLASS}>{t('bu.todo.sort.label')}</span>
          <div className="flex flex-wrap gap-1">
            {(['default', 'priority'] as TodoSort[]).map((sort) => (
              <button
                key={sort}
                type="button"
                data-todo-sort={sort}
                aria-pressed={todo.sort === sort}
                onClick={() => onTodo({ sort })}
                className={todo.sort === sort ? CHIP_ON : CHIP_OFF}
              >
                {t(`bu.todo.sort.${sort}`)}
              </button>
            ))}
          </div>
        </div>
      </div>
    </ui.Popover>
  )
}
