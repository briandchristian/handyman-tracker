/**
 * Phones open the dev site by IP address. That IP has to be listed on the
 * certificate as an IP name. A DNS name that looks like an IP still leaves
 * the phone on a blank page.
 */
import { ipv4Addresses, subjectAltNameExtension } from './devCertificateHosts.js';

describe('dev certificate hosts', () => {
  test('includes localhost loopback and each IPv4 adapter', () => {
    const addresses = ipv4Addresses({
      Ethernet: [
        { family: 'IPv4', address: '192.168.50.87' },
        { family: 'IPv6', address: 'fe80::1' },
      ],
      Loopback: [{ family: 4, address: '127.0.0.1' }],
    });

    expect(addresses).toEqual(['127.0.0.1', '192.168.50.87']);
  });

  test('lists each address as an IP name on the certificate', () => {
    const extension = subjectAltNameExtension(['127.0.0.1', '192.168.50.87']);

    expect(extension).toBe(
      '2.5.29.17={text}DNS=localhost&IPAddress=127.0.0.1&IPAddress=192.168.50.87'
    );
    expect(extension).not.toContain('DNS=192.168.50.87');
  });
});
