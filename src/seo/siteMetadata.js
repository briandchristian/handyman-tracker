/**
 * Search metadata for the public marketing site.
 *
 * Canonical host is https://www.christian-security-services.com. The sitemap
 * lists only pages a visitor can read without signing in. Login is prerendered
 * with noindex and is omitted here. Staff and API paths are omitted and
 * blocked in robots.txt. Staff URLs are served from app.html: noindex, with
 * no canonical pointing at the homepage. Unknown URLs are a separate 404
 * document: noindex in the first HTML response, with no canonical pointing
 * at the homepage. lastmod changes only when this public copy changes.
 * Church security is its own page. Each service page names related work
 * and answers a few questions. The other service pages link to it.
 * /build-a-bid is the alarm estimate. Its title and description say so.
 */

import {
  COMPANY_CITY,
  COMPANY_FACEBOOK_URL,
  COMPANY_NAME,
  COMPANY_PHONE_DISPLAY,
  COMPANY_POSTAL_CODE,
  COMPANY_REGION,
  COMPANY_STREET,
} from '../constants/companyContact';

export const SITE_ORIGIN = 'https://www.christian-security-services.com';
export const CONTENT_UPDATED = '2026-12-21';
export const LICENSE_ID = '2622';
export const PHONE_E164 = '+1-931-279-7879';

export const SERVICE_REGIONS = [
  {
    id: 'southwest',
    title: 'Tennessee River and Wayne County',
    summary:
      'Homes, shops, and churches from the Tennessee River towns east toward Wayne County.',
    cities: ['Selmer', 'Savannah', 'Clifton', 'Waynesboro'],
  },
  {
    id: 'south-central',
    title: 'Lawrence, Giles, and Lewis counties',
    summary:
      'Alarm, camera, and access work for residences and small businesses in the south-central towns.',
    cities: ['Lawrenceburg', 'Pulaski', 'Hohenwald'],
  },
  {
    id: 'highland',
    title: 'Eastern Highland Rim',
    summary:
      'Commercial and residential systems across Lincoln, Moore, and Coffee counties and up onto the plateau.',
    cities: ['Fayetteville', 'Lynchburg', 'Tullahoma', 'Decherd', 'Winchester', 'Monteagle'],
  },
  {
    id: 'corridor',
    title: 'Maury County to Davidson County',
    summary:
      'Installations from Maury and Bedford counties through Williamson County into Davidson County.',
    cities: ['Columbia', 'Chapel Hill', 'Shelbyville', 'Franklin', 'Nashville'],
  },
];

export const SERVICE_CITIES = SERVICE_REGIONS.flatMap((region) => region.cities);

