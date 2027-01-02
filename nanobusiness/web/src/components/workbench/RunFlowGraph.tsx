import { buildGraph } from '../../lib/buGraph'
import { layoutGraph, roleClass, type GraphPoint } from '../../lib/buGraphLayout'
import { taskStateLabel } from '../../lib/buStatus'
import { runEdges, runNodeLabel, runNodeLine, runNodes, type InstanceSpec } from '../../lib/runGraph'

type RunTask = { id: string; key: string; state: string; stalled?: boolean }

type Props = {
  tasks: RunTask[]
  titleByKey: Map<string, string>
  spec?: InstanceSpec | null
  currentId?: string
  activeId: string
  onPick: (taskId: string) => void
  t: (key: string, options?: Record<string, unknown>) => string
}

function polyline(points: GraphPoint[]): string {
  return points.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x},${point.y}`).join(' ')
}

// The running run's task area: one native button per task, placed on the same
// geometry the definition projection uses, with the task-to-task transitions
// drawn underneath as orthogonal routes. Picking a node only reports the task
// id — the panel owns the selection, so a poll keeps it.
export function RunFlowGraph({ tasks, titleByKey, spec, currentId, activeId, onPick, t }: Props) {
  const graph = buildGraph(runNodes(tasks, titleByKey, spec ?? undefined), runEdges(spec ?? undefined, tasks.map((task) => task.key)))
  const layout = layoutGraph(graph)
  const boxByKey = new Map(layout.boxes.map((box) => [box.key, box]))
  return (
    <div
      data-run-flow=""
      role="group"
      aria-label={t('bu.panel.run.graph.label')}
      className="max-h-96 min-w-0 overflow-auto rounded-md border bg-background p-2"
    >
      <div className="relative" style={{ width: layout.width, height: layout.height }}>
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute left-0 top-0"
          width={layout.width}
          height={layout.height}
        >
          <defs>
            <marker
              id="bu-run-arrow"
              markerWidth="10"
              markerHeight="10"
              refX="9"
              refY="5"
              orient="auto"
              markerUnits="userSpaceOnUse"
            >
              <path d="M1,1 L9,5 L1,9 z" className="bu-arrow-tip" />
            </marker>
          </defs>
          {layout.routes.map((route) => (
            <path
              key={route.edgeId}
              data-run-edge={route.edgeId}
              data-edge-from={route.from}
              data-edge-to={route.to}
              className="bu-edge"
              d={polyline(route.points)}
              markerEnd="url(#bu-run-arrow)"
            />
          ))}
        </svg>
        {tasks.map((task) => {
          const box = boxByKey.get(task.key)
          if (!box) return null
          const current = task.id === currentId
          const selected = task.id === activeId
          const name = box.label
          const line = runNodeLine(t(taskStateLabel(task.state, task.stalled)), current, selected, t)
          const label = runNodeLabel(name, line)
          return (
            <button
              key={task.id}
              type="button"
              data-run-node={task.key}
              data-task-state={task.state}
              data-task-current={current ? 'true' : undefined}
              aria-current={current ? 'step' : undefined}
              aria-pressed={selected}
              aria-label={label}
              title={label}
              onClick={() => onPick(task.id)}
              style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
              className={
                'absolute flex flex-col items-start justify-center overflow-hidden rounded-md border bg-card px-1.5 text-left focus-visible:ring-2 focus-visible:ring-primary '
                + roleClass(box.roleIndex)
                + (current ? ' border-primary' : '')
                + (selected ? ' ring-1 ring-primary' : '')
              }
            >
              <span data-run-node-name="" className="max-w-full truncate text-[11px] font-semibold leading-tight text-foreground">{name}</span>
              <span data-run-node-state="" className="max-w-full truncate text-[9px] leading-tight text-muted-foreground">{line}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
