import { useCallback, useEffect, useRef, useState } from 'react'
import { API_BASE_URL, isUnconfirmed } from '../../api/client'
import { mutationErrorMessage, requestAdminMutation } from '../../api/adminMutation'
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

export default function SubmitContribution({
  politicianId, politiciansState, onSelectPolitician, onExit, registerNavigationGuard, onPublished, token,
}) {
  const [draft, setDraft] = useState(emptyDraft)
  const [state, setState] = useState(initialState)
  const [retry, setRetry] = useState(null)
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
    if (!retry && (!selectedPolitician || !actionIdentifier || !categoryTag)) {
      setState({ status: 'error', message: 'Select an available politician before publishing.' })
      return
    }
    if (!retry && (!isSourceUrl(draft.sourceUrl) || !draft.impactSummary.trim())) {
      setState({ status: 'error', message: 'Enter a valid primary source URL and an impact summary before publishing.' })
      return
    }

    const payload = retry?.payload ?? {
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
    const politicianName = retry?.politicianName ?? selectedPolitician.fullName
    inFlight.current = true
    setState({ status: 'loading', message: 'Publishing verified record…' })
    try {
      await requestAdminMutation(`${API_BASE_URL}/api/admin/curation/metrics`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload),
      })
    } catch (error) {
      if (isUnconfirmed(error)) setRetry({ payload, politicianName })
      else if (![401, 403, 429].includes(error.status)) setRetry(null)
      setState({ status: 'error', message: mutationErrorMessage(error, 'PolitikApp could not publish this record. Please try again.') })
      return
    } finally {
      inFlight.current = false
    }
    setDraft(emptyDraft)
    setRetry(null)
    setState({ status: 'success', message: `Verified record published for ${politicianName}.` })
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
      retryingSubmission={Boolean(retry)}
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
