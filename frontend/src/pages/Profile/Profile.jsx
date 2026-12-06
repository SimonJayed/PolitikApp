import { profileSections } from '../../config/appRoutes'
import { safeNewsUrl } from '../../features/news/newsPresentation'
import { useEffect, useRef, useState } from 'react'
import { CircleCheckIcon, FileTextIcon, FolderIcon, LayoutDashboardIcon, ScrollTextIcon, SearchIcon, ShieldCheckIcon } from '../../components/icons/Lucide'
import { formatJurisdiction, formatPosition } from '../../components/governance/positionConfig'
import { KpiGrid, PaginationMini, ProfileSkeleton, StatusLine } from '../pageHelpers'
import PoliticianEditor from '../../components/governance/PoliticianEditor'
import { formatPartyAffiliation } from '../../features/politicianAffiliation'
import EditSubmissionForm from '../../components/governance/EditSubmissionForm'
import CongressProfilePanel from '../../components/governance/CongressProfilePanel'
import CongressSourceSection from '../../components/governance/CongressSourceSection'
import LegislativeAccountabilitySection from '../../components/governance/LegislativeAccountabilitySection'
import AccomplishmentsSection from '../../components/governance/AccomplishmentsSection'
import AccountabilityRecords from '../../components/governance/AccountabilityRecords'
import ProfileBiography from '../../components/governance/ProfileBiography'
import { useCitationReviews } from '../../features/verification/citationReviews'
import { accountabilityRecords, filterAccountabilityRecords } from '../../features/congress/accountabilityRecords'
import { recordDate } from '../../features/congress/legislativeRecords'
import CongressMembershipSummary from '../../components/governance/CongressMembershipSummary'
import { formatDisplayName } from '../../features/congress/displayName'
import { chamberForPosition, matchesBranch } from '../../features/congress/politicianDirectory'
import { useCongressMemberships } from '../../features/congress/useCongressMemberships'
import BaseModal from '../../components/BaseModal'
import ActionButton from '../../components/ActionButton'
import ProfileHeader from '../../components/ProfileHeader'
import { API_BASE_URL, isUnconfirmed, requestApi, requestErrorMessage } from '../../api/client'
import { requestAdminMutation } from '../../api/adminMutation'
import { congressRequest } from '../../api/congress'
import './Profile.css'

const RECORDS_PER_PAGE = 9
const sectionDetails = {
  overview: { label: 'Overview', Icon: LayoutDashboardIcon },
  accountability: { label: 'Accountability Records', Icon: ShieldCheckIcon },
  'legislative-records': { label: 'Legislative Records', Icon: ScrollTextIcon },
  accomplishments: { label: 'Accomplishments', Icon: CircleCheckIcon },
}
const recordTypes = [
  { value: 'ALL', label: 'All records' },
  { value: 'PROJECT_COMPLETION', label: 'Project Completion' },
  { value: 'BUDGET_ALLOCATION', label: 'Budget Allocation' },
  { value: 'COA_FINDING', label: 'COA Audit Findings' },
  { value: 'ACCOMPLISHMENT', label: 'Accomplishments' },
]

