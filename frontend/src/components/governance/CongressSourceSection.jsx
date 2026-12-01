import { LoadingSkeleton } from "../Skeletons"
import ActionButton from '../ActionButton'
import { useCallback, useEffect, useRef, useState } from 'react'
import { congressRequest, publicCongressRecords, sourceHref } from '../../api/congress'
import { PaginationMini } from '../../pages/pageHelpers'
import { groupBillsByCongress, ordinal, summarizeMemberships } from '../../features/congress/congressHistory'
import { authoredBills, billTitle, chronologicalHistory, recordDate, reportedStatuses } from '../../features/congress/legislativeRecords'

const PAGE_LIMIT = 10

function ExternalLink({ href, children }) {
  const safe = sourceHref(href)
  return safe ? <a href={safe} target="_blank" rel="noopener noreferrer">{children}<span className="srOnly"> (opens in a new tab)</span></a> : null
}

function StatusBlock({ value }) {
  let entries = reportedStatuses(value)
  if (entries.every(entry => /^\d{4}-\d{2}-\d{2}$/.test(entry.date))) entries = [...entries].sort((a, b) => b.date.localeCompare(a.date))
  const latest = entries[0]
  return <div className="csStatusBlock">
    <div className="csStatusLine">
      <span className="csStatusLabel">Reported status</span>
      <p className="csMeta">{latest?.status || 'Reported status unavailable'}</p>
      {latest?.date && <p className="csMeta"><time dateTime={latest.date}>{recordDate(latest.date)}</time></p>}
    </div>
    {entries.length > 1 && <details className="csHistory"><summary>Reported status history ({entries.length})</summary>
      <ol className="csTimeline">{entries.map((entry, index) => <li key={index}>
        {entry.date && <span className="csDate">{recordDate(entry.date)}</span>}<span>{entry.status}</span>
      </li>)}</ol>
    </details>}
  </div>
}

export function LegislativeCard({ record }) {
  const history = chronologicalHistory(record.history)
  const citation = sourceHref(record.sourceUrl)
  const available = citation && record.originalSourceStatus !== 'UNAVAILABLE'
  return <article className="csRecord">
    <h3 className="csTitle">{billTitle(record)}</h3>
    <div className="csRecordMeta">
      <p className="csAuthorship">Authorship: <span>Source-reported author · not independently verified</span></p>
      <p className="csMeta">Congress: {ordinal(record.congress) ? `${ordinal(record.congress)} Congress` : 'Congress unavailable'}</p>
      <p className="csMeta">Filed: {record.filedDate ? recordDate(record.filedDate) : 'Filing date unavailable'}</p>
    </div>
    <StatusBlock value={record.reportedStatus} />
    {history.length ? <details className="csHistory"><summary>Legislative history ({history.length})</summary>
      <ol className="csTimeline">{history.map((event, index) => <li key={index}>
        {event.date && <span className="csDate">{recordDate(event.date)}</span>}<span>{event.description}</span>
      </li>)}</ol>
    </details> : <p className="csMeta">Legislative history unavailable</p>}
    {record.reviewState === 'ADMIN_REVIEWED_SOURCE' && <p className="csReview">Dataset revision reviewed for display.</p>}
    <div className="csLinks">{available
      ? <ExternalLink href={citation}>{record.originalSourceStatus === 'AVAILABLE' ? 'Original Source' : 'Open official citation'}</ExternalLink>
      : <span className="csMeta">Original source unavailable</span>}
      {available && record.originalSourceStatus === 'UNCONFIRMED' && <span className="csMeta">Publisher availability could not be confirmed.</span>}
      {available && record.originalSourceStatus === 'UNCHECKED' && <LoadingSkeleton inline label="Checking publisher availability" />}
    </div>
  </article>
}

