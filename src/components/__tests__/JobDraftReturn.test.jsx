/**
 * A dirty job shows one return line on other pages and stays quiet on its own page.
 */

import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import JobDraftReturn from '../JobDraftReturn';
import { clearJobDrafts, saveJobDraft } from '../../utils/jobDraft';

describe('JobDraftReturn', () => {
  beforeEach(() => {
    clearJobDrafts();
  });

  test('links back to the job with unsaved lines and hides that line on the job page', () => {
    saveJobDraft({
      customerId: 'c1',
      jobId: 'j1',
      label: 'J-2001 · Replace keypad',
      form: { name: 'Replace keypad' },
      dirty: true,
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={['/inventory']}>
        <JobDraftReturn />
      </MemoryRouter>
    );
    expect(screen.getByRole('link', { name: 'Return to J-2001 · Replace keypad' }))
      .toHaveAttribute('href', '/customers/c1/jobs/j1');
    unmount();

    render(
      <MemoryRouter initialEntries={['/customers/c1/jobs/j1']}>
        <JobDraftReturn />
      </MemoryRouter>
    );
    expect(screen.queryByRole('link', { name: /Return to/ })).not.toBeInTheDocument();
  });
});
