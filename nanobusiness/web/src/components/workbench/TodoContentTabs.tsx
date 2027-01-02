import type { TodoContent } from '../../lib/workbenchFilters'
import { visibleContents } from '../../lib/workbenchFilters'

type Props = {
  content: TodoContent
  role: string
  onContent: (content: TodoContent) => void
  t: (key: string, options?: Record<string, unknown>) => string
}

// The backlog partition's contents sit one row below the header: the visible
// views first, then batches, statistics and members. The triage tab is decided
// here and only here (through visibleContents), and the row wraps instead of
// scrolling on a narrow screen (AC-30, AC-32).
export function TodoContentTabs({ content, role, onContent, t }: Props) {
  return (
    <div
      data-workbench-contents=""
      role="tablist"
      aria-label={t('bu.panel.content.label')}
      className="flex flex-wrap items-center gap-1 border-b px-2 py-1"
    >
      {visibleContents(role).map((item) => (
        <button
          key={item}
          role="tab"
          type="button"
          data-content={item}
          aria-selected={content === item}
          onClick={() => onContent(item)}
          className={
            content === item
              ? 'h-8 border-b-2 border-primary px-1 text-xs font-medium'
              : 'h-8 px-1 text-xs text-muted-foreground hover:text-foreground'
          }
        >
          {t(`bu.todo.tab.${item}`)}
        </button>
      ))}
    </div>
  )
}
