/**
 * Public NAP for the marketing site. Phone stays the Tennessee office number
 * already printed on the site. The street address is the public Leoma listing.
 */
import {
  COMPANY_ADDRESS_LINE,
  COMPANY_FACEBOOK_URL,
  COMPANY_PHONE_DISPLAY,
  COMPANY_PHONE_TEL,
} from '../companyContact';

describe('companyContact', () => {
  test('exposes a tappable tel: URL for the Tennessee office number', () => {
    expect(COMPANY_PHONE_DISPLAY).toBe('(931) 279-7879');
    expect(COMPANY_PHONE_TEL).toBe('tel:+19312797879');
  });

  test('exposes the Leoma street address and Facebook page used for local search', () => {
    expect(COMPANY_ADDRESS_LINE).toBe('54 Purcell Road, Leoma, TN 38468');
    expect(COMPANY_FACEBOOK_URL).toBe('https://www.facebook.com/829389896934473');
  });
});
