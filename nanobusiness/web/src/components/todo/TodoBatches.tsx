import { MemberPicker } from './MemberPicker'
import { useState } from 'react'
import type { ApiBatch, ApiTodo } from '../../lib/todoApi'
import { batchActions, batchStateLabelKey } from '../../lib/todoData'

type Props = {
  batches: ApiBatch[]
  canManage: boolean
  busy?: boolean
  onViewRun: (id: string) => void
  onStart: (batch: ApiBatch) => void
  onCreate: (name: string) => void
  onAct: (batch: ApiBatch, action: string, input: Record<string, unknown>) => void
  t: (key: string, options?: Record<string, unknown>) => string
}

// Batches are a person's cut: only scheduled todos enter, a frozen one cannot be
// edited, and the one start button asks for the run's inputs.
export function TodoBatches({ batches, canManage, busy, onCreate, onAct, onStart, onViewRun, t }: Props) {
  const [name, setName] = useState('')
  const [adding, setAdding] = useState('')
  const [selected, setSelected] = useState<ApiTodo[]>([])

  return (
    <section className="space-y-3">
      {canManage ? (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (!name.trim()) return
            onCreate(name.trim())
            setName('')
          }}
        >
          <input
            className="min-w-48 flex-1 rounded border border-border bg-background px-2 py-1.5 text-sm"
            placeholder={t('bu.todo.batch.namePlaceholder')}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <button type="submit" disabled={busy} className="rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground disabled:opacity-50">
            {t('bu.todo.batch.create')}
          </button>
        </form>
      ) : null}

      {batches.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('bu.todo.batch.empty')}</p>
      ) : (
        <ul className="space-y-2">
          {batches.map((batch) => {
            const actions = batchActions(batch)
            return (
              <li key={batch.id} className="rounded-md border border-border p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{batch.name}</span>
                  <span className="rounded border border-border px-1 text-xs">{t(batchStateLabelKey(batch.state))}</span>
                  <span className="text-xs text-muted-foreground">
                    {t('bu.todo.batch.members', { count: batch.members?.length ?? 0 })}
                  </span>
                </div>
                <ul className="mt-1 text-sm text-muted-foreground">
                  {(batch.members ?? []).map((member) => (
                    <li key={member.id}>
                      #{member.number} {member.title}
                      {batch.results?.filter((row) => row.todo_id === member.id).map((row) => (
                        <span key={row.todo_id}> · {t(`bu.todo.deliver.${row.result}`)}</span>
                      ))}
                    </li>
                  ))}
                </ul>
                {batch.instance_id ? (
                  <button type="button" className="text-sm text-primary" onClick={() => onViewRun(batch.instance_id!)}>
                    {t('bu.todo.deliver.view')} · {batch.instance_id}
                  </button>
                ) : null}
                {canManage ? (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {actions.includes('add') ? (
                      <div className="w-full">
                        <button type="button" className="text-sm text-primary" onClick={() => {
                          setSelected([])
                          setAdding(adding === batch.id ? '' : batch.id)
                        }}>{t('bu.todo.batch.add')}</button>
                        {adding === batch.id && (
                          <>
                            <MemberPicker unit={{ org: batch.org_id, bu: batch.bu_id }} selected={selected} onChange={setSelected} t={t} />
                            <button type="button" disabled={!selected.length || busy} className="mt-1 rounded border px-2 py-1 text-sm" onClick={() => {
                              onAct(batch, 'add', { member_ids: selected.map((row) => row.id) })
                              setSelected([])
                              setAdding('')
                            }}>{t('bu.todo.batch.addSelected')}</button>
                          </>
                        )}
                      </div>
                    ) : null}
                    {actions.includes('freeze') ? (
                      <button type="button" className="rounded border border-border px-2 py-1 text-sm" onClick={() => onAct(batch, 'freeze', {})}>
                        {t('bu.todo.batch.freeze')}
                      </button>
                    ) : null}
                    {actions.includes('cancel') ? (
                      <button
                        type="button"
                        className="rounded border border-red-300 px-2 py-1 text-sm text-red-700"
                        onClick={() => {
                          const reason = window.prompt(t('bu.todo.batch.cancelReason')) ?? ''
                          if (reason.trim()) onAct(batch, 'cancel', { reason })
                        }}
                      >
                        {t('bu.todo.batch.cancel')}
                      </button>
                    ) : null}
                    {actions.includes('start') ? (
                    <button type="button" disabled={busy || !batch.members?.length} className="rounded-md bg-primary px-2 py-1 text-sm text-primary-foreground" onClick={() => onStart(batch)}>
                      {t('bu.todo.batch.start')}
                    </button>
                  ) : null}
                  </div>
                ) : null}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
