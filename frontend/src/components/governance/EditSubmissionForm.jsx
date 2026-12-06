import ActionButton from '../ActionButton'
import SourceUrlInput from './SourceUrlInput';
import SubmissionStatusAlert from './SubmissionStatusAlert';
import { getActionsForPosition, formatPosition } from './positionConfig';
import { LandmarkIcon } from '../icons/Lucide';

/**
 * Human-readable labels for each actionIdentifier value.
 * Used in the dropdown so contributors see friendly text instead of snake_case.
 */
export const ACTION_LABELS = {
  COA_FINDING:           'COA Audit Finding',
  BUDGET_ALLOCATION:     'Budget Allocation',
  PROJECT_COMPLETION:    'Project Completion',
  SPONSORED_LEGISLATION: 'Sponsored Legislation',
};

export const categoryOptions = ['Audit', 'Finance', 'Infrastructure', 'Healthcare', 'Education', 'Governance', 'Labor and Employment', 'Social Welfare', 'Environment', 'Agriculture'];

export const actionDetailFields = {
  COA_FINDING: [
    { key: 'flaggedAmount', label: 'Audit Flagged Amount (PHP)', type: 'number' },
  ],
  BUDGET_ALLOCATION: [
    { key: 'allocationAmount', label: 'Budget Allocation Amount (PHP)', type: 'number' },
  ],
  PROJECT_COMPLETION: [
    { key: 'completionPercentage', label: 'Project Completion Percentage (%)', max: 100, type: 'number' },
  ],
  SPONSORED_LEGISLATION: [
    { key: 'legislationTitle', label: 'Legislation Title', type: 'text' },
    { key: 'dateFiled', label: 'Date Filed', type: 'date' },
    {
      key: 'legislativeStatus',
      label: 'Legislative Status',
      options: ['Filed', 'In Committee', 'Approved', 'Enacted', 'Rejected', 'Withdrawn', 'Unknown'],
      type: 'select',
    },
  ],
};