function exportLedger(entries, profile, type) {
  const data = type === 'json'
    ? JSON.stringify({
        metadata: {
          politicianId: profile.politicianId,
          fullName: profile.fullName,
          exportedAt: new Date().toISOString(),
        },
        timelineEntries: entries,
      }, null, 2)
    : [
        ['Date', 'Category', 'Action Type', 'Summary', 'Source Citation', 'Status'],
        ...entries.map((entry) => [
          entry.createdAt ? new Date(entry.createdAt).toISOString().split('T')[0] : '',
          entry.categoryTag || '',
          entry.actionIdentifier || '',
          entry.summary || entry.impactSummary || '',
          entry.sourceUrl || '',
          entry.status || 'PUBLISHED',
        ]),
      ].map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\r\n')

  const url = URL.createObjectURL(new Blob([data], { type: type === 'json' ? 'application/json' : 'text/csv' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `${(profile.fullName || 'politician').toLowerCase().replace(/[^a-z0-9]+/g, '_')}_records.${type === 'json' ? 'json' : 'csv'}`
  link.click()
  URL.revokeObjectURL(url)
}

function paginate(items, page, size = RECORDS_PER_PAGE) {
  const totalPages = Math.max(1, Math.ceil(items.length / size))
  const safePage = Math.min(Math.max(1, page), totalPages)
  const start = (safePage - 1) * size
  return {
    pageItems: items.slice(start, start + size),
    totalPages,
    safePage,
    from: items.length === 0 ? 0 : start + 1,
    to: Math.min(start + size, items.length),
    total: items.length,
  }
}

function Pager({ paged, onChange, label }) {
  return (
    <nav className="prPager" aria-label={label}>
      <p>Showing <strong>{paged.from}–{paged.to}</strong> of <strong>{paged.total}</strong> records</p>
      {paged.totalPages > 1 && <PaginationMini page={paged.safePage} totalPages={paged.totalPages} onChange={onChange} />}
    </nav>
  )
}

function CardTitle({ icon: Icon, id, children }) {
  return (
    <h2 className="prCardTitle" id={id}>
      {Icon && <span className="prTitleIcon" aria-hidden="true"><Icon size={18} /></span>}
      <span>{children}</span>
    </h2>
  )
}

export default function PoliticianProfilePage({
  dbUser,
  onAddContribution,
  onModalOpenChange,
  onPoliticianUpdate,
  onReload,
  onDirectory,
  onSectionChange,
  profileHref,
  section = 'overview',
  politicianId,
  politicians,
  state,
  token,
}) {
  const fallback = politicians.find((p) => p.politicianId === politicianId)
  const dashboardMatchesProfile = state.data?.politicianId === politicianId
  const profile = state.status === 'notFound' ? null : dashboardMatchesProfile ? state.data : fallback
  const entries = dashboardMatchesProfile
    ? (state.data?.publishedTimelineLedger || state.data?.timeline || state.data?.entries || [])
    : []
  const verifiedEntries = entries.filter((entry) => entry.actionDetails?.sourceReported !== true)
  const relatedNews = dashboardMatchesProfile ? state.data.relatedNews || [] : []
  const [recordQuery, setRecordQuery] = useState('')
  const [recordType, setRecordType] = useState('ALL')
  const [recordPage, setRecordPage] = useState(1)
  const [curatedPage, setCuratedPage] = useState(1)
  const [draftPage, setDraftPage] = useState(1)
  const [managePage, setManagePage] = useState(1)
  const [accomplishments, setAccomplishments] = useState({ records: [], loading: true, error: '' })
  const citationReviews = useCitationReviews(politicianId)
  const publicEntries = accountabilityRecords(verifiedEntries, accomplishments.politicianId === politicianId ? accomplishments.records : [])
  const visibleEntries = filterAccountabilityRecords(publicEntries, recordType, recordQuery)
  const [editing, setEditing] = useState(false)
  const [record, setRecord] = useState(null)
  const [recordState, setRecordState] = useState({ status: 'idle', message: '' })
  const recordPending = useRef(false)
  const [congressDrafts, setCongressDrafts] = useState([])
  const [draftReview, setDraftReview] = useState(null)
  const isAdmin = dbUser?.role === 'ADMIN'
  const executive = profile && matchesBranch(profile, 'EXECUTIVE')
  const congressHistory = useCongressMemberships(executive ? politicianId : null)
  const [archived, setArchived] = useState(false)

  useEffect(() => { setArchived(false); setCongressDrafts([]); setDraftReview(null); setRecordPage(1); setDraftPage(1); setManagePage(1) }, [politicianId])

  // The "Profiles / Published Profile Dashboard" heading comes from the app shell, not from this page.
  useEffect(() => { setRecordPage(1) }, [recordQuery, recordType])

  useEffect(() => {
    if (!isAdmin || !politicianId || !token) return undefined
    const controller = new AbortController()
    congressRequest(`/politicians/${politicianId}/drafts`, token, { signal: controller.signal })
      .then(setCongressDrafts)
      .catch((error) => { if (error.name !== 'AbortError') setRecordState({ status: 'error', message: error.message }) })
    return () => controller.abort()
  }, [isAdmin, politicianId, token])

  async function loadCongressDrafts() {
    if (isAdmin && politicianId) setCongressDrafts(await congressRequest(`/politicians/${politicianId}/drafts`, token))
  }

  useEffect(() => {
    onModalOpenChange?.(editing || Boolean(record))
    return () => onModalOpenChange?.(false)
  }, [editing, record, onModalOpenChange])

  async function saveRecord(event) {
    event.preventDefault()
    if (recordPending.current) return
    recordPending.current = true
    setRecordState({ status: 'loading', action: 'save' })
    try {
      if (record.actionDetails?.openCongressId) {
        await congressRequest(`/records/${record.timelineId}/verification`, token, {
          method: 'PUT',
          body: JSON.stringify({
            sourceUrl: record.sourceUrl,
            verificationNotes: record.verificationNotes,
            verifiedStatus: record.actionDetails.verifiedStatus,
            summary: record.impactSummary,
          }),
        })
      } else {
        const details = Object.fromEntries(Object.entries(record.actionDetails || {}).map(([key, value]) => [
          key,
          ['flaggedAmount', 'allocationAmount', 'completionPercentage'].includes(key) ? Number(value) : value,
        ]))
        await requestAdminMutation(`${API_BASE_URL}/api/admin/curation/metrics/${record.timelineId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ ...record, actionDetails: details, primarySourceUrl: record.sourceUrl }),
        })
      }
      setRecord(null)
      setRecordState({ status: 'success', message: 'Record updated.' })
      onReload(politicianId)
      void loadCongressDrafts().catch(() => {})
    } catch (error) {
      setRecordState({ status: 'error', message: requestErrorMessage(error, 'The record could not be saved.') })
    } finally {
      recordPending.current = false
    }
  }

  async function publishCongressDraft() {
    if (recordPending.current || !draftReview) return
    const retrying = recordState.retry === 'publish'
    if (!retrying && !window.confirm('Publish this verified legislative record to the public politician profile?')) return
    recordPending.current = true
    setRecordState({ status: 'loading', action: 'publish' })
    try {
      await congressRequest(`/drafts/${draftReview.timelineId}/publish`, token, {
        method: 'POST',
        receipt: true,
        body: JSON.stringify({
          sourceUrl: draftReview.sourceUrl,
          verificationNotes: draftReview.verificationNotes,
          verifiedStatus: draftReview.verifiedStatus,
          summary: draftReview.summary,
        }),
      })
      setCongressDrafts(current => current.filter(item => item.timelineId !== draftReview.timelineId))
      setDraftReview(null)
      setRecordState({ status: 'success', message: 'Accountability record published.' })
      onReload(politicianId)
      void loadCongressDrafts().catch(() => {})
    } catch (error) {
      const retry = isUnconfirmed(error) || (retrying && [401, 403, 429].includes(error.status))
      setRecordState({ status: 'error', retry: retry ? 'publish' : null,
        message: requestErrorMessage(error, 'The accountability record could not be published.') })
    } finally {
      recordPending.current = false
    }
  }

  async function hideRecord(entry) {
    if (recordPending.current || !window.confirm('Remove this record from the public profile? Its history will be preserved.')) return
    recordPending.current = true
    setRecordState({ status: 'loading', action: entry.timelineId })
    try {
      await requestApi(`${API_BASE_URL}/api/admin/curation/metrics/${entry.timelineId}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } })
      setRecordState({ status: 'success', message: 'Record removed from public view.' })
      onReload(politicianId)
    } catch (error) {
      setRecordState({ status: 'error', message: requestErrorMessage(error, 'The record could not be removed.') })
    } finally {
      recordPending.current = false
    }
  }

  async function archiveProfile() {
    if (recordPending.current || !window.confirm('Archive this politician profile? Existing records will be preserved.')) return
    recordPending.current = true
    setRecordState({ status: 'loading', action: 'archive' })
    try {
      await requestApi(`${API_BASE_URL}/api/politicians/${politicianId}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } })
      onPoliticianUpdate(politicianId, { status: 'ARCHIVED' })
      setArchived(true)
    } catch (error) {
      setRecordState({ status: 'error', message: requestErrorMessage(error, 'The profile could not be archived.') })
    } finally {
      recordPending.current = false
    }
  }

  function goToSection(event, value) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    onSectionChange(value)
  }

  if (archived) {
    return (
      <section className="profileFrame profilePage">
        <p className="prEmpty">Profile archived. Existing records have been preserved.</p>
      </section>
    )
  }
  if (!politicianId || state.status === 'notFound' || (!profile && state.status === 'error')) {
    return (
      <section className="profileFrame profilePage">
        <h1>{state.status === 'error' ? 'Profile unavailable' : 'Politician profile not found'}</h1>
        {state.status === 'error' && <p role="alert">{state.message}</p>}
        {state.status === 'error' && <button className="prBtn prBtnOutline" type="button" onClick={() => onReload(politicianId)}>Retry profile</button>}
        <button className="prBtn prBtnOutline" type="button" onClick={onDirectory}>Browse politicians</button>
      </section>
    )
  }

  const isLoading = recordState.status === 'loading'
  const recordsPaged = paginate(visibleEntries, recordPage)
  const draftsPaged = paginate(congressDrafts, draftPage)
  const managePaged = paginate(verifiedEntries, managePage)
  const curatedBills = verifiedEntries.filter(entry => entry.actionIdentifier === 'SPONSORED_LEGISLATION')
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')) || String(a.timelineId).localeCompare(String(b.timelineId)))
  const curatedPaged = paginate(curatedBills, curatedPage, 10)
  const showCongressHistory = !executive || congressHistory.memberships.length > 0 || congressHistory.authoredCount > 0
  const recordsLoading = ['idle', 'loading'].includes(state.status) || accomplishments.politicianId !== politicianId || accomplishments.loading
  const position = profile ? (profile.position ? formatPosition(profile.position) : 'Current office unverified') : ''
  const jurisdiction = profile ? formatJurisdiction(profile.jurisdiction) || 'Unspecified jurisdiction' : ''
  const party = formatPartyAffiliation(profile?.partyAffiliation)
  const hasParty = Boolean(profile?.partyAffiliation?.trim())
  const term = profile ? `${profile.termStart ? recordDate(profile.termStart) : 'Start date unverified'} – ${profile.termEnd ? recordDate(profile.termEnd) : 'End date unverified'}` : ''
  const termEnded = Boolean(profile?.termEnd && profile.termEnd < new Date().toISOString().slice(0, 10))
  const displayName = formatDisplayName(profile?.fullName || '')
  const termKnown = Boolean(profile?.termStart || profile?.termEnd)

  return (
    <section className="profileFrame profilePage">
      <StatusLine state={state} />
      {state.status === 'error' && <button className="prBtn prBtnOutline" type="button" onClick={() => onReload(politicianId)}>Retry profile</button>}
      {state.status === 'loading' && !profile && <ProfileSkeleton />}

      {profile && (
        <>
          <div className="profileSurface prMasthead">
            <ProfileHeader className="prHero" title={displayName.name} name={profile.fullName} imageUrl={profile.profileImageUrl}
              actions={isAdmin ? <>
                <button className="profileAction primary" type="button" onClick={() => onAddContribution(politicianId)}>Add accountability record</button>
                <button className="profileAction" type="button" onClick={() => setEditing(true)}>Edit profile</button>
                <ActionButton className="prBtn prBtnDangerOutline" type="button" disabled={isLoading}
                  busy={isLoading && recordState.action === 'archive'} busyLabel="Archiving…" onClick={archiveProfile}>Archive profile</ActionButton>
              </> : null}>
              <p className="prOffice">{position}</p>
              {(profile.jurisdiction || hasParty) && <p className="prIdentityMeta">
                {profile.jurisdiction && <span>{jurisdiction}</span>}
                {hasParty && <span>{party}</span>}
              </p>}
              {displayName.needsReview && <p className="prNotice">Name formatting requires review</p>}
              {termEnded && <p className="prNotice">This term has ended. Current office information may be outdated.</p>}
            </ProfileHeader>

            <dl className="prSnapshot" aria-label="Profile snapshot">
              <div className={`prStat${termEnded ? ' isAlert' : ''}`}>
                <dt>Recorded term</dt>
                <dd>{termKnown ? term : 'Unavailable'}</dd>
              </div>
              <a className="prStat isLink" href={profileHref('accountability')} onClick={(event) => goToSection(event, 'accountability')}>
                <dt>Accountability records</dt>
                <dd>{recordsLoading ? '…' : publicEntries.length}</dd>
              </a>
              <div className="prStat">
                <dt>Related news</dt>
                <dd>{relatedNews.length}</dd>
              </div>
            </dl>

            <nav className="prTabs" aria-label="Profile sections">
              {profileSections.map(value => {
                const { label, Icon } = sectionDetails[value]
                return <a className="profileAction" key={value} href={profileHref(value)}
                  aria-current={section === value ? 'page' : undefined} onClick={(event) => goToSection(event, value)}>
                  <Icon size={16} aria-hidden="true" />
                  <span>{label}</span>
                </a>
              })}
            </nav>
          </div>
          {recordState.message && !record && <div role={recordState.status === 'error' ? 'alert' : 'status'}><StatusLine state={recordState} /></div>}

          {section === 'overview' && <div className="prLayout">
              <section className="prCard prBio">
                <CardTitle icon={FileTextIcon}>Biography</CardTitle>
                <ProfileBiography biography={profile.biography} review={citationReviews.get(politicianId)} />
              </section>
              <aside className="prCard prAside" aria-labelledby="politician-office-title">
                <CardTitle icon={ShieldCheckIcon} id="politician-office-title">Office details</CardTitle>
                <dl className="profileDetailList">
                  {!profile.jurisdiction && <div><dt>Jurisdiction</dt><dd>{jurisdiction}</dd></div>}
                  {!hasParty && <div><dt>Party</dt><dd>{party}</dd></div>}
                  <div><dt>Recorded term</dt><dd>{termKnown ? term : 'Term dates unavailable'}</dd></div>
                </dl>
                {showCongressHistory && <div className="prMembership">
                  <h3>Congressional service</h3>
                  <CongressMembershipSummary politicianId={politicianId} detailed />
                </div>}
              </aside>

              <section className="prCard prNewsCard" aria-label="Related published news">
                <CardTitle icon={ScrollTextIcon}>Related government news</CardTitle>
                {relatedNews.length === 0 ? (
                  <p className="prMuted prEmptyState">No reviewed news articles are linked to this politician.</p>
                ) : (
                  <ul className="prNews">
                    {relatedNews.map((item) => (
                      <li key={item.id}>
                        {safeNewsUrl(item.sourceUrl) ? <a href={safeNewsUrl(item.sourceUrl)} target="_blank" rel="noopener noreferrer">{item.headline}</a> : <strong>{item.headline}</strong>}
                        <p className="prNewsMeta">{item.sourceName} · {item.publishedAt ? new Date(item.publishedAt).toLocaleDateString('en-PH') : 'Date unavailable'}</p>
                        <p className="prMuted">{item.summary}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

          </div>}

          {section === 'accountability' && <div className="prMain">
            <div className="prCard prIndicators">
              <KpiGrid profile={profile} showExplanations />
            </div>
              <section className="prCard prTimeline" aria-labelledby="accountability-records-title" aria-busy={recordsLoading}>
                <div className="prCardHead">
                  <CardTitle icon={ShieldCheckIcon} id="accountability-records-title">Accountability records</CardTitle>
                  {!recordsLoading && !accomplishments.error && state.status !== 'error' && <span className="prResultCount" aria-live="polite">
                    {recordsPaged.total} {recordsPaged.total === 1 ? 'record' : 'records'}
                  </span>}
                </div>

                <div className="prToolbar" role="search" aria-label="Filter accountability records">
                  <label className="prField prSearch">
                    <span>Search accountability records</span>
                    <div className="prSearchControl"><SearchIcon size={16} aria-hidden="true" />
                      <input type="search" value={recordQuery} onChange={(event) => { setRecordQuery(event.target.value); setRecordPage(1) }} placeholder="Title, category, description, or year" />
                    </div>
                  </label>
                  <div className="prField">
                    <span id="record-type-label">Record type</span>
                    <div className="prChips" role="group" aria-labelledby="record-type-label">
                      {recordTypes.map(({ value, label }) => (
                        <button key={value} type="button" className="prChip" aria-pressed={recordType === value}
                          onClick={() => { setRecordType(value); setRecordPage(1) }}>{label}</button>
                      ))}
                    </div>
                  </div>
                </div>

                <AccountabilityRecords entries={recordsPaged.pageItems} reviews={citationReviews} loading={recordsLoading} emptyMessage={state.status === 'error' || accomplishments.error ? 'Some records could not be loaded.' : recordType === 'COA_FINDING' && !recordQuery.trim() ? 'No COA findings available.' : 'No accountability records match this selection.'} />
                {!recordsLoading && recordsPaged.total > 0 && <Pager paged={recordsPaged} onChange={setRecordPage} label="Record pagination" />}
                <AccomplishmentsSection key={`accomplishments:${politicianId}:${isAdmin}`} politicianId={politicianId} isAdmin={isAdmin} token={token} embedded showPublic={false} onRecordsChange={setAccomplishments} />
              </section>

              {isAdmin && verifiedEntries.length > 0 && (
                <details className="prCard prManage">
                  <summary>Manage published records <span className="prCount">{verifiedEntries.length}</span></summary>
                  <p className="prMuted">All curated records, including Sponsored Legislation, remain available here for editing and removal. Curated legislation is preserved separately from dataset-reported authored bills.</p>
                  <div className="prManageList">
                    {managePaged.pageItems.map((entry) => (
                      <div className="prManageRow" key={entry.timelineId}>
                        <p>{entry.summary}</p>
                        <div className="prManageActions">
                          <button
                            className="prBtn prBtnOutline"
                            type="button"
                            disabled={isLoading}
                            onClick={() => { setRecord({ ...entry, impactSummary: entry.summary }); setRecordState({ status: 'idle', message: '' }) }}
                          >
                            Edit record
                          </button>
                          <ActionButton className="prBtn prBtnDangerOutline" type="button" disabled={isLoading} busy={isLoading && recordState.action === entry.timelineId} busyLabel="Removing…" onClick={() => hideRecord(entry)}>Remove record</ActionButton>
                        </div>
                      </div>
                    ))}
                  </div>
                  <Pager paged={managePaged} onChange={setManagePage} label="Manage records pagination" />
                </details>
              )}
              <section className="prCard prExportCard">
                <div>
                  <CardTitle icon={FolderIcon}>Export records</CardTitle>
                  <p className="prCardHint">Download this politician’s published timeline.</p>
                </div>
                <div className="prExports">
                  <button className="prBtn prBtnOutline" type="button" onClick={() => exportLedger(entries, profile, 'csv')}>
                    <FileTextIcon size={16} /> Export CSV
                  </button>
                  <button className="prBtn prBtnOutline" type="button" onClick={() => exportLedger(entries, profile, 'json')}>
                    <FolderIcon size={16} /> Export JSON
                  </button>
                </div>
              </section>
          </div>}

          {section === 'legislative-records' && <div className="prMain">
              {(showCongressHistory || isAdmin) && <CongressSourceSection key={`congress-source:${politicianId}`} politicianId={politicianId} isAdmin={isAdmin} token={token} />}
              <LegislativeAccountabilitySection key={`legislative-accountability:${politicianId}`}
                politicianId={politicianId} isAdmin={isAdmin} token={token}
                preferredChamber={chamberForPosition(profile.position)?.toUpperCase()} />

              {isAdmin && (
                <CongressProfilePanel key={`congress-admin:${politicianId}`} politicianId={politicianId} token={token} onDraftCreated={loadCongressDrafts} />
              )}

              {isAdmin && (
                <section className="prCard" aria-label="Congress drafts pending verification">
                  <div className="prCardHead">
                    <CardTitle icon={ScrollTextIcon}>Congress records awaiting verification</CardTitle>
                    <span className="prCount">{congressDrafts.length}</span>
                  </div>
                  {congressDrafts.length === 0 && (
                    <p className="prMuted prEmptyState">No linked drafts. Open a membership or authored bill in the Congress source panel to create one.</p>
                  )}
                  <div className="prDraftList">
                    {draftsPaged.pageItems.map((draft) => (
                      <div className="prDraft" key={draft.timelineId}>
                        <div>
                          <p className="prDraftTitle">
                            <strong>{draft.actionDetails?.recordType === 'MEMBERSHIP' ? `Congress ${draft.actionDetails.congress || 'Unknown'} membership` : draft.actionDetails?.legislationTitle || 'Untitled bill'}</strong>
                            <span className="prBadge">Private draft</span>
                          </p>
                          <p className="prMuted">{draft.summary}</p>
                        </div>
                        <button
                          className="prBtn prBtnOutline"
                          type="button"
                          onClick={() => setDraftReview({
                            timelineId: draft.timelineId,
                            sourceUrl: draft.sourceUrl || '',
                            verificationNotes: '',
                            verifiedStatus: '',
                            summary: draft.summary,
                          })}
                        >
                          Review and verify
                        </button>
                      </div>
                    ))}
                  </div>
                  <Pager paged={draftsPaged} onChange={setDraftPage} label="Draft pagination" />

                  {draftReview && (
                    <div className="prReview">
                      <h3>Verify the original Congress record and status</h3>
                      <label>Public summary
                        <textarea disabled={isLoading || recordState.retry === 'publish'} value={draftReview.summary} onChange={(event) => setDraftReview((current) => ({ ...current, summary: event.target.value }))} />
                      </label>
                      <label>Official source URL
                        <input disabled={isLoading || recordState.retry === 'publish'} type="url" value={draftReview.sourceUrl} onChange={(event) => setDraftReview((current) => ({ ...current, sourceUrl: event.target.value }))} />
                      </label>
                      <label>Verified status
                        <input disabled={isLoading || recordState.retry === 'publish'} value={draftReview.verifiedStatus} onChange={(event) => setDraftReview((current) => ({ ...current, verifiedStatus: event.target.value }))} placeholder="Filed, referred, enacted, or unknown" />
                      </label>
                      <label>Evidence and review notes
                        <textarea disabled={isLoading || recordState.retry === 'publish'} value={draftReview.verificationNotes} onChange={(event) => setDraftReview((current) => ({ ...current, verificationNotes: event.target.value }))} />
                      </label>
                      <div className="prReviewActions">
                        <ActionButton
                          className="prBtn prBtnPrimaryDark"
                          type="button"
                          busy={isLoading && recordState.action === 'publish'}
                          busyLabel="Publishing…"
                          disabled={isLoading || !draftReview.summary.trim() || !draftReview.sourceUrl || !draftReview.verifiedStatus || draftReview.verificationNotes.trim().length < 20}
                          onClick={publishCongressDraft}
                        >
                          {recordState.retry === 'publish' ? 'Retry publication' : 'Publish accountability record'}
                        </ActionButton>
                        <button className="prBtn prBtnOutline" type="button" disabled={isLoading} onClick={() => { setDraftReview(null); setRecordState({ status: 'idle', message: '' }) }}>Cancel</button>
                      </div>
                    </div>
                  )}
                </section>
              )}


            {curatedBills.length > 0 && <section className="prCard" aria-label="Published legislative records">
              <CardTitle icon={ScrollTextIcon}>Published legislative records</CardTitle>
              <AccountabilityRecords entries={curatedPaged.pageItems} reviews={citationReviews} />
              <Pager paged={curatedPaged} onChange={setCuratedPage} label="Published legislation pagination" />
            </section>}
          </div>}

          {section === 'accomplishments' &&
            <AccomplishmentsSection key={politicianId} politicianId={politicianId} isAdmin={isAdmin} token={token} reviews={citationReviews} />}

          {isAdmin && editing && (
            <PoliticianEditor
              politician={{ ...fallback, ...profile, politicianId }}
              token={token}
              onClose={() => setEditing(false)}
              onSaved={(saved) => { onPoliticianUpdate(politicianId, saved); onReload(politicianId) }}
            />
          )}

          {isAdmin && record && (
            <BaseModal isOpen title="Edit accountability record" modalClassName="profileDialog" onClose={() => setRecord(null)} isDismissDisabled={isLoading}>
              <div className="prModalContent">
                {record.actionDetails?.openCongressId ? (
                  <form className="editorPanel prForm" onSubmit={saveRecord}>
                    <p className="prMuted">Update the accountability record using its official source. Imported source details remain attached.</p>
                    <label>Public summary
                      <textarea required value={record.impactSummary || ''} onChange={(event) => setRecord((current) => ({ ...current, impactSummary: event.target.value }))} />
                    </label>
                    <label>Official source URL
                      <input required type="url" value={record.sourceUrl || ''} onChange={(event) => setRecord((current) => ({ ...current, sourceUrl: event.target.value }))} />
                    </label>
                    <label>Verified status
                      <input required value={record.actionDetails?.verifiedStatus || ''} onChange={(event) => setRecord((current) => ({ ...current, actionDetails: { ...current.actionDetails, verifiedStatus: event.target.value } }))} />
                    </label>
                    <label>Evidence and review notes
                      <textarea required minLength={20} value={record.verificationNotes || ''} onChange={(event) => setRecord((current) => ({ ...current, verificationNotes: event.target.value }))} />
                    </label>
                    <ActionButton className="prBtn prBtnPrimaryDark" busy={isLoading} busyLabel="Saving…" type="submit">Save accountability record</ActionButton>
                    {!isLoading && <StatusLine state={recordState} />}
                  </form>
                ) : (
                  <EditSubmissionForm
                    editing
                    formData={record}
                    selectedPolitician={profile}
                    state={recordState}
                    onChange={(event) => setRecord((current) => ({ ...current, [event.target.name]: event.target.value }))}
                    onDetailChange={(key, value) => setRecord((current) => ({ ...current, actionDetails: { ...current.actionDetails, [key]: value } }))}
                    onSubmit={saveRecord}
                  />
                )}
                <button className="prBtn prBtnOutline" type="button" disabled={isLoading} onClick={() => setRecord(null)}>Cancel</button>
              </div>
            </BaseModal>
          )}
        </>
      )}
    </section>
  )
}
