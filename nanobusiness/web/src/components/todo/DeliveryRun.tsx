import { useState } from 'react'
import type { PanelContext } from '../../contract'
import { buApi } from '../../lib/buApi'
import { pickCurrent } from '../../lib/panelTasks'
import { useBuResource } from '../../hooks/useBuResource'
import { RunTaskList } from '../workbench/RunTaskList'
import { TaskDetail } from '../TaskDetail'

export function DeliveryRun({ ctx, id, onClose }: { ctx: PanelContext; id: string; onClose: () => void }) {
  const { Dialog, DialogContent, DialogTitle, DialogDescription } = ctx.ui
  const instance = useBuResource(() => buApi.instance(id), [id])
  const [picked, setPicked] = useState('')
  const tasks = instance.data?.tasks ?? []
  const terminal = tasks.find((task) => task.id === instance.data?.workflow.terminal_task_id)
  const current = terminal ?? pickCurrent(tasks)
  const active = tasks.find((task) => task.id === picked) ?? current
  const titles = new Map((instance.data?.version?.spec?.tasks ?? []).map((task) => [task.id, task.title ?? task.id]))
  return (
    <Dialog open onOpenChange={(open: boolean) => { if (!open) onClose() }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-3xl">
        <DialogTitle>{ctx.t('bu.todo.deliver.view')}</DialogTitle>
        <DialogDescription>{id} · {instance.data?.workflow.workflow_id}</DialogDescription>
        {instance.loading && <p>{ctx.t('bu.console.loading')}</p>}
        {instance.error && <p role="alert">{instance.error}</p>}
        <RunTaskList ctx={ctx} ui={ctx.ui} tasks={tasks} titleByKey={titles} currentId={current?.id}
          activeId={active?.id ?? ''} workflowId={id} onPick={setPicked} t={ctx.t} />
        {active && <TaskDetail key={active.id} ctx={ctx} taskId={active.id} variant="workbench" onChanged={instance.reload} />}
      </DialogContent>
    </Dialog>
  )
}
