import { Fragment, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Activity as ActivityIcon, Package } from 'lucide-react'
import { operationTitle, t } from '../lib/i18n'
import type { Activity } from '../lib/types'
export function ActivityWorkspace({ activities }: { activities: Activity[] }) {
  useTranslation()
  const [page, setPage] = useState(1)
  const total = Math.max(1, Math.ceil(activities.length / 12))
  const current = Math.min(page, total)
  const pages = Array.from({ length: total }, (_, i) => i + 1).filter(n => n === 1 || n === total || Math.abs(n - current) <= 2)
  useEffect(() => { setPage(p => Math.min(p, total)) }, [total])
  return <section className="workspace-page activity-workspace"><div className="page-heading"><div><div className="eyebrow">{t('activity.eyebrow')}</div><h1>{t('activity.title')}</h1><p>{t('activity.description')}</p></div></div>
    {activities.length ? <><div className="activity-list" role="list" aria-label={t('activity.title')}>{activities.slice((current - 1) * 12, current * 12).map(a => <article className="activity-row" role="listitem" key={a.id}><span className="activity-icon"><Package size={17} /></span><div className="activity-copy"><strong>{a.operation ? operationTitle(a.operation.action, a.operation.status, a.operation.name) : a.titleKey ? t(a.titleKey) : ''}</strong><p>{a.detailKey ? t(a.detailKey) : a.detail}</p></div><time dateTime={a.time.toISOString()}>{a.time.toLocaleString(document.documentElement.lang || 'en', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</time></article>)}</div>
    {activities.length > 12 && <nav className="catalog-pagination" aria-label={t('pagination.activityLabel')}><span>{t('activity.paginationRange', { start: (current - 1) * 12 + 1, end: Math.min(current * 12, activities.length), count: activities.length })}</span><div><button disabled={current === 1} onClick={() => setPage(current - 1)}>{t('pagination.previous')}</button>{pages.map((n, i) => <Fragment key={n}>{i > 0 && n - pages[i - 1] > 1 && <span aria-hidden="true">…</span>}<button aria-label={t('pagination.activityPageLabel', { page: n })} aria-current={n === current ? 'page' : undefined} onClick={() => setPage(n)}>{n}</button></Fragment>)}<button disabled={current === total} onClick={() => setPage(current + 1)}>{t('pagination.next')}</button></div></nav>}</> : <div className="empty-state"><span className="empty-icon"><ActivityIcon size={27} /></span><h3>{t('activity.empty.title')}</h3><p>{t('activity.empty.description')}</p></div>}
  </section>
}
