/**
 * After `vite build`, save the SPA shell as app.html for staff routes, then
 * render each public route to static HTML and write sitemap.xml, robots.txt,
 * and 404.html into dist/. Vercel serves the public files as the first
 * response. Staff URLs rewrite to app.html (noindex, no homepage canonical).
 * Unknown URLs miss every rewrite and are answered with 404.html (HTTP 404,
 * noindex, no app bundle).
 */

process.env.VITE_DEV_NO_HTTPS = '1';

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const vite = await createServer({
  root,
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
});

let exitCode = 0;

try {
  const { renderPublicPath } = await vite.ssrLoadModule('/src/seo/entry-server.jsx');
  const seo = await vite.ssrLoadModule('/src/seo/siteMetadata.js');
  const template = fs.readFileSync(path.join(root, 'dist', 'index.html'), 'utf8');
  const staffHtml = seo.toStaffAppDocument(template);
  if (!staffHtml.includes('noindex') || staffHtml.includes('rel="canonical"')) {
    throw new Error('Staff app shell must be noindex and must not canonicalize');
  }
  fs.writeFileSync(path.join(root, 'dist', 'app.html'), staffHtml);

  const pages = [
    ...seo.INDEXABLE_PAGES.map((page) => ({ ...page, robots: 'index, follow' })),
    {
      path: '/login',
      title: 'Sign in | Christian Security Services',
      description:
        'Customer and staff sign in for Christian Security Services. This page is not for public search.',
      robots: 'noindex, follow',
    },
  ];

  for (const page of pages) {
    const body = renderPublicPath(page.path);
    const html = seo.applySeoTemplate(template, {
      title: page.title,
      description: page.description,
      canonical: seo.canonicalUrl(page.path),
      robots: page.robots,
      body,
    });
    const outfile =
      page.path === '/'
        ? path.join(root, 'dist', 'index.html')
        : path.join(root, 'dist', page.path.replace(/^\//, ''), 'index.html');
    fs.mkdirSync(path.dirname(outfile), { recursive: true });
    fs.writeFileSync(outfile, html);
    if (!html.includes('<h1')) {
      throw new Error(`Prerender for ${page.path} did not include a heading`);
    }
  }

  const notFoundBody = renderPublicPath('/page-not-found');
  const notFoundHtml = seo.toStaticNotFoundDocument(template, notFoundBody);
  if (!notFoundHtml.includes('<h1') || !notFoundHtml.includes('noindex')) {
    throw new Error('Prerender for 404.html did not include a noindex not-found page');
  }
  fs.writeFileSync(path.join(root, 'dist', '404.html'), notFoundHtml);

  fs.writeFileSync(path.join(root, 'dist', 'sitemap.xml'), seo.buildSitemapXml());
  fs.writeFileSync(path.join(root, 'dist', 'robots.txt'), seo.buildRobotsTxt());
  console.log(`Prerendered ${pages.length} public pages, app.html, 404.html, and sitemap.xml`);
} catch (error) {
  exitCode = 1;
  console.error(error);
} finally {
  // Vite's middleware server can keep the event loop alive after prerender.
  // Race the close so `npm run build` still finishes on Vercel.
  await Promise.race([
    vite.close(),
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ]);
}

process.exit(exitCode);
