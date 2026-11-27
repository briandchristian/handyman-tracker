/**
 * One return line when a job has unsaved lines in this tab.
 * It sits above the list and does not cover it. Hidden on that job's own page.
 */
import { Link, useLocation } from 'react-router-dom';
import { jobDraftKey, jobPagePath, readJobDrafts } from '../utils/jobDraft';

export default function JobDraftReturn() {
  const { pathname } = useLocation();
  const drafts = readJobDrafts()
    .slice()
    .sort((left, right) => (right.updatedAt || 0) - (left.updatedAt || 0))
    .filter((draft) => pathname !== jobPagePath(draft.customerId, draft.jobId));
  if (!drafts.length) return null;
  return (
    <div className="mx-auto max-w-6xl space-y-1 px-4 pt-20 text-sm text-slate-700 lg:px-6 lg:pt-3">
      {drafts.map((draft) => (
        <p key={jobDraftKey(draft.customerId, draft.jobId)}>
          <Link to={jobPagePath(draft.customerId, draft.jobId)} className="font-semibold text-emerald-800 underline">
            Return to {draft.label}
          </Link>
        </p>
      ))}
    </div>
  );
}