export const SERVICES = [
  {
    slug: 'burglar-alarms',
    path: '/services/burglar-alarms',
    cardTitle: 'Burglar alarms',
    h1: 'Burglar alarm installation',
    title: 'Burglar Alarm Installation | Christian Security Services',
    description:
      'Burglar alarm installation for homes, churches, and businesses across Middle Tennessee. Licensed alarm contractor ID 2622. Request a bid or call (931) 279-7879.',
    lead: 'Intrusion detection planned for the building you have, not a one-size panel and a handful of contacts.',
    paragraphs: [
      'A burglar alarm should watch the doors, the glass, and the rooms that matter, then tell you and a monitoring center when something is wrong. We lay out sensors, the control panel, and the siren for houses, churches, offices, and shops, including loud or silent alarm options.',
      'Monitoring, app alerts, and how the system behaves when you arm it are part of the same bid. If you already have wiring or a panel, say so when you request a quote and we will inspect what can stay.',
      'Christian Security Services is Tennessee alarm contracting company ID 2622. We install across the Middle Tennessee towns listed on our service area page, from Selmer and Savannah north through Columbia to Franklin and Nashville.',
    ],
    related: ['church-security', 'fire-alarms', 'cctv', 'access-control'],
    faqs: [
      {
        question: 'Do you install burglar alarms in churches?',
        answer:
          'Yes. The sanctuary, offices, and classrooms can share one panel. The church security page describes that layout, including cameras and door schedules.',
      },
      {
        question: 'Can I keep the panel I already have?',
        answer:
          'If the wiring and the panel are sound, we inspect them and bid what can stay. Say so when you request the quote.',
      },
      {
        question: 'Is monitoring part of the burglar alarm bid?',
        answer:
          'Yes. App alerts and how the system behaves when you arm it are in the same bid as the sensors and the panel.',
      },
    ],
  },
  {
    slug: 'fire-alarms',
    path: '/services/fire-alarms',
    cardTitle: 'Fire alarms',
    h1: 'Fire alarm installation',
    title: 'Fire Alarm Installation | Christian Security Services',
    description:
      'Fire alarm design and installation for commercial and residential buildings in Middle Tennessee. Licensed alarm contractor ID 2622. Request a bid.',
    lead: 'Detection and notification designed around the building, the occupants, and the local requirements for that site.',
    paragraphs: [
      'Fire alarm work covers smoke and heat detection, notification appliances, and the panel that supervises them. Churches, offices, retail, and houses each need a different layout. We walk the site, identify the devices, and price the installation before work starts.',
      'We design to the conditions of the building and coordinate with the authority having jurisdiction when a review or acceptance test is required. Bring drawings or photos with the bid request if you have them.',
      'The same licensed team handles burglar, camera, and access projects, so a building that needs more than one system can be bid together. License ID 2622.',
    ],
    related: ['church-security', 'burglar-alarms', 'access-control'],
    faqs: [
      {
        question: 'Do churches need a different fire alarm layout than a house?',
        answer:
          'Yes. A sanctuary, classrooms, and offices are not laid out like a residence. We walk the building and price the devices before work starts.',
      },
      {
        question: 'Will the fire marshal need to see the system?',
        answer:
          'When the site requires a review or an acceptance test, we coordinate with the authority having jurisdiction. Bring drawings or photos with the bid request if you have them.',
      },
      {
        question: 'Can fire detection be bid with the burglar alarm?',
        answer:
          'Yes. The same crew bids fire, burglar, and cameras together, including for a church.',
      },
    ],
  },
  {
    slug: 'cctv',
    path: '/services/cctv',
    cardTitle: 'CCTV & monitoring',
    h1: 'CCTV and monitoring',
    title: 'CCTV Installation and Monitoring | Christian Security Services',
    description:
      'Camera systems, recording, and remote viewing for Middle Tennessee homes and businesses. Licensed alarm contractor ID 2622. Call (931) 279-7879.',
    lead: 'Cameras placed for the doors, lots, and rooms you need to see, with recording you can open from a phone or a desk.',
    paragraphs: [
      'We install cameras, recorders, and remote viewing for homes and businesses. The bid names the views, how long video is kept, and whether the system stands alone or ties into the alarm. Monitoring is available when you want a person notified, not only a recording after the fact.',
      'Lighting, camera height, and what the lens can actually see decide whether the system is useful. We look at those on site instead of selling a fixed package.',
      'Service covers the same Middle Tennessee area as our alarm work, including Tullahoma, Winchester, Columbia, Franklin, and Nashville, and the southern towns from Selmer to Pulaski.',
    ],
    related: ['church-security', 'access-control', 'burglar-alarms'],
    faqs: [
      {
        question: 'Where should cameras look at a church?',
        answer:
          'Doors, the parking lot, and the entries people actually use. Camera height and what the lens can see are decided on site, not from a fixed package.',
      },
      {
        question: 'How long is the video kept?',
        answer:
          'The bid names the views and how long the recorder holds them, and whether the cameras stand alone or tie into the alarm.',
      },
      {
        question: 'Can I watch the cameras on a phone?',
        answer:
          'Yes. Remote viewing is part of the system when you want it. Monitoring is available when a person should be notified, not only a recording after the fact.',
      },
    ],
  },
  {
    slug: 'access-control',
    path: '/services/access-control',
    cardTitle: 'Access control',
    h1: 'Access control installation',
    title: 'Access Control Installation | Christian Security Services',
    description:
      'Keycard and fob access control for offices, churches, and shops in Middle Tennessee. Licensed alarm contractor ID 2622. Request a bid.',
    lead: 'Controlled doors so staff, members, and tenants get in, and the doors you choose stay locked for everyone else.',
    paragraphs: [
      'Access control replaces shared keys on the doors that need a record of who entered. We install readers, locks or strikes, and credentials for offices, churches, clinics, and retail back rooms. The system can cover one employee entrance or several doors with schedules.',
      'Tell us which doors should lock on a schedule, which need a buzzer, and whether you want the access system connected to the alarm. We include that in the bid.',
      'Installation is by Christian Security Services, Tennessee alarm contracting company ID 2622, throughout the service area from Waynesboro and Hohenwald to Shelbyville, Franklin, and Nashville.',
    ],
    related: ['church-security', 'cctv', 'burglar-alarms'],
    faqs: [
      {
        question: 'Can a church unlock the lobby for service and keep the offices locked?',
        answer:
          'Yes. Schedules can leave the lobby open for worship and keep the offices and classrooms locked. A weeknight group can still be let in on its own schedule.',
      },
      {
        question: 'Do you replace every lock?',
        answer:
          'No. We cover the doors that need a record of who entered. The others can stay as they are. Tell us which doors need a reader, a schedule, or a buzzer.',
      },
      {
        question: 'Can the doors lock when the alarm is armed?',
        answer:
          'Yes. Say so in the bid request and we will include the connection between the access system and the alarm.',
      },
    ],
  },
  {
    slug: 'networking',
    path: '/services/networking',
    cardTitle: 'Networking',
    h1: 'Network installation',
    title: 'Network Installation | Christian Security Services',
    description:
      'Network cabling, switches, and Wi-Fi for homes and businesses across Middle Tennessee. Licensed alarm contractor ID 2622. Request a bid or call (931) 279-7879.',
    lead: 'Wired and wireless networks planned for the cameras, alarms, and computers already in the building.',
    paragraphs: [
      'A network should carry the cameras, the alarm communicator, and the office or house computers without dropping the video when someone streams. We install cabling, switches, and wireless access points for homes, churches, offices, and shops, and we place them where the signal and the wire actually reach.',
      'The bid names the drops, the closet or rack, and whether the system stands alone or ties into cameras and the alarm. If wiring is already in the walls, say so when you request a quote and we will inspect what can stay.',
      'Christian Security Services is Tennessee alarm contracting company ID 2622. We install across the Middle Tennessee towns listed on our service area page, from Selmer and Savannah north through Columbia to Franklin and Nashville.',
    ],
    related: ['church-security', 'cctv', 'structured-wiring'],
    faqs: [
      {
        question: 'Will the cameras slow down the church Wi-Fi?',
        answer:
          'The network is planned so the video and the office computers are not fighting over one weak link. The bid names the drops, the switch, and the wireless access points.',
      },
      {
        question: 'Can you use cable that is already in the walls?',
        answer:
          'If it tests out, we keep it. Tell us about existing wiring when you request the quote and we will inspect what can stay.',
      },
      {
        question: 'Does the network include the alarm communicator?',
        answer:
          'It can. We place the closet so the cameras and the alarm both have a path, in a church, a house, or a shop.',
      },
    ],
  },
  {
    slug: 'structured-wiring',
    path: '/services/structured-wiring',
    cardTitle: 'Structured wiring',
    h1: 'Structured wiring',
    title: 'Structured Wiring | Christian Security Services',
    description:
      'Structured low-voltage wiring for data, phone, and TV in Middle Tennessee homes and businesses. Licensed alarm contractor ID 2622. Request a bid.',
    lead: 'Cables pulled to the rooms you will actually use, labeled in the closet, so cameras, phones, and TVs have a home later.',
    paragraphs: [
      'Structured wiring is the cable in the walls: data, phone, and TV runs brought back to one panel or closet. New houses, remodels, churches, and shops are easier to finish when those runs are in place before the drywall closes. We pull, terminate, and label the cables, and we leave a path for the next device.',
      'The bid names which rooms get a drop, what cable type, and where the panel sits. Bring drawings or photos with the bid request if you have them. We walk the site when the walls are open and when they are not.',
      'The same licensed team handles burglar, camera, and access projects, so a building that needs wiring and a security system can be bid together. License ID 2622.',
    ],
    related: ['church-security', 'networking', 'cctv'],
    faqs: [
      {
        question: 'When should a church pull new cable?',
        answer:
          'Before the drywall closes on a remodel or a new wing, and anytime a camera or a data drop has no path to the closet.',
      },
      {
        question: 'What gets labeled?',
        answer:
          'Each run, at the room and at the closet, so the next phone, TV, or camera has a home. The bid names the rooms, the cable type, and where the panel sits.',
      },
      {
        question: 'Can the wiring and the security system be one bid?',
        answer:
          'Yes. The same licensed crew prices the cable and the security system together. License ID 2622.',
      },
    ],
  },
  {
    slug: 'home-automation',
    path: '/services/home-automation',
    cardTitle: 'Home automation',
    h1: 'Home automation',
    title: 'Home Automation | Christian Security Services',
    description:
      'Lighting, locks, and thermostat control for Middle Tennessee homes, tied to the alarm when you want one system. Licensed alarm contractor ID 2622. Request a bid.',
    lead: 'Lights, locks, and the thermostat working from the same plan as the alarm, instead of a pile of apps that do not talk.',
    paragraphs: [
      'Home automation covers the devices you want on a schedule or a scene: lights, locks, a thermostat, and the keypad or phone that runs them. We lay that out for houses and for the small offices that want the same control, and we connect it to the alarm when arming the system should also set the lights and the locks.',
      'Tell us which rooms should follow a schedule, which doors should lock when the alarm arms, and whether you already have switches or a thermostat you want to keep. We include that in the bid.',
      'Installation is by Christian Security Services, Tennessee alarm contracting company ID 2622, throughout the service area from Waynesboro and Hohenwald to Shelbyville, Franklin, and Nashville.',
    ],
    related: ['church-security', 'access-control', 'burglar-alarms'],
    faqs: [
      {
        question: 'Can the lights follow the alarm?',
        answer:
          'Yes. Arming can set the lights and the locks when you want that, in a house or a small office. Tell us which rooms should follow a schedule.',
      },
      {
        question: 'Will you keep the thermostat I already have?',
        answer:
          'If it can stay, we say so in the bid. Tell us what you already own when you request the quote.',
      },
      {
        question: 'Is home automation only for houses?',
        answer:
          'Houses and small offices. A church that wants schedules on lights and locks is bid with the access system on the church security page.',
      },
    ],
  },
  {
    slug: 'church-security',
    path: '/services/church-security',
    cardTitle: 'Church security',
    h1: 'Church security',
    title: 'Church Security | Christian Security Services',
    description:
      'Church security for sanctuaries, offices, and classrooms across Middle Tennessee. Alarms, cameras, and controlled doors. License ID 2622. Call (931) 279-7879.',
    lead: 'Security for the sanctuary, the offices, and the doors people use during the week, planned as one system.',
    paragraphs: [
      'A church is open for worship and closed, or partly closed, the rest of the week. Church security covers the doors people use, the offices and classrooms, and the cameras that watch the parking lot and the entries. We lay out the burglar alarm, the cameras, and the door control for that pattern instead of handing over a house package.',
      'Sunday can leave the lobby unlocked while the offices stay on a schedule. Weeknights can lock the building and still let a scheduled group in. Fire detection belongs in the same conversation when the sanctuary, the nursery, or the classrooms need it. Tell us which doors, which rooms, and whether you already have wiring or a panel.',
      'Christian Security Services is Tennessee alarm contracting company ID 2622. We install church security across the Middle Tennessee towns on our service area page, from Selmer and Savannah north through Columbia to Franklin and Nashville.',
    ],
    related: ['burglar-alarms', 'fire-alarms', 'cctv', 'access-control'],
    faqs: [
      {
        question: 'What does church security include?',
        answer:
          'The burglar alarm, cameras, and controlled doors for the sanctuary, offices, and classrooms. Fire detection is included when the building needs it. One bid can cover the systems you choose.',
      },
      {
        question: 'Can the doors stay open on Sunday and lock during the week?',
        answer:
          'Yes. Access schedules can unlock the lobby for services and lock the offices and classrooms on the days you set. A scheduled group can still get in on a weeknight.',
      },
      {
        question: 'Do you install church security in Middle Tennessee?',
        answer:
          'Yes. Christian Security Services, Tennessee alarm contracting company ID 2622, installs from Selmer and Savannah through Columbia to Franklin and Nashville.',
      },
    ],
  },
];