export default function EditSubmissionForm({
  formData,
  onChange,
  onDetailChange,
  onSubmit,
  onCancel,
  selectedPolitician,
  state,
  politicians = [],
  allowedActions = getActionsForPosition(selectedPolitician?.position),
  preferredCategory,
  selectionMessage,
  onRetryPoliticians,
  retryingSubmission = false,
  editing = false,
}) {
  const busy = state.status === 'loading'
  const categories = [...new Set([preferredCategory, ...categoryOptions, formData.categoryTag].filter(Boolean))]
  const actions = [...new Set([...allowedActions, ...(editing && formData.actionIdentifier ? [formData.actionIdentifier] : [])])]

  return (
    <section className="workspace submission-panel-wrapper">
      <form className="editorPanel" onSubmit={onSubmit}>
        <fieldset className="submissionFormFields" disabled={busy || retryingSubmission}>
        <div style={{
          background: 'var(--accent-soft, #f0f9ff)',
          border: '1px solid var(--info-border, #bae6fd)',
          borderRadius: '8px',
          padding: '12px 16px',
          marginBottom: '16px',
          fontSize: '13px',
          color: '#0369a1',
          lineHeight: '1.5'
        }}>
          <strong><LandmarkIcon size={16} /> Admin record:</strong> Verify the primary source before publishing a government activity, legislative record, budget allocation, or audit finding.
        </div>
        {selectedPolitician && (
          <p className="statusLine success" style={{ marginBottom: '14px' }}>
            Managing record for: <strong style={{ marginLeft: '6px' }}>{selectedPolitician.fullName}</strong>
            <small style={{ marginLeft: '8px', color: 'var(--text-muted)', fontWeight: 400 }}>
              ({formatPosition(selectedPolitician.position) || 'UNSPECIFIED'})
            </small>
          </p>
        )}
        {!editing && <label>
          Select Politician Profile
          <select name="politicianId" value={selectedPolitician?.politicianId || ''} onChange={onChange} required>
            <option value="">Choose a politician</option>
            {politicians.filter(p => p.status !== 'ARCHIVED').map((p) => (
              <option key={p.politicianId} value={p.politicianId}>
                {p.fullName} ({formatPosition(p.position) || 'UNSPECIFIED'})
              </option>
            ))}
          </select>
        </label>}
        {selectionMessage && <p className="submissionSelectionMessage" role="status">
          {selectionMessage}
          {onRetryPoliticians && <ActionButton type="button" onClick={onRetryPoliticians}>Reload politicians</ActionButton>}
        </p>}

        <SourceUrlInput value={formData.sourceUrl} onChange={onChange} />

        <div className="fieldRow">
          <label>
            Category
            <select name="categoryTag" value={formData.categoryTag} onChange={onChange} disabled={!actions.length} required>
              {!actions.length && <option value="">Select a politician first</option>}
              {actions.length > 0 && categories.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          </label>
          <label>
            Action
            <select name="actionIdentifier" value={formData.actionIdentifier} onChange={onChange} disabled={!actions.length} required>
              {!actions.length && <option value="">Select a politician first</option>}
              {actions.map((o) => (
                <option key={o} value={o}>{ACTION_LABELS[o] ?? o}</option>
              ))}
            </select>
            {selectedPolitician && (
              <small style={{ color: 'var(--text-muted)', fontSize: '11px', marginTop: '4px', display: 'block' }}>
                Available actions are filtered by this politician&apos;s office.
              </small>
            )}
          </label>
        </div>

        {formData.actionIdentifier && <ActionDetailsFields
          actionDetails={formData.actionDetails || {}}
          actionIdentifier={formData.actionIdentifier}
          onChange={onDetailChange}
        />}

        <label>
          Impact Summary
          <textarea name="impactSummary" required maxLength={5000} rows="5" value={formData.impactSummary} onChange={onChange} />
        </label>

        <label>Source organization
          <input maxLength={200} value={formData.actionDetails?.sourceOrganization || ''} onChange={event => onDetailChange('sourceOrganization', event.target.value)} />
        </label>
        <label>Official record identifier (when available)
          <input maxLength={200} value={formData.actionDetails?.externalRecordId || ''} onChange={event => onDetailChange('externalRecordId', event.target.value)} />
        </label>
        <label>Verification notes
          <textarea name="verificationNotes" maxLength={5000} value={formData.verificationNotes || ''} onChange={onChange} />
        </label>

        </fieldset>
        <SubmissionStatusAlert state={state} />
        <div className="formFooter submissionFormFooter">
          {onCancel && <button type="button" disabled={busy} onClick={onCancel}>Cancel</button>}
          <ActionButton busy={busy} busyLabel={editing ? 'Saving changes…' : 'Publishing…'}
            disabled={!retryingSubmission && !editing && !selectedPolitician} type="submit">
            {retryingSubmission ? (editing ? 'Retry save' : 'Retry publication')
              : editing ? 'Save accountability record' : 'Publish verified record'}
          </ActionButton>
        </div>

      </form>
    </section>
  );
}

function ActionDetailsFields({ actionDetails, actionIdentifier, onChange }) {
  const fields = actionDetailFields[actionIdentifier] || [{ key: 'metric', label: 'Metric', type: 'number' }];
  return (
    <div className="fieldRow">
      {fields.map((field) => (
        <label key={field.key}>
          {field.label}
          {field.type === 'select' ? (
            <select
              name={field.key}
              required
              value={actionDetails[field.key] ?? ''}
              onChange={(event) => onChange(field.key, event.target.value)}
            >
              <option value="">Select status</option>
              {field.options.map((option) => (
                <option key={option} value={option}>{option}</option>
              ))}
            </select>
          ) : (
            <input
              max={field.max}
              min={field.type === 'number' ? '0' : undefined}
              name={field.key}
              required
              step={field.type === 'number' ? 'any' : undefined}
              type={field.type}
              value={actionDetails[field.key] ?? ''}
              onChange={(event) => onChange(field.key, event.target.value)}
            />
          )}
        </label>
      ))}
    </div>
  );
}
