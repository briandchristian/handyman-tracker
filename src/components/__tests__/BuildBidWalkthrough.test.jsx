/**
 * Public walkthrough. One question per screen, with its explanation.
 * The running total comes from the server. Part prices stay off the page.
 * More than 4 cameras asks for a custom bid.
 * A count of 0 opens the package page and counts one finished look.
 */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import axios from 'axios';
import BuildBidWalkthrough from '../BuildBidWalkthrough';

jest.mock('axios');

const doors = {
  id: 'doors',
  question: 'How many doors do you have?',
  explanation: 'Count the egress doors people use to enter or leave.',
  answer: 'count',
  max: null,
  cameras: false,
  system: 'burglar',
};

const thermostat = {
  id: 'thermostat',
  question: 'Do you need a thermostat?',
  explanation: 'It can follow the alarm so the heat or air turns back on when the system is disarmed.',
  answer: 'yes-no',
  max: 1,
  cameras: false,
  system: 'burglar',
};

const cameras = {
  id: 'cameras',
  question: 'How many cameras do you need?',
  explanation: 'Price up to 4 cameras here.',
  answer: 'count',
  max: 4,
  cameras: true,
  system: 'cameras',
};

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/build-a-bid']}>
      <Routes>
        <Route path="/build-a-bid" element={<BuildBidWalkthrough />} />
        <Route path="/bid" element={<h1>Request a Bid</h1>} />
        <Route path="/" element={<h1>Home</h1>} />
      </Routes>
    </MemoryRouter>
  );
}

async function chooseSystems(user, names) {
  await user.click(await screen.findByRole('button', { name: 'Start' }));
  for (const name of names) {
    await user.click(screen.getByRole('checkbox', { name }));
  }
  await user.click(screen.getByRole('button', { name: 'Continue' }));
}

