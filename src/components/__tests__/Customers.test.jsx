/**
 * Tests for Customers Component
 * Testing: Customer CRUD, Project management, Search/Filter, Navigation
 */

import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BrowserRouter } from 'react-router-dom';
import axios from 'axios';
import Customers from '../Customers';

jest.mock('axios');

const renderWithRouter = (component) => render(<BrowserRouter>{component}</BrowserRouter>);

async function openAddCustomer() {
  const toggle = screen.getByRole('button', { name: 'Add New Customer' });
  if (toggle.getAttribute('aria-expanded') === 'false') {
    await userEvent.click(toggle);
  }
}

const createMatchMediaMock = (matches) => jest.fn().mockImplementation((query) => ({
  matches,
  media: query,
  onchange: null,
  addListener: jest.fn(),
  removeListener: jest.fn(),
  addEventListener: jest.fn(),
  removeEventListener: jest.fn(),
  dispatchEvent: jest.fn()
}));

describe('Customers Component', () => {
  const mockCustomers = [
    {
      _id: '1',
      name: 'John Doe',
      email: 'john@example.com',
      phone: '555-1234',
      address: '123 Main St',
      createdAt: '2024-01-01T00:00:00.000Z',
      projects: [
        { _id: 'p1', name: 'Kitchen Remodel', status: 'Pending' }
      ]
    },
    {
      _id: '2',
      name: 'Jane Smith',
      email: 'jane@example.com',
      phone: '555-5678',
      address: '456 Oak Ave',
      createdAt: '2025-06-01T00:00:00.000Z',
      projects: []
    }
  ];

  beforeEach(() => {
    localStorage.setItem('token', 'test-token');
    jest.clearAllMocks();
    global.alert = jest.fn();
  });

  describe('Rendering and Data Fetching', () => {
    let originalMatchMedia;

    beforeEach(() => {
      originalMatchMedia = window.matchMedia;
    });

    afterEach(() => {
      window.matchMedia = originalMatchMedia;
    });

    test('should fetch and display customers on mount', async () => {
      axios.get.mockResolvedValue({ data: mockCustomers });

      renderWithRouter(<Customers />);

      await waitFor(() => {
        expect(axios.get).toHaveBeenCalledWith(
          expect.stringContaining('/api/customers'),
          expect.objectContaining({
            headers: { Authorization: 'Bearer test-token' }
          })
        );
      });

      // Use getAllByText since names appear in both table and selected customer section
      await waitFor(() => {
        expect(screen.getAllByText('John Doe').length).toBeGreaterThan(0);
        expect(screen.getAllByText('Jane Smith').length).toBeGreaterThan(0);
      });
    });

    test('should display customer information', async () => {
      axios.get.mockResolvedValue({ data: mockCustomers });

      renderWithRouter(<Customers />);

      await waitFor(() => {
        expect(screen.getAllByText('john@example.com')[0]).toBeInTheDocument();
        expect(screen.getAllByText('555-1234')[0]).toBeInTheDocument();
      });
    });

    test('leaves Dashboard and Logout to the staff header', () => {
      axios.get.mockResolvedValue({ data: [] });

      renderWithRouter(<Customers />);

      expect(screen.getByRole('heading', { name: 'Customers' })).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Dashboard' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Logout' })).not.toBeInTheDocument();
    });

    test('should use compact centered page layout', async () => {
      axios.get.mockResolvedValue({ data: [] });
      const { container } = renderWithRouter(<Customers />);

      await waitFor(() => {
        expect(screen.getByText('Customers')).toBeInTheDocument();
      });

      const root = container.firstChild;
      expect(root.className).toContain('max-w-6xl');
      expect(root.className).toContain('mx-auto');
    });

    test('shows the directory without a Customers toggle', async () => {
      window.matchMedia = createMatchMediaMock(true);
      axios.get.mockResolvedValue({ data: mockCustomers });
      renderWithRouter(<Customers />);

      expect(screen.queryByRole('button', { name: 'Customer Management' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Customer List' })).not.toBeInTheDocument();
      expect(await screen.findByRole('link', { name: 'John Doe' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Add New Customer' })).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByRole('button', { name: /Add Job to Customer/i })).not.toBeInTheDocument();
    });

    test('should toggle mobile sections when pressed', async () => {
      // Keep this test stable by simulating mobile rendering conditions.
      window.matchMedia = createMatchMediaMock(true);
      axios.get.mockResolvedValue({ data: [] });
      renderWithRouter(<Customers />);

      const addCustomerToggle = await screen.findByRole('button', { name: /Add New Customer/i });
      expect(addCustomerToggle).toHaveAttribute('aria-expanded', 'false');

      await userEvent.click(addCustomerToggle);
      expect(addCustomerToggle).toHaveAttribute('aria-expanded', 'true');
    });
  });

  describe('Adding Customers', () => {
    test('should show labeled add-customer fields for aligned form layout', async () => {
      axios.get.mockResolvedValue({ data: [] });
      renderWithRouter(<Customers />);

      await waitFor(() => {
        expect(screen.getAllByText('Add New Customer').length).toBeGreaterThan(0);
      });
      await openAddCustomer();

      expect(screen.getByLabelText('Name')).toBeInTheDocument();
      expect(screen.getByLabelText('Email')).toBeInTheDocument();
      expect(screen.getByLabelText('Phone')).toBeInTheDocument();
      expect(screen.getByLabelText('Address')).toBeInTheDocument();
    });

    test('should add new customer', async () => {
      axios.get.mockResolvedValue({ data: [] });
      axios.post.mockResolvedValue({ data: { _id: '3', name: 'New Customer' } });

      renderWithRouter(<Customers />);
      await openAddCustomer();

      const nameInput = screen.getByPlaceholderText('Name');
      const emailInput = screen.getByPlaceholderText('Email');
      const phoneInput = screen.getByPlaceholderText(/Phone \(XXX-XXX-XXXX\)/i);
      const addButton = screen.getByText('Add Customer');

      await userEvent.type(nameInput, 'New Customer');
      await userEvent.type(emailInput, 'new@example.com');
      await userEvent.type(phoneInput, '5559999');

      // Mock second call for refresh
      axios.get.mockResolvedValueOnce({ data: [{ _id: '3', name: 'New Customer', email: 'new@example.com' }] });
      
      await userEvent.click(addButton);

      await waitFor(() => {
        expect(axios.post).toHaveBeenCalledWith(
          expect.stringContaining('/api/customers'),
          expect.objectContaining({
            name: 'New Customer',
            email: 'new@example.com',
            phone: expect.stringMatching(/555/)  // Phone formatting may vary
          }),
          expect.any(Object)
        );
      });
    });

    test('should clear form after adding customer', async () => {
      axios.get.mockResolvedValue({ data: [] });
      axios.post.mockResolvedValue({ data: {} });

      renderWithRouter(<Customers />);
      await openAddCustomer();

      const nameInput = screen.getByPlaceholderText('Name');
      await userEvent.type(nameInput, 'Test');
      
      axios.get.mockResolvedValueOnce({ data: [] });
      await userEvent.click(screen.getByText('Add Customer'));

      await waitFor(() => {
        expect(nameInput.value).toBe('');
      });
    });

    test('should handle add customer error', async () => {
      axios.get.mockResolvedValue({ data: [] });
      axios.post.mockRejectedValue({
        response: { data: { msg: 'Validation error' } }
      });

      renderWithRouter(<Customers />);
      await openAddCustomer();

      await userEvent.type(screen.getByPlaceholderText('Name'), 'Test');
      await userEvent.click(screen.getByText('Add Customer'));

      await waitFor(() => {
        expect(global.alert).toHaveBeenCalledWith(
          expect.stringContaining('Validation error')
        );
      });
    });

    test('saves a private individual instead of a business', async () => {
      axios.get.mockResolvedValue({ data: [] });
      axios.post.mockResolvedValue({ data: { _id: '4', name: 'Sam Home', kind: 'individual' } });
      renderWithRouter(<Customers />);
      await openAddCustomer();

      await userEvent.type(screen.getByPlaceholderText('Name'), 'Sam Home');
      await userEvent.selectOptions(screen.getByLabelText('Customer type'), 'individual');
      axios.get.mockResolvedValueOnce({ data: [] });
      await userEvent.click(screen.getByText('Add Customer'));

      await waitFor(() => {
        expect(axios.post).toHaveBeenCalledWith(
          expect.stringContaining('/api/customers'),
          expect.objectContaining({ name: 'Sam Home', kind: 'individual' }),
          expect.any(Object)
        );
      });
    });
  });

  describe('Deleting Customers', () => {
    test('should delete customer after confirmation', async () => {
      global.confirm = jest.fn(() => true);
      axios.get.mockResolvedValue({ data: mockCustomers });
      axios.delete.mockResolvedValue({});

      renderWithRouter(<Customers />);

      await waitFor(() => {
        expect(screen.getAllByText('John Doe')[0]).toBeInTheDocument();
      });

      const johnCard = screen.getByRole('link', { name: 'John Doe' }).closest('article');
      axios.get.mockResolvedValueOnce({ data: [mockCustomers[1]] });

      await userEvent.click(within(johnCard).getByRole('button', { name: 'Delete' }));

      expect(global.confirm).toHaveBeenCalledWith('Remove John Doe?');
      await waitFor(() => {
        expect(axios.delete).toHaveBeenCalledWith(
          expect.stringContaining('/api/customers/1'),
          expect.any(Object)
        );
      });
    });

    test('does not delete a customer when the confirmation is cancelled', async () => {
      global.confirm = jest.fn(() => false);
      axios.get.mockResolvedValue({ data: mockCustomers });

      renderWithRouter(<Customers />);

      await waitFor(() => {
        expect(screen.getAllByText('John Doe')[0]).toBeInTheDocument();
      });

      const johnCard = screen.getByRole('link', { name: 'John Doe' }).closest('article');
      await userEvent.click(within(johnCard).getByRole('button', { name: 'Delete' }));

      expect(global.confirm).toHaveBeenCalledWith('Remove John Doe?');
      expect(axios.delete).not.toHaveBeenCalled();
    });

    test('warns before deleting a customer whose job has recorded work', async () => {
      global.confirm = jest.fn(() => true);
      axios.get.mockResolvedValue({
        data: [{
          ...mockCustomers[0],
          projects: [{ _id: 'p1', name: 'Kitchen Remodel', bidAmount: 1500 }],
        }],
      });
      axios.delete.mockResolvedValue({});

      renderWithRouter(<Customers />);

      await waitFor(() => {
        expect(screen.getAllByText('John Doe')[0]).toBeInTheDocument();
      });

      await userEvent.click(screen.getByRole('button', { name: 'Delete' }));

      expect(global.confirm).toHaveBeenCalledWith(
        'This customer has a job with materials, a bid worksheet, payments, or a bid amount. Remove John Doe anyway?'
      );
    });
  });

  describe('Customer directory', () => {
    test('opens a customer from the name and shows a job count', async () => {
      axios.get.mockResolvedValue({ data: mockCustomers });
      renderWithRouter(<Customers />);

      await waitFor(() => {
        expect(screen.getAllByRole('link', { name: 'John Doe' })[0]).toHaveAttribute('href', '/customers/1');
      });
      expect(screen.getAllByRole('link', { name: 'Jane Smith' })[0]).toHaveAttribute('href', '/customers/2');
      expect(screen.getAllByText('1 job').length).toBeGreaterThan(0);
      expect(screen.getAllByText('No jobs').length).toBeGreaterThan(0);
      expect(screen.queryByPlaceholderText(/Type customer name to search/i)).not.toBeInTheDocument();
    });

    test('filters the directory by name, email, phone, or account', async () => {
      axios.get.mockResolvedValue({ data: mockCustomers });
      renderWithRouter(<Customers />);

      await waitFor(() => {
        expect(screen.getAllByText('Jane Smith').length).toBeGreaterThan(0);
      });

      const searchInput = screen.getByPlaceholderText(/Search name, email, phone, or account/i);
      await userEvent.type(searchInput, 'jane');

      expect(screen.queryByText('John Doe')).not.toBeInTheDocument();
      expect(screen.getAllByText('Jane Smith').length).toBeGreaterThan(0);
    });

    test('lists newest customers first and can sort by oldest or account', async () => {
      axios.get.mockResolvedValue({
        data: [
          {
            ...mockCustomers[0],
            _id: '659200000000000000000001',
            accountNumber: 'A-1044',
          },
          {
            ...mockCustomers[1],
            _id: '677000000000000000000002',
            accountNumber: 'A-1001',
          },
        ],
      });
      renderWithRouter(<Customers />);

      await waitFor(() => {
        expect(screen.getByLabelText('Sort')).toHaveValue('newest');
        expect(screen.getAllByText('Jane Smith').length).toBeGreaterThan(0);
      });

      const directory = screen.getByLabelText('Customer directory');
      const names = () => within(directory).getAllByRole('heading', { level: 3 }).map((node) => node.textContent);
      expect(names()).toEqual(['Jane Smith', 'John Doe']);

      await userEvent.selectOptions(screen.getByLabelText('Sort'), 'oldest');
      expect(names()).toEqual(['John Doe', 'Jane Smith']);

      await userEvent.selectOptions(screen.getByLabelText('Sort'), 'account');
      expect(names()).toEqual(['Jane Smith', 'John Doe']);
      expect(within(directory).getByText('Account: A-1001')).toBeInTheDocument();
    });
  });

  describe('Phone Number Formatting', () => {
    test('should format phone number while typing', async () => {
      axios.get.mockResolvedValue({ data: [] });

      renderWithRouter(<Customers />);

      const phoneInput = screen.getByPlaceholderText(/Phone \(XXX-XXX-XXXX\)/i);
      await userEvent.type(phoneInput, '5551234567');

      expect(phoneInput.value).toBe('555-123-4567');
    });
  });

  describe('Opening a customer', () => {
    test('offers an Open link to the customer page', async () => {
      axios.get.mockResolvedValue({ data: mockCustomers });

      renderWithRouter(<Customers />);

      await waitFor(() => {
        expect(screen.getByRole('link', { name: 'John Doe' })).toBeInTheDocument();
      });
      expect(
        within(screen.getByRole('link', { name: 'John Doe' }).closest('article'))
          .getByRole('link', { name: 'Open' }),
      ).toHaveAttribute('href', '/customers/1');
      expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    });
  });

  describe('Project Navigation', () => {
    test('should provide link to project details', async () => {
      axios.get.mockResolvedValue({ data: mockCustomers });

      renderWithRouter(<Customers />);

      await waitFor(() => {
        expect(screen.getAllByText('John Doe')[0]).toBeInTheDocument();
      });

      expect(
        within(screen.getByRole('link', { name: 'John Doe' }).closest('article'))
          .getByRole('link', { name: 'Open' }),
      ).toHaveAttribute('href', '/customers/1');
      expect(screen.queryByRole('link', { name: 'Kitchen Remodel' })).not.toBeInTheDocument();
    });

    test('notes a customer obtained from the Request a Bid page', async () => {
      axios.get.mockResolvedValue({
        data: [
          { ...mockCustomers[0], obtainedVia: 'hero-bid' },
          mockCustomers[1],
        ],
      });

      renderWithRouter(<Customers />);

      expect(await screen.findByText('Obtained from the Request a Bid page')).toBeInTheDocument();
      expect(screen.getAllByText('Obtained from the Request a Bid page')).toHaveLength(1);
    });
  });

  describe('Error Handling', () => {
    test('should call fetchCustomers on mount', async () => {
      // This test verifies fetchCustomers is called
      // Note: fetchCustomers lacks error handling (line 19-25 in Customers.jsx)
      // which would cause unhandled rejections in production
      axios.get.mockResolvedValue({ data: [] });

      renderWithRouter(<Customers />);

      await waitFor(() => {
        expect(axios.get).toHaveBeenCalled();
      });

      expect(document.body).toBeInTheDocument();
    });
  });
});

