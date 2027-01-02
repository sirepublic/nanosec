// The backlog partition's content row: the visible views first, then batches,
// statistics and members. No DOM here, so the tab semantics, the role gate and
// the narrow-screen wrap are pinned against the source.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const source = readFileSync(fileURLToPath(new URL('./TodoContentTabs.tsx', import.meta.url)), 'utf8')

describe('workbench todo content tabs', () => {
  it('each content is a focusable named tab', () => {
    expect(source).toContain('data-workbench-contents')
    expect(source).toContain('role="tablist"')
    expect(source).toContain("aria-label={t('bu.panel.content.label')}")
    expect(source).toContain('role="tab"')
    expect(source).toContain('type="button"')
    expect(source).toContain('data-content={item}')
    expect(source).toContain('aria-selected={content === item}')
    expect(source).toContain('onClick={() => onContent(item)}')
    expect(source).toContain('t(`bu.todo.tab.${item}`)')
    expect(source).not.toContain('aria-hidden')
  })

  it('renders only the contents the role may see', () => {
    expect(source).toContain('visibleContents(role)')
    expect(source).not.toContain("'batches', 'stats', 'members'")
  })

  it('the content row wraps instead of scrolling', () => {
    expect(source).toContain('flex flex-wrap items-center gap-1')
    expect(source).not.toContain('overflow-x-auto')
    expect(source).not.toContain('whitespace-nowrap')
  })
})
