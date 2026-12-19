/** Paths that do not require auth and should not show the staff mobile nav. */
export const PUBLIC_PATHS = ['/', '/bid', '/build-a-bid', '/login', '/service-area', '/privacy-policy'];

const PRIVATE_PREFIXES = [
  '/dashboard',
  '/customer',
  '/customers',
  '/installation-history',
  '/projects',
  '/admin',
  '/suppliers',
  '/purchase-orders',
  '/inventory',
  '/quick-picks',
  '/bid-template',
  '/accounting',
  '/subcontractor',
];

export function isPublicPath(pathname) {
  return PUBLIC_PATHS.includes(pathname) || pathname.startsWith('/services/');
}

/** Signed-in app routes. Unknown URLs stay on the public not-found page. */
export function isPrivateAppPath(pathname) {
  return PRIVATE_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}
