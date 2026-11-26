/**
 * One return line when a job has unsaved lines in this tab.
 * It sits above the list and does not cover it. Hidden on that job's own page.
 */
import { Link, useLocation } from 'react-router-dom';
import { jobPagePath, latestDirtyJobDraft } from '../utils/jobDraft';

export default function JobDraftReturn() {
  const { pathname } = useLocation();
  const draft = latestDirtyJobDraft();
  if (!draft) return null;
  const to = jobPagePath(draft.customerId, draft.jobId);
  if (pathname === to) return null;
  return (
    <p className="mx-auto max-w-6xl px-4 pt-20 text-sm text-slate-700 lg:px-6 lg:pt-3">
      <Link to={to} className="font-semibold text-emerald-800 underline">
        Return to {draft.label}
      </Link>
    </p>
  );
}
