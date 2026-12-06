import { AlertTriangleIcon, CircleCheckIcon } from '../icons/Lucide';

export default function SubmissionStatusAlert({ state }) {
  if (!state?.message || state.status === 'loading') return null;

  const alertClass = `statusLine ${state.status}`;
  return (
    <div className={`submission-status-alert ${alertClass}`} role={state.status === 'error' ? 'alert' : 'status'}>
      {state.status === 'success' && <CircleCheckIcon aria-hidden="true" size={16} className="alert-icon" />}
      {state.status === 'error' && <AlertTriangleIcon aria-hidden="true" size={16} className="alert-icon" />}
      <span className="alert-message">{state.message}</span>
    </div>
  );
}
