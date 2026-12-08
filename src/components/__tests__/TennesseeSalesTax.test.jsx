/**
 * Accounting shows the Tennessee return for the selected month.
 * Accrual whole dollars are what get typed into TNTAP. Cash collected sits beside them.
 */

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import TennesseeSalesTax from '../TennesseeSalesTax';
import { buildTennesseeSalesTax } from '../../../server/lib/tennesseeSalesTax.js';

function report() {
  return buildTennesseeSalesTax({
    from: '2026-11-01',
    to: '2026-11-30',
    jobs: [{
      id: 'job1',
      customerName: 'Maple Ridge HOA',
      jobNumber: 'A-1001-J0001',
      siteCity: 'Franklin',
      status: 'completed',
      completedDate: '2026-11-12',
      taxRate: 9.75,
      tax: 9.75,
      amountDue: 109.75,
      chargeLines: [{ description: 'Camera', quantity: 1, price: 100, taxable: true }],
    }],
  });
}

describe('TennesseeSalesTax', () => {
  test('shows the accrual amount to type into TNTAP and the sale behind it', async () => {
    render(
      <MemoryRouter>
        <TennesseeSalesTax report={report()} />
      </MemoryRouter>
    );

    expect(screen.getByRole('region', { name: 'Tennessee sales tax' })).toBeInTheDocument();
    expect(screen.getByText('Type into TNTAP')).toBeInTheDocument();
    expect(screen.getAllByText('$10').length).toBeGreaterThan(0);
    expect(screen.getByText(/2026-12-20/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download worksheet' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Sales in this month' }));
    expect(screen.getByText('Maple Ridge HOA')).toBeInTheDocument();
    expect(screen.getByText('Franklin')).toBeInTheDocument();
  });

  test('stays hidden until a sales-tax report is loaded', () => {
    const { container } = render(<TennesseeSalesTax report={null} />);
    expect(container).toBeEmptyDOMElement();
  });
});
