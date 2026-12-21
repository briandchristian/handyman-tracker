/**
 * Public search metadata for www.christian-security-services.com.
 * The sitemap lists only indexable marketing URLs. Staff, login, and API
 * routes stay out of it. LocalBusiness data names the license, phone, and
 * the Middle Tennessee cities the company actually serves.
 */

import {
  SITE_ORIGIN,
  INDEXABLE_PAGES,
  SERVICE_REGIONS,
  buildLocalBusinessJsonLd,
  buildRobotsTxt,
  buildSitemapXml,
  applySeoTemplate,
  toStaticNotFoundDocument,
  toStaffAppDocument,
} from './siteMetadata';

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

describe('public search metadata', () => {
  test('sitemap lists the marketing pages on the www host and nothing private', () => {
    const xml = buildSitemapXml();
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);

    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(locs).toEqual(INDEXABLE_PAGES.map((page) => `${SITE_ORIGIN}${page.path === '/' ? '/' : page.path}`));
    expect(locs).toEqual(
      expect.arrayContaining([
        `${SITE_ORIGIN}/`,
        `${SITE_ORIGIN}/bid`,
        `${SITE_ORIGIN}/build-a-bid`,
        `${SITE_ORIGIN}/service-area`,
        `${SITE_ORIGIN}/services/burglar-alarms`,
        `${SITE_ORIGIN}/services/fire-alarms`,
        `${SITE_ORIGIN}/services/cctv`,
        `${SITE_ORIGIN}/services/access-control`,
        `${SITE_ORIGIN}/services/networking`,
        `${SITE_ORIGIN}/services/structured-wiring`,
        `${SITE_ORIGIN}/services/home-automation`,
        `${SITE_ORIGIN}/services/church-security`,
        `${SITE_ORIGIN}/privacy-policy`,
      ])
    );
    expect(xml).toContain('<lastmod>2026-12-21</lastmod>');
    expect(xml).not.toMatch(/\/login|\/dashboard|\/customers|\/api\//);
    expect(new Set(INDEXABLE_PAGES.map((page) => page.title)).size).toBe(INDEXABLE_PAGES.length);
    expect(new Set(INDEXABLE_PAGES.map((page) => page.description)).size).toBe(
      INDEXABLE_PAGES.length
    );
  });

  test('robots.txt points at the sitemap and blocks staff and API paths', () => {
    const robots = buildRobotsTxt();
    expect(robots).toContain(`Sitemap: ${SITE_ORIGIN}/sitemap.xml`);
    expect(robots).toContain('Disallow: /api/');
    expect(robots).toContain('Disallow: /dashboard');
    expect(robots).toContain('Disallow: /customers');
    expect(robots).toContain('Disallow: /quick-picks');
    expect(robots).toContain('Disallow: /bid-template');
    const lines = robots.split('\n').map((line) => line.trim());
    expect(lines).not.toContain('Disallow: /service-area');
    expect(lines).not.toContain('Disallow: /bid');
    expect(lines).not.toContain('Disallow: /build-a-bid');
  });

  test('the build-a-bid listing is an alarm estimate', () => {
    const page = INDEXABLE_PAGES.find((item) => item.path === '/build-a-bid');
    expect(page.title).toBe('Alarm System Estimate | Christian Security Services');
    expect(page.description).toBe(
      'Price a burglar alarm for your building and see one total. Doors, detectors, and up to four cameras. Tennessee alarm contractor ID 2622.'
    );
  });

  test('local business data includes the license, phone, street address, and every service city', () => {
    const data = buildLocalBusinessJsonLd();
    const served = data.areaServed.map((city) => city.name);
    const offered = data.hasOfferCatalog.itemListElement.map((item) => item.itemOffered.name);

    expect(data['@type']).toBe('HomeAndConstructionBusiness');
    expect(data.name).toBe('Christian Security Services');
    expect(data.url).toBe(`${SITE_ORIGIN}/`);
    expect(data.telephone).toBe('+1-931-279-7879');
    expect(data.identifier).toMatch(/2622/);
    expect(data.address).toEqual({
      '@type': 'PostalAddress',
      streetAddress: '54 Purcell Road',
      addressLocality: 'Leoma',
      addressRegion: 'TN',
      postalCode: '38468',
      addressCountry: 'US',
    });
    expect(data.description).toMatch(/networking/i);
    expect(data.description).toMatch(/structured wiring/i);
    expect(data.description).toMatch(/home automation/i);
    expect(data.sameAs).toEqual(['https://www.facebook.com/829389896934473']);
    expect(offered).toEqual([
      'Burglar alarms',
      'Fire alarms',
      'CCTV & monitoring',
      'Access control',
      'Networking',
      'Structured wiring',
      'Home automation',
      'Church security',
    ]);
    expect(data.knowsAbout).toContain('Church security');
    expect(served).toEqual(expect.arrayContaining(CITIES));
    expect(served).toHaveLength(CITIES.length);
    expect(SERVICE_REGIONS.flatMap((region) => region.cities)).toEqual(
      expect.arrayContaining(CITIES)
    );
  });

  test('applySeoTemplate puts the page title, canonical URL, and rendered body in the HTML shell', () => {
    const html = applySeoTemplate('<html><head><title>Old</title></head><body><div id="root"></div></body></html>', {
      title: 'Burglar alarms | Christian Security Services',
      description: 'Intrusion alarms for homes and businesses.',
      canonical: `${SITE_ORIGIN}/services/burglar-alarms`,
      robots: 'index, follow',
      body: '<h1>Burglar alarm installation</h1>',
    });

    expect(html).toContain('<title>Burglar alarms | Christian Security Services</title>');
    expect(html).toContain(`<link rel="canonical" href="${SITE_ORIGIN}/services/burglar-alarms" />`);
    expect(html).toContain('<h1>Burglar alarm installation</h1>');
    expect(html).not.toContain('<title>Old</title>');
    expect(html).not.toContain('<div id="root"></div>');
  });

  test('the not-found document is noindex, keeps the Google tag, and does not canonicalize to the homepage', () => {
    const html = toStaticNotFoundDocument(
      `<html><head><script async src="https://www.googletagmanager.com/gtag/js?id=G-24HYB6KRJX"></script><script type="module" src="/assets/index-abc.js"></script><title>Old</title></head><body><div id="root"></div></body></html>`,
      '<h1>Page not found</h1>'
    );

    expect(html).toContain('<meta name="robots" content="noindex, follow" />');
    expect(html).toContain('<h1>Page not found</h1>');
    expect(html).toContain('googletagmanager.com/gtag/js');
    expect(html).not.toContain('rel="canonical"');
    expect(html).not.toContain('og:url');
    expect(html).not.toContain('/assets/index-abc.js');
    expect(html).not.toContain(`${SITE_ORIGIN}/"`);
  });

  test('the staff app document is noindex, keeps the app bundle, and does not canonicalize to the homepage', () => {
    const html = toStaffAppDocument(
      `<html><head><script async src="https://www.googletagmanager.com/gtag/js?id=G-24HYB6KRJX"></script><script type="module" src="/assets/index-abc.js"></script><title>Old</title></head><body><div id="root"></div></body></html>`
    );

    expect(html).toContain('<meta name="robots" content="noindex, nofollow" />');
    expect(html).toContain('googletagmanager.com/gtag/js');
    expect(html).toContain('/assets/index-abc.js');
    expect(html).toContain('<div id="root"></div>');
    expect(html).not.toContain('rel="canonical"');
    expect(html).not.toContain('og:url');
    expect(html).not.toContain('Security you can trust');
    expect(html).not.toContain('Licensed alarm and security installation');
  });
});
