/**
 * Tests for ProjectDetails Component
 * Testing: Project display, Status updates, Materials management, Error handling
 */

import { render, screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import axios from 'axios';
import ProjectDetails from '../ProjectDetails';
import { jsPDF } from 'jspdf';
import { strToU8, zipSync } from 'fflate';
import { BID_QUOTE_LOCAL_STORAGE_KEY } from '../../utils/bidQuoteSequence';

jest.mock('axios');
jest.mock('jspdf', () => ({
  jsPDF: jest.fn()
}));

const renderWithRouter = async (customerId = 'cust123', projectId = 'proj456', { openSections = true } = {}) => {
  const view = render(
    <MemoryRouter initialEntries={[`/projects/${customerId}/${projectId}`]}>
      <Routes>
        <Route path="/projects/:customerId/:projectId" element={<ProjectDetails />} />
      </Routes>
    </MemoryRouter>
  );
  if (!openSections) return view;
  let updateProject;
  try {
    updateProject = await screen.findByRole('button', { name: 'Update Project' }, { timeout: 1500 });
  } catch {
    return view;
  }
  for (const name of ['Job information', 'Update Project', 'Bid worksheet', 'Add to bid worksheet', 'Job lines']) {
    const button = screen.getByRole('button', { name });
    if (button.getAttribute('aria-expanded') === 'false') {
      fireEvent.click(button);
    }
  }
  for (const name of ['Materials used', 'Add New Material', 'Job expenses', 'Job hours', 'Notes']) {
    const button = screen.getByRole('button', { name });
    if (button.getAttribute('aria-expanded') === 'false') {
      fireEvent.click(button);
    }
  }
  return view;
};

describe('ProjectDetails Component', () => {
  let mockPdfDoc;
  let OriginalImage;
  const mockCustomer = {
    _id: 'cust123',
    name: 'John Doe',
    projects: [
      {
        _id: 'proj456',
        name: 'Kitchen Remodel',
        description: 'Complete kitchen renovation',
        status: 'Pending',
        materials: [],
        bidAmount: 0,
        billAmount: 0
      }
    ]
  };

  beforeEach(() => {
    localStorage.setItem('token', 'test-token');
    localStorage.removeItem(BID_QUOTE_LOCAL_STORAGE_KEY);
    jest.clearAllMocks();
    global.alert = jest.fn();
    global.URL.createObjectURL = jest.fn(() => 'blob:bid-pdf-url');
    window.open = jest.fn();
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 404,
      arrayBuffer: async () => new ArrayBuffer(0)
    });
    mockPdfDoc = {
      internal: {
        pageSize: {
          getWidth: jest.fn(() => 210),
          getHeight: jest.fn(() => 297)
        }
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
      splitTextToSize: jest.fn((str) => [String(str)]),
      output: jest.fn(() => new Blob(['pdf'], { type: 'application/pdf' }))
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
    window.matchMedia = jest.fn().mockImplementation((query) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: jest.fn(),
      removeListener: jest.fn(),
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn()
    }));
  });

  afterEach(() => {
    global.Image = OriginalImage;
  });

  describe('Loading and Display', () => {
    test('should fetch and display project details', async () => {
      axios.get.mockResolvedValue({ data: mockCustomer });

      await renderWithRouter('cust123', 'proj456');

      await waitFor(() => {
        expect(axios.get).toHaveBeenCalledWith(
          expect.stringContaining('/api/customers/cust123'),
          expect.any(Object)
        );
      });
    });

    test('keeps Back to Customers and leaves Dashboard to the staff header', async () => {
      axios.get.mockResolvedValue({ data: mockCustomer });

      await renderWithRouter('cust123', 'proj456');

      await waitFor(() => {
        expect(screen.getByRole('link', { name: 'Back to Customers' })).toHaveAttribute(
          'href',
          '/customers'
        );
      });
      expect(screen.queryByRole('link', { name: 'Dashboard' })).not.toBeInTheDocument();
    });

    test('should show loading state', async () => {
      axios.get.mockImplementation(() => new Promise(() => {})); // Never resolves

      await renderWithRouter('cust123', 'proj456', { openSections: false });

      expect(screen.getByText(/loading/i)).toBeInTheDocument();
    });

    test('should handle project not found', async () => {
      const customerWithoutProject = {
        ...mockCustomer,
        projects: [{ _id: 'different-id', name: 'Other Project' }]
      };
      axios.get.mockResolvedValue({ data: customerWithoutProject });

      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByText(/project not found/i)).toBeInTheDocument();
      });
    });

    test('should handle authentication error', async () => {
      localStorage.removeItem('token');
      axios.get.mockResolvedValue({ data: mockCustomer });

      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByText(/not authenticated/i)).toBeInTheDocument();
      });
    });
  });

  describe('Project information and equipment', () => {
    test('should show None for equipment when no categories selected', async () => {
      axios.get.mockResolvedValue({ data: mockCustomer });
      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByTestId('project-equipment-display')).toHaveTextContent('None');
      });
    });

    test('should list selected equipment categories in project information', async () => {
      const customerWithEquip = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            equipmentCategories: {
              burglarAlarm: true,
              fireAlarm: false,
              accessControl: true,
              cctv: true,
              monitoring: true
            }
          }
        ]
      };
      axios.get.mockResolvedValue({ data: customerWithEquip });
      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByTestId('project-equipment-display')).toHaveTextContent('Burglar Alarm');
        expect(screen.getByTestId('project-equipment-display')).toHaveTextContent('Access Control');
        expect(screen.getByTestId('project-equipment-display')).toHaveTextContent('CCTV');
        expect(screen.getByTestId('project-equipment-display')).toHaveTextContent('Monitoring');
      });
    });

    test('should render proposed system statement above materials for selected categories', async () => {
      const customerWithEquip = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            equipmentCategories: {
              burglarAlarm: true,
              fireAlarm: true,
              accessControl: true,
              cctv: true,
              monitoring: false
            }
          }
        ]
      };
      axios.get.mockResolvedValue({ data: customerWithEquip });
      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByTestId('proposed-system-title')).toHaveTextContent('Proposed System:');
      });
      expect(screen.getByTestId('proposed-system-text')).toHaveTextContent(
        'Professional installation of a wireless/hardwired burglar alarm system, a fire alarm system, an access control system, and a CCTV system including:'
      );
    });

    test('should PUT project info when saving edit form', async () => {
      let afterSave = false;
      const updatedCustomer = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            description: 'Updated scope',
            equipmentCategories: {
              burglarAlarm: false,
              fireAlarm: true,
              accessControl: false,
              cctv: false,
              monitoring: false
            }
          }
        ]
      };
      axios.get.mockImplementation(() =>
        Promise.resolve({ data: afterSave ? updatedCustomer : mockCustomer })
      );
      axios.put.mockImplementation(async () => {
        afterSave = true;
        return { data: { msg: 'Project updated' } };
      });

      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByTestId('edit-project-info')).toBeInTheDocument();
      });

      await userEvent.click(screen.getByTestId('edit-project-info'));

      await waitFor(() => {
        expect(screen.getByLabelText(/job name/i)).toBeInTheDocument();
      });

      const desc = screen.getByLabelText(/^Description$/i);
      await userEvent.clear(desc);
      await userEvent.type(desc, 'Updated scope');
      await userEvent.click(screen.getByRole('checkbox', { name: /Fire Alarm/i }));

      await userEvent.click(screen.getByTestId('save-project-info'));

      await waitFor(() => {
        expect(axios.put).toHaveBeenCalledWith(
          expect.stringMatching(/\/api\/customers\/cust123\/projects\/proj456$/),
          expect.objectContaining({
            name: 'Kitchen Remodel',
            description: 'Updated scope',
            equipmentCategories: {
              burglarAlarm: false,
              fireAlarm: true,
              accessControl: false,
              cctv: false,
              monitoring: false
            }
          }),
          expect.any(Object)
        );
      });

      await waitFor(() => {
        expect(screen.getByTestId('project-equipment-display')).toHaveTextContent('Fire Alarm');
      });
    });

    test('should use yellow edit button styling for project information', async () => {
      axios.get.mockResolvedValue({ data: mockCustomer });
      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByTestId('edit-project-info')).toBeInTheDocument();
      });

      expect(screen.getByTestId('edit-project-info').className).toContain('bg-yellow-500');
    });
  });

  describe('Status Updates', () => {
    test('should update bid amount', async () => {
      axios.get.mockResolvedValue({ data: mockCustomer });
      axios.put.mockResolvedValue({ 
        data: { ...mockCustomer.projects[0], bidAmount: 5000, status: 'Bidded' }
      });

      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByText('Kitchen Remodel')).toBeInTheDocument();
      });

      const bidInput = screen.getByPlaceholderText(/Enter bid amount/i);
      await userEvent.type(bidInput, '5000');

      const bidButton = screen.getByText(/submit bid/i);
      
      // Mock the refresh call after bid update
      axios.get.mockResolvedValueOnce({ data: mockCustomer });
      
      await userEvent.click(bidButton);

      await waitFor(() => {
        expect(axios.put).toHaveBeenCalled();
      });
    });

    test('should size mark as completed button like add material button', async () => {
      axios.get.mockResolvedValue({ data: mockCustomer });
      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByText('Kitchen Remodel')).toBeInTheDocument();
      });

      const markCompletedButton = screen.getByRole('button', { name: /mark as completed/i });
      expect(markCompletedButton.className).toContain('px-4');
      expect(markCompletedButton.className).toContain('py-2');
      expect(markCompletedButton.className).toContain('font-medium');
      expect(markCompletedButton.className).not.toContain('w-full');
    });

    test('should align mark as completed button to the right', async () => {
      axios.get.mockResolvedValue({ data: mockCustomer });
      const { container } = await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByText('Kitchen Remodel')).toBeInTheDocument();
      });

      const markCompletedButton = screen.getByRole('button', { name: /mark as completed/i });
      const wrapper = markCompletedButton.parentElement;
      expect(wrapper).toBeTruthy();
      expect(wrapper.className).toContain('justify-end');

      // Ensure wrapper is still the completed-section container.
      expect(container.textContent).toContain('Mark as Completed');
    });

    test('should update paid to date amount', async () => {
      axios.get.mockResolvedValue({ data: mockCustomer });
      axios.put.mockResolvedValue({
        data: { ...mockCustomer.projects[0], paidToDate: 2500 }
      });

      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByText('Kitchen Remodel')).toBeInTheDocument();
      });

      const paidInput = screen.getByPlaceholderText(/Enter paid amount/i);
      await userEvent.type(paidInput, '2500');

      axios.get.mockResolvedValueOnce({ data: mockCustomer });

      await userEvent.click(screen.getByRole('button', { name: /record payment/i }));

      await waitFor(() => {
        expect(axios.put).toHaveBeenCalledWith(
          expect.stringContaining('/api/customers/cust123/projects/proj456/paid'),
          { paidToDate: 2500 },
          expect.any(Object)
        );
      });
    });

    test('should update project tax rate', async () => {
      axios.get.mockResolvedValue({ data: mockCustomer });
      axios.put.mockResolvedValue({
        data: { ...mockCustomer.projects[0], taxRate: 8.25 }
      });

      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByText('Kitchen Remodel')).toBeInTheDocument();
      });

      const taxInput = screen.getByPlaceholderText(/Enter tax rate/i);
      await userEvent.type(taxInput, '8.25');

      axios.get.mockResolvedValueOnce({ data: mockCustomer });

      await userEvent.click(screen.getByRole('button', { name: /save tax rate/i }));

      await waitFor(() => {
        expect(axios.put).toHaveBeenCalledWith(
          expect.stringContaining('/api/customers/cust123/projects/proj456/tax-rate'),
          { taxRate: 8.25 },
          expect.any(Object)
        );
      });
    });
  });

  describe('Materials Management', () => {
    test('should add material to project', async () => {
      axios.get.mockResolvedValue({ data: mockCustomer });
      axios.post.mockResolvedValue({
        data: [{ _id: 'm1', item: 'Lumber', quantity: 100, cost: 500, markup: 0 }]
      });

      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByText('Kitchen Remodel')).toBeInTheDocument();
      });

      // Find material input fields
      const itemInput = screen.getByPlaceholderText('Item');
      const quantityInput = screen.getByPlaceholderText('Quantity');
      const costInput = screen.getByPlaceholderText(/Cost \(\$\)/i);
      const markupInput = screen.getByPlaceholderText(/Markup %/i);

      await userEvent.type(itemInput, 'Lumber');
      await userEvent.type(quantityInput, '100');
      await userEvent.type(costInput, '500');
      await userEvent.type(markupInput, '10');

      axios.get.mockResolvedValueOnce({ data: mockCustomer });
      
      const addButton = screen.getByText(/add material/i);
      await userEvent.click(addButton);

      await waitFor(() => {
        expect(axios.post).toHaveBeenCalled();
        expect(axios.post.mock.calls[0][1]).toEqual(
          expect.objectContaining({
            item: 'Lumber',
            quantity: 100,
            cost: 500,
            markup: 10
          })
        );
      });
    });

    test('should allow selecting supplier catalog item and still add material', async () => {
      axios.get.mockImplementation((url) => {
        if (url.includes('/api/customers/')) {
          return Promise.resolve({ data: mockCustomer });
        }
        if (url.includes('/api/suppliers')) {
          return Promise.resolve({
            data: {
              suppliers: [
                {
                  _id: 'sup1',
                  name: 'Home Depot',
                  catalog: [
                    { sku: 'LUM-2X4', description: '2x4 Lumber 8ft', unit: 'each', price: 5.99 }
                  ]
                }
              ]
            }
          });
        }
        return Promise.resolve({ data: mockCustomer });
      });
      axios.post.mockResolvedValue({ data: { ok: true } });

      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByText('Kitchen Remodel')).toBeInTheDocument();
      });

      await userEvent.click(screen.getByRole('button', { name: /load catalog items/i }));
      const catalogSelect = await screen.findByLabelText(/Add from Catalog/i);
      await userEvent.selectOptions(catalogSelect, 'sup1::0');
      await userEvent.click(screen.getByRole('button', { name: /use selected item/i }));

      expect(screen.getByPlaceholderText('Item')).toHaveValue('LUM-2X4 - 2x4 Lumber 8ft');
      expect(screen.getByPlaceholderText(/Cost \(\$\)/i)).toHaveValue(5.99);

      const addButton = screen.getByText(/add material/i);
      await userEvent.click(addButton);

      await waitFor(() => {
        expect(axios.post).toHaveBeenCalledWith(
          expect.stringContaining('/materials'),
          expect.objectContaining({
            item: 'LUM-2X4 - 2x4 Lumber 8ft',
            quantity: 1,
            cost: 5.99
          }),
          expect.any(Object)
        );
      });
    });

    test('should show labels above quantity, cost, and markup inputs', async () => {
      axios.get.mockResolvedValue({ data: mockCustomer });
      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByText('Kitchen Remodel')).toBeInTheDocument();
      });

      expect(screen.getByLabelText('Quantity')).toBeInTheDocument();
      expect(screen.getByLabelText('Paid')).toBeInTheDocument();
      expect(screen.getByLabelText('Sold')).toBeInTheDocument();
      expect(screen.getByLabelText('%Markup')).toBeInTheDocument();
    });

    test('should calculate total material cost using quantity', async () => {
      const customerWithMaterials = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            materials: [
              { _id: 'm1', item: 'Lumber', quantity: 4, cost: 10 }
            ]
          }
        ]
      };

      axios.get.mockResolvedValue({ data: customerWithMaterials });

      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByText('Kitchen Remodel')).toBeInTheDocument();
      });

      // Unit cost ($10) * quantity (4) => $40.00 total.
      expect(screen.getAllByText('$40.00').length).toBeGreaterThan(0);
    });

    test('should edit an existing material line item', async () => {
      const customerWithMaterials = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            materials: [
              { _id: 'm1', item: 'Lumber', quantity: 4, cost: 10 }
            ]
          }
        ]
      };

      const customerWithMaterialsUpdated = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            materials: [
              { _id: 'm1', item: 'Lumber', quantity: 5, cost: 10 }
            ]
          }
        ]
      };

      let afterSave = false;
      axios.get.mockImplementation((url) => {
        const path = String(url);
        if (path.includes('/expenses') || path.includes('/labor-entries')) {
          return Promise.resolve({ data: [] });
        }
        return Promise.resolve({ data: afterSave ? customerWithMaterialsUpdated : customerWithMaterials });
      });
      axios.put.mockImplementation(async () => {
        afterSave = true;
        return { data: { msg: 'Material updated' } };
      });

      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByText('Lumber')).toBeInTheDocument();
      });

      const editButtons = screen.getAllByRole('button', { name: /^edit$/i });
      expect(editButtons.length).toBeGreaterThanOrEqual(2);
      await userEvent.click(editButtons[1]);

      const qtyInput = screen.getByLabelText(/edit quantity/i);
      await userEvent.clear(qtyInput);
      await userEvent.type(qtyInput, '5');

      const costInput = screen.getByLabelText(/edit paid/i);
      await userEvent.clear(costInput);
      await userEvent.type(costInput, '10');

      await userEvent.click(screen.getByRole('button', { name: /^save$/i }));

      await waitFor(() => {
        expect(axios.put).toHaveBeenCalled();
        const [url, body] = axios.put.mock.calls[0];
        expect(url).toContain('/materials/m1');
        expect(body).toEqual(
          expect.objectContaining({
            item: 'Lumber',
            quantity: 5,
            cost: 10,
            markup: 0
          })
        );
      });

      await waitFor(() => {
        expect(screen.getAllByText('$50.00').length).toBeGreaterThan(0);
      });
    });

    test('should remove a material from taxable list', async () => {
      const customerWithMaterials = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            materials: [
              { _id: 'm1', item: 'Labor', quantity: 1, cost: 100, markup: 0, taxable: true }
            ]
          }
        ]
      };

      axios.get.mockResolvedValueOnce({ data: customerWithMaterials });
      axios.put.mockResolvedValueOnce({ data: { msg: 'Material updated' } });
      axios.get.mockResolvedValueOnce({
        data: {
          ...mockCustomer,
          projects: [
            {
              ...mockCustomer.projects[0],
              materials: [
                { _id: 'm1', item: 'Labor', quantity: 1, cost: 100, markup: 0, taxable: false }
              ]
            }
          ]
        }
      });

      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByText('Labor')).toBeInTheDocument();
      });

      await userEvent.click(screen.getByRole('button', { name: /remove from taxable/i }));

      await waitFor(() => {
        expect(axios.put).toHaveBeenCalledWith(
          expect.stringContaining('/materials/m1'),
          expect.objectContaining({ taxable: false }),
          expect.any(Object)
        );
      });
    });

    test('should allow expanding long material item text without a horizontal scroll table', async () => {
      const longItem = 'Premium moisture resistant pressure treated lumber board for exterior framing and structural reinforcement';
      const customerWithLongMaterial = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            materials: [
              { _id: 'm-long', item: longItem, quantity: 1, cost: 99.99 }
            ]
          }
        ]
      };

      axios.get.mockResolvedValue({ data: customerWithLongMaterial });

      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByText('Kitchen Remodel')).toBeInTheDocument();
      });

      expect(screen.queryByRole('table')).not.toBeInTheDocument();
      expect(screen.getByTestId('materials-list').className).toMatch(/min-w-0/);

      const showMoreBtn = await screen.findByTestId('material-expand-m-long');
      expect(showMoreBtn).toHaveTextContent(/show more/i);

      await userEvent.click(showMoreBtn);
      expect(screen.getByTestId('material-expand-m-long')).toHaveTextContent(/show less/i);
    });

    test('should keep project details layout compact without lateral materials scroll', async () => {
      const customerWithLongMaterial = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            materials: [
              { _id: 'm1', item: 'Very long material description text that should stay contained in layout', quantity: 2, cost: 12.5 }
            ]
          }
        ]
      };

      axios.get.mockResolvedValue({ data: customerWithLongMaterial });

      const { container } = await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByText('Kitchen Remodel')).toBeInTheDocument();
      });

      const root = container.firstChild;
      expect(root.className).toContain('max-w-6xl');
      expect(root.className).toContain('mx-auto');
      expect(root.className).toMatch(/min-w-0/);

      const list = screen.getByTestId('materials-list');
      expect(list.className).not.toMatch(/overflow-x-auto/);
      expect(screen.queryByTestId('materials-table-wrapper')).not.toBeInTheDocument();
    });

    test('should apply markup percent into total material cost', async () => {
      const customerWithMarkup = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            materials: [
              // (100 + 10%) * quantity 2 = 220
              { _id: 'm1', item: 'Lumber', quantity: 2, cost: 100, markup: 10 }
            ]
          }
        ]
      };

      axios.get.mockResolvedValue({ data: customerWithMarkup });
      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByText('Kitchen Remodel')).toBeInTheDocument();
      });

      expect(screen.getAllByText('$220.00').length).toBeGreaterThan(0);
      expect(screen.getByText('10%')).toBeInTheDocument();
    });

    test('separates bid worksheet from materials used', async () => {
      const customerWithBoth = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            bidAmount: 2500,
            bidMaterials: [{ _id: 'b1', item: 'Quoted camera', quantity: 3, estimate: 200 }],
            materials: [{ _id: 'm1', item: 'Cable used', quantity: 1, cost: 40, markup: 0 }],
          },
        ],
      };
      axios.get.mockResolvedValue({ data: customerWithBoth });
      axios.post.mockResolvedValue({ data: [] });

      await renderWithRouter();

      expect(await screen.findByRole('heading', { name: 'Bid worksheet' })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Materials used' })).toBeInTheDocument();
      expect(screen.getByText('Quoted camera')).toBeInTheDocument();
      expect(screen.getByText('Cable used')).toBeInTheDocument();
      expect(screen.getByText(/does not affect Job Profit/i)).toBeInTheDocument();

      window.confirm = jest.fn(() => true);

      await userEvent.type(screen.getByLabelText('Worksheet item'), 'Panel');
      await userEvent.type(screen.getByLabelText('Worksheet quantity'), '1');
      await userEvent.type(screen.getByLabelText('Estimate ($)'), '80');
      await userEvent.type(screen.getByLabelText('ADI part number'), '3W-MX922');
      await userEvent.click(screen.getAllByRole('button', { name: /add to bid worksheet/i }).find((button) => !button.hasAttribute('aria-expanded')));

      await waitFor(() => {
        expect(axios.post).toHaveBeenCalledWith(
          expect.stringContaining('/bid-materials'),
          expect.objectContaining({ item: 'Panel', quantity: 1, estimate: 80, sku: '3W-MX922' }),
          expect.any(Object)
        );
      });

      await userEvent.click(screen.getByRole('button', { name: /copy bid worksheet to materials used/i }));
      await waitFor(() => {
        expect(axios.post).toHaveBeenCalledWith(
          expect.stringContaining('/bid-materials/copy-to-job'),
          expect.any(Object),
          expect.any(Object)
        );
      });
    });

    test('edits a bid worksheet line', async () => {
      const customerWithWorksheet = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            bidMaterials: [{ _id: 'b1', item: 'Quoted camera', quantity: 3, estimate: 200 }],
          },
        ],
      };
      axios.get.mockResolvedValue({ data: customerWithWorksheet });
      axios.put.mockResolvedValue({ data: { msg: 'Bid worksheet line updated' } });

      await renderWithRouter();

      const list = await screen.findByTestId('bid-worksheet-list');
      await userEvent.click(within(list).getByRole('button', { name: 'Edit' }));

      const item = screen.getByLabelText('Edit worksheet item');
      const quantity = screen.getByLabelText('Edit worksheet quantity');
      const estimate = screen.getByLabelText('Edit worksheet estimate');
      await userEvent.clear(item);
      await userEvent.type(item, 'Door contact');
      await userEvent.clear(quantity);
      await userEvent.type(quantity, '4');
      await userEvent.clear(estimate);
      await userEvent.type(estimate, '15');
      await userEvent.click(screen.getByRole('button', { name: 'Save worksheet line' }));

      await waitFor(() => {
        expect(axios.put).toHaveBeenCalledWith(
          expect.stringContaining('/bid-materials/b1'),
          expect.objectContaining({ item: 'Door contact', quantity: 4, estimate: 15 }),
          expect.any(Object)
        );
      });
    });

    test('checks ADI price and stock for a bid worksheet part without placing an order', async () => {
      const customerWithWorksheet = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            bidAmount: 2500,
            bidMaterials: [{ _id: 'b1', item: 'Quoted camera', sku: 'MX922 | 3W-MX922', quantity: 3, estimate: 200 }],
          },
        ],
      };
      const pricedLine = {
        _id: 'b1',
        item: 'Quoted camera',
        sku: '3W-MX922',
        quantity: 3,
        estimate: 28,
        adiQuote: {
          itemNumber: '3W-MX922',
          itemPrice: '28.00',
          allowedToBuy: 'Y',
          nationalInventory: '12',
        },
      };
      let customerGets = 0;
      axios.get.mockImplementation((url) => {
        const value = String(url);
        if (value.includes('/api/suppliers')) {
          return Promise.resolve({
            data: { suppliers: [{ name: 'ADI', adiAccount: { customerNumber: '451278', customerSuffix: '000' } }] },
          });
        }
        if (value.includes('/api/customers/')) {
          customerGets += 1;
          const bidMaterials = customerGets > 1 ? [pricedLine] : customerWithWorksheet.projects[0].bidMaterials;
          return Promise.resolve({
            data: {
              ...customerWithWorksheet,
              projects: [{ ...customerWithWorksheet.projects[0], bidMaterials }],
            },
          });
        }
        return Promise.resolve({ data: [] });
      });
      axios.post.mockImplementation((url) => {
        if (String(url).includes('/price-inventory')) {
          return Promise.resolve({
            data: {
              ItemList: [{
                ItemNumber: '3W-MX922',
                ItemPrice: '28.00',
                AllowedToBuy: 'Y',
                NationalInventory: '12',
              }],
            },
          });
        }
        return Promise.resolve({ data: {} });
      });
      axios.put.mockResolvedValue({ data: { msg: 'Bid worksheet line updated' } });

      await renderWithRouter();

      expect(await screen.findByText('ADI part 3W-MX922')).toBeInTheDocument();
      await userEvent.click(await screen.findByRole('button', { name: 'Check price' }));

      await waitFor(() => {
        expect(axios.post).toHaveBeenCalledWith(
          expect.stringContaining('/api/suppliers/adi/price-inventory'),
          expect.objectContaining({
            customerNumber: '451278',
            itemList: [{ ItemNumber: '3W-MX922', Quantity: 3 }],
          }),
          expect.any(Object)
        );
      });
      expect(axios.post).not.toHaveBeenCalledWith(
        expect.stringContaining('/order-generation'),
        expect.anything(),
        expect.anything()
      );
      await waitFor(() => {
        expect(axios.put).toHaveBeenCalledWith(
          expect.stringContaining('/bid-materials/b1'),
          expect.objectContaining({
            sku: '3W-MX922',
            estimate: 28,
            adiQuote: expect.objectContaining({
              itemPrice: '28.00',
              nationalInventory: '12',
              allowedToBuy: 'Y',
            }),
          }),
          expect.any(Object)
        );
      });
      expect(await screen.findByText(/ADI stock 12/)).toBeInTheDocument();
      expect(screen.getByText(/Can buy Yes/)).toBeInTheDocument();
    });

    test('shows Check price on every worksheet line and wraps a long description beside the buttons', async () => {
      const longItem = 'Glassbreak sensor for the front hallway door that should stay left of the buttons';
      const customerWithWorksheet = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            bidMaterials: [
              { _id: 'b1', item: longItem, quantity: 1, estimate: 10 },
              { _id: 'b2', item: 'Panel', sku: 'PNL-1', quantity: 1, estimate: 12 },
            ],
          },
        ],
      };
      axios.get.mockImplementation((url) => {
        if (String(url).includes('/api/suppliers')) {
          return Promise.resolve({
            data: { suppliers: [{ name: 'ADI', adiAccount: { customerNumber: '451278', customerSuffix: '000' } }] },
          });
        }
        if (String(url).includes('/api/customers/')) {
          return Promise.resolve({ data: customerWithWorksheet });
        }
        return Promise.resolve({ data: [] });
      });
      window.alert = jest.fn();

      await renderWithRouter();

      const list = await screen.findByTestId('bid-worksheet-list');
      const glassbreak = within(list).getByTestId('bid-worksheet-line-b1');
      const panel = within(list).getByTestId('bid-worksheet-line-b2');
      expect(within(glassbreak).getByRole('button', { name: 'Check price' })).toBeInTheDocument();
      expect(within(panel).getByRole('button', { name: 'Check price' })).toBeInTheDocument();

      const row = within(glassbreak).getByTestId('bid-line-row');
      const description = within(glassbreak).getByTestId('bid-line-text');
      const actions = within(glassbreak).getByTestId('bid-line-actions');
      expect(row.className).not.toContain('flex-wrap');
      expect(description.className).toContain('break-words');
      expect(actions.className).toContain('shrink-0');
      expect(description.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

      await userEvent.click(within(glassbreak).getByRole('button', { name: 'Check price' }));
      expect(window.alert).toHaveBeenCalledWith('Add an ADI part number before checking price.');
      expect(axios.post).not.toHaveBeenCalled();
    });

    test('sends one bid worksheet line to inventory', async () => {
      const customerWithWorksheet = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            bidMaterials: [
              { _id: 'b1', item: 'Glassbreak', sku: 'Q9-IQRPG', quantity: 2, estimate: 40 },
              { _id: 'b2', item: 'Panel', sku: 'PNL-1', quantity: 1, estimate: 10 },
            ],
          },
        ],
      };
      axios.get.mockResolvedValue({ data: customerWithWorksheet });
      axios.post.mockResolvedValue({
        data: { createdCount: 1, updatedCount: 0, createdParts: ['Q9-IQRPG'], updatedParts: [] },
      });

      await renderWithRouter();

      const list = await screen.findByTestId('bid-worksheet-list');
      const glassbreak = within(list).getByTestId('bid-worksheet-line-b1');
      const lineButtons = ['Edit', 'Check price', 'Send to Inventory', 'Delete'].map((name) => (
        within(glassbreak).getByRole('button', { name })
      ));
      lineButtons.forEach((button) => {
        expect(button.className).toContain('btn-row');
        expect(button.className).not.toContain('py-1');
        expect(button.className).not.toContain('btn-staff');
      });
      expect(lineButtons[0].className).toContain('btn-row-secondary');
      expect(lineButtons[1].className).toContain('btn-row-accent');
      expect(lineButtons[2].className).toContain('btn-row-staff');
      expect(lineButtons[3].className).toContain('btn-row-danger');
      const sendLine = lineButtons[2];
      await userEvent.click(sendLine);

      await waitFor(() => {
        expect(axios.post).toHaveBeenCalledWith(
          expect.stringContaining('/bid-materials/send-to-inventory'),
          { lineIds: ['b1'] },
          expect.any(Object)
        );
      });
      const partLink = within(glassbreak).getByRole('link', { name: 'Q9-IQRPG' });
      expect(partLink).toHaveAttribute('href', '/inventory?search=Q9-IQRPG');
      expect(partLink.className).toContain('text-blue-700');
      expect(partLink.className).not.toContain('text-green-700');
    });

    test('sends the whole worksheet from beside add, and confirms before overwrite', async () => {
      const customerWithWorksheet = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            bidMaterials: [
              { _id: 'b1', item: 'Glassbreak', sku: 'Q9-IQRPG', quantity: 2, estimate: 40 },
            ],
          },
        ],
      };
      axios.get.mockResolvedValue({ data: customerWithWorksheet });
      axios.post
        .mockRejectedValueOnce({
          response: {
            status: 409,
            data: {
              msg: 'Q9-IQRPG already exists in inventory. Overwrite it, or cancel.',
              conflicts: [{ partNumber: 'Q9-IQRPG', name: 'Glassbreak' }],
            },
          },
        })
        .mockResolvedValueOnce({ data: { createdCount: 0, updatedCount: 1 } });
      window.confirm = jest.fn(() => true);

      await renderWithRouter();

      const sendWorksheet = await screen.findByRole('button', { name: 'Send worksheet to inventory' });
      expect(sendWorksheet.className).toContain('btn-row');
      expect(sendWorksheet.className).toContain('btn-row-staff');
      expect(sendWorksheet.className).not.toContain('btn-staff');
      await userEvent.click(sendWorksheet);

      await waitFor(() => {
        expect(window.confirm).toHaveBeenCalledWith(
          'Q9-IQRPG already exists in inventory. Overwrite it, or cancel.'
        );
      });
      await waitFor(() => {
        expect(axios.post).toHaveBeenLastCalledWith(
          expect.stringContaining('/bid-materials/send-to-inventory'),
          { overwrite: true },
          expect.any(Object)
        );
      });
    });

    test('leaves inventory unchanged when overwrite is cancelled', async () => {
      const customerWithWorksheet = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            bidMaterials: [
              { _id: 'b1', item: 'Glassbreak', sku: 'Q9-IQRPG', quantity: 2, estimate: 40 },
            ],
          },
        ],
      };
      axios.get.mockResolvedValue({ data: customerWithWorksheet });
      axios.post.mockRejectedValue({
        response: {
          status: 409,
          data: {
            msg: 'Q9-IQRPG already exists in inventory. Overwrite it, or cancel.',
            conflicts: [{ partNumber: 'Q9-IQRPG', name: 'Glassbreak' }],
          },
        },
      });
      window.confirm = jest.fn(() => false);

      await renderWithRouter();
      await userEvent.click(await screen.findByRole('button', { name: 'Send to Inventory' }));

      await waitFor(() => {
        expect(window.confirm).toHaveBeenCalled();
      });
      expect(axios.post).toHaveBeenCalledTimes(1);
      const partLink = screen.getByRole('link', { name: 'Q9-IQRPG' });
      expect(partLink.className).toContain('text-green-700');
    });

    test('links an existing inventory part in blue after refresh', async () => {
      const customerWithWorksheet = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            bidMaterials: [
              { _id: 'b1', item: 'Glassbreak', sku: 'Q9-IQRPG', quantity: 2, estimate: 40 },
            ],
          },
        ],
      };
      axios.get.mockImplementation((url) => {
        if (String(url).includes('/api/inventory')) {
          return Promise.resolve({ data: [{ supplierPartNumber: 'Q9-IQRPG', sku: 'BAR-1', name: 'Glassbreak' }] });
        }
        if (String(url).includes('/api/customers/')) {
          return Promise.resolve({ data: customerWithWorksheet });
        }
        return Promise.resolve({ data: [] });
      });

      await renderWithRouter();

      const partLink = await screen.findByRole('link', { name: 'Q9-IQRPG' });
      expect(partLink.className).toContain('text-blue-700');
      expect(partLink.className).not.toContain('text-green-700');
    });

    test('reorders bid worksheet lines by drag and drop', async () => {
      const customerWithWorksheet = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            bidMaterials: [
              { _id: 'b1', item: 'Camera', quantity: 1, estimate: 10 },
              { _id: 'b2', item: 'Panel', quantity: 2, estimate: 20 },
            ],
          },
        ],
      };
      let customerGets = 0;
      axios.get.mockImplementation((url) => {
        if (String(url).includes('/api/customers/')) {
          customerGets += 1;
          if (customerGets > 1) return new Promise(() => {});
          return Promise.resolve({ data: customerWithWorksheet });
        }
        return Promise.resolve({ data: [] });
      });
      axios.post.mockResolvedValue({ data: [] });

      await renderWithRouter();

      const camera = await screen.findByTestId('bid-worksheet-line-b1');
      const panel = screen.getByTestId('bid-worksheet-line-b2');
      const stored = {};
      const dataTransfer = {
        setData(type, value) { stored[type] = value; },
        getData(type) { return stored[type] || ''; },
        effectAllowed: 'move',
        dropEffect: 'move',
      };

      fireEvent.dragStart(camera, { dataTransfer });
      fireEvent.dragOver(panel, { dataTransfer });
      fireEvent.drop(panel, { dataTransfer });

      await waitFor(() => {
        const rows = screen.getAllByTestId(/bid-worksheet-line-/);
        expect(rows[0]).toHaveTextContent('Panel');
        expect(rows[1]).toHaveTextContent('Camera');
      });
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining('/bid-materials/reorder'),
        { orderedIds: ['b2', 'b1'] },
        expect.any(Object)
      );
    });

    test('bid pdf lists worksheet items, not job materials used', async () => {
      const customerWithBoth = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            bidAmount: 2500,
            bidMaterials: [{ _id: 'b1', item: 'Quoted camera', quantity: 3, estimate: 200 }],
            materials: [{ _id: 'm1', item: 'Cable used on site', quantity: 1, cost: 40, markup: 0 }],
          },
        ],
      };
      axios.get.mockResolvedValue({ data: customerWithBoth });
      await renderWithRouter();

      await userEvent.click(await screen.findByRole('button', { name: /^generate bid$/i }));
      await waitFor(() => expect(jsPDF).toHaveBeenCalled());

      expect(
        mockPdfDoc.text.mock.calls.some(
          ([line]) => typeof line === 'string' && line.includes('Quoted camera')
        )
      ).toBe(true);
      expect(
        mockPdfDoc.text.mock.calls.some(
          ([line]) => typeof line === 'string' && line.includes('Cable used on site')
        )
      ).toBe(false);
    });

    test('bid pdf includes the ADI part number', async () => {
      const customerWithPart = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            bidAmount: 2500,
            bidMaterials: [{ _id: 'b1', item: 'Quoted camera', sku: 'MX922 | 3W-MX922', quantity: 3, estimate: 200 }],
          },
        ],
      };
      axios.get.mockResolvedValue({ data: customerWithPart });
      await renderWithRouter();

      await userEvent.click(await screen.findByRole('button', { name: /^generate bid$/i }));
      await waitFor(() => expect(jsPDF).toHaveBeenCalled());

      expect(
        mockPdfDoc.text.mock.calls.some(
          ([line]) => typeof line === 'string' && line.includes('3W-MX922')
        )
      ).toBe(true);
    });

    test('should show generate bid for labor-only jobs with no materials', async () => {
      axios.get.mockResolvedValue({ data: mockCustomer });
      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /^generate bid$/i })).toBeInTheDocument();
      });
      expect(screen.getByRole('button', { name: /generate invoice/i })).toBeInTheDocument();
    });

    test('bid pdf uses bid amount as the quote, not material cost', async () => {
      const laborOnlyBid = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            bidAmount: 2500,
            billAmount: 7400,
            materials: [{ _id: 'm1', item: 'Panel', quantity: 1, cost: 220, markup: 0 }],
          },
        ],
      };

      axios.get.mockResolvedValue({ data: laborOnlyBid });
      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /^generate bid$/i })).toBeInTheDocument();
      });

      await userEvent.click(screen.getByRole('button', { name: /^generate bid$/i }));
      await waitFor(() => {
        expect(jsPDF).toHaveBeenCalled();
      });

      expect(
        mockPdfDoc.text.mock.calls.some(
          ([line]) => typeof line === 'string' && line.includes('Bid Amount: $2500.00')
        )
      ).toBe(true);
      expect(
        mockPdfDoc.text.mock.calls.some(
          ([line]) => typeof line === 'string' && line.includes('Total Material Cost:')
        )
      ).toBe(false);
    });

    test('should show generate bid button near total material cost', async () => {
      const customerWithMarkup = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            materials: [
              { _id: 'm1', item: 'Lumber', quantity: 2, cost: 100, markup: 10 }
            ]
          }
        ]
      };

      axios.get.mockResolvedValue({ data: customerWithMarkup });
      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /^generate bid$/i })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /regenerate bid/i })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /generate invoice/i })).toBeInTheDocument();
        expect(screen.getByLabelText(/include monitoring agreement/i)).toBeInTheDocument();
      });
    });

    test('should generate invoice pdf with original total, paid to date, and remaining', async () => {
      const customerWithMaterials = {
        ...mockCustomer,
        phone: '555-123-4567',
        address: '123 Main St',
        projects: [
          {
            ...mockCustomer.projects[0],
            description: 'Complete kitchen renovation',
            taxRate: 10,
            paidToDate: 22,
            notes: [{ text: 'Last quote number issued: 1026' }],
            materials: [
              { _id: 'm1', item: 'Lumber', quantity: 2, cost: 100, markup: 10 }
            ]
          }
        ]
      };

      axios.get.mockResolvedValue({ data: customerWithMaterials });
      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /generate invoice/i })).toBeInTheDocument();
      });

      await userEvent.click(screen.getByRole('button', { name: /generate invoice/i }));

      await waitFor(() => {
        expect(jsPDF).toHaveBeenCalled();
        expect(global.URL.createObjectURL).toHaveBeenCalled();
        expect(window.open).toHaveBeenCalledWith('blob:bid-pdf-url', '_blank');
      });

      const invoiceTitleCall = mockPdfDoc.text.mock.calls.find(
        ([line]) => typeof line === 'string' && line.startsWith('Invoice:')
      );
      expect(invoiceTitleCall[0]).toContain('John Doe');

      const invoiceMetaCall = mockPdfDoc.text.mock.calls.find(
        ([line]) => typeof line === 'string' && line.includes('Invoice #:')
      );
      expect(invoiceMetaCall[0]).toMatch(/Date:\s*\d{1,2}\/\d{1,2}\/\d{4}/);
      expect(invoiceMetaCall[0]).toContain('Invoice #: 1026');

      const originalTotalCall = mockPdfDoc.text.mock.calls.find(
        ([line]) => typeof line === 'string' && line.includes('Original Total:')
      );
      expect(originalTotalCall[0]).toContain('$242.00');

      const salesTaxCall = mockPdfDoc.text.mock.calls.find(
        ([line]) => typeof line === 'string' && line.includes('Sales Tax')
      );
      expect(salesTaxCall[0]).toContain('$22.00');

      const paidToDateCall = mockPdfDoc.text.mock.calls.find(
        ([line]) => typeof line === 'string' && line.includes('Paid to Date:')
      );
      expect(paidToDateCall[0]).toContain('$22.00');

      const totalRemainingCall = mockPdfDoc.text.mock.calls.find(
        ([line]) => typeof line === 'string' && line.includes('Total Remaining:')
      );
      expect(totalRemainingCall[0]).toContain('$220.00');

      expect(
        mockPdfDoc.text.mock.calls.some(
          ([line]) => typeof line === 'string' && line.includes('Invoice Line Items')
        )
      ).toBe(false);
    });

    test('should exclude non-taxable items from sales tax in invoice', async () => {
      const customerWithMaterials = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            taxRate: 10,
            paidToDate: 0,
            notes: [{ text: 'Last quote number issued: 1026' }],
            materials: [
              { _id: 'm1', item: 'Device', quantity: 1, cost: 100, markup: 0, taxable: true },
              { _id: 'm2', item: 'Labor', quantity: 1, cost: 100, markup: 0, taxable: false }
            ]
          }
        ]
      };

      axios.get.mockResolvedValue({ data: customerWithMaterials });
      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /generate invoice/i })).toBeInTheDocument();
      });

      await userEvent.click(screen.getByRole('button', { name: /generate invoice/i }));

      await waitFor(() => {
        expect(jsPDF).toHaveBeenCalled();
      });

      const salesTaxCall = mockPdfDoc.text.mock.calls.find(
        ([line]) => typeof line === 'string' && line.includes('Sales Tax')
      );
      expect(salesTaxCall[0]).toContain('$10.00');
    });

    test('should use mobile-safe wrapping layout for key project controls', async () => {
      const customerWithMaterials = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            materials: [{ _id: 'm1', item: 'Panel', quantity: 1, cost: 100, markup: 0 }]
          }
        ]
      };
      axios.get.mockResolvedValue({ data: customerWithMaterials });
      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByTestId('project-top-actions')).toBeInTheDocument();
      });

      expect(screen.getByRole('link', { name: 'Back to Customers' })).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Dashboard' })).not.toBeInTheDocument();
      expect(screen.getByTestId('bid-form-row').className).toContain('flex-col');
      expect(screen.getByTestId('bill-form-row').className).toContain('flex-col');
      expect(screen.getByTestId('schedule-form-row').className).toContain('flex-col');
      expect(screen.getByTestId('materials-total-controls').className).toContain('flex-wrap');
    });

    test('should render material line cards on all viewport sizes', async () => {
      const customerWithMaterials = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            materials: [{ _id: 'm1', item: 'Panel', quantity: 2, cost: 150, markup: 10 }]
          }
        ]
      };
      axios.get.mockResolvedValue({ data: customerWithMaterials });
      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByTestId('materials-list')).toBeInTheDocument();
      });

      expect(screen.queryByTestId('materials-table-wrapper')).not.toBeInTheDocument();
      expect(screen.getByText('Panel')).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: /edit/i }).length).toBeGreaterThan(0);
    });

    test('should generate and open bid pdf from project information', async () => {
      const customerWithMaterials = {
        ...mockCustomer,
        phone: '555-123-4567',
        address: '123 Main St',
        projects: [
          {
            ...mockCustomer.projects[0],
            description: 'Complete kitchen renovation',
            materials: [
              { _id: 'm1', item: 'Lumber', quantity: 2, cost: 100, markup: 10 }
            ]
          }
        ]
      };

      axios.get.mockResolvedValue({ data: customerWithMaterials });
      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /^generate bid$/i })).toBeInTheDocument();
      });

      await userEvent.click(screen.getByRole('button', { name: /^generate bid$/i }));

      await waitFor(() => {
        expect(jsPDF).toHaveBeenCalled();
        expect(global.URL.createObjectURL).toHaveBeenCalled();
        expect(window.open).toHaveBeenCalledWith('blob:bid-pdf-url', '_blank');
      });
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining('/api/customers/cust123/projects/proj456/notes'),
        expect.objectContaining({
          text: expect.stringContaining('Last quote number issued: 1000')
        }),
        expect.any(Object)
      );

      const bidTitleCall = mockPdfDoc.text.mock.calls.find(
        ([line]) => typeof line === 'string' && line.startsWith('Bid:')
      );
      expect(bidTitleCall[0]).toContain('John Doe');
      const projectCall = mockPdfDoc.text.mock.calls.find(
        ([line]) => typeof line === 'string' && line.startsWith('Project:')
      );
      expect(projectCall[0]).toContain('Kitchen Remodel');

      const quoteMetaCall = mockPdfDoc.text.mock.calls.find(
        ([line]) => typeof line === 'string' && line.includes('Quote #:')
      );
      expect(quoteMetaCall[0]).toMatch(/Date:\s*\d{1,2}\/\d{1,2}\/\d{4}/);
      expect(quoteMetaCall[0]).toContain('Quote #: 1000');
      expect(quoteMetaCall[0]).toContain('Valid for 30 days');

      const whatsIncludedTitle = mockPdfDoc.text.mock.calls.find(
        ([line]) => typeof line === 'string' && line === "What's Included:"
      );
      expect(whatsIncludedTitle).toBeTruthy();
      expect(
        mockPdfDoc.text.mock.calls.some(
          ([line]) => typeof line === 'string' && line.includes('All equipment and materials')
        )
      ).toBe(true);

      const whatsNotIncludedTitle = mockPdfDoc.text.mock.calls.find(
        ([line]) => typeof line === 'string' && line === "What's Not Included:"
      );
      expect(whatsNotIncludedTitle).toBeTruthy();
      expect(
        mockPdfDoc.text.mock.calls.some(
          ([line]) => typeof line === 'string' && line.includes('Monitoring (separate contract, ~$35 /month)')
        )
      ).toBe(true);

      const paymentTermsTitle = mockPdfDoc.text.mock.calls.find(
        ([line]) => typeof line === 'string' && line === 'Payment Terms:'
      );
      expect(paymentTermsTitle).toBeTruthy();
      const acceptedTitle = mockPdfDoc.text.mock.calls.find(
        ([line]) => typeof line === 'string' && line === 'Accepted & Agreed:'
      );
      expect(acceptedTitle).toBeTruthy();
      const clarificationsTitle = mockPdfDoc.text.mock.calls.find(
        ([line]) => typeof line === 'string' && line === 'Clarifications & Project Assumptions:'
      );
      expect(clarificationsTitle).toBeTruthy();
      const sectionOrder = mockPdfDoc.text.mock.calls
        .map(([line]) => line)
        .filter((line) => typeof line === 'string');
      const clarificationsIdx = sectionOrder.indexOf('Clarifications & Project Assumptions:');
      const nextStepsIdx = sectionOrder.indexOf('Next Steps:');
      const acceptedIdx = sectionOrder.indexOf('Accepted & Agreed:');
      expect(clarificationsIdx).toBeGreaterThan(-1);
      expect(nextStepsIdx).toBeGreaterThan(clarificationsIdx);
      expect(acceptedIdx).toBeGreaterThan(nextStepsIdx);
    });

    test('should render materials in Item/Description/Quantity table and wrap description', async () => {
      const customerWithLongMaterial = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            bidMaterials: [
              {
                _id: 'b1',
                item: 'Very long camera and wiring package description for rear parking lot and side doors',
                quantity: 12,
                estimate: 35,
              }
            ]
          }
        ]
      };

      axios.get.mockResolvedValue({ data: customerWithLongMaterial });
      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /^generate bid$/i })).toBeInTheDocument();
      });

      await userEvent.click(screen.getByRole('button', { name: /^generate bid$/i }));
      await waitFor(() => {
        expect(jsPDF).toHaveBeenCalled();
      });

      const itemHeader = mockPdfDoc.text.mock.calls.find(
        ([line]) => typeof line === 'string' && line === 'Item'
      );
      const descriptionHeader = mockPdfDoc.text.mock.calls.find(
        ([line]) => typeof line === 'string' && line === 'Description'
      );
      const quantityHeader = mockPdfDoc.text.mock.calls.find(
        ([line]) => typeof line === 'string' && line === 'Quantity'
      );
      expect(itemHeader).toBeTruthy();
      expect(descriptionHeader).toBeTruthy();
      expect(quantityHeader).toBeTruthy();

      expect(mockPdfDoc.splitTextToSize).toHaveBeenCalledWith(
        expect.stringContaining('Very long camera and wiring package description'),
        expect.any(Number)
      );
    });

    test('should include proposed system block on bid pdf when categories are selected', async () => {
      const customerWithEquip = {
        ...mockCustomer,
        phone: '555-123-4567',
        address: '123 Main St',
        projects: [
          {
            ...mockCustomer.projects[0],
            description: 'Security work',
            equipmentCategories: {
              burglarAlarm: true,
              fireAlarm: false,
              cctv: true,
              monitoring: false
            },
            materials: [{ _id: 'm1', item: 'Panel', quantity: 1, cost: 50, markup: 0 }]
          }
        ]
      };

      axios.get.mockResolvedValue({ data: customerWithEquip });
      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /^generate bid$/i })).toBeInTheDocument();
      });

      await userEvent.click(screen.getByRole('button', { name: /^generate bid$/i }));

      await waitFor(() => {
        expect(jsPDF).toHaveBeenCalled();
      });

      const proposedSystemTitleCall = mockPdfDoc.text.mock.calls.find(
        ([line]) => typeof line === 'string' && line === 'Proposed System:'
      );
      expect(proposedSystemTitleCall).toBeTruthy();

      const proposedSystemLineCall = mockPdfDoc.text.mock.calls.find(
        ([line]) =>
          typeof line === 'string' &&
          line.includes('Professional installation of a wireless/hardwired burglar alarm system') &&
          line.includes('a CCTV system including:')
      );
      expect(proposedSystemLineCall).toBeTruthy();
    });

    test('should place description above divider, with proposed system below divider and above materials', async () => {
      const customerWithEquip = {
        ...mockCustomer,
        phone: '555-123-4567',
        address: '123 Main St',
        projects: [
          {
            ...mockCustomer.projects[0],
            description: 'Security work',
            equipmentCategories: {
              burglarAlarm: true,
              fireAlarm: false,
              accessControl: false,
              cctv: true,
              monitoring: false
            },
            materials: [{ _id: 'm1', item: 'Panel', quantity: 1, cost: 50, markup: 0 }]
          }
        ]
      };

      axios.get.mockResolvedValue({ data: customerWithEquip });
      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /^generate bid$/i })).toBeInTheDocument();
      });

      await userEvent.click(screen.getByRole('button', { name: /^generate bid$/i }));
      await waitFor(() => {
        expect(jsPDF).toHaveBeenCalled();
      });

      const dividerCall = mockPdfDoc.line.mock.calls[0];
      const dividerY = dividerCall[1];

      const descriptionCall = mockPdfDoc.text.mock.calls.find(
        ([line]) => typeof line === 'string' && line.startsWith('Description:')
      );
      const proposedTitleCall = mockPdfDoc.text.mock.calls.find(
        ([line]) => typeof line === 'string' && line === 'Proposed System:'
      );
      const materialsCall = mockPdfDoc.text.mock.calls.find(
        ([line]) => typeof line === 'string' && line === 'Materials'
      );

      expect(descriptionCall[2]).toBeLessThan(dividerY);
      expect(proposedTitleCall[2]).toBeGreaterThan(dividerY);
      expect(materialsCall[2]).toBeGreaterThan(proposedTitleCall[2]);
    });

    test('should increment quote number on each generate bid', async () => {
      const customerWithMaterials = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            materials: [{ _id: 'm1', item: 'X', quantity: 1, cost: 1, markup: 0 }]
          }
        ]
      };

      axios.get.mockResolvedValue({ data: customerWithMaterials });
      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /^generate bid$/i })).toBeInTheDocument();
      });

      await userEvent.click(screen.getByRole('button', { name: /^generate bid$/i }));
      await waitFor(() => expect(jsPDF).toHaveBeenCalled());

      const firstQuote = mockPdfDoc.text.mock.calls.find(
        ([line]) => typeof line === 'string' && line.includes('Quote #:')
      );
      expect(firstQuote[0]).toContain('Quote #: 1000');

      mockPdfDoc.text.mockClear();
      jsPDF.mockClear();

      await userEvent.click(screen.getByRole('button', { name: /^generate bid$/i }));
      await waitFor(() => expect(jsPDF).toHaveBeenCalled());

      const secondQuote = mockPdfDoc.text.mock.calls.find(
        ([line]) => typeof line === 'string' && line.includes('Quote #:')
      );
      expect(secondQuote[0]).toContain('Quote #: 1001');
    });

    test('should regenerate bid with last quote number without incrementing', async () => {
      const customerWithMaterials = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            materials: [{ _id: 'm1', item: 'X', quantity: 1, cost: 1, markup: 0 }]
          }
        ]
      };

      axios.get.mockResolvedValue({ data: customerWithMaterials });
      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /^generate bid$/i })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /regenerate bid/i })).toBeInTheDocument();
      });

      await userEvent.click(screen.getByRole('button', { name: /^generate bid$/i }));
      await waitFor(() => expect(jsPDF).toHaveBeenCalled());
      expect(
        mockPdfDoc.text.mock.calls.find(
          ([line]) => typeof line === 'string' && line.includes('Quote #:')
        )[0]
      ).toContain('Quote #: 1000');
      const postCallsAfterGenerate = axios.post.mock.calls.length;

      mockPdfDoc.text.mockClear();
      jsPDF.mockClear();

      await userEvent.click(screen.getByRole('button', { name: /regenerate bid/i }));
      await waitFor(() => expect(jsPDF).toHaveBeenCalled());

      const regeneratedQuote = mockPdfDoc.text.mock.calls.find(
        ([line]) => typeof line === 'string' && line.includes('Quote #:')
      );
      expect(regeneratedQuote[0]).toContain('Quote #: 1000');
      expect(axios.post.mock.calls.length).toBe(postCallsAfterGenerate);
    });

    test('should regenerate bid using last quote number from notes', async () => {
      const customerWithQuoteNote = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            materials: [{ _id: 'm1', item: 'X', quantity: 1, cost: 1, markup: 0 }],
            notes: [
              { _id: 'n1', text: 'Random note' },
              { _id: 'n2', text: 'Last quote number issued: 1042' }
            ]
          }
        ]
      };

      axios.get.mockResolvedValue({ data: customerWithQuoteNote });
      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /regenerate bid/i })).toBeInTheDocument();
      });

      await userEvent.click(screen.getByRole('button', { name: /regenerate bid/i }));
      await waitFor(() => expect(jsPDF).toHaveBeenCalled());

      const regeneratedQuote = mockPdfDoc.text.mock.calls.find(
        ([line]) => typeof line === 'string' && line.includes('Quote #:')
      );
      expect(regeneratedQuote[0]).toContain('Quote #: 1042');
      expect(axios.post).not.toHaveBeenCalledWith(
        expect.stringContaining('/notes'),
        expect.objectContaining({ text: expect.stringContaining('Last quote number issued') }),
        expect.any(Object)
      );
    });

    test('should append monitoring agreement contract text when selected', async () => {
      const customerWithMaterials = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            materials: [{ _id: 'm1', item: 'X', quantity: 1, cost: 1, markup: 0 }]
          }
        ]
      };

      const agreementXml = `
        <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
          <w:body>
            <w:p><w:r><w:t>ALARM MONITORING SERVICES AGREEMENT</w:t></w:r></w:p>
            <w:p><w:r><w:t>Monitoring term is 36 months.</w:t></w:r></w:p>
          </w:body>
        </w:document>
      `;
      const zipped = zipSync({ 'word/document.xml': strToU8(agreementXml, true) });
      global.fetch.mockResolvedValue({
        ok: true,
        status: 200,
        arrayBuffer: async () => zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength)
      });

      axios.get.mockResolvedValue({ data: customerWithMaterials });
      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /^generate bid$/i })).toBeInTheDocument();
      });

      await userEvent.click(screen.getByLabelText(/include monitoring agreement/i));
      await userEvent.click(screen.getByRole('button', { name: /^generate bid$/i }));
      await waitFor(() => expect(jsPDF).toHaveBeenCalled());

      expect(global.fetch).toHaveBeenCalledWith('/ALARM MONITORING SERVICES AGREEMENT.docx');
      expect(mockPdfDoc.addPage).toHaveBeenCalled();
      expect(mockPdfDoc.rect).toHaveBeenCalled();
      expect(mockPdfDoc.line).toHaveBeenCalled();
      expect(
        mockPdfDoc.text.mock.calls.some(
          ([line]) => typeof line === 'string' && line === 'Monitoring Agreement Contract'
        )
      ).toBe(true);
      expect(
        mockPdfDoc.text.mock.calls.some(
          ([line]) => typeof line === 'string' && line === 'Attachment A'
        )
      ).toBe(true);
      expect(
        mockPdfDoc.text.mock.calls.some(
          ([line]) => typeof line === 'string' && line.includes('Attached to Bid')
        )
      ).toBe(true);
      expect(
        mockPdfDoc.text.mock.calls.some(
          ([line]) =>
            typeof line === 'string' &&
            line.includes('Monitoring term is 36 months.')
        )
      ).toBe(true);
    });

    test('should add branding image to bid pdf header', async () => {
      const customerWithMaterials = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            materials: [{ _id: 'm1', item: 'Lumber', quantity: 1, cost: 50, markup: 0 }]
          }
        ]
      };

      axios.get.mockResolvedValue({ data: customerWithMaterials });
      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /^generate bid$/i })).toBeInTheDocument();
      });

      global.Image = class {
        constructor() {
          this.naturalWidth = 200;
          this.naturalHeight = 200;
        }

        set src(_) {
          if (this.onload) this.onload();
        }
      };

      await userEvent.click(screen.getByRole('button', { name: /^generate bid$/i }));

      await waitFor(() => {
        expect(mockPdfDoc.addImage).toHaveBeenCalled();
      });
      const addImageArgs = mockPdfDoc.addImage.mock.calls[0];
      expect(addImageArgs[4]).toBeLessThanOrEqual(42);
      expect(addImageArgs[5]).toBeLessThanOrEqual(32);
    });

    test('should place project information below header image without overlap', async () => {
      const customerWithMaterials = {
        ...mockCustomer,
        phone: '555-111-2222',
        address: '123 Main St',
        projects: [
          {
            ...mockCustomer.projects[0],
            materials: [{ _id: 'm1', item: 'Panel', quantity: 1, cost: 100, markup: 0 }]
          }
        ]
      };

      axios.get.mockResolvedValue({ data: customerWithMaterials });
      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /^generate bid$/i })).toBeInTheDocument();
      });

      global.Image = class {
        constructor() {
          this.naturalWidth = 200;
          this.naturalHeight = 200;
        }

        set src(_) {
          if (this.onload) this.onload();
        }
      };

      await userEvent.click(screen.getByRole('button', { name: /^generate bid$/i }));

      const textLines = mockPdfDoc.text.mock.calls
        .map(([line]) => (typeof line === 'string' ? line : ''));
      expect(textLines).toContain('CHRISTIAN');
      expect(textLines).toContain('SECURITY');
      expect(textLines).toContain('SERVICES');

      const projectLineCall = mockPdfDoc.text.mock.calls.find(
        ([firstArg]) => typeof firstArg === 'string' && firstArg.startsWith('Project:')
      );
      expect(projectLineCall).toBeTruthy();
      expect(projectLineCall[2]).toBeGreaterThanOrEqual(50);
    });

    test('should include license and phone in bid pdf header text', async () => {
      const customerWithMaterials = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            materials: [{ _id: 'm1', item: 'Wire', quantity: 1, cost: 10, markup: 0 }]
          }
        ]
      };

      axios.get.mockResolvedValue({ data: customerWithMaterials });
      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /^generate bid$/i })).toBeInTheDocument();
      });

      global.Image = class {
        constructor() {
          this.naturalWidth = 200;
          this.naturalHeight = 200;
        }

        set src(_) {
          if (this.onload) this.onload();
        }
      };

      await userEvent.click(screen.getByRole('button', { name: /^generate bid$/i }));

      const licenseCall = mockPdfDoc.text.mock.calls.some(
        ([line]) => typeof line === 'string' && line.includes('2622')
      );
      const phoneCall = mockPdfDoc.text.mock.calls.some(
        ([line]) => typeof line === 'string' && line.includes('(931) 279-7879')
      );
      const retiredPhoneCall = mockPdfDoc.text.mock.calls.some(
        ([line]) => typeof line === 'string' && line.includes('801-851-0909')
      );
      expect(licenseCall).toBe(true);
      expect(phoneCall).toBe(true);
      expect(retiredPhoneCall).toBe(false);
    });

    test('should add a new pdf page when materials exceed page height', async () => {
      const manyMaterials = Array.from({ length: 65 }).map((_, i) => ({
        _id: `m${i + 1}`,
        item: `Material item ${i + 1} with longer description text for pagination test`,
        quantity: 1,
        cost: 10,
        markup: 0
      }));
      const customerWithManyMaterials = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            materials: manyMaterials
          }
        ]
      };

      axios.get.mockResolvedValue({ data: customerWithManyMaterials });
      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /^generate bid$/i })).toBeInTheDocument();
      });

      await userEvent.click(screen.getByRole('button', { name: /^generate bid$/i }));

      await waitFor(() => {
        expect(mockPdfDoc.addPage).toHaveBeenCalled();
      });
    }, 20000);
  });

  describe('Notes Management', () => {
    test('should edit a project note and persist changes', async () => {
      const customerWithNotes = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            notes: [{ _id: 'note1', text: 'Initial note text', addedAt: '2026-01-01T00:00:00.000Z' }]
          }
        ]
      };
      const customerAfterEdit = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            notes: [{ _id: 'note1', text: 'Updated note text', addedAt: '2026-01-01T00:00:00.000Z' }]
          }
        ]
      };

      axios.get.mockResolvedValueOnce({ data: customerWithNotes });
      axios.put.mockResolvedValueOnce({ data: { msg: 'Note updated' } });
      axios.get.mockResolvedValueOnce({ data: customerAfterEdit });

      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByText('Initial note text')).toBeInTheDocument();
      });

      await userEvent.click(screen.getByRole('button', { name: /edit note/i }));
      const editNoteInput = screen.getByLabelText(/edit note text/i);
      await userEvent.clear(editNoteInput);
      await userEvent.type(editNoteInput, 'Updated note text');
      await userEvent.click(screen.getByRole('button', { name: /save note/i }));

      await waitFor(() => {
        expect(axios.put).toHaveBeenCalledWith(
          expect.stringContaining('/api/customers/cust123/projects/proj456/notes/note1'),
          { text: 'Updated note text' },
          expect.any(Object)
        );
      });
    });

    test('should delete a project note', async () => {
      const customerWithNotes = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            notes: [{ _id: 'note1', text: 'Delete me', addedAt: '2026-01-01T00:00:00.000Z' }]
          }
        ]
      };
      const customerAfterDelete = {
        ...mockCustomer,
        projects: [
          {
            ...mockCustomer.projects[0],
            notes: []
          }
        ]
      };

      axios.get.mockResolvedValueOnce({ data: customerWithNotes });
      axios.delete.mockResolvedValueOnce({ data: { msg: 'Note deleted' } });
      axios.get.mockResolvedValueOnce({ data: customerAfterDelete });

      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByText('Delete me')).toBeInTheDocument();
      });

      await userEvent.click(screen.getByRole('button', { name: /delete note/i }));

      await waitFor(() => {
        expect(axios.delete).toHaveBeenCalledWith(
          expect.stringContaining('/api/customers/cust123/projects/proj456/notes/note1'),
          expect.any(Object)
        );
      });
    });
  });

  describe('Facebook Pixel ViewContent', () => {
    test('should fire fbq ViewContent when project details are displayed', async () => {
      const fbq = jest.fn();
      window.fbq = fbq;

      axios.get.mockResolvedValue({ data: mockCustomer });

      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByText('Kitchen Remodel')).toBeInTheDocument();
      });

      expect(fbq).toHaveBeenCalledWith('track', 'ViewContent', { value: 1 });

      delete window.fbq;
    });

    test('should not throw when fbq is undefined', async () => {
      delete window.fbq;
      axios.get.mockResolvedValue({ data: mockCustomer });

      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByText('Kitchen Remodel')).toBeInTheDocument();
      });
    });
  });

  describe('Navigation', () => {
    test('should have back to customers link', async () => {
      axios.get.mockResolvedValue({ data: mockCustomer });

      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByText(/back to customers/i)).toBeInTheDocument();
      });
    });
  });

  describe('Error Handling', () => {
    test('should handle network error', async () => {
      axios.get.mockRejectedValue(new Error('Network error'));

      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByText(/error/i)).toBeInTheDocument();
      });
    });

    test('should handle missing projects array', async () => {
      axios.get.mockResolvedValue({ data: { ...mockCustomer, projects: null } });

      await renderWithRouter();

      await waitFor(() => {
        expect(screen.getByText(/no projects/i)).toBeInTheDocument();
      });
    });
  });

  describe('Light ledger on the job', () => {
    test('shows work type and posts job hours', async () => {
      axios.get.mockResolvedValue({ data: mockCustomer });
      axios.post.mockResolvedValue({ data: { _id: 'lab1' } });

      await renderWithRouter();

      expect(await screen.findByTestId('project-work-type-display')).toHaveTextContent('Installation');
      expect(screen.getByRole('heading', { name: 'Job lines' })).toBeInTheDocument();
      expect(screen.getByTestId('job-lines-total')).toHaveTextContent('$0.00');
      expect(screen.getByText('Job hours')).toBeInTheDocument();
      expect(screen.getByText('Job expenses')).toBeInTheDocument();

      await userEvent.type(screen.getByLabelText('Hours'), '2');
      await userEvent.click(screen.getByRole('button', { name: 'Add hours' }));

      await waitFor(() => {
        expect(axios.post).toHaveBeenCalledWith(
          expect.stringContaining('/api/labor-entries'),
          expect.objectContaining({
            hours: 2,
            workType: 'install',
            customerId: 'cust123',
            projectId: 'proj456',
          }),
          expect.any(Object)
        );
      });
      const laborPost = axios.post.mock.calls.find((call) => String(call[0]).includes('/api/labor-entries'));
      expect(laborPost[1].hourlyCost).toBeUndefined();
    });

    test('posts a direct job expense', async () => {
      axios.get.mockResolvedValue({ data: mockCustomer });
      axios.post.mockResolvedValue({ data: { _id: 'exp1' } });

      await renderWithRouter();

      expect(await screen.findByText('Job expenses')).toBeInTheDocument();
      await userEvent.type(screen.getByLabelText('Amount'), '35');
      await userEvent.click(screen.getByRole('button', { name: 'Add expense' }));

      await waitFor(() => {
        expect(axios.post).toHaveBeenCalledWith(
          expect.stringContaining('/api/expenses'),
          expect.objectContaining({
            amount: 35,
            costCenterCode: 'FUEL',
            customerId: 'cust123',
            projectId: 'proj456',
          }),
          expect.any(Object)
        );
      });
    });

    test('explains pay rate and the customer labor rate are different', async () => {
      axios.get.mockResolvedValue({ data: mockCustomer });
      await renderWithRouter();

      expect(await screen.findByLabelText('Customer labor rate')).toBeInTheDocument();
      expect(screen.getByTestId('job-hours-hourly-cost-help')).toHaveTextContent(/pay rate/i);
      expect(screen.getByTestId('job-hours-hourly-cost-help')).toHaveTextContent(/customer labor rate/i);
      expect(screen.getByTestId('job-hours-hourly-cost-help')).toHaveTextContent(/warranty is not billed/i);
    });

    test('edits a job expense and reloads the list', async () => {
      const original = {
        _id: 'exp1',
        amount: 35,
        costCenterCode: 'FUEL',
        payee: 'Shell',
        description: 'Gas',
        date: '2026-09-11',
      };
      let expenses = [original];
      axios.get.mockImplementation((url) => {
        const path = String(url);
        if (path.includes('/expenses')) return Promise.resolve({ data: expenses });
        if (path.includes('/labor-entries')) return Promise.resolve({ data: [] });
        return Promise.resolve({ data: mockCustomer });
      });
      axios.put.mockImplementation(async (_url, body) => {
        expenses = [{ ...original, ...body, amount: body.amount, payee: body.payee }];
        return { data: expenses[0] };
      });

      await renderWithRouter();

      expect((await screen.findAllByText(/\$35\.00/)).length).toBeGreaterThan(0);
      await userEvent.click(screen.getByTestId('edit-job-expense-exp1'));

      const amountInput = screen.getByLabelText(/edit amount/i);
      await userEvent.clear(amountInput);
      await userEvent.type(amountInput, '42');
      const payeeInput = screen.getByLabelText(/edit payee/i);
      await userEvent.clear(payeeInput);
      await userEvent.type(payeeInput, 'BP');
      await userEvent.click(screen.getByRole('button', { name: /^save$/i }));

      await waitFor(() => {
        expect(axios.put).toHaveBeenCalledWith(
          expect.stringContaining('/api/expenses/exp1'),
          expect.objectContaining({ amount: 42, payee: 'BP' }),
          expect.any(Object)
        );
      });
      expect((await screen.findAllByText(/\$42\.00/)).length).toBeGreaterThan(0);
      expect(screen.getByText(/BP/)).toBeInTheDocument();
    });

    test('confirms and deletes a job expense then reloads the list', async () => {
      window.confirm = jest.fn(() => true);
      let expenses = [{
        _id: 'exp1',
        amount: 35,
        costCenterCode: 'FUEL',
        payee: 'Shell',
        date: '2026-09-11',
      }];
      axios.get.mockImplementation((url) => {
        const path = String(url);
        if (path.includes('/expenses')) return Promise.resolve({ data: expenses });
        if (path.includes('/labor-entries')) return Promise.resolve({ data: [] });
        return Promise.resolve({ data: mockCustomer });
      });
      axios.delete.mockImplementation(async () => {
        expenses = [];
        return { data: { msg: 'Expense deleted' } };
      });

      await renderWithRouter();

      expect(await screen.findByText(/Shell/)).toBeInTheDocument();
      await userEvent.click(screen.getByTestId('delete-job-expense-exp1'));

      expect(window.confirm).toHaveBeenCalledWith(expect.stringMatching(/delete this expense/i));
      await waitFor(() => {
        expect(axios.delete).toHaveBeenCalledWith(
          expect.stringContaining('/api/expenses/exp1'),
          expect.any(Object)
        );
      });
      expect(await screen.findByText(/no job expenses yet/i)).toBeInTheDocument();
    });

    test('edits job hours and reloads the list', async () => {
      const original = {
        _id: 'lab1',
        hours: 2,
        hourlyCost: 50,
        workType: 'install',
        notes: 'Panel',
        date: '2026-09-12',
      };
      let labor = [original];
      axios.get.mockImplementation((url) => {
        const path = String(url);
        if (path.includes('/expenses')) return Promise.resolve({ data: [] });
        if (path.includes('/labor-entries')) return Promise.resolve({ data: labor });
        return Promise.resolve({ data: mockCustomer });
      });
      axios.put.mockImplementation(async (_url, body) => {
        labor = [{ ...original, ...body }];
        return { data: labor[0] };
      });

      await renderWithRouter();

      expect(await screen.findByText(/2 hrs/)).toBeInTheDocument();
      await userEvent.click(screen.getByTestId('edit-job-labor-lab1'));

      const hoursInput = screen.getByLabelText(/edit hours/i);
      await userEvent.clear(hoursInput);
      await userEvent.type(hoursInput, '3.5');
      await userEvent.click(screen.getByRole('button', { name: /^save$/i }));

      await waitFor(() => {
        expect(axios.put).toHaveBeenCalledWith(
          expect.stringContaining('/api/labor-entries/lab1'),
          expect.objectContaining({ hours: 3.5 }),
          expect.any(Object)
        );
      });
      const laborPut = axios.put.mock.calls.find((call) => String(call[0]).includes('/api/labor-entries/lab1'));
      expect(laborPut[1].hourlyCost).toBeUndefined();
      expect(await screen.findByText(/3\.5 hrs/)).toBeInTheDocument();
      expect(screen.getByText(/\$50\.00\/hr/)).toBeInTheDocument();
    });

    test('confirms and deletes job hours then reloads the list', async () => {
      window.confirm = jest.fn(() => true);
      let labor = [{
        _id: 'lab1',
        hours: 2,
        hourlyCost: 50,
        workType: 'install',
        date: '2026-09-12',
      }];
      axios.get.mockImplementation((url) => {
        const path = String(url);
        if (path.includes('/expenses')) return Promise.resolve({ data: [] });
        if (path.includes('/labor-entries')) return Promise.resolve({ data: labor });
        return Promise.resolve({ data: mockCustomer });
      });
      axios.delete.mockImplementation(async () => {
        labor = [];
        return { data: { msg: 'Labor entry deleted' } };
      });

      await renderWithRouter();

      expect(await screen.findByText(/2 hrs/)).toBeInTheDocument();
      await userEvent.click(screen.getByTestId('delete-job-labor-lab1'));

      expect(window.confirm).toHaveBeenCalledWith(expect.stringMatching(/delete this (hours|hour|labor)/i));
      await waitFor(() => {
        expect(axios.delete).toHaveBeenCalledWith(
          expect.stringContaining('/api/labor-entries/lab1'),
          expect.any(Object)
        );
      });
      expect(await screen.findByText(/no hours logged yet/i)).toBeInTheDocument();
    });

    test('hides hour and expense revisions from staff', async () => {
      localStorage.setItem('userRole', 'staff');
      axios.get.mockImplementation((url) => {
        const path = String(url);
        if (path.includes('/expenses')) {
          return Promise.resolve({
            data: [{ _id: 'exp1', amount: 35, costCenterCode: 'FUEL', payee: 'Shell', date: '2026-09-11' }],
          });
        }
        if (path.includes('/labor-entries')) {
          return Promise.resolve({
            data: [{ _id: 'lab1', hours: 2, hourlyCost: 35, workType: 'install', date: '2026-09-12' }],
          });
        }
        return Promise.resolve({ data: mockCustomer });
      });

      await renderWithRouter();

      expect(await screen.findByText(/2 hrs/)).toBeInTheDocument();
      expect(screen.queryByTestId('edit-job-labor-lab1')).not.toBeInTheDocument();
      expect(screen.queryByTestId('delete-job-labor-lab1')).not.toBeInTheDocument();
      expect(screen.queryByTestId('edit-job-expense-exp1')).not.toBeInTheDocument();
      expect(screen.queryByTestId('delete-job-expense-exp1')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Add hours' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Add expense' })).toBeInTheDocument();
    });
  });
});