describe('Build a bid walkthrough', () => {
  test('lets search engines list the page', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Alarm system estimate' })).toBeInTheDocument();
    expect(document.querySelector('meta[name="robots"]')).toHaveAttribute('content', 'index, follow');
    expect(document.title).toBe('Alarm System Estimate | Christian Security Services');
    expect(document.querySelector('meta[name="description"]')).toHaveAttribute(
      'content',
      'Price a burglar alarm for your building and see one total. Doors, detectors, and up to four cameras. Tennessee alarm contractor ID 2622.'
    );
    expect(document.querySelector('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://www.christian-security-services.com/build-a-bid'
    );
  });

  test('a failed load keeps the questions on the start screen until Start', async () => {
    const user = userEvent.setup();
    axios.get.mockRejectedValue(new Error('network'));
    renderPage();

    expect(await screen.findByText('How many doors do you have?')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Start' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText('Failed to load the questions.')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Start' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Failed to load the questions.');
    expect(screen.getByText('How many doors do you have?')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'What are you looking for?' })).not.toBeInTheDocument();
  });

  test('the start screen explains the estimate and does not say part prices stay hidden', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Alarm system estimate' })).toBeInTheDocument();
    expect(screen.getByText('Build a bid')).toBeInTheDocument();
    expect(screen.getByText('Price an alarm system for your building and see one total before you call.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'What the total includes' })).toBeInTheDocument();
    expect(screen.getByText(/The total is one estimate for the questions listed above/i, { selector: 'p' })).toBeInTheDocument();
    expect(screen.getByText(/Tennessee alarm contracting company ID 2622/i, { selector: 'p' })).toBeInTheDocument();
    expect(screen.getByText(/More than four cameras needs a custom bid/i, { selector: 'p' })).toBeInTheDocument();
    expect(screen.getByText(/from Selmer and Savannah through Columbia to Franklin and Nashville/i, { selector: 'p' })).toBeInTheDocument();
    expect(screen.queryByText(/The price of each part stays hidden/i)).not.toBeInTheDocument();
  });

  beforeEach(() => {
    axios.get.mockResolvedValue({ data: { steps: [doors, thermostat, cameras] } });
    axios.post.mockImplementation((url, body) => {
      const answers = body?.answers || {};
      if (Number(answers.cameras) > 4) {
        return Promise.resolve({
          data: { total: 65, error: 'A custom bid needs to be performed.' },
        });
      }
      const doorCount = Number(answers.doors) || 0;
      const thermostatCount = answers.thermostat === 'yes' ? 1 : 0;
      return Promise.resolve({ data: { total: doorCount * 32.5 + thermostatCount * 10 } });
    });
  });

  test('asks one question at a time and shows the server total', async () => {
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByRole('button', { name: 'Start' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'How many doors do you have?' })).not.toBeInTheDocument();
    await chooseSystems(user, ['Burglar alarm']);
    expect(screen.getByRole('heading', { name: 'How many doors do you have?' })).toBeInTheDocument();
    expect(screen.getByText('Count the egress doors people use to enter or leave.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Do you need a thermostat?' })).not.toBeInTheDocument();
    expect(screen.queryByText(/32\.5/)).not.toBeInTheDocument();
    expect(screen.queryByText(/DC-1/)).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('How many'), { target: { value: '2' } });
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('Running total $65.00');
    });
    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining('/api/build-bid/total'),
        { answers: expect.objectContaining({ doors: '2' }) }
      );
    });
    expect(JSON.stringify(axios.post.mock.calls)).not.toContain('32.5');

    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('heading', { name: 'Do you need a thermostat?' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'How many doors do you have?' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Yes' }));
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('Running total $75.00');
    });

    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('heading', { name: 'How many doors do you have?' })).toBeInTheDocument();
    expect(screen.getByLabelText('How many')).toHaveValue(2);
  });

  test('a fifth camera asks for a custom bid and stays out of the total', async () => {
    const user = userEvent.setup();
    renderPage();
    expect(await screen.findByRole('button', { name: 'Start' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'How many doors do you have?' })).not.toBeInTheDocument();
    await chooseSystems(user, ['Burglar alarm', 'Cameras']);
    expect(screen.getByRole('heading', { name: 'How many doors do you have?' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('How many'), { target: { value: '2' } });
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('Running total $65.00');
    });

    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('heading', { name: 'How many cameras do you need?' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('How many'), { target: { value: '5' } });

    expect(await screen.findByRole('alert')).toHaveTextContent('A custom bid needs to be performed.');
    expect(screen.getByRole('status')).toHaveTextContent('Running total $65.00');
    expect(screen.queryByText(/180/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'See the offer' }));
    expect(screen.getByRole('heading', { name: 'How many cameras do you need?' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Your package' })).not.toBeInTheDocument();
  });

  test('a count of 0 opens the package and records one finish', async () => {
    const user = userEvent.setup();
    document.cookie = 'css_bid_finish=; Max-Age=0';
    localStorage.removeItem('privacyOptOut');
    axios.post.mockImplementation((url) => {
      if (String(url).includes('/api/build-bid/offer')) {
        return Promise.resolve({
          data: {
            logo: '/logo.png',
            companyNameLine1: 'CHRISTIAN',
            companyNameLine2: 'SECURITY',
            companyNameLine3: 'SERVICES',
            license: 'Tennessee Alarm Systems Contractor License #: 2622',
            phone: '(931) 279-7879',
            bidAmountLabel: 'Bid Amount',
            includedHeading: "What's Included:",
            includedItems: ['- All equipment and materials'],
            lines: [],
            total: 0,
          },
        });
      }
      if (String(url).includes('/api/build-bid/finish')) {
        return Promise.resolve({ data: { counted: true } });
      }
      return Promise.resolve({ data: { total: 0 } });
    });

    renderPage();
    await chooseSystems(user, ['Burglar alarm']);
    fireEvent.change(screen.getByLabelText('How many'), { target: { value: '0' } });
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('button', { name: 'No' }));
    await user.click(screen.getByRole('button', { name: 'See the offer' }));

    expect(await screen.findByRole('heading', { name: 'Your package' })).toBeInTheDocument();
    const main = screen.getByTestId('build-bid-main');
    expect(within(main).getByText('CHRISTIAN SECURITY SERVICES')).toBeInTheDocument();
    expect(within(main).getByText('Tennessee Alarm Systems Contractor License #: 2622')).toBeInTheDocument();
    expect(within(main).getByText('(931) 279-7879')).toBeInTheDocument();
    expect(within(main).getByText('Bid Amount $0.00')).toBeInTheDocument();
    expect(within(main).getByText('This price is only an estimate and is subject to change.')).toBeInTheDocument();
    expect(screen.getByText("What's Included:")).toBeInTheDocument();
    expect(screen.getByText('- All equipment and materials')).toBeInTheDocument();
    expect(screen.queryByText(/32\.5/)).not.toBeInTheDocument();
    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining('/api/build-bid/finish'),
        { visitor: expect.stringMatching(/^[A-Za-z0-9-]{8,80}$/) }
      );
      expect(document.cookie).toContain('css_bid_finish=');
    });
  });

  test('submits the shown package through the same bid request', async () => {
    const user = userEvent.setup();
    const fbq = jest.fn();
    window.fbq = fbq;
    axios.post.mockImplementation((url) => {
      if (String(url).includes('/api/build-bid/offer')) {
        return Promise.resolve({
          data: {
            logo: '/logo.png',
            companyNameLine1: 'CHRISTIAN',
            companyNameLine2: 'SECURITY',
            companyNameLine3: 'SERVICES',
            license: 'Tennessee Alarm Systems Contractor License #: 2622',
            phone: '(931) 279-7879',
            bidAmountLabel: 'Bid Amount',
            includedHeading: "What's Included:",
            includedItems: ['- All equipment and materials'],
            lines: [{ text: 'Door contacts on the egress doors.', quantity: 2 }],
            total: 153.8,
          },
        });
      }
      if (String(url).includes('/api/build-bid/finish')) {
        return Promise.resolve({ data: { counted: true } });
      }
      if (String(url).includes('/api/customer-bid')) {
        return Promise.resolve({ data: { msg: 'Bid request submitted successfully! We will contact you soon.' } });
      }
      return Promise.resolve({ data: { total: 153.8 } });
    });

    renderPage();
    await chooseSystems(user, ['Burglar alarm']);
    fireEvent.change(screen.getByLabelText('How many'), { target: { value: '0' } });
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('button', { name: 'No' }));
    await user.click(screen.getByRole('button', { name: 'See the offer' }));
    await user.click(await screen.findByRole('button', { name: 'Submit' }));

    expect(screen.getByRole('heading', { name: 'Request a Bid' })).toBeInTheDocument();
    expect(screen.getByLabelText('Name')).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toBeInTheDocument();
    expect(screen.getByLabelText('Phone')).toBeInTheDocument();
    expect(screen.getByLabelText(/Address/)).toBeInTheDocument();
    expect(screen.getByLabelText('Bid name')).toBeInTheDocument();
    expect(screen.getByLabelText('Description')).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText('Your Name *'), 'Jane Doe');
    await user.type(screen.getByPlaceholderText('Email *'), 'jane@example.com');
    await user.type(screen.getByPlaceholderText(/Phone/), '9312797879');
    await user.type(screen.getByPlaceholderText('Address (optional)'), '10 Main St');
    await user.type(screen.getByPlaceholderText('Bid name *'), 'Shop alarm');
    await user.type(screen.getByPlaceholderText('Bid description *'), 'Doors and a thermostat');
    await user.click(screen.getByRole('button', { name: 'Submit Bid Request' }));

    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(
        expect.stringContaining('/api/customer-bid'),
        expect.objectContaining({
          name: 'Jane Doe',
          email: 'jane@example.com',
          phone: '931-279-7879',
          address: '10 Main St',
          projectName: 'Shop alarm',
          projectDescription: 'Doors and a thermostat',
          packageOffer: expect.objectContaining({
            total: 153.8,
            lines: [{ text: 'Door contacts on the egress doors.', quantity: 2 }],
          }),
        })
      );
    });
    expect(fbq).toHaveBeenCalledWith('track', 'Lead');
    const main = screen.getByTestId('build-bid-main');
    expect(within(main).getByRole('status')).toHaveTextContent(
      'Bid request submitted successfully! We will contact you soon.'
    );
    expect(within(main).queryByLabelText('Name')).not.toBeInTheDocument();
    expect(within(main).queryByRole('button', { name: 'Submit Bid Request' })).not.toBeInTheDocument();
    expect(within(main).queryByRole('button', { name: 'Back' })).not.toBeInTheDocument();
    await user.click(within(main).getByRole('button', { name: 'Home' }));
    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    delete window.fbq;
  });

  test('stays on Build a Bid when no question is offered until a choice continues', async () => {
    const user = userEvent.setup();
    axios.get.mockResolvedValue({ data: { steps: [] } });
    renderPage();
    const main = await screen.findByTestId('build-bid-main');
    expect(await within(main).findByText('No questions are ready yet.')).toBeInTheDocument();
    expect(within(main).queryByRole('link', { name: /custom request|request a bid/i })).not.toBeInTheDocument();
    await chooseSystems(user, ['Access Control']);
    expect(await screen.findByRole('heading', { name: 'Request a Bid' })).toBeInTheDocument();
  });

  test('continues to Custom Request when a selected system has no quick picks', async () => {
    const user = userEvent.setup();
    renderPage();
    await chooseSystems(user, ['Burglar alarm', 'Access Control']);
    expect(await screen.findByRole('heading', { name: 'Request a Bid' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'How many doors do you have?' })).not.toBeInTheDocument();
  });

  test('shows a category added on the admin list', async () => {
    const user = userEvent.setup();
    axios.get.mockResolvedValue({
      data: {
        steps: [doors],
        systems: ['fire-alarm'],
        categories: [{ id: 'fire-alarm', label: 'Fire alarm' }],
      },
    });
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Start' }));
    expect(screen.getByRole('checkbox', { name: 'Fire alarm' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Burglar alarm' })).not.toBeInTheDocument();
    expect(screen.getByText('Choose Fire alarm.')).toBeInTheDocument();
  });

  test('shows only the systems saved at the top of the admin list', async () => {
    const user = userEvent.setup();
    axios.get.mockResolvedValue({
      data: { steps: [doors, thermostat, cameras], systems: ['burglar', 'cameras'] },
    });
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Start' }));
    expect(screen.getByRole('checkbox', { name: 'Burglar alarm' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Cameras' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Access Control' })).not.toBeInTheDocument();
  });

  test('asks for a choice before continuing', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Start' }));
    expect(screen.getByRole('heading', { name: 'What are you looking for?' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Burglar alarm' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Cameras' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Access Control' })).not.toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Choose at least one.');
    expect(screen.queryByRole('heading', { name: 'Request a Bid' })).not.toBeInTheDocument();
  });
});
