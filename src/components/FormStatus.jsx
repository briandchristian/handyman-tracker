/**
 * The cue after a save that writes data, and the error when it does not.
 * Success is the same green status a job line uses for Saved to Quick Pick.
 * Errors stay a red alert. This replaces window.alert on phones.
 */
export default function FormStatus({ message, tone = 'error' }) {
  if (!message) return null;

  if (tone === 'success') {
    return (
      <p
        data-testid="form-status"
        role="status"
        className="mb-4 inline-flex rounded-full bg-emerald-100 px-3 py-1 text-sm font-semibold text-emerald-800"
      >
        {message}
      </p>
    );
  }

  return (
    <div
      data-testid="form-status"
      role="alert"
      className="mb-4 p-3 border rounded-lg text-sm bg-red-50 border-red-300 text-red-800"
    >
      {message}
    </div>
  );
}
