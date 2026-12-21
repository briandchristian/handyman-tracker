/**
 * Public service and service-area pages.
 * Each service has its own heading and copy. The service-area page names the
 * Middle Tennessee cities in original regional copy, not a duplicated city
 * template. Homepage service cards link to those pages.
 * Church security is its own page. Every other service page links to it
 * and each service page answers its own questions.
 * Burglar alarms, cameras, and church security link to the estimate as
 * "See an alarm estimate". The other services keep the Build a Bid label.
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
    ['/services/church-security', /^church security$/i],
  ])('%s has its own heading', (path, heading) => {
    renderAt(path);
    expect(screen.getByRole('heading', { level: 1, name: heading })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /request a bid/i })).toHaveAttribute('href', '/bid');
    const buildBidLinks = screen.getAllByRole('link', { name: /build a bid/i });
    expect(buildBidLinks.length).toBeGreaterThanOrEqual(2);
    expect(buildBidLinks.every((link) => link.getAttribute('href') === '/build-a-bid')).toBe(true);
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
    expect(
      screen.queryByRole('heading', {
        level: 1,
        name: /licensed alarm and security installation/i,
      })
    ).not.toBeInTheDocument();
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

  test.each([
    '/services/burglar-alarms',
    '/services/cctv',
    '/services/church-security',
  ])('%s links to the estimate in the words a searcher would use', (path) => {
    renderAt(path);
    expect(screen.getByRole('link', { name: 'See an alarm estimate' })).toHaveAttribute('href', '/build-a-bid');
  });

  test('a fire alarm page keeps the Build a Bid label on its own button', () => {
    renderAt('/services/fire-alarms');
    expect(screen.getAllByRole('link', { name: /^build a bid$/i }).length).toBeGreaterThanOrEqual(3);
    expect(screen.queryByRole('link', { name: 'See an alarm estimate' })).not.toBeInTheDocument();
  });

  test('a published service page stays indexable', () => {
    renderAt('/services/burglar-alarms');
    expect(document.querySelector('meta[name="robots"]')).toHaveAttribute('content', 'index, follow');
    expect(document.querySelector('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://www.christian-security-services.com/services/burglar-alarms'
    );
  });

  const OTHER_SERVICES = [
    '/services/burglar-alarms',
    '/services/fire-alarms',
    '/services/cctv',
    '/services/access-control',
    '/services/networking',
    '/services/structured-wiring',
    '/services/home-automation',
  ];

  test('church security is indexable, answers the query, and links to the systems a church uses', () => {
    renderAt('/services/church-security');
    expect(screen.getByRole('heading', { level: 1, name: /^church security$/i })).toBeInTheDocument();
    expect(document.querySelector('meta[name="robots"]')).toHaveAttribute('content', 'index, follow');
    expect(document.querySelector('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://www.christian-security-services.com/services/church-security'
    );
    expect(screen.getByRole('heading', { level: 3, name: /what does church security include/i })).toBeInTheDocument();
    const main = screen.getByRole('main');
    for (const href of ['/services/burglar-alarms', '/services/fire-alarms', '/services/cctv', '/services/access-control']) {
      expect(main.querySelector(`a[href="${href}"]`)).toBeTruthy();
    }
    const data = JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent);
    const faq = data['@graph'].find((node) => node['@type'] === 'FAQPage');
    expect(faq.mainEntity.length).toBeGreaterThanOrEqual(2);
    expect(faq.mainEntity[0]['@type']).toBe('Question');
    expect(faq.mainEntity[0].acceptedAnswer['@type']).toBe('Answer');
  });

  test.each(OTHER_SERVICES)('%s links to church security and answers its own questions', (path) => {
    renderAt(path);
    const main = screen.getByRole('main');
    expect(main.querySelector('a[href="/services/church-security"]')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: /^questions$/i })).toBeInTheDocument();
    expect(main.querySelectorAll('h3').length).toBeGreaterThanOrEqual(2);
    const data = JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent);
    const faq = data['@graph'].find((node) => node['@type'] === 'FAQPage');
    expect(faq.mainEntity.map((item) => item.name).join(' ')).not.toMatch(/what does church security include/i);
  });

  test('homepage service cards link to the service pages and the service area', () => {
    renderAt('/');
    const services = screen.getByTestId('marketing-services');
    const burglarCard = services.querySelector('a[href="/services/burglar-alarms"]');
    expect(burglarCard).toHaveAccessibleName(/intrusion detection/i);
    expect(services.querySelector('a[href="/services/fire-alarms"]')).toBeTruthy();
    expect(services.querySelector('a[href="/services/cctv"]')).toBeTruthy();
    expect(services.querySelector('a[href="/services/access-control"]')).toBeTruthy();
    const networkingCard = services.querySelector('a[href="/services/networking"]');
    expect(networkingCard.querySelector('svg')).toBeTruthy();
    expect(networkingCard).toHaveClass('border-emerald-200', 'shadow-md');
    const wiringCard = services.querySelector('a[href="/services/structured-wiring"]');
    expect(wiringCard.querySelector('svg')).toBeTruthy();
    const automationCard = services.querySelector('a[href="/services/home-automation"]');
    expect(automationCard.querySelector('svg')).toBeTruthy();
    expect(
      screen.getAllByRole('link', { name: /service area/i }).every((link) => link.getAttribute('href') === '/service-area')
    ).toBe(true);
  });
});
