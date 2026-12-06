import { useEffect, useState } from 'react'
import { API_BASE_URL, requestApi, requestErrorMessage } from '../../api/client'
import BaseModal from '../../components/BaseModal'
import { FileTextIcon, ScrollTextIcon, UsersIcon } from '../../components/icons/Lucide'
import { PaginationMini } from '../pageHelpers'
import './AdminNews.css'
import './AdminActivityLogs.css'

const categories = [
  { value: 'ALL', label: 'All Activity Logs', count: 'all', summary: 'Total logs', Icon: ScrollTextIcon },
  { value: 'NEWS', label: 'News Activity Logs', count: 'news', summary: 'News activities', Icon: FileTextIcon },
  { value: 'POLITICIAN_PROFILE', label: 'Politician Profile Activity Logs', count: 'politicianProfile', summary: 'Politician profile activities', Icon: UsersIcon },
]
const categoryLabels = { NEWS: 'News', POLITICIAN_PROFILE: 'Politician profile', OTHER: 'Other' }
const numberFormat = new Intl.NumberFormat('en-PH')
const dateTime = new Intl.DateTimeFormat('en-PH', {
  year: 'numeric', month: 'short', day: 'numeric',
  hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short',
})
const emptyFilters = { search: '', action: '', from: '', to: '' }
const endpoint = '/api/admin/activity-logs'

function useActivityRequest(path, token) {
  const [retryCount, setRetryCount] = useState(0)
  const [result, setResult] = useState(null)

  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    requestApi(API_BASE_URL + path, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
      cache: 'no-store',
    }).then(data => {
      if (!controller.signal.aborted) setResult({ path, token, retryCount, data })
    }).catch(error => {
      if (!controller.signal.aborted) setResult(previous => ({
        path, token, retryCount, error: requestErrorMessage(error),
        lastData: previous?.token === token ? previous.data ?? previous.lastData : undefined,
      }))
    })
    return () => controller.abort()
  }, [path, token, retryCount])

  const current = result?.path === path && result.token === token && result.retryCount === retryCount
  const lastData = result?.token === token ? result.data ?? result.lastData : undefined
  return { ...(current ? result : {}), lastData, loading: !current, retry: () => setRetryCount(count => count + 1) }
}

function Timestamp({ value }) {
  return <time dateTime={value}>{dateTime.format(new Date(value))}</time>
}

function RequestError({ message, retry }) {
  return (
    <div className="adminNewsNotice error activityLogError" role="alert">
      <span>{message}</span>
      <button type="button" className="adminBtn adminBtnSm" onClick={retry}>Retry</button>
    </div>
  )
}

