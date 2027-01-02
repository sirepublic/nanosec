// Batches pane wiring: the management page's shared component, the owner-only
// controls around it, and the cancel reason asked on the row (AC-6, AC-7, AC-9).

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const source = readFileSync(fileURLToPath(new URL('./TodoBatches.tsx', import.meta.url)), 'utf8')

describe('shared todo batches', () => {
  it('renders name, state, count and the member rows', () => {
    expect(source).toContain('batch.name')
    expect(source).toContain('batchStateLabelKey(batch.state)')
    expect(source).toContain("t('bu.todo.batch.members'")
    expect(source).toContain('#{member.number} {member.title}')
  })

  it('cancel asks for a reason and sends none when empty', () => {
    expect(source).toContain("window.prompt(t('bu.todo.batch.cancelReason'))")
    expect(source).toContain("if (reason.trim()) onAct(batch, 'cancel', { reason })")
  })

  it('management controls hide for non-owners', () => {
    expect((source.match(/canManage \?/g) ?? []).length).toBe(2)
    const viewAt = source.indexOf('bu.todo.deliver.view')
    const firstGate = source.indexOf('canManage ?')
    const secondGate = source.indexOf('canManage ?', firstGate + 1)
    expect(viewAt).toBeGreaterThan(firstGate)
    expect(viewAt).toBeLessThan(secondGate)
    expect(source.slice(secondGate)).toContain('bu.todo.batch.addSelected')
    expect(source.slice(secondGate)).toContain('bu.todo.batch.freeze')
    expect(source.slice(secondGate)).toContain('bu.todo.batch.cancel')
    expect(source.slice(secondGate)).toContain('bu.todo.batch.start')
    expect(source.slice(0, firstGate)).not.toContain('bu.todo.batch.create')
    expect(source.slice(firstGate, secondGate)).toContain('bu.todo.batch.create')
  })

  it('the add action reuses the member picker and the action list', () => {
    expect(source).toContain('batchActions(batch)')
    expect(source).toContain('<MemberPicker')
    expect(source).toContain("onAct(batch, 'add', { member_ids: selected.map((row) => row.id) })")
    expect(source).toContain("t('bu.todo.batch.addSelected')")
  })
})
