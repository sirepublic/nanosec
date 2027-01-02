import { useState } from 'react'
import type { PinnedWork } from '../../lib/reviewWork'
import type { PanelContext } from '../../contract'
import type { InstanceData, InstanceTask } from '../../lib/buApi'
import { timeText } from '../../lib/buData'
import { runFlowLabel } from '../../lib/buDisplay'
import type { RunRow } from '../../lib/buFixtures'
import { isHistory, runBadge } from '../../lib/panelTasks'
import type { UiKit } from '../SelectField'
import { TaskDetail } from '../TaskDetail'
import { RunFlowGraph } from './RunFlowGraph'
import { RunTaskList } from './RunTaskList'

type Props = {
  ctx: PanelContext
  ui: UiKit
  run: RunRow
  instance?: InstanceData | null
  tasks: InstanceTask[]
  titleByKey: Map<string, string>
  current?: InstanceTask
  activeTask: string
  onPickTask: (taskId: string) => void
  onChanged: () => void
  t: (key: string, options?: Record<string, unknown>) => string
}

// One skeleton for every run state: title, status bar, field grid, the task
// area and this task's detail. A running run draws its tasks as a graph in the
// task area; finished and cancelled runs keep the task list. The section order
// and the field labels are the same, so the two details read as one screen.
export function RunDetail({
  ctx, ui, run, instance, tasks, titleByKey, current, activeTask, onPickTask, onChanged, t,
}: Props) {
  const { Badge } = ui
  const [pin, setPin] = useState<PinnedWork | null>(null)
  const badge = runBadge(run)
  const none = t('bu.task.none')
  const history = isHistory(run.state)
  const now = new Date()
  const timeOr = (iso?: string) => {
    const text = timeText(iso, now)
    return text === '—' ? none : text
  }
  const currentName = current ? (titleByKey.get(current.key) || current.key) : none
  const activeRunTask = tasks.find((task) => task.id === activeTask)
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div data-run-scroll="" className="min-h-0 flex-1 overflow-y-auto p-3">
        <div data-run-title="">
          <p className="font-mono text-xs text-muted-foreground">{run.id}</p>
          <h2 className="text-lg font-semibold">{runFlowLabel(run)}</h2>
        </div>
        <div data-run-statusbar="" className="flex flex-wrap items-center gap-2 border-b py-2">
          <Badge variant={badge.variant} className={run.state === 'cancelled' ? 'opacity-70' : undefined}>
            {badge.label.kind === 'i18n' ? t(badge.label.key) : badge.label.text}
          </Badge>
          <span data-run-progress="" className="text-xs text-muted-foreground">{run.done ?? 0}/{run.total ?? 0}</span>
          {history ? (
            <span data-run-last-activity="" className="text-xs text-muted-foreground">
              {t('bu.panel.run.endedAt', { at: timeText(run.endedAt, now) })}
            </span>
          ) : (
            <span data-run-last-activity="" className="text-xs text-muted-foreground">
              {t('bu.task.lastActivity')} {timeText(run.lastActivityAt, now)}
            </span>
          )}
        </div>
        <dl data-run-fields="" className="grid grid-cols-2 gap-x-4 gap-y-1 py-2 text-xs sm:grid-cols-4">
          <div data-run-field="started">
            <dt className="text-muted-foreground">{t('bu.panel.run.field.started')}</dt>
            <dd>{timeOr(instance?.workflow?.started_at)}</dd>
          </div>
          <div data-run-field="ended">
            <dt className="text-muted-foreground">{t('bu.panel.run.field.ended')}</dt>
            <dd>{timeOr(instance?.workflow?.ended_at)}</dd>
          </div>
          <div data-run-field="currentTask">
            <dt className="text-muted-foreground">{t('bu.panel.run.field.currentTask')}</dt>
            <dd>{currentName}</dd>
          </div>
          <div data-run-field="lastActivity">
            <dt className="text-muted-foreground">{t('bu.panel.run.field.lastActivity')}</dt>
            <dd>{timeOr(run.lastActivityAt)}</dd>
          </div>
        </dl>
        <section data-run-section="tasks">
          <h3 className="pb-1 text-xs font-medium text-muted-foreground">{t('bu.panel.run.section.tasks')}</h3>
          {history ? (
            <RunTaskList
              ctx={ctx}
              ui={ui}
              tasks={tasks}
              titleByKey={titleByKey}
              currentId={current?.id}
              activeId={activeTask}
              workflowId={instance?.workflow?.id}
              onPick={onPickTask}
              t={t}
            />
          ) : (
            <RunFlowGraph
              tasks={tasks}
              titleByKey={titleByKey}
              spec={instance?.version?.spec}
              currentId={current?.id}
              activeId={activeTask}
              onPick={onPickTask}
              t={t}
            />
          )}
        </section>
        <section data-run-task-detail="">
          {activeRunTask ? (
            <TaskDetail key={activeTask} ctx={ctx} taskId={activeTask} variant="workbench" onChanged={onChanged}
              pin={pin} onPin={setPin} />
          ) : (
            <div data-run-no-task="" className="p-4 text-xs text-muted-foreground">{t('bu.panel.run.pickTask')}</div>
          )}
        </section>
      </div>
    </div>
  )
}
