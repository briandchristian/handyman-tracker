/**
 * Hosts for the dev HTTPS certificate.
 * A phone opens the site by IP address. The certificate must list that IP
 * as an IP name, or the phone keeps a blank page instead of the login screen.
 */

const IPV4 = /^(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

export function ipv4Addresses(interfaces) {
  const found = new Set(['127.0.0.1']);
  for (const entries of Object.values(interfaces || {})) {
    for (const entry of entries || []) {
      const family = entry.family === 4 ? 'IPv4' : entry.family;
      const address = String(entry.address || '');
      if (family === 'IPv4' && address !== '0.0.0.0' && IPV4.test(address)) found.add(address);
    }
  }
  return [...found].sort((a, b) => a.localeCompare(b, 'en'));
}

export function subjectAltNameExtension(addresses) {
  const ips = [...new Set(addresses)].filter((value) => IPV4.test(value)).sort((a, b) => a.localeCompare(b, 'en'));
  const parts = ['DNS=localhost', ...ips.map((ip) => `IPAddress=${ip}`)];
  return `2.5.29.17={text}${parts.join('&')}`;
}
