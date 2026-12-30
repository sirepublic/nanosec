import { useState } from 'react'
import { useBuResource } from '../../hooks/useBuResource'
import { todoApi, type ApiTodo, type UnitKey } from '../../lib/todoApi'
import { deliverBlocked, todoRef } from '../../lib/todoData'

type Props = {
  unit: UnitKey
  exclude?: string
  selected: ApiTodo[]
  onChange: (rows: ApiTodo[]) => void
  t: (key: string, options?: Record<string, unknown>) => string
}

export function MemberPicker({ unit, exclude, selected, onChange, t }: Props) {
  const [page, setPage] = useState(1)
  const [query, setQuery] = useState('')
  const result = useBuResource(
    () => todoApi.list(unit, { state: 'schedulable', q: query.trim(), page, limit: 20 }),
    [unit.org, unit.bu, query, page],
  )
  const rows = (result.data?.todos ?? []).filter((row) => row.id !== exclude && !deliverBlocked(row))
  const picked = new Set(selected.map((row) => row.id))
  const remove = (id: string) => onChange(selected.filter((row) => row.id !== id))
  const more = result.data && page * result.data.limit < result.data.total
  return (
    <div className="space-y-2 text-sm">
      <input type="search" value={query} aria-label={t('bu.todo.search.placeholder')} placeholder={t('bu.todo.search.placeholder')}
        onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault() }}
        onChange={(event) => { setQuery(event.target.value); setPage(1) }}
        className="w-full rounded border border-border bg-background px-2 py-1" />
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {selected.map((row) => (
            <button type="button" className="rounded bg-muted px-2 py-1 text-xs" key={row.id} onClick={() => remove(row.id)}>
              {todoRef(row)} {row.title} ×
            </button>
          ))}
        </div>
      )}
      {result.loading ? <p>{t('bu.console.loading')}</p> : result.error ? <p role="alert">{result.error}</p> : (
        <ul className="max-h-52 space-y-1 overflow-y-auto">
          {rows.length === 0 && <li>{t('bu.todo.batch.noSchedulable')}</li>}
          {rows.map((row) => (
            <li key={row.id}>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={picked.has(row.id)} onChange={(event) => event.target.checked ? onChange([...selected, row]) : remove(row.id)} />
                {todoRef(row)} {row.title}
              </label>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center gap-3">
        <button type="button" disabled={page === 1 || result.loading} onClick={() => setPage(page - 1)}>{t('bu.todo.deliver.prev')}</button>
        <span>{page}</span>
        <button type="button" disabled={!more || result.loading} onClick={() => setPage(page + 1)}>{t('bu.todo.deliver.next')}</button>
      </div>
    </div>
  )
}
