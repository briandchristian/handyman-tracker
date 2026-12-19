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

  test('the prerendered build-a-bid page does not tell customers that part prices stay hidden', () => {
    const html = renderPublicPath('/build-a-bid');
    expect(html).toContain('Build a bid');
    expect(html).toContain('Answer one question at a time. You will see one total.');
    expect(html).not.toContain('The price of each part stays hidden');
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