function LogDetails({ id, token, close }) {
  const { data, error, loading, retry } = useActivityRequest(`${endpoint}/${id}`, token)
  const fields = [...new Set([...Object.keys(data?.previousValues ?? {}), ...Object.keys(data?.updatedValues ?? {})])]
  return (
    <BaseModal isOpen onClose={close} title="Activity Details" modalClassName="activityLogModal" wide>
      {loading && <p role="status">Loading activity details…</p>}
      {error && <RequestError message={error} retry={retry} />}
      {data && <>
        <dl className="activityLogMetadata">
          <div><dt>Activity log ID</dt><dd>{data.activity.id}</dd></div>
          <div><dt>Administrator</dt><dd>{data.activity.actorName || 'Unavailable'}</dd></div>
          <div><dt>Administrator ID</dt><dd>{data.activity.actorId || 'Unavailable'}</dd></div>
          <div><dt>Category</dt><dd>{categoryLabels[data.activity.category] || 'Other'}</dd></div>
          <div><dt>Action</dt><dd>{data.activity.actionLabel}</dd></div>
          <div><dt>Affected record</dt><dd>{data.activity.recordTitle || data.activity.recordTypeLabel}</dd></div>
          <div><dt>Record ID</dt><dd>{data.activity.recordId || 'Unavailable'}</dd></div>
          <div><dt>Timestamp</dt><dd><Timestamp value={data.activity.timestamp} /></dd></div>
        </dl>
        {fields.length > 0 ? (
          <div className="activityLogChanges" role="region" aria-label="Changed fields table" tabIndex={0}>
            <table aria-label="Changed fields">
              <thead><tr><th scope="col">Field</th><th scope="col">Previous value</th><th scope="col">Updated value</th></tr></thead>
              <tbody>{fields.map(field => (
                <tr key={field}>
                  <th scope="row">{field}</th>
                  <td>{displayValue(data.previousValues?.[field])}</td>
                  <td>{displayValue(data.updatedValues?.[field])}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <p>Previous and updated values are unavailable for this activity.</p>}
      </>}
    </BaseModal>
  )
}

function displayValue(value) {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  return value
}

export default function AdminActivityLogs({ token }) {
  const [category, setCategory] = useState('ALL')
  const [draft, setDraft] = useState(emptyFilters)
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const [selected, setSelected] = useState(null)
  const params = new URLSearchParams(query)
  params.set('page', page)
  if (category !== 'ALL') params.set('category', category)
  const { data, lastData, error, loading, retry } = useActivityRequest(`${endpoint}?${params}`, token)
  const totals = lastData?.totals
  const invalidDateRange = Boolean(draft.from && draft.to && draft.from > draft.to)

  function applyFilters(event) {
    event.preventDefault()
    if (invalidDateRange) return
    const filters = new URLSearchParams()
    if (draft.search.trim()) filters.set('search', draft.search.trim())
    if (draft.action) filters.set('action', draft.action)
    if (draft.from) filters.set('from', new Date(`${draft.from}T00:00:00`).toISOString())
    if (draft.to) {
      const end = new Date(`${draft.to}T00:00:00`)
      end.setDate(end.getDate() + 1)
      filters.set('to', end.toISOString())
    }
    setPage(0)
    setQuery(filters.toString())
  }

  function resetFilters() {
    setDraft(emptyFilters)
    setPage(0)
    setQuery('')
    setCategory('ALL')
  }

  return (
    <section className="adminPageFrame adminNewsShell" aria-labelledby="activityLogsTitle">
      <header className="adminHero">
        <div className="adminHeroText">
          <span className="adminHeroKicker">Administrator dashboard</span>
          <h1 id="activityLogsTitle">Activity Logs</h1>
        </div>
      </header>

      <section className="adminSummaryGrid activityLogSummary" aria-label="Activity log totals">
        {categories.map(({ value, count, summary, Icon }) => (
          <article className={`adminStat ${value === 'NEWS' ? 'published' : ''}`} key={value}>
            <span className="adminStatIcon" aria-hidden="true"><Icon size={20} /></span>
            <div>
              <strong>{totals ? numberFormat.format(totals[count]) : '—'}</strong>
              <span>{summary}</span>
            </div>
          </article>
        ))}
      </section>

      <div className="activityLogCategories" role="group" aria-label="Activity log category">
        {categories.map(({ value, label }) => (
          <button key={value} className="adminBtn" type="button" aria-pressed={category === value}
            onClick={() => { setCategory(value); setPage(0) }}>
            {label}
          </button>
        ))}
      </div>

      <form className="adminReviewPanel activityLogFilters" onSubmit={applyFilters} aria-label="Filter activity logs">
        <label className="activityLogSearch">Search
          <input type="search" value={draft.search} maxLength={200} placeholder="Administrator, record, or activity"
            onChange={event => setDraft({ ...draft, search: event.target.value })} />
        </label>
        <label>Action
          <select value={draft.action} disabled={!lastData} onChange={event => setDraft({ ...draft, action: event.target.value })}>
            <option value="">All actions</option>
            {lastData?.actions.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label>From date
          <input type="date" value={draft.from} max="9999-12-30" onChange={event => setDraft({ ...draft, from: event.target.value })} />
        </label>
        <label>To date
          <input type="date" value={draft.to} max="9999-12-30" onChange={event => setDraft({ ...draft, to: event.target.value })}
            aria-invalid={invalidDateRange || undefined} aria-describedby={invalidDateRange ? 'activityDateError' : undefined} />
        </label>
        {invalidDateRange && <p id="activityDateError" className="activityDateError" role="alert">Choose an end date on or after the start date.</p>}
        <div className="activityLogFilterButtons">
          <button className="adminBtn adminBtnPrimary" type="submit" disabled={invalidDateRange}>Apply filters</button>
          <button className="adminBtn" type="button" onClick={resetFilters}>Clear filters</button>
        </div>
      </form>

      <section className="adminArticleTableWrap activityLogResults" aria-label="Activity log results" aria-busy={loading}>
        {loading && <p className="adminEmpty" role="status">Loading activity logs…</p>}
        {error && <RequestError message={error} retry={retry} />}
        {data?.content.length === 0 && <p className="adminEmpty" role="status">
          {query || category !== 'ALL' ? 'No activity logs match these filters.' : 'No administrative activity has been recorded yet.'}
        </p>}
        {data?.content.length > 0 && (
          <table className="adminArticleTable activityLogTable" role="table" aria-label="Activity logs, newest first">
            <thead role="rowgroup"><tr role="row">
              <th role="columnheader" scope="col">Administrator</th>
              <th role="columnheader" scope="col">Category</th>
              <th role="columnheader" scope="col">Action</th>
              <th role="columnheader" scope="col">Affected record</th>
              <th role="columnheader" scope="col">Date and time</th>
              <th role="columnheader" scope="col"><span className="sr-only">Details</span></th>
            </tr></thead>
            <tbody role="rowgroup">{data.content.map(log => (
              <tr key={log.id} role="row">
                <td role="cell" data-label="Administrator">{log.actorName || log.actorId || 'Unavailable'}</td>
                <td role="cell" data-label="Category">{categoryLabels[log.category] || 'Other'}</td>
                <td role="cell" data-label="Action">{log.actionLabel}</td>
                <td role="cell" data-label="Affected record">
                  <strong>{log.recordTitle || log.recordId || 'Unavailable'}</strong>
                  <small>{log.recordTypeLabel}</small>
                </td>
                <td role="cell" data-label="Date and time"><Timestamp value={log.timestamp} /></td>
                <td role="cell"><button className="adminBtn adminBtnSm" type="button" onClick={() => setSelected(log.id)}
                  aria-label={`View details for ${log.actionLabel}${log.recordTitle ? ` on ${log.recordTitle}` : ''}`}>
                  View Details
                </button></td>
              </tr>
            ))}</tbody>
          </table>
        )}
        {data && (data.totalPages > 1 || page > 0) && <div className="activityLogPagination">
          <PaginationMini page={page + 1} totalPages={Math.max(1, data.totalPages)} onChange={next => setPage(next - 1)} />
        </div>}
      </section>
      {selected && <LogDetails id={selected} token={token} close={() => setSelected(null)} />}
    </section>
  )
}
