// The popover that holds the filters the header row could not fit: the status
// union, the archive scope and the sort order. No DOM here, so the named
// groups, the reachable controls and the query wiring are pinned to the source.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const source = readFileSync(fileURLToPath(new URL('./TodoFilterPopover.tsx', import.meta.url)), 'utf8')

describe('workbench todo filter popover', () => {
  it('three labelled groups with named buttons', () => {
    expect((source.match(/role="group"/g) ?? []).length).toBe(3)
    expect(source).toContain("aria-label={t('bu.todo.field.status')}")
    expect(source).toContain("aria-label={t('bu.todo.filter.archived.label')}")
    expect(source).toContain("aria-label={t('bu.todo.sort.label')}")
    expect(source).toContain('data-workbench-filters-more')
    expect(source).toContain('data-todo-more-filters')
    expect(source).toContain("aria-label={t('bu.panel.filters.open')}")
    expect(source).toContain("title={t('bu.panel.filters.open')}")
    expect((source.match(/type="button"/g) ?? []).length).toBe(3)
  })

  it('status is a multi-select union of the eight statuses', () => {
    expect(source).toContain('LIST_STATUS_FILTERS.map')
    expect(source).not.toContain('data-todo-status-multi=""')
    expect(source).toContain('data-todo-status-multi={status}')
    expect(source).toContain('aria-pressed={todo.state.includes(status)}')
    expect(source).toContain('onTodo({ state: toggleValue(todo.state, status) })')
    expect(source).toContain('t(`bu.todo.status.${status}`)')
  })

  it('archive scope offers exclude and only', () => {
    expect(source).toContain('data-todo-archived={archived}')
    expect(source).toContain("(['exclude', 'only'] as ArchivedScope[])")
    expect(source).toContain('onTodo({ archived })')
    expect(source).toContain('t(`bu.todo.filter.archived.${archived}`)')
    expect(source).not.toContain("'include'")
  })

  it('sort offers default and priority', () => {
    expect(source).toContain('data-todo-sort={sort}')
    expect(source).toContain("(['default', 'priority'] as TodoSort[])")
    expect(source).toContain('onTodo({ sort })')
    expect(source).toContain('t(`bu.todo.sort.${sort}`)')
  })

  it('no horizontal scroller in the popover', () => {
    expect(source).not.toContain('overflow-x-auto')
    expect(source).not.toContain('whitespace-nowrap')
  })
})
