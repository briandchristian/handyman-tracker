/**
 * The prerender entry renders the same public App tree the browser hydrates,
 * so the first HTML response already contains the page copy.
 */

import { renderPublicPath } from './entry-server';

describe('renderPublicPath', () => {
  test('unknown URLs render the not-found page instead of the homepage', () => {
    const html = renderPublicPath('/old-handyman-page');
    expect(html).toContain('Page not found');
    expect(html).not.toContain('Licensed alarm and security installation in Middle Tennessee');
  });

  test('prerenders the privacy policy, including the Google Signals disclosure', () => {
    const html = renderPublicPath('/privacy-policy');
    expect(html).toContain('Privacy policy');
    expect(html).toContain('Google Analytics &amp; Data Association');
    expect(html).toContain('Google Signals');
    expect(html).toContain('G-24HYB6KRJX');
  });

  test('includes service-area cities in the HTML string', () => {
    const html = renderPublicPath('/service-area');
    expect(html).toContain('Selmer');
    expect(html).toContain('Nashville');
    expect(html).toContain('Monteagle');
    expect(html).not.toContain('dashboard-component');
  });

  test('the prerendered build-a-bid page is an alarm estimate, not a hidden-price notice', () => {
    const html = renderPublicPath('/build-a-bid');
    expect(html).toContain('Alarm system estimate');
    expect(html).toContain('Build a bid');
    expect(html).toContain('Price an alarm system for your building and see one total before you call.');
    expect(html).toContain('What the total includes');
    expect(html).toContain('The total is one estimate for the questions listed above.');
    expect(html).toContain('Tennessee alarm contracting company ID 2622');
    expect(html).toContain('More than four cameras needs a custom bid.');
    expect(html).toContain('from Selmer and Savannah through Columbia to Franklin and Nashville.');
    expect(html).not.toContain('The price of each part stays hidden');
  });

  test('the prerendered build-a-bid page lists the questions instead of the load error', () => {
    const html = renderPublicPath('/build-a-bid');
    expect(html).toContain('How many Keypads do you want?');
    expect(html).toContain('How many doors do you have?');
    expect(html).toContain('How many motion detectors do you need?');
    expect(html).toContain('How many smoke detectors do you need?');
    expect(html).toContain('How many glassbreak detectors do you need?');
    expect(html).toContain('Do you need a thermostat?');
    expect(html).toContain('How many cameras do you need?');
    expect(html).toContain('Count the egress doors people use to enter or leave the building.');
    expect(html).not.toContain('Failed to load the questions.');
  });

  test('the prerendered church security page names the work, the questions, and the related systems', () => {
    const html = renderPublicPath('/services/church-security');
    expect(html).toContain('Church security');
    expect(html).toContain('What does church security include?');
    expect(html).toContain('href="/services/burglar-alarms"');
    expect(html).toContain('href="/services/cctv"');
    expect(html).not.toContain('Failed to load the questions.');
  });

  test('the prerendered homepage names the trade, the towns, and the Leoma address', () => {
    const html = renderPublicPath('/');
    expect(html).toContain('Licensed alarm and security installation in Middle Tennessee');
    expect(html).toContain('homes, churches, offices, and shops');
    expect(html).toContain('54 Purcell Road');
    expect(html).toContain('Leoma, TN 38468');
    expect(html).toContain('HomeAndConstructionBusiness');
  });
});
