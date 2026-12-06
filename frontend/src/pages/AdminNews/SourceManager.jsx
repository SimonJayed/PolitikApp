import ActionButton from '../../components/ActionButton'
import RequestFeedback from '../../components/RequestFeedback'
import { LoadingSkeleton } from "../../components/Skeletons"
import { useEffect, useRef, useState } from 'react'
import { API_BASE_URL, isUnconfirmed, requestApi, requestErrorMessage } from '../../api/client'
import { mutationErrorMessage, requestAdminMutation } from '../../api/adminMutation'

const empty = { name: '', baseUrl: '', feedUrl: '', retrievalType: 'RSS', active: false }

export default function SourceManager({ token, refreshSignal }) {
  const [sources, setSources] = useState([])
  const [loading, setLoading] = useState(true)
  const [draft, setDraft] = useState(empty)
  const [id, setId] = useState(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [readError, setReadError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [loadRevision, setLoadRevision] = useState(0)
  const [retry, setRetry] = useState(null)
  const inFlight = useRef(false)
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    requestApi(`${API_BASE_URL}/api/admin/news/sources`, { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal })
      .then(rows => {
        if (!controller.signal.aborted) { setSources(rows); setReadError('') }
      })
      .catch(error => {
        if (!controller.signal.aborted) setReadError(requestErrorMessage(error, 'Approved sources could not be loaded.'))
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [token, refreshSignal, loadRevision])

  async function save(event) {
    event.preventDefault()
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setMessage('')
    setSaveError('')
    const body = retry ?? { name: draft.name, baseUrl: draft.baseUrl, feedUrl: draft.feedUrl,
      retrievalType: draft.retrievalType, active: draft.active }
    try {
      const source = await requestAdminMutation(`${API_BASE_URL}/api/admin/news/sources${id ? `/${id}` : ''}`, {
        method: id ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      })
      setSources(current => [...current.filter(item => item.id !== source.id), source])
      setId(null)
      setDraft(empty)
      setRetry(null)
      setMessage('Source saved.')
      setLoadRevision(value => value + 1)
    } catch (error) {
      if (isUnconfirmed(error)) setRetry(body)
      else if (![401, 403, 429].includes(error.status)) setRetry(null)
      setSaveError(mutationErrorMessage(error, 'PolitikApp could not save this source. Please try again.'))
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  return <details className="adminReviewPanel admSrcManager">
    <summary>Manage approved news sources <span className="admSrcCount">{loading && !readError ? <LoadingSkeleton inline label="Loading source count" /> : readError && !sources.length ? '—' : sources.length}</span></summary>
    <div className="admSrcBody">
      <p className="adminNote">Add a public HTTPS website. If you enter a feed, API, or document URL, use the same website.</p>
      <p className="adminMeta">DBM source: https://www.dbm.gov.ph/ · RSS: https://www.dbm.gov.ph/index.php/management-2?format=feed&amp;type=rss</p>
      {message && <p className="adminNote" role="status">{message}</p>}
      <RequestFeedback message={readError} onRetry={() => setLoadRevision(value => value + 1)}
        busy={loading} retryLabel="Retry loading sources" className="adminNote" />
      {loading && !readError && !sources.length && <LoadingSkeleton label="Loading approved sources" />}
      <ul className="admSrcList">{sources.map(source => {
        return <li className="admSrcRow" key={source.id}>
          <div className="admSrcRowMain">
            <button className="adminBtn adminBtnSm adminBtnSecondary" type="button" disabled={busy || Boolean(retry)} onClick={() => { setId(source.id); setDraft({ ...source, feedUrl: source.feedUrl || '' }); setSaveError(''); setMessage('') }}>{source.name}</button>
            <span className={`admSrcStatus ${source.active ? 'active' : 'inactive'}`}>{source.active ? 'Active' : 'Inactive'}</span>
            <span className="admSrcType">{source.retrievalType}</span>
          </div>
          {source.lastError && <p className="adminNote">The last retrieval failed. Check the source URL and try retrieving again.</p>}
        </li>
      })}</ul>
      <form className="reviewForm admSrcForm" onSubmit={save}>
        <h3>{id ? 'Edit source' : 'Add source'}</h3>
        <fieldset className="admSrcFields" disabled={busy || Boolean(retry)}>
        <label>Name<input required maxLength={180} value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
        <label>Website URL<input required type="url" value={draft.baseUrl} onChange={event => setDraft({ ...draft, baseUrl: event.target.value })} /></label>
        <label>Feed, API, or document URL<input type="url" value={draft.feedUrl} onChange={event => setDraft({ ...draft, feedUrl: event.target.value })} /></label>
        <label>Retrieval type<select value={draft.retrievalType} onChange={event => setDraft({ ...draft, retrievalType: event.target.value })}>
          <option value="RSS">RSS feed</option><option value="API">JSON API</option><option value="HTML">News listing or HTML document</option>
        </select></label>
        <label className="admCheckLabel"><input type="checkbox" checked={draft.active} onChange={event => setDraft({ ...draft, active: event.target.checked })} />Approve source for retrieval</label>
        </fieldset>
        <RequestFeedback message={saveError} className="adminNote" />
        <div className="admFormActions">
          <ActionButton busy={busy} busyLabel="Saving source…" className="adminBtn adminBtnPrimary" type="submit">{retry ? 'Retry save' : 'Save source'}</ActionButton>
          {id && <button className="adminBtn adminBtnSecondary" disabled={busy} type="button" onClick={() => { setId(null); setDraft(empty); setRetry(null); setSaveError('') }}>Cancel edit</button>}
        </div>
      </form>
    </div>
  </details>
}
