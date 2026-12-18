/**
 * Quick picks page. One shared list is edited here and then offered on
 * bids, jobs, and work orders. Saving a line from those pages still updates
 * this same list. Drag order is the order those pages show.
 */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import axios from 'axios';
import { clearSectionToggles } from '../../constants/sectionToggles';
import QuickPicks from '../QuickPicks';

jest.mock('axios');

const contact = {
  _id: 'qp1',
  description: 'Door contact',
  sku: 'DC-1',
  price: 32.5,
  paid: 13.92,
  sortOrder: 0,
};

const relay = {
  _id: 'qp2',
  description: 'Relay',
  sku: 'RL-1',
  price: 8,
  paid: 3,
  sortOrder: 1,
};

function renderPage() {
  return render(
    <MemoryRouter>
      <QuickPicks />
    </MemoryRouter>
  );
}

async function openSection(name) {
  const button = await screen.findByRole('button', { name });
  if (button.getAttribute('aria-expanded') !== 'true') fireEvent.click(button);
}

describe('QuickPicks page', () => {
  beforeEach(() => {
    localStorage.setItem('token', 'test-token');
    clearSectionToggles();
    jest.clearAllMocks();
    axios.get.mockImplementation((url) => {
      if (String(url).includes('/api/settings/company-labor')) {
        return Promise.resolve({ data: { customerLaborRate: 120 } });
      }
      return Promise.resolve({ data: { quickPicks: [contact, relay] } });
    });
  });

  test('edits a build-a-bid question and attaches a quick pick', async () => {
    const user = userEvent.setup();
    const doorStep = {
      _id: 'step-doors',
      id: 'step-doors',
      question: 'How many doors do you have?',
      explanation: 'These are the egress doors in the building.',
      line: 'Door contacts on the egress doors.',
      answer: 'count',
      max: null,
      cameras: false,
      quickPickId: '',
      sortOrder: 0,
    };
    const cameraStep = {
      _id: 'step-cameras',
      id: 'step-cameras',
      question: 'How many cameras do you need?',
      explanation: 'Up to 4 cameras. More than 4 needs a custom bid.',
      line: 'Cameras covering the doors and approaches.',
      answer: 'count',
      max: 4,
      cameras: true,
      quickPickId: '',
      sortOrder: 1,
    };
    axios.get.mockImplementation((url) => {
      const path = String(url);
      if (path.includes('/api/build-bid-steps')) return Promise.resolve({ data: { steps: [doorStep, cameraStep] } });
      if (path.includes('/api/inventory')) return Promise.resolve({ data: [] });
      if (path.includes('/api/brinks-price-list')) return Promise.resolve({ data: { items: [] } });
      if (path.includes('/api/settings/company-labor')) return Promise.resolve({ data: { customerLaborRate: 120 } });
      return Promise.resolve({
        data: {
          quickPicks: [
            { ...contact, laborHours: 0.5 },
            { ...relay, laborHours: 0.25 },
          ],
        },
      });
    });
    axios.put.mockImplementation((_url, body) => Promise.resolve({
      data: { ...doorStep, ...body, _id: 'step-doors', id: 'step-doors' },
    }));
    axios.post.mockResolvedValue({
      data: {
        _id: 'step-keypad',
        id: 'step-keypad',
        question: 'How many keypads do you need?',
        explanation: 'One keypad by the door you use most.',
        line: 'Keypad by the main door.',
        answer: 'count',
        max: null,
        cameras: false,
        quickPickId: '',
        sortOrder: 2,
      },
    });

    renderPage();
    expect(await screen.findByRole('button', { name: 'Build a bid' })).toHaveAttribute('aria-expanded', 'false');
    await openSection('Build a bid');

    const choice = await screen.findByRole('group', { name: 'System choice' });
    const doors = await screen.findByRole('article', { name: 'How many doors do you have?' });
    expect(choice.compareDocumentPosition(doors) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(choice).getByRole('checkbox', { name: 'Burglar alarm' })).toBeChecked();
    expect(within(choice).getByRole('checkbox', { name: 'Cameras' })).toBeChecked();
    expect(within(choice).getByRole('checkbox', { name: 'Access Control' })).toBeChecked();
    expect(within(choice).getByLabelText('Category burglar')).toHaveClass('w-48');
    expect(screen.getByLabelText('New category')).toHaveClass('w-48');
    const choiceCard = choice.closest('section');
    expect(choiceCard).toHaveClass('rounded-2xl', 'border-emerald-200', 'bg-white', 'p-4', 'shadow-md');
    expect(choiceCard).not.toHaveClass('max-w-sm');
    expect(choiceCard.className).toBe(doors.className);
    await user.click(within(choice).getByRole('checkbox', { name: 'Access Control' }));
    await user.click(screen.getByRole('button', { name: 'Save systems' }));
    await waitFor(() => {
      expect(axios.put).toHaveBeenCalledWith(
        expect.stringContaining('/api/build-bid-steps/systems'),
        {
          systems: ['burglar', 'cameras'],
          categories: [
            { id: 'burglar', label: 'Burglar alarm' },
            { id: 'cameras', label: 'Cameras' },
            { id: 'access', label: 'Access Control' },
          ],
        },
        expect.any(Object)
      );
    });
    expect(within(doors).getByRole('heading', { name: 'How many doors do you have?' })).toBeInTheDocument();
    expect(within(doors).getByText('Door contacts on the egress doors.')).toBeInTheDocument();
    expect(within(doors).getByText('Burglar alarm')).toBeInTheDocument();
    expect(within(doors).getByText('Quoted')).toBeInTheDocument();
    expect(within(doors).queryByLabelText('Question step-doors')).not.toBeInTheDocument();

    const camera = screen.getByRole('article', { name: 'How many cameras do you need?' });
    expect(within(camera).getByText('Cameras')).toBeInTheDocument();
    expect(within(doors).getByLabelText('System step-doors')).toHaveValue('burglar');
    await user.selectOptions(within(doors).getByLabelText('System step-doors'), 'access');
    await waitFor(() => {
      expect(axios.put).toHaveBeenCalledWith(
        expect.stringContaining('/api/build-bid-steps/step-doors'),
        expect.objectContaining({
          question: 'How many doors do you have?',
          system: 'access',
        }),
        expect.any(Object)
      );
    });
    expect(within(camera).getByText('Maximum 4')).toBeInTheDocument();
    expect(within(camera).getByText('More than 4 cameras needs a custom bid.')).toBeInTheDocument();

    await user.click(within(doors).getByRole('button', { name: 'Edit' }));
    expect(within(doors).getByLabelText('Question step-doors')).toHaveValue('How many doors do you have?');
    expect(within(doors).getByLabelText('Explanation step-doors')).toHaveValue('These are the egress doors in the building.');
    expect(within(doors).getByLabelText('Sentence step-doors')).toHaveValue('Door contacts on the egress doors.');
    expect(within(doors).getByRole('group', { name: 'Link parts' })).toBeInTheDocument();
    await user.click(within(doors).getByRole('checkbox', { name: 'Link Door contact step-doors' }));
    await user.click(within(doors).getByRole('checkbox', { name: 'Link Relay step-doors' }));
    expect(within(doors).getByText('Door contact · Qty 1 · Cost $13.92 · Price $18.10 · 0.5 hr · Labor $60.00 · $78.10')).toBeInTheDocument();
    expect(within(doors).getByText('Relay · Qty 1 · Cost $3.00 · Price $3.90 · 0.25 hr · Labor $30.00 · $33.90')).toBeInTheDocument();
    expect(within(doors).getByText('Unit $112.00')).toBeInTheDocument();
    expect(within(doors).getByText('Quoted').parentElement).toHaveTextContent('$112.00');
    expect(within(doors).getByText('Quoted').parentElement).toHaveTextContent('Lines $22.00');
    expect(within(doors).getByText('Est. hours 0.75 · Labor $90.00')).toBeInTheDocument();
    await user.click(within(doors).getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(axios.put).toHaveBeenCalledWith(
        expect.stringContaining('/api/build-bid-steps/step-doors'),
        expect.objectContaining({
          question: 'How many doors do you have?',
          quickPickId: 'qp1',
          quickPickIds: ['qp1', 'qp2'],
          answer: 'count',
          system: 'access',
        }),
        expect.any(Object)
      );
    });

    fireEvent.change(screen.getByLabelText('New build-a-bid question'), {
      target: { value: 'How many keypads do you need?' },
    });
    fireEvent.change(screen.getByLabelText('New build-a-bid explanation'), {
      target: { value: 'One keypad by the door you use most.' },
    });
    fireEvent.change(screen.getByLabelText('New build-a-bid sentence'), {
      target: { value: 'Keypad by the main door.' },
    });
    await user.click(screen.getByRole('button', { name: 'Add question' }));

    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining('/api/build-bid-steps'),
        expect.objectContaining({ question: 'How many keypads do you need?', answer: 'count' }),
        expect.any(Object)
      );
    });
    expect(await screen.findByRole('heading', { name: 'How many keypads do you need?' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Question step-keypad')).not.toBeInTheDocument();
  });

  test('adds, renames, and removes a build-a-bid category', async () => {
    const user = userEvent.setup();
    axios.get.mockImplementation((url) => {
      if (String(url).includes('/api/build-bid-steps')) return Promise.resolve({ data: { steps: [] } });
      if (String(url).includes('/api/settings/company-labor')) {
        return Promise.resolve({ data: { customerLaborRate: 120 } });
      }
      return Promise.resolve({ data: { quickPicks: [] } });
    });
    axios.put.mockResolvedValue({ data: {} });

    renderPage();
    await openSection('Build a bid');
    const choice = await screen.findByRole('group', { name: 'System choice' });
    fireEvent.change(within(choice).getByLabelText('Category burglar'), { target: { value: 'Intrusion' } });
    fireEvent.change(screen.getByLabelText('New category'), { target: { value: 'Fire alarm' } });
    await user.click(screen.getByRole('button', { name: 'Add category' }));
    expect(within(choice).getByRole('checkbox', { name: 'Fire alarm' })).toBeChecked();
    await user.click(within(choice).getByRole('button', { name: 'Remove Access Control' }));
    await user.click(screen.getByRole('button', { name: 'Save systems' }));

    await waitFor(() => {
      expect(axios.put).toHaveBeenCalledWith(
        expect.stringContaining('/api/build-bid-steps/systems'),
        {
          categories: [
            { id: 'burglar', label: 'Intrusion' },
            { id: 'cameras', label: 'Cameras' },
            { id: 'fire-alarm', label: 'Fire alarm' },
          ],
          systems: ['burglar', 'cameras', 'fire-alarm'],
        },
        expect.any(Object)
      );
    });
  });

  test('drags a saved build-a-bid question above another', async () => {
    axios.get.mockImplementation((url) => {
      const path = String(url);
      if (path.includes('/api/build-bid-steps')) {
        return Promise.resolve({
          data: {
            steps: [
              {
                _id: 'step-doors',
                id: 'step-doors',
                question: 'How many doors do you have?',
                explanation: 'These are the egress doors in the building.',
                line: 'Door contacts on the egress doors.',
                answer: 'count',
                system: 'burglar',
                sortOrder: 0,
              },
              {
                _id: 'step-cameras',
                id: 'step-cameras',
                question: 'How many cameras do you need?',
                explanation: 'Up to 4 cameras.',
                line: 'Cameras covering the doors and approaches.',
                answer: 'count',
                cameras: true,
                system: 'cameras',
                sortOrder: 1,
              },
            ],
          },
        });
      }
      if (path.includes('/api/inventory')) return Promise.resolve({ data: [] });
      if (path.includes('/api/brinks-price-list')) return Promise.resolve({ data: { items: [] } });
      if (path.includes('/api/settings/company-labor')) return Promise.resolve({ data: { customerLaborRate: 120 } });
      return Promise.resolve({ data: { quickPicks: [contact, relay] } });
    });
    axios.put.mockResolvedValue({ data: {} });
    renderPage();
    await openSection('Build a bid');
    await screen.findByRole('heading', { name: 'How many doors do you have?' });
    const list = screen.getByRole('list', { name: 'Build a bid questions' });
    const rows = within(list).getAllByRole('listitem');
    expect(within(rows[0]).getByRole('heading', { name: 'How many doors do you have?' })).toBeInTheDocument();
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
    await waitFor(() => {
      expect(axios.put).toHaveBeenCalledWith(
        expect.stringContaining('/api/build-bid-steps/order'),
        { ids: ['step-cameras', 'step-doors'] },
        expect.any(Object)
      );
    });
    const next = within(await screen.findByRole('list', { name: 'Build a bid questions' })).getAllByRole('listitem');
    expect(within(next[0]).getByRole('heading', { name: 'How many cameras do you need?' })).toBeInTheDocument();
  });

  test('loads the shared list with each part ready to adjust', async () => {
    renderPage();

    expect(await screen.findByRole('heading', { name: 'Quick picks' })).toBeInTheDocument();
    expect(screen.getByTestId('quick-picks').className).toContain('max-w-6xl');
    const add = screen.getByRole('button', { name: 'Add a part' });
    const shelf = screen.getByRole('button', { name: 'In inventory' });
    const list = screen.getByRole('button', { name: 'Quick pick list' });
    expect(add).toHaveAttribute('aria-expanded', 'false');
    expect(shelf).toHaveAttribute('aria-expanded', 'false');
    expect(list).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByLabelText('New description')).not.toBeVisible();

    await openSection('Quick pick list');
    expect(await screen.findByLabelText('Description for Door contact')).toHaveValue('Door contact');
    expect(screen.getByLabelText('SKU for Door contact')).toHaveValue('DC-1');
    expect(screen.getByLabelText('Price for Door contact')).toHaveValue(32.5);
    expect(screen.getByLabelText('Paid for Door contact')).toHaveValue(13.92);
    expect(screen.getByLabelText('Labor hours for Door contact')).toHaveValue(null);
    const doorRow = screen.getByLabelText('Description for Door contact').closest('li');
    expect(within(doorRow).getByText('Customer $18.10 · Labor $0.00')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Labor hours for Door contact'), { target: { value: '1' } });
    expect(within(doorRow).getByText('Customer $18.10 · Labor $120.00')).toBeInTheDocument();
    expect(within(screen.getByLabelText('Description for Relay').closest('li')).getByText('Customer $3.90 · Labor $0.00')).toBeInTheDocument();
    expect(screen.getByLabelText('Description for Relay')).toHaveValue('Relay');
    const door = screen.getByLabelText('Description for Door contact').closest('li');
    expect(within(door).getByRole('button', { name: 'Save' })).toHaveTextContent('Save');
    expect(within(door).getByRole('button', { name: 'Remove' })).toHaveTextContent('Remove');
    expect(within(door).getByText('Not in inventory')).toBeInTheDocument();
    expect(within(door).getByRole('button', { name: 'Add to inventory' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import into inventory' })).toBeInTheDocument();
    expect(axios.get).toHaveBeenCalledWith(
      expect.stringContaining('/api/quick-picks'),
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer test-token' }) })
    );
  });

  test('saves an adjustment to that part and keeps the other part', async () => {
    const user = userEvent.setup();
    axios.put.mockResolvedValue({
      data: {
        ...contact,
        description: 'Recessed contact',
        sku: 'DC-2',
        price: 36,
        paid: 14,
      },
    });
    renderPage();
    await openSection('Quick pick list');
    await screen.findByLabelText('Description for Door contact');

    fireEvent.change(screen.getByLabelText('Description for Door contact'), { target: { value: 'Recessed contact' } });
    fireEvent.change(screen.getByLabelText('SKU for Door contact'), { target: { value: 'DC-2' } });
    fireEvent.change(screen.getByLabelText('Price for Door contact'), { target: { value: '36' } });
    fireEvent.change(screen.getByLabelText('Paid for Door contact'), { target: { value: '14' } });
    const door = screen.getByLabelText('Description for Door contact').closest('li');
    await user.click(within(door).getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(axios.put).toHaveBeenCalledWith(
        expect.stringContaining('/api/quick-picks/qp1'),
        { description: 'Recessed contact', sku: 'DC-2', price: '36', paid: '14', laborHours: '' },
        expect.any(Object)
      );
    });
    expect(await screen.findByLabelText('Description for Recessed contact')).toHaveValue('Recessed contact');
    expect(screen.getByLabelText('SKU for Relay')).toHaveValue('RL-1');
    expect(screen.getByRole('status')).toHaveTextContent('Saved');
  });

  test('adds a part onto the shared list', async () => {
    const user = userEvent.setup();
    axios.get.mockResolvedValue({ data: { quickPicks: [] } });
    axios.post.mockResolvedValue({
      data: { _id: 'qp3', description: 'Keypad', sku: 'KP-9', price: 120, paid: 80, sortOrder: 0 },
    });
    renderPage();

    await openSection('Quick pick list');
    expect(await screen.findByText(/No quick picks yet/)).toBeInTheDocument();
    await openSection('Add a part');
    await user.type(screen.getByLabelText('New description'), 'Keypad');
    await user.type(screen.getByLabelText('New SKU'), 'KP-9');
    await user.type(screen.getByLabelText('New price'), '120');
    await user.type(screen.getByLabelText('New paid'), '80');
    await user.click(screen.getByRole('button', { name: 'Add quick pick' }));

    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining('/api/quick-picks'),
        { description: 'Keypad', sku: 'KP-9', price: '120', paid: '80', laborHours: '' },
        expect.any(Object)
      );
    });
    expect(await screen.findByLabelText('Description for Keypad')).toHaveValue('Keypad');
    expect(screen.getByLabelText('New description')).toHaveValue('');
  });

  test('refuses a new part that has no description and no SKU', async () => {
    const user = userEvent.setup();
    axios.get.mockResolvedValue({ data: { quickPicks: [] } });
    renderPage();
    await screen.findByRole('heading', { name: 'Quick picks' });
    await openSection('Add a part');

    await user.click(screen.getByRole('button', { name: 'Add quick pick' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/description or SKU/i);
    expect(axios.post).not.toHaveBeenCalled();
  });

  test('removes a part from the shared list', async () => {
    const user = userEvent.setup();
    axios.delete.mockResolvedValue({ data: { msg: 'Quick pick removed' } });
    window.confirm = jest.fn(() => true);
    renderPage();
    await openSection('Quick pick list');
    await screen.findByLabelText('Description for Relay');

    const relay = screen.getByLabelText('Description for Relay').closest('li');
    await user.click(within(relay).getByRole('button', { name: 'Remove' }));

    await waitFor(() => {
      expect(axios.delete).toHaveBeenCalledWith(
        expect.stringContaining('/api/quick-picks/qp2'),
        expect.any(Object)
      );
    });
    expect(screen.queryByLabelText('Description for Relay')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Description for Door contact')).toBeInTheDocument();
  });

  test('saves a dragged order for the pages that use the list', async () => {
    axios.put.mockResolvedValue({ data: { quickPicks: [] } });
    renderPage();
    await openSection('Quick pick list');
    const picks = await screen.findByRole('list', { name: 'Quick picks' });
    const rows = within(picks).getAllByRole('listitem');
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

    await waitFor(() => {
      expect(axios.put).toHaveBeenCalledWith(
        expect.stringContaining('/api/quick-picks/order'),
        { ids: ['qp2', 'qp1'] },
        expect.any(Object)
      );
    });
  });

  test('shows shelf parts and adds one that is not a quick pick yet', async () => {
    const user = userEvent.setup();
    axios.get.mockImplementation((url) => {
      if (String(url).includes('/api/inventory')) {
        return Promise.resolve({
          data: [
            { _id: 'i1', name: 'Door contact', sku: 'DC-1', currentStock: 4, lastPrice: 13.92 },
            { _id: 'i2', name: 'Keypad', sku: 'KP-9', currentStock: 2, lastPrice: 80 },
          ],
        });
      }
      return Promise.resolve({ data: { quickPicks: [contact, relay] } });
    });
    axios.post.mockResolvedValue({
      data: { _id: 'qp3', description: 'Keypad', sku: 'KP-9', price: 104, paid: 80 },
    });
    renderPage();
    await openSection('In inventory');
    await openSection('Quick pick list');

    const shelf = await screen.findByRole('list', { name: 'Inventory' });
    const keypad = within(shelf).getByText('Keypad').closest('li');
    const door = within(shelf).getByText('Door contact').closest('li');
    expect(within(keypad).getByText('2 on hand')).toBeInTheDocument();
    expect(within(door).getByText('On the quick pick list')).toBeInTheDocument();
    expect(within(door).queryByRole('button', { name: 'Add to quick picks' })).not.toBeInTheDocument();
    const pickRow = screen.getByLabelText('Description for Door contact').closest('li');
    expect(within(pickRow).getByText('In stock, 4 on hand')).toBeInTheDocument();

    await user.click(within(keypad).getByRole('button', { name: 'Add to quick picks' }));

    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining('/api/quick-picks'),
        { description: 'Keypad', sku: 'KP-9', price: 104, paid: 80 },
        expect.any(Object)
      );
    });
    expect(await screen.findByLabelText('Description for Keypad')).toHaveValue('Keypad');
    expect(within(keypad).getByText('On the quick pick list')).toBeInTheDocument();
  });

  test('adds one quick pick to inventory and imports every pick that is not on the shelf', async () => {
    const user = userEvent.setup();
    let shelf = [];
    axios.get.mockImplementation((url) => {
      if (String(url).includes('/api/inventory')) return Promise.resolve({ data: shelf });
      return Promise.resolve({ data: { quickPicks: [contact, relay] } });
    });
    axios.post.mockImplementation((url, body) => {
      if (String(url).includes('/api/inventory')) {
        shelf = [...shelf, {
          _id: body.sku,
          name: body.name,
          sku: body.sku,
          currentStock: body.currentStock,
          lastPrice: body.lastPrice,
        }];
        return Promise.resolve({ data: shelf[shelf.length - 1] });
      }
      return Promise.resolve({ data: {} });
    });
    renderPage();
    await openSection('Quick pick list');
    const door = (await screen.findByLabelText('Description for Door contact')).closest('li');

    await user.click(within(door).getByRole('button', { name: 'Add to inventory' }));

    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining('/api/inventory'),
        {
          name: 'Door contact',
          sku: 'DC-1',
          description: 'Door contact',
          currentStock: 0,
          lastPrice: 13.92,
          unit: 'each',
        },
        expect.any(Object)
      );
    });
    expect(within(door).getByText('Out of stock')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Import into inventory' }));

    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining('/api/inventory'),
        expect.objectContaining({ name: 'Relay', sku: 'RL-1', currentStock: 0, lastPrice: 3, unit: 'each' }),
        expect.any(Object)
      );
    });
    expect(screen.getByRole('status')).toHaveTextContent('Imported into inventory');
    expect(screen.queryByRole('button', { name: 'Import into inventory' })).not.toBeInTheDocument();
  });

  test('shows a Brinks price list section under Quick picks', async () => {
    axios.get.mockImplementation((url) => {
      if (String(url).includes('/api/brinks-price-list')) {
        return Promise.resolve({
          data: {
            items: [
              { _id: 'b1', sku: '2GIG-AC1', description: '2GIG Replacement Power Supply', bhsPrice: 13.84 },
            ],
          },
        });
      }
      if (String(url).includes('/api/inventory')) return Promise.resolve({ data: [] });
      return Promise.resolve({ data: { quickPicks: [contact, relay] } });
    });
    renderPage();
    expect(await screen.findByRole('button', { name: 'Brinks price list' })).toHaveAttribute('aria-expanded', 'false');
    await openSection('Brinks price list');
    expect(await screen.findByText('2GIG-AC1')).toBeInTheDocument();
    expect(screen.getByText('2GIG Replacement Power Supply')).toBeInTheDocument();
    expect(screen.getByText(/13\.84/)).toBeInTheDocument();
    expect(screen.getByText(/1 part loaded/i)).toBeInTheDocument();
    expect(screen.getByLabelText('Search Brinks price list')).toBeInTheDocument();
    const row = screen.getByText('2GIG-AC1').closest('li');
    expect(row.className).toMatch(/grid/);
    const actions = within(row).getByTestId('brinks-row-actions');
    expect(within(actions).getByRole('button', { name: 'Add to quick pick' })).toBeInTheDocument();
    expect(within(actions).queryByRole('button', { name: 'Add with BHS as Price' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Import Brinks CSV')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete Brinks list' })).toBeInTheDocument();
  });

  test('imports a Brinks CSV and can delete the list', async () => {
    const user = userEvent.setup();
    let brinksItems = [];
    axios.get.mockImplementation((url) => {
      if (String(url).includes('/api/brinks-price-list')) {
        return Promise.resolve({ data: { items: brinksItems } });
      }
      if (String(url).includes('/api/inventory')) return Promise.resolve({ data: [] });
      return Promise.resolve({ data: { quickPicks: [] } });
    });
    axios.post.mockImplementation((url) => {
      if (String(url).includes('/api/brinks-price-list/import')) {
        brinksItems = [
          { _id: 'b1', sku: 'DSC-1', description: 'One part', bhsPrice: 9 },
        ];
        return Promise.resolve({ data: { count: 1, items: brinksItems } });
      }
      return Promise.resolve({ data: {} });
    });
    axios.delete.mockResolvedValue({ data: { count: 0, items: [] } });

    const csv = [
      'Manufacturer,Manufacturer SKU,Part_Type,Description, BHS Dealer Price ',
      'DSC,DSC-1,SENSOR,One part,$9.00',
    ].join('\r\n');
    const RealFileReader = global.FileReader;
    global.FileReader = class {
      readAsArrayBuffer() {
        const encoded = Uint8Array.from(csv, (ch) => ch.charCodeAt(0));
        this.result = encoded.buffer;
        queueMicrotask(() => this.onload?.());
      }
      readAsText() {
        this.result = csv;
        queueMicrotask(() => this.onload?.());
      }
    };

    try {
      renderPage();
      await openSection('Brinks price list');
      const input = await screen.findByLabelText('Import Brinks CSV');
      const file = new File([csv], 'brinks.csv', { type: 'text/csv' });
      // jsdom File often lacks arrayBuffer; force the FileReader path used in older DOMs.
      Object.defineProperty(file, 'arrayBuffer', { value: undefined });
      await user.upload(input, file);

      await waitFor(() => {
        expect(axios.post).toHaveBeenCalledWith(
          expect.stringContaining('/api/brinks-price-list/import'),
          { csv: expect.stringContaining('DSC-1') },
          expect.any(Object)
        );
      });
      expect(await screen.findByText('DSC-1')).toBeInTheDocument();
      expect(screen.getByText(/1 part loaded/i)).toBeInTheDocument();

      window.confirm = jest.fn(() => true);
      await user.click(screen.getByRole('button', { name: 'Delete Brinks list' }));
      await waitFor(() => {
        expect(axios.delete).toHaveBeenCalledWith(
          expect.stringContaining('/api/brinks-price-list'),
          expect.any(Object)
        );
      });
      expect(screen.queryByText('DSC-1')).not.toBeInTheDocument();
      expect(screen.getByText(/0 parts loaded/i)).toBeInTheDocument();
    } finally {
      global.FileReader = RealFileReader;
    }
  });

  test('adds a Brinks row to quick picks with paid retain and 30 percent price', async () => {
    const user = userEvent.setup();
    const brinksItems = [
      { _id: 'b1', sku: 'DC-1', description: '2GIG Door Contact', bhsPrice: 10 },
      { _id: 'b2', sku: 'NEW-9', description: 'New Brinks Part', bhsPrice: 20 },
    ];
    axios.get.mockImplementation((url) => {
      if (String(url).includes('/api/brinks-price-list')) {
        return Promise.resolve({ data: { items: brinksItems } });
      }
      if (String(url).includes('/api/inventory')) return Promise.resolve({ data: [] });
      return Promise.resolve({ data: { quickPicks: [contact] } });
    });
    axios.post.mockImplementation((url, body) => {
      if (String(url).includes('/api/quick-picks')) {
        return Promise.resolve({
          data: {
            _id: body.sku === 'DC-1' ? 'qp1' : 'qp9',
            ...body,
          },
        });
      }
      return Promise.resolve({ data: {} });
    });

    renderPage();
    await openSection('Brinks price list');
    await openSection('Quick pick list');

    const dcRow = (await screen.findByText('2GIG Door Contact')).closest('li');
    expect(within(dcRow).getByText(/On the quick pick list/i)).toBeInTheDocument();
    expect(dcRow).toHaveAttribute('data-on-quick-pick', 'true');
    expect(dcRow.className).toMatch(/bg-emerald-50/);
    expect(dcRow.className).toMatch(/border-emerald-300/);
    const newRow = screen.getByText('New Brinks Part').closest('li');
    expect(newRow).not.toHaveAttribute('data-on-quick-pick', 'true');
    expect(newRow.className).not.toMatch(/bg-emerald-50/);
    await user.click(within(dcRow).getByRole('button', { name: 'Add to quick pick' }));
    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining('/api/quick-picks'),
        { description: '2GIG Door Contact', sku: 'DC-1', paid: 13.92, price: 18.1 },
        expect.any(Object)
      );
    });

    await user.click(within(newRow).getByRole('button', { name: 'Add to quick pick' }));
    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining('/api/quick-picks'),
        { description: 'New Brinks Part', sku: 'NEW-9', paid: 20, price: 26 },
        expect.any(Object)
      );
    });
  });

  test('quick pick Price checkbox loads the matching BHS dealer price', async () => {
    const user = userEvent.setup();
    axios.get.mockImplementation((url) => {
      if (String(url).includes('/api/brinks-price-list')) {
        return Promise.resolve({
          data: {
            items: [
              { _id: 'b1', sku: 'DC-1', description: 'Door contact', bhsPrice: 10 },
            ],
          },
        });
      }
      if (String(url).includes('/api/inventory')) return Promise.resolve({ data: [] });
      return Promise.resolve({ data: { quickPicks: [contact] } });
    });

    renderPage();
    await openSection('Quick pick list');
    const price = await screen.findByLabelText('Price for Door contact');
    expect(price).toHaveValue(32.5);
    const useBhs = screen.getByRole('checkbox', { name: 'Use BHS price for Door contact' });
    expect(useBhs).not.toBeChecked();
    await user.click(useBhs);
    expect(useBhs).toBeChecked();
    expect(price).toHaveValue(10);

    await openSection('Add a part');
    fireEvent.change(screen.getByLabelText('New SKU'), { target: { value: 'DC-1' } });
    fireEvent.change(screen.getByLabelText('New description'), { target: { value: 'Door contact' } });
    await user.click(screen.getByRole('checkbox', { name: 'Use BHS price for new part' }));
    expect(screen.getByLabelText('New price')).toHaveValue(10);
  });

  test('adds a quantity for an out-of-stock part onto its inventory record', async () => {
    const user = userEvent.setup();
    let shelf = [{ _id: 'i1', name: 'Door contact', sku: 'DC-1', currentStock: 0, lastPrice: 13.92 }];
    axios.get.mockImplementation((url) => {
      if (String(url).includes('/api/inventory')) return Promise.resolve({ data: shelf });
      return Promise.resolve({ data: { quickPicks: [contact] } });
    });
    axios.post.mockImplementation((url, body) => {
      if (String(url).includes('/stock')) {
        shelf = [{ ...shelf[0], currentStock: body.quantity }];
        return Promise.resolve({ data: { item: shelf[0] } });
      }
      return Promise.resolve({ data: {} });
    });
    renderPage();
    await openSection('Quick pick list');
    const door = (await screen.findByLabelText('Description for Door contact')).closest('li');
    expect(within(door).getByText('Out of stock')).toBeInTheDocument();

    const addGroup = within(door).getByLabelText('Quantity for Door contact').closest('[data-stock-action]');
    expect(addGroup).toHaveAttribute('data-stock-action', 'add');
    expect(within(addGroup).getByText('Add quantity')).toBeInTheDocument();
    expect(within(addGroup).getByRole('button', { name: 'Add to inventory' })).toBeInTheDocument();
    expect(within(addGroup).queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();

    const setGroup = within(door).getByLabelText('On hand for Door contact').closest('[data-stock-action]');
    expect(setGroup).toHaveAttribute('data-stock-action', 'set');
    expect(within(setGroup).getByText('On hand')).toBeInTheDocument();
    expect(within(setGroup).getByRole('button', { name: 'Set on hand' })).toBeInTheDocument();

    const partActions = door.querySelector('[data-part-actions]');
    expect(within(partActions).getByRole('button', { name: 'Save' })).toBeInTheDocument();
    expect(within(partActions).getByRole('button', { name: 'Remove' })).toBeInTheDocument();
    expect(within(partActions).queryByRole('button', { name: 'Add to inventory' })).not.toBeInTheDocument();
    expect(within(partActions).queryByRole('button', { name: 'Set on hand' })).not.toBeInTheDocument();

    fireEvent.change(within(door).getByLabelText('Quantity for Door contact'), { target: { value: '3' } });
    await user.click(within(door).getByRole('button', { name: 'Add to inventory' }));

    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining('/api/inventory/i1/stock'),
        { type: 'add', quantity: 3, reason: 'Added from quick picks' },
        expect.any(Object)
      );
    });
    expect(within(door).getByText('In stock, 3 on hand')).toBeInTheDocument();
    expect(within(door).getByRole('button', { name: 'Add to inventory' })).toBeInTheDocument();
    expect(within(door).getByLabelText('On hand for Door contact')).toHaveValue(3);

    fireEvent.change(within(door).getByLabelText('On hand for Door contact'), { target: { value: '1' } });
    await user.click(within(door).getByRole('button', { name: 'Set on hand' }));

    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining('/api/inventory/i1/stock'),
        { type: 'set', quantity: 1, reason: 'Corrected from quick picks' },
        expect.any(Object)
      );
    });
    expect(within(door).getByText('In stock, 1 on hand')).toBeInTheDocument();

    fireEvent.change(within(door).getByLabelText('Quantity for Door contact'), { target: { value: '2' } });
    await user.click(within(door).getByRole('button', { name: 'Add to inventory' }));

    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining('/api/inventory/i1/stock'),
        { type: 'add', quantity: 2, reason: 'Added from quick picks' },
        expect.any(Object)
      );
    });
  });
});