export default function CongressSourceSection({ politicianId, isAdmin, token }) {
  const [page, setPage] = useState({ records: [], memberships: [], congresses: [], total: 0, offset: 0, limit: PAGE_LIMIT })
  const [congress, setCongress] = useState('ALL')
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [pending, setPending] = useState([])
  const [pendingPage, setPendingPage] = useState(1)
  const [selected, setSelected] = useState([])
  const [error, setError] = useState('')
  const [sourceError, setSourceError] = useState('')
  const [pendingError, setPendingError] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const version = useRef(0)
  const headingRef = useRef(null)

  const load = useCallback(async (offset = 0, refresh = false) => {
    const requestVersion = ++version.current
    setLoading(true); setError(''); setSourceError('')
    try {
      const result = await publicCongressRecords(politicianId, offset, PAGE_LIMIT, refresh, { congress, search })
      if (requestVersion !== version.current) return
      setPage(result); setLoading(false)
      // Availability checks run after the records render, outside the database transaction.
      if (result.records.length) {
        try {
          const checked = await publicCongressRecords(politicianId, offset, PAGE_LIMIT, refresh, { congress, search, checkSources: true })
          if (requestVersion === version.current) setPage(checked)
        } catch {
          if (requestVersion === version.current) {
            setPage(current => ({ ...current, records: current.records.map(row => ({ ...row, originalSourceStatus: 'UNCONFIRMED' })) }))
            setSourceError('Original source availability could not be confirmed. Stored citations are preserved.')
          }
        }
      }
    } catch (cause) { if (requestVersion === version.current) setError(cause.message) }
    finally { if (requestVersion === version.current) setLoading(false) }
  }, [politicianId, congress, search])

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), 250)
    return () => clearTimeout(timer)
  }, [searchInput])

  const loadPending = useCallback(async () => {
    if (isAdmin && token) setPending(await congressRequest(`/politicians/${politicianId}/pending-source-updates`, token))
  }, [isAdmin, politicianId, token])

  useEffect(() => {
    const counter = version
    load(0)
    return () => { counter.current++ }
  }, [load])
  useEffect(() => {
    setPending([]); setPendingPage(1); setSelected([])
    setPendingError('')
    loadPending().catch(cause => setPendingError(cause.message))
  }, [loadPending])

  async function approveSelected() {
    if (!selected.length || !window.confirm(`Approve ${selected.length} source updates for public display?`)) return
    setBusy(true); setPendingError('')
    try {
      await congressRequest(`/politicians/${politicianId}/approve-source-updates`, token, { method: 'POST', body: JSON.stringify({ keys: selected }) })
      setSelected([])
      await Promise.all([load(page.offset, true), loadPending()])
    } catch (cause) { setPendingError(cause.message) }
    finally { setBusy(false) }
  }

  const records = authoredBills(page.records, politicianId)
  const totalPages = Math.max(1, Math.ceil(page.total / PAGE_LIMIT))
  const selectedSet = new Set(selected)
  const pendingTotalPages = Math.max(1, Math.ceil(pending.length / PAGE_LIMIT))
  const pendingSafePage = Math.min(pendingPage, pendingTotalPages)
  const pendingStart = (pendingSafePage - 1) * PAGE_LIMIT
  const currentPage = Math.floor(page.offset / PAGE_LIMIT) + 1

  function goToPage(next) {
    headingRef.current?.focus()
    load((next - 1) * PAGE_LIMIT)
  }

  return <section className="prCard csSection" aria-label="Legislative Records">
    <div className="prCardHead"><div>
      <h2 className="prCardTitle" tabIndex={-1} ref={headingRef}>Legislative Records</h2>
      <p className="prCardHint">Authored bills reported by the BetterGovPH Open Congress dataset.</p>
    </div>{!loading && !error && <span className="prResultCount" aria-live="polite">{page.total.toLocaleString('en-PH')} {page.total === 1 ? 'authored bill' : 'authored bills'}</span>}</div>
    <p className="csDisclaimer">Consult the original source for official status. Dataset dates and statuses may be incomplete.</p>
    {summarizeMemberships(page.memberships).length > 0 && <details className="csMembershipSummary">
      <summary>Congressional memberships</summary>
      {summarizeMemberships(page.memberships).map(history => <p className="csMeta" key={history}>{history}</p>)}
    </details>}
    <div className="prToolbar" role="search" aria-label="Filter authored bills">
      <label className="prField"><span>Search authored bills</span>
        <input type="search" placeholder="Bill title or number" maxLength={160} value={searchInput} onChange={event => setSearchInput(event.target.value)} />
      </label>
      <label className="prField"><span>Congress</span>
        <select value={congress} onChange={event => setCongress(event.target.value)}>
          <option value="ALL">All Congresses</option>
          {(page.congresses || []).map(number => <option key={number} value={number}>{ordinal(number)} Congress</option>)}
        </select>
      </label>
    </div>
    {error && <div role="alert"><p className="csAlert">{error}</p><button className="prBtn prBtnOutline" type="button" onClick={() => load(0, true)}>Retry legislative records</button></div>}
    {sourceError && <p className="csMeta" role="status">{sourceError}</p>}
    {loading ? <LoadingSkeleton label="Loading authored bills" /> : !error && <>
      {!records.length && !error && <p className="prMuted prEmptyState">{search ? 'No authored bills match your search and Congress selection.' : 'No source-reported authored bills are available for this selection.'}</p>}
      {groupBillsByCongress(records).map(([label, rows]) => <section className="csCongressGroup" key={label} aria-label={label}>
        <h3 className="csSubTitle">{label}</h3>
        <ul className="csList">{rows.map(record => <li key={record.key}><LegislativeCard record={record} /></li>)}</ul>
      </section>)}
      {page.total > 0 && <div className="prPager" role="group" aria-label="Authored bill pagination">
        <p>Page {currentPage} of {totalPages}. Showing <strong>{records.length ? page.offset + 1 : 0}–{Math.min(page.offset + records.length, page.total)}</strong> of <strong>{page.total}</strong> authored bills</p>
        {totalPages > 1 && <label className="prField"><span>Go to page</span>
          <select value={currentPage} onChange={event => goToPage(Number(event.target.value))}>
            {Array.from({ length: totalPages }, (_, index) => index + 1).map(number => <option key={number} value={number}>{number}</option>)}
          </select>
        </label>}
        <PaginationMini page={currentPage} totalPages={totalPages} onChange={goToPage} />
      </div>}
    </>}

    {isAdmin && <section className="csPending" aria-label="New Congress updates awaiting review">
      <div className="prCardHead"><h3 className="csSubTitle">New source updates awaiting review</h3><span className="prCount">{pending.length}</span></div>
      {pendingError && <p className="csAlert" role="alert">{pendingError}</p>}
      <p className="prCardHint">Administrator source-review tools. These updates remain separate from independently verified accountability records.</p>
      {pending.length === 0 ? <p className="csEmpty">No new source revisions are waiting.</p> : <>
        <div className="csToolbar">
          <button className="prBtn prBtnOutline" type="button" onClick={() => setSelected(pending.slice(0, 100).map(row => row.key))}>Select up to 100</button>
          <button className="prBtn prBtnOutline" type="button" onClick={() => setSelected([])}>Clear selection</button><span>{selected.length} selected</span>
        </div>
        <ul className="csList">{pending.slice(pendingStart, pendingStart + PAGE_LIMIT).map(record => <li className="csRecord" key={record.key}>
          <label className="csCheck"><input type="checkbox" checked={selectedSet.has(record.key)} onChange={event => setSelected(current => event.target.checked ? [...current, record.key] : current.filter(key => key !== record.key))} /><strong className="csTitle">{record.title || 'Untitled source record'}</strong></label>
          <p className="csMeta">{record.type} · Congress {record.congress || 'unknown'} · {record.chamber || 'unknown'}</p>
          {record.type === 'BILL' && <StatusBlock value={record.reportedStatus} />}
          <p className="csMeta">Source revision: {record.revision}</p>
          <div className="csLinks">
            <ExternalLink href={record.sourceUrl}>Stored original source (admin review)</ExternalLink>
            <ExternalLink href={record.datasetUrl}>Dataset record (admin provenance)</ExternalLink>
          </div>
          {record.sourceUrl && <p className="csMeta">Availability has not been checked for this pending update.</p>}
        </li>)}</ul>
        <nav className="prPager" aria-label="Pending update pagination"><p>{pending.length} pending updates</p><PaginationMini page={pendingSafePage} totalPages={pendingTotalPages} onChange={setPendingPage} /></nav>
        <ActionButton className="prBtn prBtnPrimaryDark" type="button" busy={busy} busyLabel="Approving…"
          disabled={!selected.length || selected.length > 100} onClick={approveSelected}>Approve selected ({selected.length})</ActionButton>
      </>}
    </section>}
  </section>
}
