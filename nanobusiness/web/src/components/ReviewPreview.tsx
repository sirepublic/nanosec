import { useEffect, useState } from 'react'
import type { PanelContext } from '../contract'
import { readVersion, versionLink, type ReviewWork } from '../lib/reviewWork'

export function ReviewPreview({ ctx, work, onReady, comparison }: {
  ctx: PanelContext
  work: ReviewWork
  onReady?: () => void
  comparison?: boolean
}) {
  const [body, setBody] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [reload, setReload] = useState(0)
  const link = versionLink(work)
  useEffect(() => {
    const controller = new AbortController()
    setBody(null)
    setFailed(false)
    readVersion(work, controller.signal).then((html) => {
      if (!controller.signal.aborted) setBody(html)
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true)
    })
    return () => controller.abort()
  }, [work.space, work.id, work.seq, work.revision, reload])
  return (
    <section className="space-y-2 rounded-md border p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <b>{work.asset} · v{work.seq} · {comparison ? ctx.t('bu.task.pinnedForCompare') : ctx.t('bu.task.submittedVersion')}</b>
        {link && <a className="text-primary" href={link} target="_blank" rel="noopener noreferrer">{ctx.t('bu.task.openVersion')} ↗</a>}
      </div>
      {failed ? (
        <div role="alert">{ctx.t('bu.task.workUnavailable')} <button type="button" className="text-primary" onClick={() => setReload((v) => v + 1)}>{ctx.t('bu.task.retryWork')}</button></div>
      ) : body === null ? <p>{ctx.t('bu.console.loading')}</p> : (
        <iframe title={`${work.asset} v${work.seq}`} sandbox="allow-scripts" referrerPolicy="no-referrer"
          className="h-[52vh] w-full rounded border bg-white" srcDoc={body} onLoad={onReady} />
      )}
    </section>
  )
}
