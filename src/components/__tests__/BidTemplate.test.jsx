/**
 * The bid template page edits the wording Generate bid prints.
 * Each section starts closed. Saving sends the whole template.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import axios from 'axios';
import BidTemplate from '../BidTemplate';
import { BID_TEMPLATE_GROUPS } from '../../utils/bidTemplate';

jest.mock('axios');

async function renderPage() {
  const view = render(
    <MemoryRouter>
      <BidTemplate />
    </MemoryRouter>,
  );
  const ready = await screen.findByRole('button', { name: 'Company' }).catch(() => null);
  if (!ready) return view;
  BID_TEMPLATE_GROUPS.forEach((group) => {
    const button = screen.queryByRole('button', { name: group.title });
    if (button?.getAttribute('aria-expanded') === 'false') fireEvent.click(button);
  });
  return view;
}

describe('BidTemplate', () => {
  beforeEach(() => {
    localStorage.setItem('token', 'test-token');
    jest.clearAllMocks();
  });

  test('loads the saved wording into every section', async () => {
    axios.get.mockResolvedValue({
      data: {
        template: {
          companyNameLine1: 'NORTH',
          descriptionLabel: 'Scope',
          includedItems: ['- Cameras only'],
          contactLine: 'Call {phone}',
        },
      },
    });

    await renderPage();

    expect(screen.getByLabelText('Company line 1')).toHaveValue('NORTH');
    expect(screen.getByLabelText('Description label')).toHaveValue('Scope');
    expect(screen.getByLabelText('Included lines')).toHaveValue('- Cameras only');
    expect(screen.getByLabelText('Contact line')).toHaveValue('Call {phone}');
    expect(screen.getByLabelText('Payment heading')).toHaveValue('Payment Terms:');
    expect(screen.getAllByText(/one printed line per row/i).length).toBeGreaterThan(0);
    expect(axios.get).toHaveBeenCalledWith(
      expect.stringContaining('/api/settings/bid-template'),
      expect.objectContaining({
        headers: { Authorization: 'Bearer test-token' },
      }),
    );
  });

  test('saves an edited description label and included lines', async () => {
    axios.get.mockResolvedValue({ data: { template: {} } });
    axios.put.mockResolvedValue({
      data: {
        template: {
          descriptionLabel: 'Scope',
          includedItems: ['- Cameras only', '- A walkthrough'],
        },
        msg: 'Bid template saved.',
      },
    });
    const user = userEvent.setup();
    await renderPage();

    const description = screen.getByLabelText('Description label');
    await user.clear(description);
    await user.type(description, 'Scope');
    const included = screen.getByLabelText('Included lines');
    await user.clear(included);
    await user.type(included, '- Cameras only{enter}- A walkthrough');
    await user.click(screen.getByRole('button', { name: 'Save template' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Bid template saved.');
    expect(axios.put).toHaveBeenCalledWith(
      expect.stringContaining('/api/settings/bid-template'),
      {
        template: expect.objectContaining({
          descriptionLabel: 'Scope',
          includedItems: ['- Cameras only', '- A walkthrough'],
          companyNameLine1: 'CHRISTIAN',
        }),
      },
      expect.any(Object),
    );
  });

  test('shows a load failure', async () => {
    axios.get.mockRejectedValue(new Error('offline'));
    await renderPage();
    expect(screen.getByRole('alert')).toHaveTextContent('Failed to load the bid template.');
  });

  test('shows a save failure', async () => {
    axios.get.mockResolvedValue({ data: { template: {} } });
    axios.put.mockRejectedValue({ response: { data: { msg: 'Template was not stored.' } } });
    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByRole('button', { name: 'Save template' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Template was not stored.');
  });
});