/** Other service pages named on this one. A missing slug is left out. */
export function relatedServices(service) {
  const slugs = Array.isArray(service?.related) ? service.related : [];
  return slugs
    .map((slug) => SERVICES.find((item) => item.slug === slug))
    .filter((item) => item && item.slug !== service?.slug);
}

export const INDEXABLE_PAGES = [
  {
    path: '/',
    title: 'Christian Security Services | Middle Tennessee Alarms',
    description:
      'Licensed alarm contractor in Leoma for burglar alarms, fire alarms, CCTV, access control, networking, wiring, and home automation across Middle Tennessee. ID 2622. Call (931) 279-7879.',
  },
  {
    path: '/bid',
    title: 'Request a Bid | Christian Security Services',
    description:
      'Request a bid for alarm, fire, camera, or access control installation in Middle Tennessee. Christian Security Services, license ID 2622.',
  },
  {
    path: '/build-a-bid',
    title: 'Alarm System Estimate | Christian Security Services',
    description:
      'Price a burglar alarm for your building and see one total. Doors, detectors, and up to four cameras. Tennessee alarm contractor ID 2622.',
  },
  {
    path: '/service-area',
    title: 'Middle Tennessee Service Area | Christian Security Services',
    description:
      'Alarm installation from Selmer, Savannah, and Waynesboro through Columbia and Shelbyville to Franklin and Nashville, including Tullahoma and Winchester.',
  },
  {
    path: '/privacy-policy',
    title: 'Privacy Policy | Christian Security Services',
    description:
      'How Christian Security Services collects and uses personal information, including Google Analytics 4 with Google Signals, and how to exercise Tennessee Information Protection Act rights.',
  },
  ...SERVICES.map((service) => ({
    path: service.path,
    title: service.title,
    description: service.description,
  })),
];

