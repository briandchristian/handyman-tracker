/**
 * Public service and service-area pages.
 * Each service has its own heading and copy. The service-area page names the
 * Middle Tennessee cities in original regional copy, not a duplicated city
 * template. Homepage service cards link to those pages.
 */

import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from '../App';

const CITIES = [
  'Selmer',
  'Savannah',
  'Clifton',
  'Waynesboro',
  'Lawrenceburg',
  'Pulaski',
  'Fayetteville',
  'Lynchburg',
  'Tullahoma',
  'Decherd',
  'Winchester',
  'Monteagle',
  'Columbia',
  'Chapel Hill',
  'Shelbyville',
  'Hohenwald',
  'Franklin',
  'Nashville',
];

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>
  );
}

describe('public service pages', () => {
  test.each([
    ['/services/burglar-alarms', /burglar alarm installation/i],
    ['/services/fire-alarms', /fire alarm installation/i],
    ['/services/cctv', /cctv and monitoring/i],
    ['/services/access-control', /access control installation/i],
    ['/services/networking', /network installation/i],
    ['/services/structured-wiring', /structured wiring/i],
    ['/services/home-automation', /home automation/i],
  ])('%s has its own heading', (path, heading) => {
    renderAt(path);
    expect(screen.getByRole('heading', { level: 1, name: heading })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /request a bid/i })).toHaveAttribute('href', '/bid');
  });

  test('service area names every city the company covers', () => {
    renderAt('/service-area');
    expect(
      screen.getByRole('heading', { level: 1, name: /middle tennessee service area/i })
    ).toBeInTheDocument();
    for (const city of CITIES) {
      expect(screen.getByText(new RegExp(city))).toBeInTheDocument();
    }
    expect(screen.getAllByText(/2622/).length).toBeGreaterThan(0);
  });

  test('an unknown service is a noindex not-found page without a canonical URL', () => {
    renderAt('/services/not-a-real-service');
    expect(screen.getByRole('heading', { level: 1, name: /page not found/i })).toBeInTheDocument();
    expect(document.querySelector('meta[name="robots"]')).toHaveAttribute('content', 'noindex, follow');
    expect(document.querySelector('link[rel="canonical"]')).toBeNull();
  });

  test('an old URL renders not-found instead of the homepage', () => {
    renderAt('/old-handyman-page');
    expect(screen.getByRole('heading', { level: 1, name: /page not found/i })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: /security you can trust/i })).not.toBeInTheDocument();
    expect(document.querySelector('meta[name="robots"]')).toHaveAttribute('content', 'noindex, follow');
    expect(document.querySelector('link[rel="canonical"]')).toBeNull();
  });

  test('networking, structured wiring, and home automation pages name the work and the license', () => {
    renderAt('/services/networking');
    expect(screen.getByText(/cameras, the alarm communicator/i)).toBeInTheDocument();
    expect(screen.getAllByText(/2622/).length).toBeGreaterThan(0);

    renderAt('/services/structured-wiring');
    expect(screen.getByText(/labeled in the closet/i)).toBeInTheDocument();

    renderAt('/services/home-automation');
    expect(screen.getByText(/lights, locks, and the thermostat/i)).toBeInTheDocument();
  });

  test('a published service page stays indexable', () => {
    renderAt('/services/burglar-alarms');
    expect(document.querySelector('meta[name="robots"]')).toHaveAttribute('content', 'index, follow');
    expect(document.querySelector('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://www.christian-security-services.com/services/burglar-alarms'
    );
  });

  test('homepage service cards link to the service pages and the service area', () => {
    renderAt('/');
    const burglarCard = screen.getByRole('link', { name: /burglar alarms/i });
    expect(burglarCard).toHaveAttribute('href', '/services/burglar-alarms');
    expect(burglarCard).toHaveAccessibleName(/intrusion detection/i);
    expect(screen.getByRole('link', { name: /fire alarms/i })).toHaveAttribute(
      'href',
      '/services/fire-alarms'
    );
    expect(screen.getByRole('link', { name: /cctv/i })).toHaveAttribute('href', '/services/cctv');
    expect(screen.getByRole('link', { name: /access control/i })).toHaveAttribute(
      'href',
      '/services/access-control'
    );
    const networkingCard = screen.getByRole('link', { name: /networking/i });
    expect(networkingCard).toHaveAttribute('href', '/services/networking');
    expect(networkingCard.querySelector('svg')).toBeTruthy();
    expect(networkingCard).toHaveClass('border-emerald-200', 'shadow-md');
    const wiringCard = screen.getByRole('link', { name: /structured wiring/i });
    expect(wiringCard).toHaveAttribute('href', '/services/structured-wiring');
    expect(wiringCard.querySelector('svg')).toBeTruthy();
    const automationCard = screen.getByRole('link', { name: /home automation/i });
    expect(automationCard).toHaveAttribute('href', '/services/home-automation');
    expect(automationCard.querySelector('svg')).toBeTruthy();
    expect(screen.getByRole('link', { name: /service area/i })).toHaveAttribute(
      'href',
      '/service-area'
    );
  });
});
