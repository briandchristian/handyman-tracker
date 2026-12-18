/**
 * Staff page for one customer: contact, job tickets, bids, and projects.
 * Earlier combined records stay linked. A bid is not a job.
 */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import axios from 'axios';
import { jsPDF } from 'jspdf';
import { clearSectionToggles } from '../../constants/sectionToggles';
import { clearJobDrafts, loadJobDraft } from '../../utils/jobDraft';
import CustomerDetail from '../CustomerDetail';
import CustomerJobPage from '../CustomerJobPage';
import JobDraftReturn from '../JobDraftReturn';

jest.mock('axios');
jest.mock('jspdf', () => ({
  jsPDF: jest.fn(),
}));

const customer = {
  _id: 'c1',
  name: 'John Doe',
  email: 'john@example.com',
  phone: '555-123-4567',
  address: '123 Main St',
  accountNumber: 'A-1001',
  projects: [
    {
      _id: 'p1',
      name: 'Kitchen Remodel',
      jobNumber: 'J-1001',
      status: 'Pending',
      bidAmount: 250,
    },
  ],
  serviceJobs: [
    {
      _id: 'j1',
      name: 'Replace keypad',
      jobNumber: 'J-2001',
      status: 'invoiced',
      workType: 'service',
      amountDue: 160,
      paidAmount: 100,
      variance: -60,
      chargeLines: [{ description: 'Keypad', quantity: 1, price: 85 }],
    },
  ],
  bids: [
    {
      _id: 'b1',
      name: 'Cameras and access',
      quoteNumber: 'Q-1001',
      status: 'declined',
      quotedAmount: 9100,
    },
  ],
  plans: [
    {
      _id: 'plan1',
      name: 'Building security',
      description: 'Phased install',
    },
  ],
};

async function renderPage(path = '/customers/c1') {
  const view = render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/customers/:customerId/jobs/:jobId" element={<CustomerJobPage />} />
        <Route path="/customers/:customerId" element={<CustomerDetail />} />
        <Route path="/inventory" element={<JobDraftReturn />} />
      </Routes>
    </MemoryRouter>
  );
  await waitFor(() => {
    expect(screen.queryByText(/loading customer/i)).not.toBeInTheDocument();
  });
  if (!screen.queryByRole('heading', { name: 'John Doe' })) return view;
  for (const name of ['Jobs', 'Bids', 'Projects', 'Archive']) {
    const button = screen.queryByRole('button', { name });
    if (button?.getAttribute('aria-expanded') === 'false') fireEvent.click(button);
  }
  return view;
}

async function openJobQuickPicks() {
  const toggle = screen.getByRole('button', { name: 'Quick picks' });
  if (toggle.getAttribute('aria-expanded') !== 'true') {
    await userEvent.click(toggle);
  }
}

async function openBidQuickPicks(scope = screen) {
  const toggle = scope.getByRole('button', { name: 'Bid quick picks' });
  if (toggle.getAttribute('aria-expanded') !== 'true') {
    await userEvent.click(toggle);
  }
}

