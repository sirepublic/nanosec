// Members pane wiring: roles are readable, the triage toggle flips on
// is_triage, and every management control sits behind canManage (AC-14..16).

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const source = readFileSync(fileURLToPath(new URL('./TodoMembers.tsx', import.meta.url)), 'utf8')

describe('shared todo members', () => {
  it('lists the principal and the role label', () => {
    expect(source).toContain('member.principal')
    expect(source).toContain('t(`bu.todo.role.${member.role}`)')
  })

  it('triage toggle flips on is_triage', () => {
    expect(source).toContain('onTriage(member.principal, !member.is_triage)')
    expect(source).toContain("t('bu.todo.member.grantTriage')")
    expect(source).toContain("t('bu.todo.member.revokeTriage')")
  })

  it('only non-owners get a remove button', () => {
    expect(source).toContain('{!member.is_owner ?')
    const removeAt = source.indexOf('bu.todo.member.remove')
    expect(removeAt).toBeGreaterThan(source.indexOf('{!member.is_owner ?'))
    expect(source.slice(source.indexOf('{!member.is_owner ?'), removeAt)).not.toContain('bu.todo.member.grantTriage')
  })

  it('add form and row actions hide for non-owners', () => {
    expect((source.match(/canManage \?/g) ?? []).length).toBe(2)
    const firstGate = source.indexOf('canManage ?')
    const secondGate = source.indexOf('canManage ?', firstGate + 1)
    const addForm = source.slice(firstGate, secondGate)
    expect(addForm).toContain('bu.todo.member.placeholder')
    expect(addForm).toContain("t('bu.todo.member.add')")
    expect(addForm).not.toContain('bu.todo.member.grantTriage')
    const rowActions = source.slice(secondGate)
    expect(rowActions).toContain('onTriage(member.principal, !member.is_triage)')
    expect(rowActions).toContain('{!member.is_owner ?')
  })
})
