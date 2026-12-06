import { useCallback, useEffect, useRef, useState } from 'react'
import { API_BASE_URL, readApiResponse } from '../../api/client'
import ConfirmActionModal from '../../components/ConfirmActionModal'
import EditSubmissionForm from '../../components/governance/EditSubmissionForm'
import { getActionsForPosition } from '../../components/governance/positionConfig'
import { isSourceUrl } from '../../components/governance/SourceUrlInput'

const emptyDraft = {
  sourceUrl: '',
  categoryTag: '',
  actionIdentifier: '',
  actionDetails: {},
  impactSummary: '',
  verificationNotes: '',
}

const initialState = { status: 'idle', message: '' }
const defaultCategory = {
  COA_FINDING: 'Audit',
  BUDGET_ALLOCATION: 'Finance',
  PROJECT_COMPLETION: 'Infrastructure',
  SPONSORED_LEGISLATION: 'Governance',
}
const numericDetails = new Set(['flaggedAmount', 'allocationAmount', 'completionPercentage'])

function publishError(error) {
  if ([400, 409, 422].includes(error.status)) return error.message
  if (error.status === 401) return 'PolitikApp could not verify your session. Copy your draft before signing in again.'
  if (error.status === 403) return 'An administrator account is required to publish accountability records.'
  if (error.status === 404) return 'This politician is no longer available. Reload the politician list and review your selection.'
  if (error.status === 429) return 'Too many requests. Wait a moment before trying again.'
  if (error instanceof TypeError) return 'The connection was interrupted. Check the politician’s accountability records before trying again.'
  return 'PolitikApp could not confirm publication. Check the politician’s accountability records before trying again.'
}

export default function SubmitContribution({
  politicianId, politiciansState, onSelectPolitician, onExit, registerNavigationGuard, onPublished, token,
}) {
  const [draft, setDraft] = useState(emptyDraft)
  const [state, setState] = useState(initialState)
  const [exitAction, setExitAction] = useState(null)
  const inFlight = useRef(false)
  const mayLeave = useRef(false)
  const politicians = politiciansState.data
  const selectedPolitician = politicians.find(politician => politician.politicianId === politicianId
    && politician.status !== 'ARCHIVED')
  const allowedActions = selectedPolitician ? getActionsForPosition(selectedPolitician.position) : []
  const actionIdentifier = allowedActions.includes(draft.actionIdentifier) ? draft.actionIdentifier : allowedActions[0] || ''
  const categoryTag = (draft.actionIdentifier === actionIdentifier && draft.categoryTag)
    || defaultCategory[actionIdentifier] || ''
  const actionDetails = draft.actionIdentifier === actionIdentifier ? draft.actionDetails : {}
  const dirty = Object.entries(draft).some(([key, value]) => key === 'actionDetails'
    ? Object.values(value).some(detail => detail !== '')
    : value !== '')

  const requestExit = useCallback((leave) => {
    if (inFlight.current) return
    if (dirty && !mayLeave.current) setExitAction(() => leave)
    else leave()
  }, [dirty])

  useEffect(() => registerNavigationGuard({
    requestExit,
    shouldGuard: () => inFlight.current || (dirty && !mayLeave.current),
    historyState: window.history.state,
    url: window.location.href,
  }), [dirty, politicianId, registerNavigationGuard, requestExit])

  useEffect(() => {
    if (!dirty && state.status !== 'loading') return
    function warnBeforeUnload(event) {
      if (mayLeave.current) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warnBeforeUnload)
    return () => window.removeEventListener('beforeunload', warnBeforeUnload)
  }, [dirty, state.status])

  function changeField(event) {
    const { name, value } = event.target
    mayLeave.current = false
    setState(initialState)
    if (name === 'politicianId') {
      setDraft(current => ({ ...current, categoryTag: '', actionIdentifier: '', actionDetails: {} }))
      onSelectPolitician(value)
    } else if (name === 'actionIdentifier') {
      setDraft(current => ({ ...current, actionIdentifier: value, categoryTag: '', actionDetails: {} }))
    } else {
      setDraft(current => ({ ...current, actionIdentifier, [name]: value }))
    }
  }

  function changeDetail(key, value) {
    mayLeave.current = false
    setState(initialState)
    setDraft(current => ({ ...current, actionIdentifier, actionDetails: { ...actionDetails, [key]: value } }))
  }

  async function publish(event) {
    event.preventDefault()
    if (inFlight.current) return
    if (!selectedPolitician || !actionIdentifier || !categoryTag) {
      setState({ status: 'error', message: 'Select an available politician before publishing.' })
      return
    }
    if (!isSourceUrl(draft.sourceUrl) || !draft.impactSummary.trim()) {
      setState({ status: 'error', message: 'Enter a valid primary source URL and an impact summary before publishing.' })
      return
    }

    const payload = {
      politicianId: selectedPolitician.politicianId,
      primarySourceUrl: draft.sourceUrl.trim(),
      categoryTag,
      actionIdentifier,
      actionDetails: Object.fromEntries(Object.entries(actionDetails)
        .filter(([, value]) => value !== '')
        .map(([key, value]) => [key, numericDetails.has(key) ? Number(value) : value])),
      impactSummary: draft.impactSummary.trim(),
      verificationNotes: draft.verificationNotes,
    }
    inFlight.current = true
    setState({ status: 'loading', message: 'Publishing verified record…' })
    try {
      await fetch(`${API_BASE_URL}/api/admin/curation/metrics`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload),
      }).then(readApiResponse)
    } catch (error) {
      setState({ status: 'error', message: publishError(error) })
      return
    } finally {
      inFlight.current = false
    }
    setDraft(emptyDraft)
    setState({ status: 'success', message: `Verified record published for ${selectedPolitician.fullName}.` })
    onPublished()
  }

  const listUnavailable = politiciansState.status === 'error'
  return <>
    <EditSubmissionForm
      formData={{ ...draft, actionIdentifier, categoryTag, actionDetails }}
      selectedPolitician={selectedPolitician}
      politicians={politicians}
      allowedActions={allowedActions}
      preferredCategory={defaultCategory[actionIdentifier]}
      onChange={changeField}
      onDetailChange={changeDetail}
      onSubmit={publish}
      onCancel={() => requestExit(onExit)}
      selectionMessage={listUnavailable ? 'Politicians could not be loaded. Reload the list to continue.'
        : ['idle', 'loading'].includes(politiciansState.status) ? 'Loading politicians…'
          : politicianId && !selectedPolitician ? 'This politician is unavailable. Choose another politician.'
            : !politicians.length ? 'There are no available politicians.' : ''}
      onRetryPoliticians={listUnavailable ? onPublished : undefined}
      state={state}
    />
    <ConfirmActionModal isOpen={Boolean(exitAction)} title="Discard this draft?"
      description="Your unsaved accountability record will be discarded."
      cancelLabel="Keep editing" confirmLabel="Discard draft" severity="danger"
      onCancel={() => setExitAction(null)}
      onConfirm={() => {
        mayLeave.current = true
        setDraft(emptyDraft)
        setState(initialState)
        setExitAction(null)
        exitAction?.()
      }}
    />
  </>
}