describe('CustomerDetail', () => {
  let mockPdfDoc;
  let OriginalImage;

  beforeEach(() => {
    clearSectionToggles();
    clearJobDrafts();
    localStorage.setItem('token', 'test-token');
    jest.clearAllMocks();
    global.alert = jest.fn();
    global.confirm = jest.fn(() => true);
    axios.get.mockResolvedValue({ data: customer });
    global.URL.createObjectURL = jest.fn(() => 'blob:bid-pdf-url');
    window.open = jest.fn();
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 404,
      arrayBuffer: async () => new ArrayBuffer(0),
    });
    mockPdfDoc = {
      internal: {
        pageSize: {
          getWidth: jest.fn(() => 210),
          getHeight: jest.fn(() => 800),
        },
      },
      setFontSize: jest.fn(),
      setFont: jest.fn(),
      setFillColor: jest.fn(),
      setDrawColor: jest.fn(),
      setTextColor: jest.fn(),
      text: jest.fn(),
      line: jest.fn(),
      rect: jest.fn(),
      addPage: jest.fn(),
      addImage: jest.fn(),
      splitTextToSize: jest.fn((value) => [String(value)]),
      output: jest.fn(() => new Blob(['pdf'], { type: 'application/pdf' })),
    };
    jsPDF.mockImplementation(() => mockPdfDoc);
    OriginalImage = global.Image;
    global.Image = class {
      constructor() {
        this.naturalWidth = 0;
        this.naturalHeight = 0;
      }

      set src(_) {
        if (this.onerror) this.onerror(new Error('mock image load error'));
      }
    };
  });

  afterEach(() => {
    global.Image = OriginalImage;
  });

  test('loads contact and keeps jobs, bids, and projects in separate lists', async () => {
    await renderPage();

    await waitFor(() => {
      expect(axios.get).toHaveBeenCalledWith(
        expect.stringContaining('/api/customers/c1'),
        expect.objectContaining({ headers: { Authorization: 'Bearer test-token' } })
      );
      expect(screen.getByText('john@example.com')).toBeInTheDocument();
      expect(screen.getByText('555-123-4567')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: 'Contact' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Job number')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Quote number')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Jobs' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Bids' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Projects' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add project' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Project')).not.toBeInTheDocument();

    const job = screen.getByTestId('job-ticket-j1');
    expect(job).toHaveTextContent('J-2001 · Replace keypad');
    expect(job).toHaveTextContent('$160.00');
    expect(job).toHaveTextContent('$100.00');
    expect(within(job).queryByRole('link', { name: 'Open' })).not.toBeInTheDocument();

    const bid = screen.getByTestId('bid-row-b1');
    expect(bid).toHaveTextContent('Q-1001 · Cameras and access');
    expect(within(bid).getByRole('heading', { name: 'Q-1001 · Cameras and access' })).not.toHaveClass('text-green-700');
    expect(bid).toHaveTextContent('declined');
    expect(bid).toHaveTextContent('$9,100.00');
    expect(bid).not.toHaveTextContent('Amount due');

    await userEvent.click(screen.getByRole('button', { name: 'Earlier job records' }));
    const earlier = screen.getByTestId('earlier-job-p1');
    expect(within(earlier).getByRole('link', { name: 'Open' })).toHaveAttribute('href', '/projects/c1/p1');
  });

  test('notes when this customer was obtained from the Request a Bid page', async () => {
    axios.get.mockResolvedValue({ data: { ...customer, obtainedVia: 'hero-bid' } });
    await renderPage();
    expect(await screen.findByText('Obtained from the Request a Bid page')).toBeInTheDocument();
  });

  test('shows the package copy on the customer bid from Build a Bid', async () => {
    axios.get.mockResolvedValue({
      data: {
        ...customer,
        obtainedVia: 'hero-bid',
        bids: [{
          ...customer.bids[0],
          packageCopy: {
            lines: [{ text: 'Door contacts on the egress doors.', quantity: 2 }],
            total: 153.8,
            bidAmountLabel: 'Bid Amount',
            includedHeading: "What's Included:",
            includedItems: ['- All equipment and materials'],
          },
        }],
      },
    });
    await renderPage();

    expect(await screen.findByText('Obtained from the Request a Bid page')).toBeInTheDocument();
    const bid = await screen.findByTestId('bid-row-b1');
    expect(within(bid).getByText('Given to the customer')).toBeInTheDocument();
    expect(within(bid).getByText('2 Door contacts on the egress doors.')).toBeInTheDocument();
    expect(within(bid).getByText('Bid Amount $153.80')).toBeInTheDocument();
    expect(within(bid).getByText('This price is only an estimate and is subject to change.')).toBeInTheDocument();
    expect(within(bid).getByText('- All equipment and materials')).toBeInTheDocument();
    expect(within(bid).queryByText('DC-9')).not.toBeInTheDocument();
  });

  test('saves edited email and phone, including a cleared email', async () => {
    axios.put.mockResolvedValue({ data: customer });
    await renderPage();

    await screen.findByText('john@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Edit contact' }));

    const email = screen.getByLabelText('Email');
    await userEvent.clear(email);
    await userEvent.type(email, 'new@example.com');
    const phone = screen.getByLabelText('Phone');
    await userEvent.clear(phone);
    await userEvent.type(phone, '9312797879');

    await userEvent.click(screen.getByRole('button', { name: 'Save contact' }));

    await waitFor(() => {
      expect(axios.put).toHaveBeenCalledWith(
        expect.stringContaining('/api/customers/c1'),
        expect.objectContaining({
          name: 'John Doe',
          email: 'new@example.com',
          phone: '931-279-7879',
          address: '123 Main St',
          accountNumber: 'A-1001',
        }),
        expect.any(Object)
      );
    });
  });

  test('explains a deposit that is not paid in full', async () => {
    await renderPage();
    const ticket = await screen.findByTestId('job-ticket-j1');
    expect(within(ticket).getByText('Deposit received. This job is not paid in full.')).toBeInTheDocument();
  });

  test('explains that a scheduled job books part prices until it is completed', async () => {
    axios.get.mockResolvedValue({
      data: {
        ...customer,
        serviceJobs: [{
          ...customer.serviceJobs[0],
          status: 'scheduled',
          paidAmount: null,
          variance: null,
          amountDue: 180,
          chargeLines: [{ description: 'Camera', sku: 'CAM-1', quantity: 1, price: 180, paid: 95 }],
        }],
      },
    });
    await renderPage();
    expect(screen.getByText('Accounting counts part prices only until this job is completed.')).toBeInTheDocument();
    expect(screen.getByText('$95.00')).toBeInTheDocument();
  });

  test('shows plan totals for tickets on one plan', async () => {
    axios.get.mockResolvedValue({
      data: {
        ...customer,
        serviceJobs: [{ ...customer.serviceJobs[0], planId: 'plan1' }],
      },
    });
    await renderPage();
    const plans = screen.getByRole('region', { name: 'Plan totals' });
    expect(within(plans).getByText(/Building security/)).toBeInTheDocument();
    expect(within(plans).getByText(/1 job/)).toBeInTheDocument();
    expect(within(plans).getByText(/Due \$160\.00/)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Projects' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add project' })).not.toBeInTheDocument();
  });

  test('saves a tax-exempt customer', async () => {
    axios.put.mockResolvedValue({ data: { ...customer, taxExempt: true } });
    await renderPage();
    expect(screen.getByText('Tax exempt').parentElement).toHaveTextContent('No');
    await userEvent.click(screen.getByRole('button', { name: 'Edit contact' }));
    await userEvent.click(screen.getByLabelText('Tax exempt'));
    await userEvent.click(screen.getByRole('button', { name: 'Save contact' }));
    await waitFor(() => {
      expect(axios.put).toHaveBeenCalledWith(
        expect.stringContaining('/api/customers/c1'),
        expect.objectContaining({ taxExempt: true }),
        expect.any(Object)
      );
    });
  });

  test('creates a draft purchase order from the job lines', async () => {
    const jobCustomer = {
      ...customer,
      serviceJobs: [{
        ...customer.serviceJobs[0],
        chargeLines: [
          { description: 'Switch', sku: 'SW-1', quantity: 1, price: 500, paid: 180 },
        ],
      }],
    };
    axios.get.mockImplementation((url) => {
      if (String(url).includes('/api/suppliers')) {
        return Promise.resolve({ data: { suppliers: [{ _id: 's1', name: 'ADI' }] } });
      }
      return Promise.resolve({ data: jobCustomer });
    });
    axios.post.mockResolvedValue({ data: { _id: 'po1', poNumber: 'PO-2026-0004' } });
    await renderPage();

    const job = screen.getByTestId('job-ticket-j1');
    await userEvent.click(within(job).getByRole('button', { name: 'Create PO' }));
    await userEvent.selectOptions(await within(job).findByLabelText('PO supplier'), 's1');
    await userEvent.click(within(job).getByRole('button', { name: 'Create purchase order' }));

    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining('/api/purchase-orders'),
        expect.objectContaining({
          supplier: 's1',
          status: 'Draft',
          items: [expect.objectContaining({
            sku: 'SW-1',
            description: 'Switch',
            quantity: 1,
            unitPrice: 180,
            total: 180,
          })],
          notes: expect.stringContaining('J-2001'),
          customerId: 'c1',
          serviceJobId: 'j1',
        }),
        expect.any(Object)
      );
    });
    expect(await within(job).findByRole('link', { name: 'PO-2026-0004' })).toHaveAttribute('href', '/purchase-orders');
  });

  test('keeps Create PO on an archived job that still has lines', async () => {
    const archivedJob = {
      ...customer.serviceJobs[0],
      _id: 'j-archived',
      name: 'New Hallway Camera',
      jobNumber: 'A-1005-J0001',
      status: 'paid',
      archivedAt: '2026-12-15T17:06:30.826Z',
      chargeLines: [
        { description: 'IQ panel', sku: 'Q9-IQH5018', quantity: 1, price: 344.83, paid: 265.25 },
      ],
    };
    axios.get.mockImplementation((url) => {
      if (String(url).includes('/api/suppliers')) {
        return Promise.resolve({ data: { suppliers: [{ _id: 's1', name: 'ADI' }] } });
      }
      return Promise.resolve({ data: { ...customer, serviceJobs: [archivedJob] } });
    });
    axios.post.mockResolvedValue({ data: { _id: 'po1', poNumber: 'PO-2026-0008' } });
    await renderPage();

    expect(screen.queryByTestId('job-ticket-j-archived')).not.toBeInTheDocument();
    const archived = screen.getByTestId('archived-job-j-archived');
    await userEvent.click(within(archived).getByRole('button', { name: 'Create PO' }));
    await userEvent.selectOptions(await within(archived).findByLabelText('PO supplier'), 's1');
    await userEvent.click(within(archived).getByRole('button', { name: 'Create purchase order' }));

    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining('/api/purchase-orders'),
        expect.objectContaining({
          supplier: 's1',
          customerId: 'c1',
          serviceJobId: 'j-archived',
          items: [expect.objectContaining({ sku: 'Q9-IQH5018', quantity: 1, unitPrice: 265.25 })],
        }),
        expect.any(Object)
      );
    });
    expect(await within(archived).findByRole('link', { name: 'PO-2026-0008' })).toBeInTheDocument();
  });

  test('shows Create PO on a saved job ticket', async () => {
    axios.get.mockImplementation((url) => {
      if (String(url).includes('/api/suppliers')) {
        return Promise.resolve({ data: { suppliers: [{ _id: 's1', name: 'ADI' }] } });
      }
      return Promise.resolve({ data: customer });
    });
    axios.post.mockResolvedValue({ data: { _id: 'po1', poNumber: 'PO-2026-0009' } });
    await renderPage('/customers/c1/jobs/j1');

    const editor = await screen.findByRole('form', { name: 'Job ticket' });
    await userEvent.click(within(editor).getByRole('button', { name: 'Create PO' }));
    await userEvent.selectOptions(await within(editor).findByLabelText('PO supplier'), 's1');
    await userEvent.click(within(editor).getByRole('button', { name: 'Create purchase order' }));

    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining('/api/purchase-orders'),
        expect.objectContaining({
          supplier: 's1',
          customerId: 'c1',
          serviceJobId: 'j1',
          items: [expect.objectContaining({ description: 'Keypad', quantity: 1 })],
        }),
        expect.any(Object)
      );
    });
  });

  test('shows Create PO on a saved job that has no lines yet', async () => {
    axios.get.mockResolvedValue({
      data: {
        ...customer,
        serviceJobs: [{
          ...customer.serviceJobs[0],
          _id: 'j-empty',
          name: 'Test job 99',
          jobNumber: 'A-1005-J0002',
          status: 'scheduled',
          siteName: 'Mars Hill Church',
          chargeLines: [],
          parts: [],
          amountDue: 0,
          paidAmount: null,
        }],
      },
    });
    await renderPage();

    const job = screen.getByTestId('job-ticket-j-empty');
    expect(job).toHaveTextContent('A-1005-J0002 · Test job 99');
    await userEvent.click(within(job).getByRole('button', { name: 'Create PO' }));
    expect(await within(job).findByRole('alert')).toHaveTextContent(
      'Add a line with a quantity before creating a purchase order'
    );
  });

  test('a new unsaved job does not offer Create PO', async () => {
    await renderPage('/customers/c1/jobs/new');
    const editor = await screen.findByRole('form', { name: 'Job ticket' });
    expect(within(editor).queryByRole('button', { name: 'Create PO' })).not.toBeInTheDocument();
  });

  test('shows a purchase order that was already saved on the job', async () => {
    axios.get.mockResolvedValue({
      data: {
        ...customer,
        serviceJobs: [{
          ...customer.serviceJobs[0],
          chargeLines: [{ description: 'Switch', sku: 'SW-1', quantity: 1, price: 500, paid: 180 }],
          purchaseOrders: [{ purchaseOrderId: 'po1', poNumber: 'PO-2026-0004' }],
        }],
      },
    });
    await renderPage();

    const job = screen.getByTestId('job-ticket-j1');
    expect(within(job).getByRole('link', { name: 'PO-2026-0004' })).toHaveAttribute('href', '/purchase-orders');
  });

  test('creates one purchase order when the button is clicked twice', async () => {
    const jobCustomer = {
      ...customer,
      serviceJobs: [{
        ...customer.serviceJobs[0],
        chargeLines: [
          { description: 'Switch', sku: 'SW-1', quantity: 1, price: 500, paid: 180 },
        ],
      }],
    };
    axios.get.mockImplementation((url) => {
      if (String(url).includes('/api/suppliers')) {
        return Promise.resolve({ data: { suppliers: [{ _id: 's1', name: 'ADI' }] } });
      }
      return Promise.resolve({ data: jobCustomer });
    });
    let resolvePost;
    axios.post.mockImplementation((url) => {
      if (String(url).includes('/api/purchase-orders')) {
        return new Promise((resolve) => {
          resolvePost = resolve;
        });
      }
      return Promise.resolve({ data: {} });
    });
    await renderPage();

    const job = screen.getByTestId('job-ticket-j1');
    await userEvent.click(within(job).getByRole('button', { name: 'Create PO' }));
    await userEvent.selectOptions(await within(job).findByLabelText('PO supplier'), 's1');
    const createButton = within(job).getByRole('button', { name: 'Create purchase order' });
    fireEvent.click(createButton);
    fireEvent.click(createButton);

    const posts = axios.post.mock.calls.filter((call) => String(call[0]).includes('/api/purchase-orders'));
    expect(posts).toHaveLength(1);
    resolvePost({ data: { _id: 'po1', poNumber: 'PO-2026-0004' } });
    expect(await within(job).findByRole('link', { name: 'PO-2026-0004' })).toBeInTheDocument();
  });

  test('edits a job as one list of lines with price and optional cost', async () => {
    axios.get.mockResolvedValue({
      data: {
        ...customer,
        serviceJobs: [{
          ...customer.serviceJobs[0],
          chargeLines: [{ description: 'Switch', quantity: 1, price: 500 }],
          parts: [{ description: 'Hub', sku: 'Q9', quantity: 1, paid: 265, sold: 328 }],
        }],
      },
    });
    axios.put.mockResolvedValue({ data: { _id: 'j1' } });
    await renderPage();

    const job = await screen.findByTestId('job-ticket-j1');
    await userEvent.click(within(job).getByRole('button', { name: 'Edit' }));
    expect(screen.queryByLabelText('Project')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Parts used' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Lines' })).toBeInTheDocument();
    const editor = screen.getByRole('form', { name: 'Job ticket' });
    const lineEdits = within(editor).getAllByRole('button', { name: 'Edit line' });
    for (const button of lineEdits) {
      await userEvent.click(button);
    }
    expect(screen.getByDisplayValue('Switch')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Hub')).toBeInTheDocument();
    expect(screen.getByDisplayValue('328')).toBeInTheDocument();
    expect(screen.getByDisplayValue('265')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Save job' }));
    await waitFor(() => {
      expect(axios.put).toHaveBeenCalledWith(
        expect.stringContaining('/api/customers/c1/service-jobs/j1'),
        expect.objectContaining({
          parts: [],
          chargeLines: expect.arrayContaining([
            expect.objectContaining({ description: 'Switch', price: 500 }),
            expect.objectContaining({ description: 'Hub', price: 328, paid: 265, sku: 'Q9' }),
          ]),
        }),
        expect.any(Object)
      );
      expect(axios.put.mock.calls.at(-1)[1]).not.toHaveProperty('notes');
    });
  });

  test('keeps quick picks and filled lines closed until they are opened', async () => {
    axios.get.mockImplementation((url) => {
      if (String(url).includes('/api/quick-picks')) {
        return Promise.resolve({
          data: { quickPicks: [{ _id: 'qp1', description: 'Switch', sku: 'SW-1', price: 10, paid: 4 }] },
        });
      }
      return Promise.resolve({ data: customer });
    });
    await renderPage();

    await userEvent.click(within(screen.getByTestId('job-ticket-j1')).getByRole('button', { name: 'Edit' }));
    const form = screen.getByRole('form', { name: 'Job ticket' });
    expect(within(form).getByRole('button', { name: 'Quick picks' })).toHaveAttribute('aria-expanded', 'false');
    expect(within(form).queryByRole('list', { name: 'Quick picks' })).not.toBeInTheDocument();
    expect(within(form).getByLabelText('Quick pick')).not.toBeVisible();
    expect(within(form).queryByLabelText('Line description')).not.toBeInTheDocument();

    const line = within(form).getByTestId('job-line-0');
    expect(line).toHaveTextContent('Keypad');
    expect(line).toHaveTextContent('Qty 1');
    expect(line).toHaveTextContent('$85.00');

    await userEvent.click(within(line).getByRole('button', { name: 'Edit line' }));
    expect(within(form).getByLabelText('Line description')).toHaveValue('Keypad');
    await userEvent.click(within(line).getByRole('button', { name: 'Done' }));
    expect(within(form).queryByLabelText('Line description')).not.toBeInTheDocument();

    await openJobQuickPicks();
    expect(within(form).getByRole('button', { name: 'Quick picks' })).toHaveAttribute('aria-expanded', 'true');
    expect(await within(form).findByRole('list', { name: 'Quick picks' })).toBeVisible();
    expect(within(form).getByLabelText('Quick pick')).toBeVisible();
  });

  test('drags a quick pick above or below another and leaves the dropdown in name order', async () => {
    axios.get.mockImplementation((url) => {
      if (String(url).includes('/api/quick-picks')) {
        return Promise.resolve({
          data: {
            quickPicks: [
              { _id: 'sw', description: 'Switch', sku: 'SW-1', price: 10, paid: 4, sortOrder: 0 },
              { _id: 'rl', description: 'Relay', sku: 'RL-1', price: 8, paid: 3, sortOrder: 1 },
            ],
          },
        });
      }
      return Promise.resolve({ data: customer });
    });
    axios.put.mockResolvedValue({ data: { quickPicks: [] } });
    await renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'New job' }));
    await openJobQuickPicks();

    const picks = await screen.findByRole('list', { name: 'Quick picks' });
    const rows = within(picks).getAllByRole('listitem');
    expect(rows.map((row) => row.textContent).join(' ')).toMatch(/Switch.*Relay/);

    const dropdown = screen.getByLabelText('Quick pick');
    expect(within(dropdown).getAllByRole('option').map((option) => option.textContent).join(' ')).toMatch(/Relay.*Switch/);

    const dataTransfer = {
      data: {},
      setData(type, value) { this.data[type] = value; },
      getData(type) { return this.data[type] || ''; },
    };
    rows[0].getBoundingClientRect = () => ({
      top: 0, left: 0, bottom: 48, right: 320, width: 320, height: 48, x: 0, y: 0, toJSON() { return {}; },
    });
    fireEvent.dragStart(rows[1], { dataTransfer });
    fireEvent.dragOver(rows[0], { dataTransfer, clientY: 8 });
    fireEvent.drop(rows[0], { dataTransfer, clientY: 8 });

    expect(within(picks).getAllByRole('listitem').map((row) => row.textContent).join(' ')).toMatch(/Relay.*Switch/);
    expect(within(dropdown).getAllByRole('option').map((option) => option.textContent).join(' ')).toMatch(/Relay.*Switch/);
    await waitFor(() => {
      expect(axios.put).toHaveBeenCalledWith(
        expect.stringContaining('/api/quick-picks/order'),
        { ids: ['rl', 'sw'] },
        expect.any(Object)
      );
    });
  });

  test('adds a saved part onto a job line from the quick pick list', async () => {
    axios.get.mockImplementation((url) => {
      if (String(url).includes('/api/quick-picks')) {
        return Promise.resolve({
          data: {
            quickPicks: [{
              _id: 'qp1',
              description: 'Switch',
              sku: 'SW-1',
              price: 500,
              paid: 180,
            }],
          },
        });
      }
      return Promise.resolve({ data: customer });
    });
    await renderPage();

    await userEvent.click(screen.getByRole('button', { name: 'New job' }));
    await openJobQuickPicks();
    expect(await screen.findByRole('option', { name: /Switch · SW-1/ })).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Quick pick'), 'qp1');

    expect(screen.getByLabelText('Line description')).toHaveValue('Switch');
    expect(screen.getByLabelText('SKU')).toHaveValue('SW-1');
    expect(screen.getByLabelText('Line quantity')).toHaveValue(1);
    expect(screen.getByLabelText('Price')).toHaveValue(500);
    expect(screen.getByLabelText('Line paid')).toHaveValue(180);

    expect(screen.getByText('On this job, 1')).toBeInTheDocument();
    const added = screen.getByRole('button', { name: 'Add Switch to the line' });
    expect(added).toBeDisabled();
    expect(added.closest('li').className).toMatch(/bg-slate-100/);
    expect(screen.getByRole('option', { name: /On this job, 1/ })).toBeDisabled();

    await userEvent.clear(screen.getByLabelText('Line quantity'));
    await userEvent.type(screen.getByLabelText('Line quantity'), '3');
    expect(screen.getByText('On this job, 3')).toBeInTheDocument();
    expect(screen.getAllByLabelText('Line description')).toHaveLength(1);
  });

  test('fills price with line paid plus 30 percent and updates it when paid changes', async () => {
    axios.get.mockImplementation((url) => {
      if (String(url).includes('/api/quick-picks')) {
        return Promise.resolve({ data: { quickPicks: [] } });
      }
      return Promise.resolve({ data: customer });
    });
    await renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'New job' }));

    await userEvent.type(screen.getByLabelText('Line paid'), '100');
    expect(screen.getByLabelText('Price')).toHaveValue(130);

    await userEvent.clear(screen.getByLabelText('Price'));
    await userEvent.type(screen.getByLabelText('Price'), '150');
    expect(screen.getByLabelText('Price')).toHaveValue(150);
    expect(screen.getByLabelText('Line paid')).toHaveValue(100);

    await userEvent.clear(screen.getByLabelText('Line paid'));
    expect(screen.getByLabelText('Price')).toHaveValue(150);
    await userEvent.type(screen.getByLabelText('Line paid'), '200');
    expect(screen.getByLabelText('Price')).toHaveValue(260);

  });

  test('saves a job line onto the quick pick list', async () => {
    axios.get.mockImplementation((url) => {
      if (String(url).includes('/api/quick-picks')) {
        return Promise.resolve({ data: { quickPicks: [] } });
      }
      return Promise.resolve({ data: customer });
    });
    axios.post.mockImplementation((url) => {
      if (String(url).includes('/api/quick-picks')) {
        return Promise.resolve({
          data: {
            _id: 'qp2',
            description: 'Relay',
            sku: 'RL-1',
            price: 40,
            paid: 22,
          },
        });
      }
      return Promise.resolve({ data: { _id: 'j2' } });
    });
    await renderPage();

    await userEvent.click(screen.getByRole('button', { name: 'New job' }));
    await userEvent.type(screen.getByLabelText('Line description'), 'Relay');
    await userEvent.type(screen.getByLabelText('SKU'), 'RL-1');
    await userEvent.type(screen.getByLabelText('Line paid'), '22');
    await userEvent.clear(screen.getByLabelText('Price'));
    await userEvent.type(screen.getByLabelText('Price'), '40');
    await userEvent.click(screen.getByRole('button', { name: 'Save to Quick Pick' }));

    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining('/api/quick-picks'),
        { description: 'Relay', sku: 'RL-1', price: '40', paid: '22' },
        expect.any(Object)
      );
    });
    await openJobQuickPicks();
    expect(await screen.findByRole('option', { name: /Relay · RL-1/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove quick pick' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Saved to Quick Pick');
  });

  test('shows whether a quick pick is missing, out of stock, or on the shelf', async () => {
    axios.get.mockImplementation((url) => {
      if (String(url).includes('/api/inventory')) {
        return Promise.resolve({
          data: [
            { _id: 'stocked', name: 'Contact', sku: 'DC-1', currentStock: 4 },
            { _id: 'empty', name: 'Relay', sku: 'RL-1', currentStock: 0 },
          ],
        });
      }
      if (String(url).includes('/api/quick-picks')) {
        return Promise.resolve({
          data: {
            quickPicks: [
              { _id: 'missing', description: 'Keypad', sku: 'KP-1', price: 85, paid: 40 },
              { _id: 'empty-pick', description: 'Relay', sku: 'RL-1', price: 40, paid: 22 },
              { _id: 'stocked-pick', description: 'Contact', sku: 'DC-1', price: 32, paid: 14 },
            ],
          },
        });
      }
      return Promise.resolve({ data: customer });
    });
    await renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'New job' }));
    await openJobQuickPicks();

    const picks = await screen.findByRole('list', { name: 'Quick picks' });
    expect(within(picks).getByText('Not in inventory')).toBeInTheDocument();
    expect(within(picks).getByText('Out of stock')).toBeInTheDocument();
    expect(within(picks).getByText('In stock, 4 on hand')).toBeInTheDocument();

    const contact = within(picks).getByText('Contact').closest('[data-quick-pick-name]');
    expect(contact.querySelector('[data-quick-pick-title]')).toHaveTextContent('Contact');
    expect(contact.querySelector('[data-quick-pick-title]')).not.toHaveTextContent('$32.00');
    expect(contact.querySelector('[data-quick-pick-meta]')).toHaveTextContent('DC-1');
    expect(within(contact).getByText('$32.00').className).toMatch(/whitespace-nowrap/);
    expect(within(contact).getByText('paid $14.00').className).toMatch(/whitespace-nowrap/);
    const contactRow = contact.closest('li');
    const contactActions = contactRow.querySelector('[data-quick-pick-actions]');
    expect(contactActions.className).toMatch(/flex-col/);
    expect(contactActions.className).toMatch(/\[&_button\]:w-full/);
    expect(within(contactRow).getByRole('button', { name: 'Add Contact to the line' })).toHaveTextContent('Add to line');
    expect(within(contactRow).queryByRole('button', { name: 'Add to inventory' })).not.toBeInTheDocument();
    expect(within(contactRow).getByRole('button', { name: 'Remove quick pick' })).toBeInTheDocument();
    const relayRow = within(picks).getByText('Out of stock').closest('li');
    expect(within(relayRow).getByRole('button', { name: 'Add to inventory' })).toBeInTheDocument();

    await userEvent.click(within(picks).getByRole('button', { name: 'Add Contact to the line' }));
    expect(screen.getByLabelText('Inventory')).toHaveValue('draw');
    expect(screen.getByLabelText('Line description')).toHaveValue('Contact');
    expect(screen.getByLabelText('Line quantity')).toHaveValue(1);

  });

  test('adds a quick pick that is not in inventory yet', async () => {
    axios.get.mockImplementation((url) => {
      if (String(url).includes('/api/inventory')) return Promise.resolve({ data: [] });
      if (String(url).includes('/api/quick-picks')) {
        return Promise.resolve({
          data: { quickPicks: [{ _id: 'qp1', description: 'Switch', sku: 'SW-1', price: 500, paid: 180 }] },
        });
      }
      return Promise.resolve({ data: customer });
    });
    axios.post.mockImplementation((url) => {
      if (String(url).includes('/api/inventory')) {
        return Promise.resolve({ data: { _id: 'item9', name: 'Switch', sku: 'SW-1', currentStock: 0 } });
      }
      return Promise.resolve({ data: { _id: 'j2' } });
    });
    await renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'New job' }));
    await openJobQuickPicks();
    await userEvent.click(await screen.findByRole('button', { name: 'Add to inventory' }));

    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining('/api/inventory'),
        expect.objectContaining({ name: 'Switch', sku: 'SW-1', currentStock: 0, lastPrice: 180 }),
        expect.any(Object)
      );
    });
  });

  test('saves a line kept in inventory for the selected supplier', async () => {
    axios.get.mockImplementation((url) => {
      if (String(url).includes('/api/suppliers')) {
        return Promise.resolve({ data: { suppliers: [{ _id: 's1', name: 'Wave Electronics' }] } });
      }
      if (String(url).includes('/api/quick-picks')) {
        return Promise.resolve({ data: { quickPicks: [] } });
      }
      return Promise.resolve({ data: customer });
    });
    axios.post.mockResolvedValue({ data: { _id: 'j2' } });
    await renderPage();

    await userEvent.click(screen.getByRole('button', { name: 'New job' }));
    await userEvent.type(screen.getByLabelText('Job name'), 'Cameras');
    await userEvent.type(screen.getByLabelText('Line description'), 'Switch');
    await userEvent.type(screen.getByLabelText('SKU'), 'SW-1');
    await userEvent.type(screen.getByLabelText('Line quantity'), '2');
    await userEvent.type(screen.getByLabelText('Line paid'), '180');
    expect(screen.getByRole('option', { name: 'Use on this job' })).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Inventory'), 'stock');
    expect(await screen.findByRole('option', { name: 'Wave Electronics' })).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Supplier'), 's1');
    await userEvent.click(screen.getByRole('button', { name: 'Add job' }));

    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining('/api/customers/c1/service-jobs'),
        expect.objectContaining({
          name: 'Cameras',
          chargeLines: [expect.objectContaining({
            description: 'Switch',
            sku: 'SW-1',
            quantity: '2',
            paid: '180',
            inventoryDisposition: 'stock',
            supplierId: 's1',
          })],
        }),
        expect.any(Object)
      );
    });
  });

  test('stacks the job editor in sections with the same fields as the bid form', async () => {
    await renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'New job' }));

    const form = screen.getByRole('form', { name: 'Job ticket' });
    expect(within(form).getByRole('heading', { name: 'Job' })).toBeInTheDocument();
    expect(within(form).getByRole('heading', { name: 'Site' })).toBeInTheDocument();
    expect(within(form).getByRole('heading', { name: 'Schedule' })).toBeInTheDocument();
    expect(within(form).getByRole('heading', { name: 'Lines' })).toBeInTheDocument();
    expect(screen.getByLabelText('Job name')).toHaveClass('field');
    expect(screen.getByLabelText('Line description')).toHaveClass('field');
    expect(screen.getByLabelText('Line description').closest('.rounded-2xl')).toHaveClass('border-emerald-200', 'shadow-md');
    expect(form.querySelector('.grid-cols-12')).not.toBeInTheDocument();

  });

  test('adds a job ticket with a charge line and does not post it as a bid', async () => {
    axios.post.mockResolvedValue({ data: { _id: 'j2' } });
    await renderPage();

    await screen.findByText('John Doe');
    await userEvent.click(screen.getByRole('button', { name: 'New job' }));
    await userEvent.type(screen.getByLabelText('Job name'), 'Panel service');
    await userEvent.type(screen.getByLabelText('Line description'), 'Keypad');
    await userEvent.type(screen.getByLabelText('Line quantity'), '1');
    await userEvent.type(screen.getByLabelText('Price'), '85');
    await userEvent.click(screen.getByRole('button', { name: 'Add job' }));

    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining('/api/customers/c1/service-jobs'),
        expect.objectContaining({
          name: 'Panel service',
          chargeLines: [expect.objectContaining({ description: 'Keypad', quantity: '1', price: '85' })],
        }),
        expect.any(Object)
      );
    });
    expect(axios.post).not.toHaveBeenCalledWith(
      expect.stringContaining('/bids'),
      expect.anything(),
      expect.anything()
    );
  });

  test('shows saved bid lines beside the quoted amount and prints the bid document', async () => {
    axios.get.mockResolvedValue({
      data: {
        ...customer,
        bids: [
          {
            ...customer.bids[0],
            description: 'Four outdoor cameras',
            linesTotal: 7200,
            lines: [{ description: 'Quoted camera', quantity: 4, estimate: 1800 }],
          },
        ],
      },
    });
    await renderPage();

    const bid = await screen.findByTestId('bid-row-b1');
    expect(bid).toHaveTextContent('Quoted camera');
    expect(bid).toHaveTextContent('4');
    expect(bid).toHaveTextContent('$1,800.00');
    expect(bid).toHaveTextContent('$7,200.00');
    expect(bid).toHaveTextContent('$9,100.00');
    expect(bid).not.toHaveTextContent('Amount due');

    await userEvent.click(within(bid).getByRole('checkbox', { name: /include monitoring agreement/i }));
    await userEvent.click(within(bid).getByRole('button', { name: /^generate bid$/i }));

    await waitFor(() => {
      expect(jsPDF).toHaveBeenCalled();
      expect(window.open).toHaveBeenCalledWith('blob:bid-pdf-url', '_blank');
    });
    expect(global.fetch).toHaveBeenCalledWith('/ALARM MONITORING SERVICES AGREEMENT.docx');
    const printed = mockPdfDoc.text.mock.calls.map(([line]) => line).filter((line) => typeof line === 'string');
    expect(printed.some((line) => line.includes('Quote #: Q-1001'))).toBe(true);
    expect(printed).toContain('Bid: John Doe');
    expect(printed).toContain('Project: Cameras and access');
    expect(printed).toContain('Description: Four outdoor cameras');
    expect(printed).toContain('Quoted camera');
    expect(printed).toContain('Bid Amount: $9100.00');
    expect(printed).toContain("What's Included:");
    expect(printed.some((line) => String(line).includes('1800'))).toBe(false);
    expect(axios.post).not.toHaveBeenCalled();
  });

  test('a job linked to a bid shows that bid quoted amount', async () => {
    axios.get.mockResolvedValue({
      data: {
        ...customer,
        serviceJobs: [{
          ...customer.serviceJobs[0],
          bidId: 'b1',
        }],
      },
    });

    await renderPage();
    const job = screen.getByTestId('job-ticket-j1');
    expect(job).toHaveTextContent('Quoted $9,100.00');
    expect(job).toHaveTextContent('Q-1001');
  });

  test('adds a note on a job without opening the project', async () => {
    axios.get.mockResolvedValue({
      data: {
        ...customer,
        serviceJobs: [{
          ...customer.serviceJobs[0],
          notes: 'Gate code is 1234',
        }],
      },
    });
    axios.post.mockResolvedValue({ data: [] });
    await renderPage();

    const job = screen.getByTestId('job-ticket-j1');
    expect(job).toHaveTextContent('Gate code is 1234');
    await userEvent.type(within(job).getByLabelText('Note for J-2001'), 'Dog in the yard');
    await userEvent.click(within(job).getByRole('button', { name: 'Add note' }));

    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining('/api/customers/c1/service-jobs/j1/notes'),
        { text: 'Dog in the yard' },
        expect.any(Object)
      );
    });
  });

  test('shows a bid in green once a job is linked to it', async () => {
    axios.get.mockResolvedValue({
      data: {
        ...customer,
        serviceJobs: [{
          ...customer.serviceJobs[0],
          bidId: 'b1',
        }],
      },
    });

    await renderPage();
    const bid = await screen.findByTestId('bid-row-b1');
    const title = within(bid).getByRole('heading', { name: 'Q-1001 · Cameras and access' });
    expect(title).toHaveClass('text-green-700');
    expect(bid).toHaveTextContent('On job J-2001');
  });

  test('imports a bid into a job and marks the bid accepted', async () => {
    axios.get.mockResolvedValue({
      data: {
        ...customer,
        bids: [{
          _id: 'b1',
          name: 'Cameras and access',
          quoteNumber: 'Q-1001',
          status: 'sent',
          description: 'Four outdoor cameras',
          planId: 'plan1',
          quotedAmount: 9100,
          lines: [{ description: 'Quoted camera', quantity: 4, estimate: 1800 }],
        }],
      },
    });
    axios.post.mockResolvedValue({ data: { _id: 'j9' } });
    axios.put.mockResolvedValue({ data: { status: 'accepted' } });

    await renderPage();
    const bid = await screen.findByTestId('bid-row-b1');
    await userEvent.click(within(bid).getByRole('button', { name: /import into job/i }));

    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining('/api/customers/c1/service-jobs'),
        expect.objectContaining({
          name: 'Cameras and access',
          bidId: 'b1',
          planId: 'plan1',
          notes: [{ text: 'Four outdoor cameras' }],
          chargeLines: [expect.objectContaining({
            description: 'Quoted camera',
            quantity: 4,
            price: 1800,
          })],
        }),
        expect.any(Object)
      );
    });
    expect(axios.put).toHaveBeenCalledWith(
      expect.stringContaining('/api/customers/c1/bids/b1'),
      expect.objectContaining({ status: 'accepted' }),
      expect.any(Object)
    );
  });

  test('keeps an inventory part number when a bid is saved again', async () => {
    axios.get.mockResolvedValue({
      data: {
        ...customer,
        bids: [{
          ...customer.bids[0],
          markupPercent: 30,
          lines: [{ description: 'Switch', sku: 'SW-1', quantity: 1, paid: 180, estimate: 234 }],
        }],
      },
    });
    axios.put.mockResolvedValue({ data: { _id: 'b1' } });
    await renderPage();

    const row = await screen.findByTestId('bid-row-b1');
    await userEvent.click(within(row).getByRole('button', { name: 'Edit' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save bid' }));

    await waitFor(() => {
      expect(axios.put).toHaveBeenCalledWith(
        expect.stringContaining('/api/customers/c1/bids/b1'),
        expect.objectContaining({
          lines: [expect.objectContaining({
            description: 'Switch',
            sku: 'SW-1',
            quantity: 1,
            paid: 180,
            estimate: 234,
          })],
        }),
        expect.any(Object)
      );
    });
  });

  test('opens every inventory line included in the jump', async () => {
    axios.get.mockResolvedValue({
      data: {
        ...customer,
        bids: [{
          ...customer.bids[0],
          markupPercent: 30,
          lines: [
            { _id: 'old', description: 'Camera', quantity: 1, estimate: 100 },
            { _id: 'line-a', description: 'Switch', quantity: 1, paid: 180, estimate: 234 },
            { _id: 'line-b', description: 'Relay', quantity: 2, paid: 22, estimate: 28.6 },
          ],
        }],
      },
    });
    await renderPage('/customers/c1?bid=b1&line=line-a%2Cline-b');

    const form = await screen.findByRole('form', { name: 'Bid' });
    const jumped = within(form).getAllByTestId('jumped-bid-line');
    expect(jumped).toHaveLength(2);
    expect(within(jumped[0]).getByLabelText('Bid line description')).toHaveValue('Switch');
    expect(within(jumped[1]).getByLabelText('Bid line description')).toHaveValue('Relay');
    await waitFor(() => {
      expect(document.getElementById('bid-line-qty-1')).toHaveFocus();
    });
  });

  test('opens every inventory line included in the job jump', async () => {
    axios.get.mockResolvedValue({
      data: {
        ...customer,
        serviceJobs: [{
          ...customer.serviceJobs[0],
          chargeLines: [
            { _id: 'old', description: 'Keypad', quantity: 1, price: 85 },
            { _id: 'line-a', description: 'Switch', quantity: 1, price: 9, sku: 'LUM-2X4', paid: 4 },
            { _id: 'line-b', description: 'Screws', quantity: 2, price: 4, sku: 'SCR-1', paid: 1 },
          ],
        }],
      },
    });
    await renderPage('/customers/c1/jobs/j1?line=line-a%2Cline-b');

    const form = await screen.findByRole('form', { name: 'Job ticket' });
    const jumped = within(form).getAllByTestId('jumped-job-line');
    expect(jumped).toHaveLength(2);
    expect(within(jumped[0]).getByLabelText('Line description')).toHaveValue('Switch');
    expect(within(jumped[1]).getByLabelText('Line description')).toHaveValue('Screws');
    await waitFor(() => {
      expect(document.getElementById('charge-qty-1')).toHaveFocus();
    });
  });

  test('keeps the bid quick pick list closed until it is opened while editing a bid', async () => {
    axios.get.mockImplementation((url) => {
      if (String(url).includes('/api/quick-picks')) {
        return Promise.resolve({
          data: {
            quickPicks: [{
              _id: 'qp1',
              description: 'Switch',
              sku: 'SW-1',
              price: 500,
              paid: 180,
            }],
          },
        });
      }
      return Promise.resolve({ data: customer });
    });
    await renderPage();

    const row = await screen.findByTestId('bid-row-b1');
    await userEvent.click(within(row).getByRole('button', { name: 'Edit' }));
    const form = screen.getByRole('form', { name: 'Bid' });
    const toggle = within(form).getByRole('button', { name: 'Bid quick picks' });

    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(within(form).queryByRole('list', { name: 'Bid quick picks' })).not.toBeInTheDocument();
    expect(within(form).getByLabelText('Bid quick pick')).not.toBeVisible();

    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(await within(form).findByRole('list', { name: 'Bid quick picks' })).toBeVisible();
    expect(within(form).getByLabelText('Bid quick pick')).toBeVisible();
    expect(within(form).getByRole('button', { name: 'Add Switch to the bid line' })).toBeVisible();

    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(within(form).queryByRole('list', { name: 'Bid quick picks' })).not.toBeInTheDocument();
    expect(within(form).getByLabelText('Bid quick pick')).not.toBeVisible();
  });

  test('adds a quick pick onto a bid line as the description and estimate', async () => {
    axios.get.mockImplementation((url) => {
      if (String(url).includes('/api/quick-picks')) {
        return Promise.resolve({
          data: {
            quickPicks: [{
              _id: 'qp1',
              description: 'Switch',
              sku: 'SW-1',
              price: 500,
              paid: 180,
            }],
          },
        });
      }
      return Promise.resolve({ data: customer });
    });
    axios.post.mockResolvedValue({ data: { _id: 'b2' } });
    await renderPage();

    const bidsHeading = screen.getByRole('button', { name: 'Bids' });
    const bidsSection = bidsHeading.closest('section');
    expect(within(bidsSection).getByRole('button', { name: 'Add bid' })).toBeInTheDocument();
    expect(within(bidsHeading.parentElement.parentElement).queryByRole('button', { name: 'Add bid' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add bid' }));
    const bid = screen.getByRole('form', { name: 'Bid' });
    expect(within(bid).getByRole('button', { name: 'Bid quick picks' })).toHaveAttribute('aria-expanded', 'false');
    await openBidQuickPicks(within(bid));
    expect(await within(bid).findByRole('option', { name: /Switch · SW-1/ })).toBeInTheDocument();
    await userEvent.selectOptions(within(bid).getByLabelText('Bid quick pick'), 'qp1');

    expect(within(bid).getByLabelText('Bid line description')).toHaveValue('Switch');
    expect(within(bid).getByLabelText('Bid quantity')).toHaveValue(1);
    expect(within(bid).getByLabelText('Paid')).toHaveValue(180);
    expect(within(bid).getByLabelText('Customer price')).toHaveValue(234);
    expect(within(bid).getByLabelText('Customer price')).not.toHaveValue(500);

    expect(within(bid).getByText('On this bid, 1')).toBeInTheDocument();
    const added = within(bid).getByRole('button', { name: 'Add Switch to the bid line' });
    expect(added).toBeDisabled();
    expect(added.closest('li').className).toMatch(/bg-slate-100/);
    expect(within(bid).getByRole('option', { name: /On this bid, 1/ })).toBeDisabled();

    await userEvent.clear(within(bid).getByLabelText('Bid quantity'));
    await userEvent.type(within(bid).getByLabelText('Bid quantity'), '3');
    expect(within(bid).getByText('On this bid, 3')).toBeInTheDocument();
    expect(within(bid).getAllByLabelText('Bid line description')).toHaveLength(1);

    await userEvent.type(screen.getByLabelText('Bid name'), 'Cameras');
    await userEvent.click(screen.getByRole('button', { name: 'Save bid' }));

    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining('/api/customers/c1/bids'),
        expect.objectContaining({
          name: 'Cameras',
          lines: [expect.objectContaining({ description: 'Switch', quantity: '3', paid: 180, estimate: 234 })],
        }),
        expect.any(Object)
      );
    });
  });

  test('removes a bid line and leaves a blank line when it was the last one', async () => {
    axios.get.mockResolvedValue({
      data: {
        ...customer,
        bids: [{
          ...customer.bids[0],
          lines: [
            { description: 'Quoted camera', quantity: 4, estimate: 1800 },
            { description: 'Keypad', quantity: 1, estimate: 85 },
          ],
        }],
      },
    });
    axios.put.mockResolvedValue({ data: { _id: 'b1' } });
    await renderPage();

    const row = await screen.findByTestId('bid-row-b1');
    await userEvent.click(within(row).getByRole('button', { name: 'Edit' }));
    const form = screen.getByRole('form', { name: 'Bid' });

    expect(within(form).getAllByLabelText('Bid line description')).toHaveLength(2);
    await userEvent.click(within(form).getAllByRole('button', { name: 'Remove bid line' })[0]);

    expect(within(form).getAllByLabelText('Bid line description')).toHaveLength(1);
    expect(within(form).getByLabelText('Bid line description')).toHaveValue('Keypad');
    expect(within(form).queryByDisplayValue('Quoted camera')).not.toBeInTheDocument();

    await userEvent.click(within(form).getByRole('button', { name: 'Remove bid line' }));
    expect(within(form).getByLabelText('Bid line description')).toHaveValue('');
    expect(within(form).getAllByLabelText('Bid line description')).toHaveLength(1);
  });

  test('quoted amount is the marked-up cost of each line', async () => {
    axios.post.mockResolvedValue({ data: { _id: 'b2' } });
    await renderPage();

    await userEvent.click(screen.getByRole('button', { name: 'Add bid' }));
    const form = screen.getByRole('form', { name: 'Bid' });
    expect(within(form).getByLabelText('Markup %')).toHaveValue(30);
    await userEvent.type(within(form).getByLabelText('Bid line description'), 'Camera');
    await userEvent.type(within(form).getByLabelText('Bid quantity'), '4');
    await userEvent.type(within(form).getByLabelText('Paid'), '100');
    expect(within(form).getByLabelText('Customer price')).toHaveValue(130);
    expect(within(form).getByLabelText('Quoted amount')).toHaveValue(520);

    await userEvent.clear(within(form).getByLabelText('Markup %'));
    await userEvent.type(within(form).getByLabelText('Markup %'), '0');
    expect(within(form).getByLabelText('Customer price')).toHaveValue(100);
    expect(within(form).getByLabelText('Quoted amount')).toHaveValue(400);

    await userEvent.clear(within(form).getByLabelText('Markup %'));
    await userEvent.type(within(form).getByLabelText('Markup %'), '30');
    expect(within(form).getByLabelText('Quoted amount')).toHaveValue(520);

    await userEvent.click(within(form).getByRole('button', { name: 'Add bid line' }));
    const descriptions = within(form).getAllByLabelText('Bid line description');
    const quantities = within(form).getAllByLabelText('Bid quantity');
    const paid = within(form).getAllByLabelText('Paid');
    await userEvent.type(descriptions[1], 'Keypad');
    await userEvent.type(quantities[1], '1');
    await userEvent.type(paid[1], '50');
    expect(within(form).getAllByLabelText('Customer price')[1]).toHaveValue(65);
    expect(within(form).getByLabelText('Quoted amount')).toHaveValue(585);

    await userEvent.click(within(form).getAllByRole('button', { name: 'Remove bid line' })[1]);
    expect(within(form).getByLabelText('Quoted amount')).toHaveValue(520);

    await userEvent.type(within(form).getByLabelText('Bid name'), 'Cameras');
    await userEvent.click(within(form).getByRole('button', { name: 'Save bid' }));

    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining('/api/customers/c1/bids'),
        expect.objectContaining({
          name: 'Cameras',
          markupPercent: '30',
          quotedAmount: 520,
          lines: [
            expect.objectContaining({ description: 'Camera', quantity: '4', paid: '100', estimate: 130 }),
          ],
        }),
        expect.any(Object)
      );
    });
  });

  test('keeps a quoted amount typed over the line total', async () => {
    axios.post.mockResolvedValue({ data: { _id: 'b2' } });
    await renderPage();

    await userEvent.click(screen.getByRole('button', { name: 'Add bid' }));
    const form = screen.getByRole('form', { name: 'Bid' });
    await userEvent.clear(within(form).getByLabelText('Markup %'));
    await userEvent.type(within(form).getByLabelText('Markup %'), '0');
    await userEvent.type(within(form).getByLabelText('Bid line description'), 'Camera');
    await userEvent.type(within(form).getByLabelText('Bid quantity'), '4');
    await userEvent.type(within(form).getByLabelText('Paid'), '1800');
    const quoted = within(form).getByLabelText('Quoted amount');
    expect(quoted).toHaveValue(7200);

    await userEvent.clear(quoted);
    await userEvent.type(quoted, '8000');
    expect(quoted).toHaveValue(8000);

    await userEvent.click(within(form).getByRole('button', { name: 'Add bid line' }));
    expect(quoted).toHaveValue(8000);

    await userEvent.type(within(form).getByLabelText('Bid name'), 'Cameras');
    await userEvent.click(within(form).getByRole('button', { name: 'Save bid' }));

    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining('/api/customers/c1/bids'),
        expect.objectContaining({
          name: 'Cameras',
          quotedAmount: '8000',
        }),
        expect.any(Object)
      );
    });
  });

  test('prices estimated hours at the company hourly rate into the quoted amount', async () => {
    axios.get.mockImplementation((url) => {
      if (String(url).includes('/api/settings/company-labor')) {
        return Promise.resolve({ data: { customerLaborRate: 120 } });
      }
      return Promise.resolve({ data: customer });
    });
    axios.post.mockResolvedValue({ data: { _id: 'b2' } });
    await renderPage();

    await userEvent.click(screen.getByRole('button', { name: 'Add bid' }));
    const form = screen.getByRole('form', { name: 'Bid' });
    await waitFor(() => {
      expect(within(form).getByLabelText('Hourly rate')).toHaveValue(120);
    });

    await userEvent.clear(within(form).getByLabelText('Markup %'));
    await userEvent.type(within(form).getByLabelText('Markup %'), '0');
    await userEvent.type(within(form).getByLabelText('Bid line description'), 'Keypad');
    await userEvent.type(within(form).getByLabelText('Bid quantity'), '1');
    await userEvent.type(within(form).getByLabelText('Paid'), '85');
    expect(within(form).getByLabelText('Customer price')).toHaveValue(85);
    expect(within(form).getByLabelText('Quoted amount')).toHaveValue(85);

    await userEvent.clear(within(form).getByLabelText('Estimated hours'));
    await userEvent.type(within(form).getByLabelText('Estimated hours'), '3.5');
    expect(within(form).getByLabelText('Quoted amount')).toHaveValue(505);
    expect(form).toHaveTextContent('Labor $420.00');

    await userEvent.clear(within(form).getByLabelText('Estimated hours'));
    await userEvent.type(within(form).getByLabelText('Estimated hours'), '2');
    expect(within(form).getByLabelText('Quoted amount')).toHaveValue(325);

    const quoted = within(form).getByLabelText('Quoted amount');
    await userEvent.clear(quoted);
    await userEvent.type(quoted, '400');
    await userEvent.clear(within(form).getByLabelText('Estimated hours'));
    await userEvent.type(within(form).getByLabelText('Estimated hours'), '4');
    expect(quoted).toHaveValue(400);

    await userEvent.type(within(form).getByLabelText('Bid name'), 'Panel');
    await userEvent.click(within(form).getByRole('button', { name: 'Save bid' }));

    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining('/api/customers/c1/bids'),
        expect.objectContaining({
          name: 'Panel',
          quotedAmount: '400',
          estimatedHours: '4',
          hourlyRate: 120,
        }),
        expect.any(Object)
      );
    });
  });

  test('adds a bid without creating a job', async () => {
    axios.post.mockResolvedValue({ data: { _id: 'b2' } });
    await renderPage();

    await screen.findByRole('heading', { name: 'Bids' });
    await userEvent.click(screen.getByRole('button', { name: 'Add bid' }));
    await userEvent.type(screen.getByLabelText('Bid name'), 'Cameras');
    expect(screen.getByLabelText('Quoted amount')).toHaveValue(0);
    await userEvent.selectOptions(screen.getByLabelText('Bid status'), 'declined');
    await userEvent.click(screen.getByRole('button', { name: 'Save bid' }));

    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining('/api/customers/c1/bids'),
        expect.objectContaining({
          name: 'Cameras',
          quotedAmount: 0,
          status: 'declined',
        }),
        expect.any(Object)
      );
    });
    expect(axios.post).not.toHaveBeenCalledWith(
      expect.stringContaining('/service-jobs'),
      expect.anything(),
      expect.anything()
    );
  });

  test('Paid filter keeps a ticket that has a recorded payment', async () => {
    axios.get.mockResolvedValue({
      data: {
        ...customer,
        serviceJobs: [
          customer.serviceJobs[0],
          {
            _id: 'j2',
            name: 'Open service',
            jobNumber: 'J-2002',
            status: 'scheduled',
            workType: 'service',
            amountDue: 40,
            paidAmount: null,
          },
        ],
      },
    });
    await renderPage();

    await screen.findByTestId('job-ticket-j2');
    await userEvent.selectOptions(screen.getByLabelText('Job status'), 'paid');

    expect(screen.getByTestId('job-ticket-j1')).toBeInTheDocument();
    expect(screen.queryByTestId('job-ticket-j2')).not.toBeInTheDocument();
  });

  test('lists people on a business and keeps them off a private individual', async () => {
    axios.get.mockResolvedValue({
      data: {
        ...customer,
        kind: 'business',
        people: [{ _id: 'person1', name: 'Ada Owner', role: 'Owner', phone: '931-279-7879' }],
      },
    });
    await renderPage();

    expect(await screen.findByRole('heading', { name: 'People' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'People' })).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(screen.getByRole('button', { name: 'People' }));
    expect(screen.getByText('Ada Owner')).toBeInTheDocument();
    expect(screen.getAllByText('Business').length).toBeGreaterThan(0);
  });

  test('a private individual is the person and their home', async () => {
    axios.get.mockResolvedValue({ data: { ...customer, kind: 'individual', people: [] } });
    await renderPage();

    expect(await screen.findByText('Private individual')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'People' })).not.toBeInTheDocument();
  });

  test('adds a person to a business', async () => {
    axios.get.mockResolvedValue({ data: { ...customer, kind: 'business', people: [] } });
    axios.post.mockResolvedValue({ data: { _id: 'person2', name: 'Ada Owner' } });
    await renderPage();

    await screen.findByRole('heading', { name: 'People' });
    await userEvent.click(screen.getByRole('button', { name: 'People' }));
    await userEvent.click(screen.getByRole('button', { name: 'New person' }));
    await userEvent.type(screen.getByLabelText('Person name'), 'Ada Owner');
    await userEvent.type(screen.getByLabelText('Role'), 'Owner');
    await userEvent.click(screen.getByRole('button', { name: 'Add person' }));

    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining('/api/customers/c1/people'),
        expect.objectContaining({ name: 'Ada Owner', role: 'Owner' }),
        expect.any(Object)
      );
    });
  });

  test('shows tax, what was paid, and the balance without opening the line list', async () => {
    axios.get.mockResolvedValue({
      data: {
        ...customer,
        serviceJobs: [{
          ...customer.serviceJobs[0],
          hoursWorked: 1,
          hourlyRate: 75,
          travelPay: 0,
          laborPay: 75,
          linesTotal: 85,
          taxRate: 10,
          tax: 8.5,
          amountDue: 168.5,
          paidAmount: 100,
          paidDate: '2026-11-01',
          chargeLines: [{ description: 'Keypad', quantity: 1, price: 85, taxable: true }],
        }],
      },
    });
    await renderPage();

    const summary = screen.getByRole('region', { name: 'Customer money' });
    expect(summary).toHaveTextContent('Owed');
    expect(summary).toHaveTextContent('$168.50');
    expect(summary).toHaveTextContent('Paid');
    expect(summary).toHaveTextContent('$100.00');
    expect(summary).toHaveTextContent('Balance');
    expect(summary).toHaveTextContent('$68.50');

    const money = within(screen.getByTestId('job-ticket-j1')).getByRole('region', { name: 'Job money' });
    const amountGrid = within(money).getByText('Amount due').closest('.grid');
    const balanceGrid = within(money).getByText('Balance').closest('.grid');
    expect(summary.className).toMatch(/grid-cols-1/);
    expect(summary.className).toMatch(/sm:grid-cols-3/);
    expect(summary.className).not.toMatch(/(?:^|\s)grid-cols-3(?:\s|$)/);
    expect(amountGrid.className).toMatch(/grid-cols-1/);
    expect(amountGrid.className).toMatch(/sm:grid-cols-3/);
    expect(amountGrid.className).toMatch(/lg:grid-cols-5/);
    expect(amountGrid.className).not.toMatch(/(?:^|\s)grid-cols-2(?:\s|$)/);
    expect(balanceGrid.className).toMatch(/grid-cols-1/);
    expect(balanceGrid.className).not.toMatch(/(?:^|\s)grid-cols-2(?:\s|$)/);
    expect(money).toHaveTextContent('Lines');
    expect(money).toHaveTextContent('$85.00');
    expect(money).toHaveTextContent('Labor');
    expect(money).toHaveTextContent('$75.00');
    expect(money).toHaveTextContent('Travel');
    expect(money).toHaveTextContent('Tax');
    expect(money).toHaveTextContent('$8.50');
    expect(money).toHaveTextContent('Amount due');
    expect(money).toHaveTextContent('$168.50');
    expect(money.compareDocumentPosition(screen.getByRole('heading', { name: 'Notes' }))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  test('tax rate on the job changes what is owed and a line can leave the tax', async () => {
    axios.put.mockResolvedValue({ data: { _id: 'j1' } });
    await renderPage();

    await userEvent.click(within(screen.getByTestId('job-ticket-j1')).getByRole('button', { name: 'Edit' }));
    const editor = within(screen.getByRole('form', { name: 'Job ticket' })).getByRole('region', { name: 'Job money' });
    expect(editor.className).toMatch(/bg-emerald-50/);
    expect(editor.className).not.toMatch(/sticky/);

    const taxRate = within(editor).getByLabelText('Tax rate (%)');
    await userEvent.clear(taxRate);
    await userEvent.type(taxRate, '10');
    expect(within(editor).getByTestId('job-tax')).toHaveTextContent('$8.50');

    await userEvent.click(within(screen.getByRole('form', { name: 'Job ticket' })).getByRole('button', { name: 'Edit line' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Tax this line' }));
    expect(within(editor).getByTestId('job-tax')).toHaveTextContent('$0.00');

    await userEvent.click(screen.getByRole('button', { name: 'Save job' }));
    await waitFor(() => {
      expect(axios.put).toHaveBeenCalledWith(
        expect.stringContaining('/api/customers/c1/service-jobs/j1'),
        expect.objectContaining({
          taxRate: '10',
          chargeLines: [expect.objectContaining({ description: 'Keypad', taxable: false })],
        }),
        expect.any(Object)
      );
    });
  });

  test('opens one job on its own page and keeps an unsaved line in this tab', async () => {
    const view = await renderPage();
    expect(screen.queryByRole('form', { name: 'Job ticket' })).not.toBeInTheDocument();

    await userEvent.click(within(screen.getByTestId('job-ticket-j1')).getByRole('button', { name: 'Edit' }));
    expect(screen.queryByTestId('job-ticket-j1')).not.toBeInTheDocument();
    const bar = screen.getByRole('banner', { name: 'Job' });
    expect(bar).toHaveTextContent('J-2001');
    expect(bar).toHaveTextContent('Replace keypad');
    expect(bar.className).toMatch(/sticky/);
    expect(within(bar).queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    expect(within(bar).queryByRole('link', { name: 'Back to John Doe' })).not.toBeInTheDocument();
    const editor = screen.getByRole('form', { name: 'Job ticket' });
    expect(within(editor).getByRole('link', { name: 'Back to John Doe' })).toHaveAttribute('href', '/customers/c1');
    expect(within(editor).getByRole('button', { name: 'Discard' })).toBeInTheDocument();
    expect(within(editor).getByRole('button', { name: 'Cancel' })).toBeInTheDocument();

    await userEvent.click(within(editor).getByRole('button', { name: 'Edit line' }));
    const quantity = within(editor).getByLabelText('Line quantity');
    await userEvent.clear(quantity);
    await userEvent.type(quantity, '4');

    view.unmount();
    render(
      <MemoryRouter initialEntries={['/inventory']}>
        <Routes>
          <Route path="/inventory" element={<JobDraftReturn />} />
        </Routes>
      </MemoryRouter>
    );
    expect(screen.getByRole('link', { name: 'Return to J-2001 · Replace keypad' }))
      .toHaveAttribute('href', '/customers/c1/jobs/j1');

    render(
      <MemoryRouter initialEntries={['/customers/c1/jobs/j1']}>
        <Routes>
          <Route path="/customers/:customerId/jobs/:jobId" element={<CustomerJobPage />} />
        </Routes>
      </MemoryRouter>
    );
    expect(await screen.findByLabelText('Line quantity')).toHaveValue(4);
  });

  test('asks before opening another job while this one has unsaved lines', async () => {
    await renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'New job' }));
    await userEvent.type(screen.getByLabelText('Job name'), 'Cameras');
    await userEvent.click(screen.getByRole('link', { name: 'Back to John Doe' }));

    const unsaved = await screen.findByTestId('unsaved-job-new');
    expect(unsaved).toHaveTextContent('Unsaved: Cameras');
    expect(unsaved).toHaveTextContent('not in the list below');
    const ticket = await screen.findByTestId('job-ticket-j1');
    await userEvent.click(within(ticket).getByRole('button', { name: 'Edit' }));
    expect(global.confirm).toHaveBeenCalledWith('Cameras has unsaved changes and is not in the saved jobs. Open this job anyway?');
  });

  test('canceling a new job drops it so another job can be edited', async () => {
    await renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'New job' }));
    await userEvent.type(screen.getByLabelText('Job name'), 'Security System for house');
    await userEvent.click(screen.getByRole('button', { name: 'Discard' }));

    expect(await screen.findByRole('heading', { name: 'John Doe' })).toBeInTheDocument();
    expect(screen.queryByText(/Security System for house/)).not.toBeInTheDocument();
    expect(loadJobDraft('c1', 'new')).toBeNull();
    global.confirm.mockClear();
    await userEvent.click(within(screen.getByTestId('job-ticket-j1')).getByRole('button', { name: 'Edit' }));
    expect(global.confirm).not.toHaveBeenCalled();
  });

  test('marks a missing job cost and date in light pink', async () => {
    axios.get.mockResolvedValue({
      data: {
        ...customer,
        serviceJobs: [{
          ...customer.serviceJobs[0],
          status: 'invoiced',
          hourlyRate: '',
          completedDate: '',
          chargeLines: [{ description: 'Camera', sku: 'CAM-1', quantity: 1, price: 50, paid: '' }],
        }],
      },
    });
    await renderPage();
    await userEvent.click(within(screen.getByTestId('job-ticket-j1')).getByRole('button', { name: 'Edit' }));

    const form = screen.getByRole('form', { name: 'Job ticket' });
    expect(within(form).getByLabelText('Tax rate (%)')).toHaveClass('bg-red-100');
    expect(within(form).getByLabelText('Customer labor rate')).toHaveClass('bg-red-100');
    expect(within(form).getByLabelText('Completed date')).toHaveClass('bg-red-100');
    expect(within(form).getByLabelText('Billable hours')).toHaveClass('bg-red-100');
    expect(screen.getByTestId('job-time-status')).toHaveClass('bg-red-100');
    expect(screen.getByTestId('job-time-status')).toHaveTextContent('Add the hours for this job');
    expect(screen.getByTestId('job-line-0')).toHaveClass('bg-yellow-100');
    await userEvent.click(within(form).getByRole('button', { name: 'Edit line' }));
    expect(within(form).getByLabelText('Line paid')).toHaveClass('bg-yellow-100');
    expect(within(form).getByLabelText('SKU')).toHaveClass('bg-emerald-200');
    expect(within(form).getByLabelText('Price')).toHaveClass('bg-emerald-200');
    expect(within(form).getByLabelText('Job name')).toHaveClass('bg-emerald-200');
  });

  test('a new job copies the saved site and colors a field that is still blank', async () => {
    axios.get.mockResolvedValue({
      data: {
        ...customer,
        serviceJobs: [{
          ...customer.serviceJobs[0],
          siteName: 'Maple Ridge',
          siteAddress: '400 Clubhouse Lane',
          siteCity: '',
        }],
      },
    });
    await renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'New job' }));

    const form = screen.getByRole('form', { name: 'Job ticket' });
    expect(within(form).getByLabelText('Site name')).toHaveValue('Maple Ridge');
    expect(within(form).getByLabelText('Site address')).toHaveValue('400 Clubhouse Lane');
    expect(within(form).getByLabelText('Site name')).toHaveClass('bg-emerald-200');
    expect(within(form).getByLabelText('City')).toHaveValue('');
    expect(within(form).getByLabelText('City')).toHaveClass('bg-yellow-100');
  });

  test('a new job for one of several sites uses the site that is chosen', async () => {
    axios.get.mockResolvedValue({
      data: {
        ...customer,
        serviceJobs: [
          { ...customer.serviceJobs[0], _id: 'j1', siteName: 'Maple Ridge', siteAddress: '400 Clubhouse Lane', siteCity: 'Franklin' },
          { ...customer.serviceJobs[0], _id: 'j2', name: 'Cameras', siteName: 'Downtown', siteAddress: '1 Main', siteCity: 'Nashville' },
        ],
      },
    });
    await renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'New job' }));

    const form = screen.getByRole('form', { name: 'Job ticket' });
    expect(within(form).getByLabelText('Site name')).toHaveValue('');
    expect(within(form).getByLabelText('Site name')).toHaveClass('bg-yellow-100');
    await userEvent.selectOptions(within(form).getByLabelText('Saved site'), 'Downtown · 1 Main · Nashville');
    expect(within(form).getByLabelText('Site name')).toHaveValue('Downtown');
    expect(within(form).getByLabelText('Site address')).toHaveValue('1 Main');
    expect(within(form).getByLabelText('City')).toHaveValue('Nashville');
    expect(within(form).getByLabelText('City')).toHaveClass('bg-emerald-200');
  });

  test('hours that are not completed yet are yellow', async () => {
    axios.get.mockImplementation((url) => {
      if (String(url).includes('labor-entries')) return Promise.resolve({ data: [] });
      return Promise.resolve({
        data: {
          ...customer,
          serviceJobs: [{ ...customer.serviceJobs[0], status: 'scheduled', hourlyRate: 60, scheduledDate: '2026-11-20' }],
        },
      });
    });
    await renderPage();
    await userEvent.click(within(screen.getByTestId('job-ticket-j1')).getByRole('button', { name: 'Edit' }));
    expect(screen.getByTestId('job-time-status')).toHaveClass('bg-yellow-100');
    expect(screen.getByTestId('job-time-status')).toHaveTextContent('Hours are not completed');
    expect(within(screen.getByRole('form', { name: 'Job ticket' })).getByLabelText('Completed date')).toHaveClass('bg-yellow-100');
  });

  test('saving the job does not ask again for hours that were already added', async () => {
    axios.put.mockResolvedValue({ data: { _id: 'j1' } });
    await renderPage();
    await userEvent.click(within(screen.getByTestId('job-ticket-j1')).getByRole('button', { name: 'Edit' }));

    const form = screen.getByRole('form', { name: 'Job ticket' });
    expect(within(form).getByLabelText('Date')).not.toBeRequired();
    expect(within(form).getByLabelText('Hours')).not.toBeRequired();
    expect(form.checkValidity()).toBe(true);

    await userEvent.click(within(form).getByRole('button', { name: 'Add hours' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/date and hours/i);
    expect(axios.post).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Save job' }));
    await waitFor(() => {
      expect(axios.put).toHaveBeenCalled();
    });
  });

  test('billable hours can be corrected on the job and wrong time log rows can be removed', async () => {
    axios.get.mockImplementation((url) => {
      if (String(url).includes('labor-entries')) {
        return Promise.resolve({
          data: [{
            _id: 't1',
            hours: 8,
            workType: 'install',
            date: '2026-11-10',
            userId: { username: 'brian' },
          }],
        });
      }
      return Promise.resolve({
        data: {
          ...customer,
          serviceJobs: [{ ...customer.serviceJobs[0], hoursWorked: 8, hourlyRate: 120 }],
        },
      });
    });
    axios.put.mockResolvedValue({ data: { _id: 'j1', hoursWorked: 4 } });
    axios.delete.mockResolvedValue({ data: { msg: 'Labor entry deleted' } });

    await renderPage();
    await userEvent.click(within(screen.getByTestId('job-ticket-j1')).getByRole('button', { name: 'Edit' }));
    const form = screen.getByRole('form', { name: 'Job ticket' });
    const billable = within(form).getByLabelText('Billable hours');
    expect(billable).not.toHaveAttribute('readonly');
    expect(billable).toHaveValue(8);
    await userEvent.clear(billable);
    await userEvent.type(billable, '4');
    await userEvent.click(within(form).getByRole('button', { name: 'Save job' }));
    await waitFor(() => {
      expect(axios.put).toHaveBeenCalledWith(
        expect.stringContaining('/service-jobs/j1'),
        expect.objectContaining({ hoursWorked: '4' }),
        expect.any(Object)
      );
    });

    expect(await within(form).findByText(/8 hrs/i)).toBeInTheDocument();
    window.confirm = jest.fn(() => true);
    await userEvent.click(within(form).getByRole('button', { name: 'Remove hours' }));
    await waitFor(() => {
      expect(axios.delete).toHaveBeenCalledWith(
        expect.stringContaining('/api/labor-entries/t1'),
        expect.any(Object)
      );
    });
  });

  test('stays on the job after save and drops the unsaved copy', async () => {
    axios.put.mockResolvedValue({ data: { _id: 'j1' } });
    await renderPage();
    await userEvent.click(within(screen.getByTestId('job-ticket-j1')).getByRole('button', { name: 'Edit' }));
    await userEvent.click(within(screen.getByRole('form', { name: 'Job ticket' })).getByRole('button', { name: 'Edit line' }));
    await userEvent.clear(screen.getByLabelText('Line quantity'));
    await userEvent.type(screen.getByLabelText('Line quantity'), '2');
    await userEvent.click(screen.getByRole('button', { name: 'Save job' }));

    await waitFor(() => {
      expect(axios.put).toHaveBeenCalled();
    });
    expect(screen.getByRole('banner', { name: 'Job' })).toBeInTheDocument();
    expect(loadJobDraft('c1', 'j1')).toBeNull();
    const savedForm = screen.getByRole('form', { name: 'Job ticket' });
    expect(within(savedForm).getByRole('status')).toHaveTextContent('Job saved');
    expect(within(screen.getByRole('banner', { name: 'Job' })).queryByRole('status')).not.toBeInTheDocument();
  });

  test('shows a not-found message when the customer does not exist', async () => {
    axios.get.mockRejectedValue({ response: { status: 404, data: { msg: 'Customer not found' } } });
    await renderPage();

    expect(await screen.findByText(/customer not found/i)).toBeInTheDocument();
  });

  test('archives a bid off the working list and restores it', async () => {
    const archivedBid = { ...customer.bids[0], archivedAt: '2026-12-01T00:00:00.000Z' };
    let loaded = customer;
    axios.get.mockImplementation((url) => {
      if (String(url).includes('/api/customers/c1')) return Promise.resolve({ data: loaded });
      return Promise.resolve({ data: [] });
    });
    axios.post.mockImplementation((url) => {
      if (String(url).includes('/bids/b1/archive')) {
        loaded = { ...customer, bids: [archivedBid] };
        return Promise.resolve({ data: archivedBid });
      }
      if (String(url).includes('/bids/b1/restore')) {
        loaded = customer;
        return Promise.resolve({ data: customer.bids[0] });
      }
      return Promise.resolve({ data: {} });
    });
    await renderPage();

    const bid = screen.getByTestId('bid-row-b1');
    await userEvent.click(within(bid).getByRole('button', { name: 'Archive bid' }));
    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining('/api/customers/c1/bids/b1/archive'),
        expect.any(Object),
        expect.any(Object)
      );
    });
    await waitFor(() => {
      expect(screen.queryByTestId('bid-row-b1')).not.toBeInTheDocument();
    });
    const archiveToggle = screen.getByRole('button', { name: 'Archive' });
    if (archiveToggle.getAttribute('aria-expanded') === 'false') fireEvent.click(archiveToggle);
    const archived = await screen.findByTestId('archived-bid-b1');
    expect(archived).toHaveTextContent('Q-1001 · Cameras and access');

    await userEvent.click(within(archived).getByRole('button', { name: 'Restore bid' }));
    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining('/api/customers/c1/bids/b1/restore'),
        expect.any(Object),
        expect.any(Object)
      );
    });
    expect(await screen.findByTestId('bid-row-b1')).toBeInTheDocument();
  });

  test('archives a paid job and restores it, and leaves an unpaid job on the list', async () => {
    const paidJob = {
      ...customer.serviceJobs[0],
      _id: 'j-paid',
      name: 'Gate service',
      jobNumber: 'J-2002',
      status: 'paid',
      paidAmount: 160,
      amountDue: 160,
    };
    const archivedJob = { ...paidJob, archivedAt: '2026-12-02T00:00:00.000Z' };
    const withPaid = { ...customer, serviceJobs: [customer.serviceJobs[0], paidJob] };
    let loaded = withPaid;
    axios.get.mockImplementation((url) => {
      if (String(url).includes('/api/customers/c1')) return Promise.resolve({ data: loaded });
      return Promise.resolve({ data: [] });
    });
    axios.post.mockImplementation((url) => {
      if (String(url).includes('/service-jobs/j-paid/archive')) {
        loaded = { ...withPaid, serviceJobs: [customer.serviceJobs[0], archivedJob] };
        return Promise.resolve({ data: archivedJob });
      }
      if (String(url).includes('/service-jobs/j-paid/restore')) {
        loaded = withPaid;
        return Promise.resolve({ data: paidJob });
      }
      return Promise.resolve({ data: {} });
    });
    await renderPage();

    expect(within(screen.getByTestId('job-ticket-j1')).queryByRole('button', { name: 'Archive job' })).not.toBeInTheDocument();
    const paid = screen.getByTestId('job-ticket-j-paid');
    await userEvent.click(within(paid).getByRole('button', { name: 'Archive job' }));
    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining('/api/customers/c1/service-jobs/j-paid/archive'),
        expect.any(Object),
        expect.any(Object)
      );
    });
    await waitFor(() => {
      expect(screen.queryByTestId('job-ticket-j-paid')).not.toBeInTheDocument();
    });
    expect(screen.getByTestId('job-ticket-j1')).toBeInTheDocument();
    const archiveToggle = screen.getByRole('button', { name: 'Archive' });
    if (archiveToggle.getAttribute('aria-expanded') === 'false') fireEvent.click(archiveToggle);
    const archived = await screen.findByTestId('archived-job-j-paid');
    expect(archived).toHaveTextContent('J-2002 · Gate service');

    await userEvent.click(within(archived).getByRole('button', { name: 'Restore job' }));
    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining('/api/customers/c1/service-jobs/j-paid/restore'),
        expect.any(Object),
        expect.any(Object)
      );
    });
    expect(await screen.findByTestId('job-ticket-j-paid')).toBeInTheDocument();
  });
});