export const NOT_FOUND_PAGE = {
  title: 'Page not found | Christian Security Services',
  description: 'That page is not on this site.',
  robots: 'noindex, follow',
};

export function canonicalUrl(pathname) {
  if (pathname === '/') return `${SITE_ORIGIN}/`;
  return `${SITE_ORIGIN}${pathname}`;
}

export function buildSitemapXml() {
  const urls = INDEXABLE_PAGES.map(
    (page) => `  <url>
    <loc>${canonicalUrl(page.path)}</loc>
    <lastmod>${CONTENT_UPDATED}</lastmod>
  </url>`
  ).join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`;
}

export function buildRobotsTxt() {
  return `User-agent: *
Allow: /
Disallow: /api/
Disallow: /dashboard
Disallow: /customer
Disallow: /customers
Disallow: /projects/
Disallow: /installation-history
Disallow: /admin/
Disallow: /suppliers
Disallow: /purchase-orders
Disallow: /inventory
Disallow: /quick-picks
Disallow: /bid-template
Disallow: /accounting
Disallow: /subcontractor

Sitemap: ${SITE_ORIGIN}/sitemap.xml
`;
}

export function buildLocalBusinessJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'HomeAndConstructionBusiness',
    name: COMPANY_NAME,
    url: `${SITE_ORIGIN}/`,
    telephone: PHONE_E164,
    image: `${SITE_ORIGIN}/logo.png`,
    identifier: `Tennessee alarm contracting company ID ${LICENSE_ID}`,
    description: `Burglar alarms, fire alarms, CCTV, access control, networking, structured wiring, home automation, and church security for homes, churches, offices, and shops across Middle Tennessee. Call ${COMPANY_PHONE_DISPLAY}.`,
    address: {
      '@type': 'PostalAddress',
      streetAddress: COMPANY_STREET,
      addressLocality: COMPANY_CITY,
      addressRegion: COMPANY_REGION,
      postalCode: COMPANY_POSTAL_CODE,
      addressCountry: 'US',
    },
    areaServed: SERVICE_CITIES.map((name) => ({
      '@type': 'City',
      name,
      addressRegion: 'TN',
      addressCountry: 'US',
    })),
    sameAs: [COMPANY_FACEBOOK_URL],
    knowsAbout: [
      'Burglar alarms',
      'Fire alarms',
      'CCTV',
      'Access control',
      'Networking',
      'Structured wiring',
      'Home automation',
      'Church security',
    ],
    hasOfferCatalog: {
      '@type': 'OfferCatalog',
      name: 'Security and low-voltage installation',
      itemListElement: SERVICES.map((service) => ({
        '@type': 'Offer',
        itemOffered: {
          '@type': 'Service',
          name: service.cardTitle,
          url: canonicalUrl(service.path),
        },
      })),
    },
  };
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Inserts unique head tags and the prerendered body into Vite's built HTML shell.
 * The body is already escaped by the renderer. Head text is escaped here.
 */
export function applySeoTemplate(template, { title, description, canonical, robots, body }) {
  const headTags = [
    `<title>${escapeHtml(title)}</title>`,
    `<meta name="description" content="${escapeHtml(description)}" />`,
    canonical ? `<link rel="canonical" href="${escapeHtml(canonical)}" />` : '',
    `<meta name="robots" content="${escapeHtml(robots)}" />`,
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
    canonical ? `<meta property="og:url" content="${escapeHtml(canonical)}" />` : '',
    `<meta property="og:type" content="website" />`,
    `<meta property="og:image" content="${SITE_ORIGIN}/logo.png" />`,
  ]
    .filter(Boolean)
    .join('\n    ');

  const withoutTitle = template.replace(/<title>[\s\S]*?<\/title>/i, '');
  const withHead = withoutTitle.replace('</head>', `    ${headTags}\n  </head>`);
  return withHead.replace('<div id="root"></div>', `<div id="root">${body}</div>`);
}

/**
 * Static 404 document. Drops the app bundle so hydration cannot replace this
 * response with the homepage. The Google tag stays.
 */
export function toStaticNotFoundDocument(template, body) {
  const html = applySeoTemplate(template, {
    title: NOT_FOUND_PAGE.title,
    description: NOT_FOUND_PAGE.description,
    robots: NOT_FOUND_PAGE.robots,
    body,
  });
  return html.replace(/<script type="module"[\s\S]*?<\/script>/gi, '');
}

/**
 * Staff and customer app shell. Keeps the Vite bundle so the signed-in app
 * can boot, and tells crawlers not to index the URL or follow it as a
 * public page. No canonical is set, so this document cannot claim to be
 * the homepage.
 */
export function toStaffAppDocument(template) {
  return applySeoTemplate(template, {
    title: `${COMPANY_NAME}`,
    description: 'Customer and staff app for Christian Security Services. This page is not for public search.',
    robots: 'noindex, nofollow',
    body: '',
  });
}
