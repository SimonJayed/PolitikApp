import ActionButton from '../ActionButton'
import BaseModal from '../BaseModal'
import { useState, useEffect, useRef } from 'react'
import { AlertTriangleIcon, CircleCheckIcon, CircleXIcon, FileTextIcon, FolderIcon, RefreshCwIcon, ScaleIcon, SearchIcon } from '../icons/Lucide'
import { PageSkeleton } from '../../pages/pageHelpers'

import { API_BASE_URL, isUnconfirmed, requestApi, requestErrorMessage } from '../../api/client'
import { mutationErrorMessage, requestAdminMutation } from '../../api/adminMutation'

export default function AdminAdjudicationTable({ token, onAdjudicationComplete, children }) {
  const [queue, setQueue] = useState([])
  const [politicians, setPoliticians] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [activeTab, setActiveTab] = useState('ALL')
  const [searchQuery, setSearchQuery] = useState('')

  // Adjudication Dialog State
  const [adjudicationTarget, setAdjudicationTarget] = useState(null)
  const [targetStatus, setTargetStatus] = useState('RESOLVED_UPHELD')
  const [resolutionNotes, setResolutionNotes] = useState('')
  const [isSubmittingAdjudication, setIsSubmittingAdjudication] = useState(false)
  const [adjudicationError, setAdjudicationError] = useState(null)

  // Direct Metric Curation Modal State
  const [isCurateModalOpen, setIsCurateModalOpen] = useState(false)
  const [curateForm, setCurateForm] = useState({
    politicianId: '',
    categoryTag: 'Legislation',
    actionIdentifier: 'SPONSORED_LEGISLATION',
    primarySourceUrl: '',
    impactSummary: '',
    verificationNotes: '',
    detailKey: 'legislationTitle',
    detailVal: '',
  })
  const [isCurating, setIsCurating] = useState(false)
  const [curateError, setCurateError] = useState(null)
  const [curateSuccess, setCurateSuccess] = useState(false)
  const [curateRetry, setCurateRetry] = useState(false)
  const curatePending = useRef(false)
  const adjudicationPending = useRef(false)

  const headers = {
    'Content-Type': 'application/json',
    Authorization: token ? `Bearer ${token}` : '',
  }

  useEffect(() => {
    fetchQueue()
    fetchPoliticians()
  }, [])

  async function fetchQueue() {
    setLoading(true)
    setError(null)
    try {
      const data = await requestApi(`${API_BASE_URL}/api/admin/adjudication/queue`, { headers })
      setQueue(Array.isArray(data) ? data : [])
    } catch (err) {
      setError(requestErrorMessage(err, 'The review queue could not be loaded.'))
    } finally {
      setLoading(false)
    }
  }

  async function fetchPoliticians() {
    try {
      const data = await requestApi(`${API_BASE_URL}/api/politicians`)
      setPoliticians(Array.isArray(data) ? data : [])
    } catch (err) {
      setCurateError(requestErrorMessage(err, 'The politician list could not be loaded.'))
    }
  }

  // Handle Adjudication Transition Submit
  async function handleAdjudicationSubmit(e) {
    e.preventDefault()
    if (!adjudicationTarget || adjudicationPending.current) return
    setAdjudicationError(null)

    if (resolutionNotes.trim().length < 10) {
      setAdjudicationError('Please enter a descriptive ruling explanation (at least 10 characters).')
      return
    }

    adjudicationPending.current = true
    setIsSubmittingAdjudication(true)
    try {
      await requestApi(
        `${API_BASE_URL}/api/admin/adjudication/${adjudicationTarget.queueId}/transition`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            targetStatus,
            adminResolutionNotes: resolutionNotes.trim(),
          }),
        }
      )

      setAdjudicationTarget(null)
      setResolutionNotes('')
      await fetchQueue()
      if (onAdjudicationComplete) {
        onAdjudicationComplete()
      }
    } catch (err) {
      setAdjudicationError(requestErrorMessage(err, 'The ruling could not be saved.'))
    } finally {
      adjudicationPending.current = false
      setIsSubmittingAdjudication(false)
    }
  }

  // Handle Direct Metric Curation Submit
  async function handleCurateSubmit(e) {
    e.preventDefault()
    if (curatePending.current) return
    setCurateError(null)

    if (!curateForm.politicianId) {
      setCurateError('Please select a target politician.')
      return
    }

    if (!curateForm.primarySourceUrl.startsWith('http://') && !curateForm.primarySourceUrl.startsWith('https://')) {
      setCurateError('Primary Source citation URL must begin with http:// or https://')
      return
    }

    curatePending.current = true
    setIsCurating(true)
    try {
      const actionDetails = {}
      if (curateForm.detailKey && curateForm.detailVal) {
        actionDetails[curateForm.detailKey] = curateForm.detailVal
      }

      await requestAdminMutation(`${API_BASE_URL}/api/admin/curation/metrics`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          politicianId: curateForm.politicianId,
          categoryTag: curateForm.categoryTag,
          actionIdentifier: curateForm.actionIdentifier,
          actionDetails,
          impactSummary: curateForm.impactSummary.trim(),
          primarySourceUrl: curateForm.primarySourceUrl.trim(),
          verificationNotes: curateForm.verificationNotes.trim(),
        }),
      })

      setCurateSuccess(true)
      setCurateRetry(false)
      setCurateForm({
          politicianId: '',
          categoryTag: 'Legislation',
          actionIdentifier: 'SPONSORED_LEGISLATION',
          primarySourceUrl: '',
          impactSummary: '',
          verificationNotes: '',
          detailKey: 'legislationTitle',
          detailVal: '',
      })
      void fetchQueue()
      onAdjudicationComplete?.()
    } catch (err) {
      if (isUnconfirmed(err)) setCurateRetry(true)
      else if (![401, 403, 429].includes(err.status)) setCurateRetry(false)
      setCurateError(mutationErrorMessage(err, 'The metric could not be published.'))
    } finally {
      curatePending.current = false
      setIsCurating(false)
    }
  }

  // Filtering
  const filteredQueue = queue.filter((item) => {
    // Tab Filter
    if (activeTab === 'REQUESTS' && item.itemType !== 'CONTENT_REQUEST') return false
    if (activeTab === 'CHALLENGES' && item.itemType !== 'PUBLIC_CHALLENGE') return false
    if (activeTab === 'UNDER_REVIEW' && item.queueStatus !== 'UNDER_REVIEW') return false
    if (activeTab === 'RESOLVED' && !['RESOLVED_UPHELD', 'RESOLVED_DISMISSED'].includes(item.queueStatus)) return false

    // Search Filter
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase()
      const pol = (item.politicianName || '').toLowerCase()
      const sum = (item.summary || '').toLowerCase()
      const reason = (item.challengeReason || '').toLowerCase()
      const tag = (item.categoryTag || '').toLowerCase()
      if (!pol.includes(q) && !sum.includes(q) && !reason.includes(q) && !tag.includes(q)) {
        return false
      }
    }
    return true
  })

  const counts = {
    all: queue.length,
    requests: queue.filter((i) => i.itemType === 'CONTENT_REQUEST').length,
    challenges: queue.filter((i) => i.itemType === 'PUBLIC_CHALLENGE').length,
    underReview: queue.filter((i) => i.queueStatus === 'UNDER_REVIEW').length,
    resolved: queue.filter((i) => ['RESOLVED_UPHELD', 'RESOLVED_DISMISSED'].includes(i.queueStatus)).length,
  }

  return (
    <div className="admin-adjudication-console">
      <header className="adjudication-console-header">
        <div className="adjudication-console-intro">
          <h1 className="ty-section-title"><ScaleIcon size={20} aria-hidden="true" /> Adjudication console</h1>
          <p>Resolve public challenges and content requests with verified primary sources.</p>
        </div>
        <div className="adjudication-console-actions">
          <button type="button" onClick={() => {
            setCurateSuccess(false)
            setIsCurateModalOpen(true)
            if (!politicians.length) void fetchPoliticians()
          }}>Add verified metric</button>
          <ActionButton type="button" busy={loading} busyLabel="Refreshing queue…" onClick={fetchQueue}>
            <RefreshCwIcon size={16} aria-hidden="true" /> Refresh queue
          </ActionButton>
        </div>
      </header>

      {children}

      <div className="adjudication-console-filters">
        <div className="adjudication-console-tabs" role="group" aria-label="Filter review queue">
          {[
            { key: 'ALL', label: 'All items', count: counts.all },
            { key: 'CHALLENGES', label: 'Public challenges', count: counts.challenges },
            { key: 'REQUESTS', label: 'Content requests', count: counts.requests },
            { key: 'UNDER_REVIEW', label: 'Under review', count: counts.underReview },
            { key: 'RESOLVED', label: 'Resolved rulings', count: counts.resolved },
          ].map(tab => (
            <button key={tab.key} type="button" aria-pressed={activeTab === tab.key} onClick={() => setActiveTab(tab.key)}>
              {tab.label} <span className="adjudication-console-count">{tab.count}</span>
            </button>
          ))}
        </div>
        <label className="adjudication-console-search">
          <span className="sr-only">Search the review queue</span>
          <input type="search" placeholder="Politician or keyword" value={searchQuery}
            onChange={event => setSearchQuery(event.target.value)} />
        </label>
      </div>

      {/* Queue Items Deck */}
      {loading ? (
        <PageSkeleton variant="moderation" />
      ) : error ? (
        <div
          style={{
            padding: '20px',
            background: 'var(--danger-soft)',
            border: '1px solid var(--danger-border)',
            borderRadius: '10px',
            color: 'var(--danger)',
          }}
        >
          {error}
        </div>
      ) : filteredQueue.length === 0 ? (
        <div
          style={{
            padding: '48px 24px',
            textAlign: 'center',
            background: 'var(--bg-surface)',
            borderRadius: '12px',
            border: '1px dashed var(--line-strong)',
            color: 'var(--text-muted)',
          }}
        >
          <FolderIcon size={32} style={{ marginBottom: '8px' }} />
          <h4 style={{ margin: '0 0 4px 0', fontSize: '15px', color: 'var(--text-primary)' }}>
            No queue records matching this view
          </h4>
          <p style={{ margin: 0, fontSize: '13px' }}>
            Citizen requests and public challenges will appear here for administrative ruling.
          </p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {filteredQueue.map((item) => {
            const isChallenge = item.itemType === 'PUBLIC_CHALLENGE'
            const isResolved = ['RESOLVED_UPHELD', 'RESOLVED_DISMISSED'].includes(item.queueStatus)

            const statusColors = {
              SUBMITTED_REQUEST: { bg: 'var(--info-soft)', text: 'var(--info)', label: 'SUBMITTED REQUEST' },
              CHALLENGE_OPEN: { bg: 'var(--danger-soft)', text: 'var(--danger)', label: 'CHALLENGE OPEN' },
              UNDER_REVIEW: { bg: 'var(--warning-soft)', text: 'var(--warning)', label: 'UNDER REVIEW' },
              RESOLVED_UPHELD: { bg: 'var(--success-soft)', text: 'var(--success)', label: 'RESOLVED UPHELD' },
              RESOLVED_DISMISSED: { bg: 'var(--bg-inset)', text: 'var(--text-muted)', label: 'RESOLVED DISMISSED' },
            }
            const statusConfig = statusColors[item.queueStatus] || statusColors.SUBMITTED_REQUEST

            return (
              <div
                key={item.queueId}
                style={{
                  background: 'var(--bg-surface)',
                  borderRadius: '12px',
                  border: isChallenge ? '1px solid var(--danger-border)' : '1px solid var(--line-soft)',
                  boxShadow: '0 1px 3px 0 rgba(0, 0, 0, 0.04)',
                  overflow: 'hidden',
                  transition: 'all 200ms ease',
                }}
              >
                <div
                  style={{
                    padding: '16px 20px',
                    borderBottom: '1px solid var(--bg-inset)',
                    background: isChallenge ? 'var(--danger-soft)' : 'var(--bg-inset)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '10px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <span
                      style={{
                        background: isChallenge ? 'var(--danger)' : 'var(--info)',
                        color: 'var(--bg-surface)',
                        padding: '2px 8px',
                        borderRadius: '4px',
                        fontSize: '11px',
                        fontWeight: '700',
                        letterSpacing: '0.04em',
                      }}
                    >
                      {isChallenge ? <><AlertTriangleIcon size={13} /> PUBLIC CHALLENGE</> : <><FileTextIcon size={13} /> CONTENT REQUEST</>}
                    </span>
                    <strong style={{ fontSize: '15px', color: 'var(--text-primary)' }}>
                      {item.politicianName}
                    </strong>
                    <span
                      style={{
                        fontSize: '12px',
                        color: 'var(--text-muted)',
                        background: 'var(--line-soft)',
                        padding: '1px 6px',
                        borderRadius: '4px',
                        fontFamily: 'monospace',
                      }}
                    >
                      {item.categoryTag}
                    </span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span
                      style={{
                        background: statusConfig.bg,
                        color: statusConfig.text,
                        padding: '3px 10px',
                        borderRadius: '9999px',
                        fontSize: '11px',
                        fontWeight: '700',
                      }}
                    >
                      {statusConfig.label}
                    </span>
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                      {new Date(item.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                </div>

                <div style={{ padding: '20px' }}>
                  {/* Summary / Metric */}
                  <div style={{ marginBottom: '14px' }}>
                    <span style={{ fontSize: '11px', fontWeight: '700', color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                      Metric / Item Description
                    </span>
                    <p style={{ margin: '4px 0 0 0', fontSize: '14px', color: 'var(--text-primary)', fontWeight: '500' }}>
                      {item.summary || 'Item under adjudication'}
                    </p>
                  </div>

                  {/* Public Challenge Ground Box */}
                  {isChallenge && item.challengeReason && (
                    <div
                      style={{
                        background: 'var(--danger-soft)',
                        border: '1px solid var(--danger-soft)',
                        borderRadius: '8px',
                        padding: '12px 16px',
                        marginBottom: '14px',
                      }}
                    >
                      <span style={{ fontSize: '11px', fontWeight: '700', color: 'var(--danger)', textTransform: 'uppercase' }}>
                        Citizen Ground for Challenge:
                      </span>
                      <p style={{ margin: '4px 0 0 0', fontSize: '13px', color: 'var(--danger)', lineHeight: '1.4' }}>
                        {item.challengeReason}
                      </p>
                    </div>
                  )}

                  {/* Cited Evidence / Primary Source */}
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: '16px',
                      padding: '12px',
                      background: 'var(--bg-inset)',
                      borderRadius: '8px',
                      border: '1px solid var(--line-soft)',
                      fontSize: '12px',
                      marginBottom: '14px',
                    }}
                  >
                    {item.primarySourceUrl && (
                      <div>
                        <span style={{ color: 'var(--text-muted)', fontWeight: '600' }}>Primary Source: </span>
                        <a
                          href={item.primarySourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          style={{ color: 'var(--info)', textDecoration: 'none', fontWeight: '500' }}
                        >
                          {item.primarySourceUrl} ↗
                        </a>
                      </div>
                    )}
                    {item.evidenceUrl && (
                      <div>
                        <span style={{ color: 'var(--danger)', fontWeight: '600' }}>Dispute Evidence: </span>
                        <a
                          href={item.evidenceUrl}
                          target="_blank"
                          rel="noreferrer"
                          style={{ color: 'var(--danger)', textDecoration: 'none', fontWeight: '500' }}
                        >
                          {item.evidenceUrl} ↗
                        </a>
                      </div>
                    )}
                  </div>

                  {/* Past Ruling / Notes if Present */}
                  {item.adminResolutionNotes && (
                    <div
                      style={{
                        background: isResolved ? 'var(--success-soft)' : 'var(--warning-soft)',
                        border: isResolved ? '1px solid var(--success-border)' : '1px solid var(--warning-soft)',
                        padding: '10px 14px',
                        borderRadius: '8px',
                        fontSize: '12px',
                        marginBottom: '14px',
                        color: isResolved ? 'var(--success)' : 'var(--text-primary)',
                      }}
                    >
                      <strong>Curator Ruling Notes:</strong> {item.adminResolutionNotes}
                      {item.resolvedAt && (
                        <span style={{ marginLeft: '8px', opacity: 0.8 }}>
                          (Resolved on {new Date(item.resolvedAt).toLocaleString()})
                        </span>
                      )}
                    </div>
                  )}

                  {/* Action Controls for Admin */}
                  {!isResolved && (
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'flex-end',
                        gap: '10px',
                        marginTop: '10px',
                        paddingTop: '14px',
                        borderTop: '1px solid var(--bg-inset)',
                      }}
                    >
                      {item.queueStatus !== 'UNDER_REVIEW' && (
                        <button
                          onClick={() => {
                            setAdjudicationTarget(item)
                            setTargetStatus('UNDER_REVIEW')
                            setResolutionNotes('Initiating evidence investigation with official primary sources.')
                          }}
                          style={{
                            padding: '7px 14px',
                            borderRadius: '6px',
                            border: '1px solid var(--warning)',
                            background: 'var(--warning-soft)',
                            color: 'var(--text-secondary)',
                            fontSize: '12px',
                            fontWeight: '600',
                            cursor: 'pointer',
                          }}
                        >
                          <><SearchIcon size={14} /> Mark Under Review</>
                        </button>
                      )}

                      <button
                        onClick={() => {
                          setAdjudicationTarget(item)
                          setTargetStatus('RESOLVED_UPHELD')
                          setResolutionNotes(
                            isChallenge
                              ? 'Upheld challenge: Discrepancy verified against COA/official record. Target record hidden.'
                              : 'Upheld content proposal: Verified primary source citation. Record published to live ledger.'
                          )
                        }}
                        style={{
                          padding: '7px 16px',
                          borderRadius: '6px',
                          border: 'none',
                          background: 'var(--success)',
                          color: 'var(--bg-surface)',
                          fontSize: '12px',
                          fontWeight: '600',
                          cursor: 'pointer',
                        }}
                      >
                        <><CircleCheckIcon size={14} /> {isChallenge ? 'Uphold Challenge (Hide Invalid Metric)' : 'Approve & Publish Metric'}</>
                      </button>

                      <button
                        onClick={() => {
                          setAdjudicationTarget(item)
                          setTargetStatus('RESOLVED_DISMISSED')
                          setResolutionNotes(
                            isChallenge
                              ? 'Challenge dismissed: Primary source confirms accuracy of existing published record.'
                              : 'Content request dismissed: Unable to verify citation with primary authority records.'
                          )
                        }}
                        style={{
                          padding: '7px 14px',
                          borderRadius: '6px',
                          border: '1px solid var(--line-strong)',
                          background: 'var(--bg-surface)',
                          color: 'var(--text-muted)',
                          fontSize: '12px',
                          fontWeight: '600',
                          cursor: 'pointer',
                        }}
                      >
                        <><CircleXIcon size={14} /> Dismiss</>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Adjudication Ruling Dialog Modal */}
      {adjudicationTarget && (
        <BaseModal isOpen title="Confirm administrative ruling" modalClassName="appealModalCompact adjudicationDialog"
          isDismissDisabled={isSubmittingAdjudication} onClose={() => setAdjudicationTarget(null)}>
            <p style={{ margin: '0 0 16px 0', fontSize: '13px', color: 'var(--text-muted)' }}>
              Transitioning <strong>{adjudicationTarget.politicianName}</strong> item to{' '}
              <span
                style={{
                  fontWeight: '700',
                  color: targetStatus === 'RESOLVED_UPHELD' ? 'var(--success)' : targetStatus === 'UNDER_REVIEW' ? 'var(--warning)' : 'var(--danger)',
                }}
              >
                {targetStatus}
              </span>
            </p>

            <form onSubmit={handleAdjudicationSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label htmlFor="adjudication-ruling-status" style={{ display: 'block', fontSize: '12px', fontWeight: '700', color: 'var(--text-secondary)', marginBottom: '6px' }}>
                  Target Ruling Status
                </label>
                <select id="adjudication-ruling-status"
                  value={targetStatus}
                  onChange={(e) => setTargetStatus(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    border: '1px solid var(--line-strong)',
                    fontSize: '13px',
                  }}
                >
                  <option value="UNDER_REVIEW">UNDER_REVIEW (Active Investigation)</option>
                  <option value="RESOLVED_UPHELD">RESOLVED_UPHELD (Accept Proposal / Challenge)</option>
                  <option value="RESOLVED_DISMISSED">RESOLVED_DISMISSED (Reject / Dismiss)</option>
                </select>
              </div>

              <div>
                <label htmlFor="adjudication-ruling-notes" style={{ display: 'block', fontSize: '12px', fontWeight: '700', color: 'var(--text-secondary)', marginBottom: '6px' }}>
                  Administrative Ruling Explanation / Notes <span style={{ color: 'var(--danger)' }}>*</span>
                </label>
                <textarea id="adjudication-ruling-notes"
                  rows={4}
                  required
                  value={resolutionNotes}
                  onChange={(e) => setResolutionNotes(e.target.value)}
                  placeholder="Detail the verified evidence, citations consulted, and rationale for this ruling..."
                  style={{
                    width: '100%',
                    padding: '10px',
                    borderRadius: '8px',
                    border: '1px solid var(--line-strong)',
                    fontSize: '13px',
                    fontFamily: 'inherit',
                    boxSizing: 'border-box',
                    outline: 'none',
                  }}
                />
              </div>

              {adjudicationError && (
                <div
                  style={{
                    padding: '10px 12px',
                    background: 'var(--danger-soft)',
                    border: '1px solid var(--danger-border)',
                    borderRadius: '6px',
                    color: 'var(--danger)',
                    fontSize: '12px',
                  }}
                >
                  {adjudicationError}
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
                <button
                  type="button"
                  disabled={isSubmittingAdjudication}
                  onClick={() => setAdjudicationTarget(null)}
                  style={{
                    padding: '8px 14px',
                    borderRadius: '6px',
                    border: '1px solid var(--line-strong)',
                    background: 'var(--bg-surface)',
                    color: 'var(--text-muted)',
                    fontSize: '13px',
                    fontWeight: '500',
                    cursor: 'pointer',
                  }}
                >
                  Cancel
                </button>
                <ActionButton busy={isSubmittingAdjudication} busyLabel="Processing Ruling"
                  type="submit"
                  disabled={isSubmittingAdjudication}
                  style={{
                    padding: '8px 16px',
                    borderRadius: '6px',
                    border: 'none',
                    background: 'var(--info)',
                    color: 'var(--bg-surface)',
                    fontSize: '13px',
                    fontWeight: '600',
                    cursor: isSubmittingAdjudication ? 'not-allowed' : 'pointer',
                  }}
                >
                  Execute Adjudication Ruling
                </ActionButton>
              </div>
            </form>
        </BaseModal>
      )}

      {/* Direct Add Verified Metric Modal */}
      {isCurateModalOpen && (
        <BaseModal isOpen title="Direct admin metric curation" modalClassName="appealModalCompact adjudicationDialog"
          isDismissDisabled={isCurating} onClose={() => setIsCurateModalOpen(false)}>
            <p className="ty-body mb-4">Publish verified bills, projects, or COA findings and update the WGI score.</p>
            {curateSuccess ? (
              <div style={{ padding: '30px', textAlign: 'center', background: 'var(--success-soft)', borderRadius: '10px' }}>
                <CircleCheckIcon size={36} style={{ marginBottom: '8px' }} />
                <h4 style={{ margin: '0 0 4px 0', color: 'var(--success)', fontSize: '16px' }}>
                  Metric Directly Published!
                </h4>
                <p style={{ margin: 0, fontSize: '13px', color: 'var(--success)' }}>
                  WGI composite score and timeline ledger updated in real-time.
                </p>
              </div>
            ) : (
              <form onSubmit={handleCurateSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div>
                  <label htmlFor="adjudication-metric-politician" style={{ display: 'block', fontSize: '12px', fontWeight: '700', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    Select Politician <span style={{ color: 'var(--danger)' }}>*</span>
                  </label>
                  <select id="adjudication-metric-politician"
                    required
                    disabled={isCurating || curateRetry}
                    value={curateForm.politicianId}
                    onChange={(e) => setCurateForm({ ...curateForm, politicianId: e.target.value })}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--line-strong)', fontSize: '13px' }}
                  >
                    <option value="">— Choose a Politician —</option>
                    {politicians.map((p) => (
                      <option key={p.politicianId} value={p.politicianId}>
                        {p.fullName} ({p.position})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="adjudicationMetricFields">
                  <div>
                    <label htmlFor="adjudication-metric-category" style={{ display: 'block', fontSize: '12px', fontWeight: '700', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                      Category Tag
                    </label>
                    <select id="adjudication-metric-category"
                      disabled={isCurating || curateRetry}
                      value={curateForm.categoryTag}
                      onChange={(e) => setCurateForm({ ...curateForm, categoryTag: e.target.value })}
                      style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--line-strong)', fontSize: '13px' }}
                    >
                      <option value="Legislation">Legislation</option>
                      <option value="Infrastructure">Infrastructure</option>
                      <option value="Finance">Finance</option>
                      <option value="Audit">Audit</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="adjudication-metric-action" style={{ display: 'block', fontSize: '12px', fontWeight: '700', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                      Action
                    </label>
                    <select id="adjudication-metric-action"
                      disabled={isCurating || curateRetry}
                      value={curateForm.actionIdentifier}
                      onChange={(e) => {
                        const val = e.target.value
                        let defaultKey = 'legislationTitle'
                        if (val === 'PROJECT_COMPLETION') defaultKey = 'projectName'
                        if (val === 'BUDGET_ALLOCATION') defaultKey = 'allocationAmount'
                        if (val === 'COA_FINDING') defaultKey = 'flaggedAmount'
                        setCurateForm({ ...curateForm, actionIdentifier: val, detailKey: defaultKey, detailVal: '' })
                      }}
                      style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--line-strong)', fontSize: '13px' }}
                    >
                      <option value="SPONSORED_LEGISLATION">Sponsored legislation</option>
                      <option value="PROJECT_COMPLETION">Project completion</option>
                      <option value="BUDGET_ALLOCATION">Budget allocation</option>
                      <option value="COA_FINDING">COA finding</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label htmlFor="adjudication-metric-detail" style={{ display: 'block', fontSize: '12px', fontWeight: '700', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    Detail Value ({curateForm.detailKey})
                  </label>
                  <input id="adjudication-metric-detail"
                    type="text"
                    required
                    placeholder={
                      curateForm.actionIdentifier === 'SPONSORED_LEGISLATION'
                        ? 'e.g. Magna Carta for Barangay Workers'
                        : curateForm.actionIdentifier === 'PROJECT_COMPLETION'
                        ? 'e.g. Pasig Flood Control Hub'
                        : 'e.g. 50000000'
                    }
                    disabled={isCurating || curateRetry}
                    value={curateForm.detailVal}
                    onChange={(e) => setCurateForm({ ...curateForm, detailVal: e.target.value })}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--line-strong)', fontSize: '13px', boxSizing: 'border-box' }}
                  />
                </div>

                <div>
                  <label htmlFor="adjudication-metric-source" style={{ display: 'block', fontSize: '12px', fontWeight: '700', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    Mandatory Primary Source Citation URL <span style={{ color: 'var(--danger)' }}>*</span>
                  </label>
                  <input id="adjudication-metric-source"
                    type="url"
                    required
                    placeholder="https://senate.gov.ph/... or https://coa.gov.ph/..."
                    disabled={isCurating || curateRetry}
                    value={curateForm.primarySourceUrl}
                    onChange={(e) => setCurateForm({ ...curateForm, primarySourceUrl: e.target.value })}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--line-strong)', fontSize: '13px', boxSizing: 'border-box' }}
                  />
                </div>

                <div>
                  <label htmlFor="adjudication-metric-summary" style={{ display: 'block', fontSize: '12px', fontWeight: '700', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    Impact Summary Description <span style={{ color: 'var(--danger)' }}>*</span>
                  </label>
                  <textarea id="adjudication-metric-summary"
                    rows={3}
                    required
                    placeholder="Summary of the legislation, project, or audit finding..."
                    disabled={isCurating || curateRetry}
                    value={curateForm.impactSummary}
                    onChange={(e) => setCurateForm({ ...curateForm, impactSummary: e.target.value })}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--line-strong)', fontSize: '13px', fontFamily: 'inherit', boxSizing: 'border-box' }}
                  />
                </div>

                <div>
                  <label htmlFor="adjudication-metric-notes" style={{ display: 'block', fontSize: '12px', fontWeight: '700', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    Curator Verification Notes
                  </label>
                  <input id="adjudication-metric-notes"
                    type="text"
                    placeholder="e.g. Cross-referenced with Commission on Audit 2024 Executive Summary"
                    disabled={isCurating || curateRetry}
                    value={curateForm.verificationNotes}
                    onChange={(e) => setCurateForm({ ...curateForm, verificationNotes: e.target.value })}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--line-strong)', fontSize: '13px', boxSizing: 'border-box' }}
                  />
                </div>

                {curateError && (
                  <div role="alert" style={{ padding: '8px 12px', background: 'var(--danger-soft)', border: '1px solid var(--danger-border)', borderRadius: '6px', color: 'var(--danger)', fontSize: '12px' }}>
                    {curateError}
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
                  <button
                    type="button"
                    disabled={isCurating}
                    onClick={() => setIsCurateModalOpen(false)}
                    style={{ padding: '8px 14px', borderRadius: '6px', border: '1px solid var(--line-strong)', background: 'var(--bg-surface)', color: 'var(--text-muted)', fontSize: '13px', cursor: 'pointer' }}
                  >
                    Cancel
                  </button>
                  <ActionButton busy={isCurating} busyLabel="Publishing metric"
                    type="submit"
                    disabled={isCurating}
                    style={{ padding: '8px 18px', borderRadius: '6px', border: 'none', background: 'var(--info)', color: 'var(--bg-surface)', fontSize: '13px', fontWeight: '600', cursor: isCurating ? 'not-allowed' : 'pointer' }}
                  >
                    {curateRetry ? 'Retry publication' : 'Directly Publish Metric'}
                  </ActionButton>
                </div>
              </form>
            )}
        </BaseModal>
      )}
    </div>
  )
}
