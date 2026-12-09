/**
 * The bid template is the wording Generate bid prints on every quote.
 * Customer facts stay on the bid. Omitted lines keep the standard wording.
 */

import {
  applyContactLine,
  bidTemplateForm,
  DEFAULT_BID_TEMPLATE,
  normalizeBidTemplate,
} from '../bidTemplate';

describe('bid template', () => {
  test('starts from the wording already printed on a bid', () => {
    const template = normalizeBidTemplate();
    expect(template.companyNameLine1).toBe('CHRISTIAN');
    expect(template.license).toContain('2622');
    expect(template.validFor).toBe('Valid for 30 days');
    expect(template.descriptionLabel).toBe('Description');
    expect(template.includedHeading).toBe("What's Included:");
    expect(template.includedItems[0]).toBe('- All equipment and materials');
    expect(template.excludedHeading).toBe("What's Not Included:");
    expect(template.paymentHeading).toBe('Payment Terms:');
    expect(template.acceptedHeading).toBe('Accepted & Agreed:');
    expect(template.contactLine).toBe('Phone: {phone} | Email: {email}');
  });

  test('keeps edited lines and fills anything the save left out', () => {
    const template = normalizeBidTemplate({
      descriptionLabel: 'Scope',
      includedItems: ['- Cameras only', ''],
      phone: '  ',
    });
    expect(template.descriptionLabel).toBe('Scope');
    expect(template.includedItems).toEqual(['- Cameras only']);
    expect(template.phone).toBe('  ');
    expect(template.excludedHeading).toBe(DEFAULT_BID_TEMPLATE.excludedHeading);
    expect(template.companyNameLine2).toBe('SECURITY');
  });

  test('reads list fields from the editor text and ignores a non-template payload', () => {
    expect(normalizeBidTemplate({
      clarifications: 'Keep the path clear.\n\nLeave the panel powered.',
    }).clarifications).toEqual([
      'Keep the path clear.',
      'Leave the panel powered.',
    ]);
    expect(normalizeBidTemplate(null).descriptionLabel).toBe('Description');
    expect(normalizeBidTemplate(['Scope']).bidLabel).toBe('Bid');
    expect(normalizeBidTemplate({ name: 'Jane Doe', phone: '555-0100' }).phone).toBe('555-0100');
  });

  test('an empty list stays empty and the contact line fills phone and email', () => {
    const template = normalizeBidTemplate({
      includedItems: [],
      phone: '(931) 555-0100',
      email: 'office@example.com',
      contactLine: '{email} or {phone}',
    });
    expect(template.includedItems).toEqual([]);
    expect(applyContactLine(template)).toBe('office@example.com or (931) 555-0100');
    expect(bidTemplateForm(template).includedItems).toBe('');
    expect(bidTemplateForm(template).excludedItems).toContain('Monitoring');
  });
});
