/**
 * Wording printed on every generated bid.
 * The customer's name, project, address, phone, description, materials,
 * quote number, and bid amount still come from that bid.
 * A saved template replaces these lines. A missing line keeps the standard wording.
 * List fields print one entry per line. The contact line uses {phone} and {email}.
 */

export const DEFAULT_BID_TEMPLATE = {
  companyNameLine1: 'CHRISTIAN',
  companyNameLine2: 'SECURITY',
  companyNameLine3: 'SERVICES',
  subtitle: 'ALARM SYSTEM CONTRACTOR',
  license: 'Tennessee Alarm Systems Contractor License #: 2622',
  phone: '(931) 279-7879',
  email: 'brian_christian@hotmail.com',
  dateLabel: 'Date',
  quoteLabel: 'Quote #',
  validFor: 'Valid for 30 days',
  bidLabel: 'Bid',
  projectLabel: 'Project',
  addressLabel: 'Address',
  phoneLabel: 'Phone',
  descriptionLabel: 'Description',
  missingValue: 'N/A',
  missingDescription: 'No description',
  proposedSystemLabel: 'Proposed System:',
  materialsHeading: 'Materials',
  itemColumn: 'Item',
  descriptionColumn: 'Description',
  quantityColumn: 'Quantity',
  emptyMaterials: 'No materials listed',
  emptyItem: '-',
  materialFallback: 'Material',
  bidAmountLabel: 'Bid Amount',
  includedHeading: "What's Included:",
  includedItems: [
    '- All equipment and materials',
    '- Professional installation (typically 1 day)',
    '- Testing and walkthrough',
    '- Full programming, testing, and on-site training',
    '- 1-year equipment warranty + lifetime installation labor warranty',
  ],
  excludedHeading: "What's Not Included:",
  excludedItems: [
    '- Monitoring (separate contract, ~$35 /month)',
    '- Any electrical upgrades or drywall repairs',
    '- Local permits (if required beyond low-voltage)',
  ],
  paymentHeading: 'Payment Terms:',
  paymentItems: [
    '- 50% deposit to schedule and order equipment',
    '- Balance due on completion (after testing and your approval)',
  ],
  clarificationsHeading: 'Clarifications & Project Assumptions:',
  clarifications: [
    'Limitation of Liability: Contractor’s total liability for any claims arising from this project is capped at the total contract value.',
    'Waiver of Damages: Contractor is not liable for any indirect, incidental, or consequential damages, including loss of profits or business interruption.',
    'Pricing & Validity: This bid is an estimate based on provided specifications and remains valid for 30 days. Final pricing is subject to a mutually signed agreement and may be adjusted for unforeseen site conditions or scope changes.',
  ],
  nextStepsHeading: 'Next Steps:',
  nextSteps: "Accept by signing below or contacting us. We'll schedule a final walkthrough if needed. We look forward to protecting you!",
  acceptedHeading: 'Accepted & Agreed:',
  customerSignature: 'Customer Signature: ____________________________ Date: _______________',
  contractorLabel: 'Contractor:',
  contractorSignature: 'Name/Title ____________________________ Date: _______________',
  contactLine: 'Phone: {phone} | Email: {email}',
  attachmentTitle: 'Attachment A',
  attachmentHeading: 'Monitoring Agreement Contract',
  attachmentNote: 'Attached to Bid - Optional Addendum',
  agreementMissing: 'Monitoring agreement source file could not be parsed.',
};

export const BID_TEMPLATE_LIST_KEYS = [
  'includedItems',
  'excludedItems',
  'paymentItems',
  'clarifications',
];

export const BID_TEMPLATE_GROUPS = [
  {
    title: 'Company',
    fields: [
      { key: 'companyNameLine1', label: 'Company line 1' },
      { key: 'companyNameLine2', label: 'Company line 2' },
      { key: 'companyNameLine3', label: 'Company line 3' },
      { key: 'subtitle', label: 'Subtitle' },
      { key: 'license', label: 'License', multiline: true },
      { key: 'phone', label: 'Phone' },
      { key: 'email', label: 'Email' },
    ],
  },
  {
    title: 'Quote and customer',
    fields: [
      { key: 'dateLabel', label: 'Date label' },
      { key: 'quoteLabel', label: 'Quote label' },
      { key: 'validFor', label: 'How long the bid stays valid' },
      { key: 'bidLabel', label: 'Bid label' },
      { key: 'projectLabel', label: 'Project label' },
      { key: 'addressLabel', label: 'Address label' },
      { key: 'phoneLabel', label: 'Phone label' },
      { key: 'descriptionLabel', label: 'Description label' },
      { key: 'missingValue', label: 'Text when a customer field is blank' },
      { key: 'missingDescription', label: 'Text when the description is blank' },
      { key: 'proposedSystemLabel', label: 'Proposed system label' },
    ],
  },
  {
    title: 'Materials and price',
    fields: [
      { key: 'materialsHeading', label: 'Materials heading' },
      { key: 'itemColumn', label: 'Item column' },
      { key: 'descriptionColumn', label: 'Description column' },
      { key: 'quantityColumn', label: 'Quantity column' },
      { key: 'emptyMaterials', label: 'Text when there are no materials' },
      { key: 'emptyItem', label: 'Mark for an empty item number' },
      { key: 'materialFallback', label: 'Text when a material has no name' },
      { key: 'bidAmountLabel', label: 'Bid amount label' },
    ],
  },
  {
    title: 'Included, excluded, and payment',
    fields: [
      { key: 'includedHeading', label: 'Included heading' },
      { key: 'includedItems', label: 'Included lines', lines: true },
      { key: 'excludedHeading', label: 'Excluded heading' },
      { key: 'excludedItems', label: 'Excluded lines', lines: true },
      { key: 'paymentHeading', label: 'Payment heading' },
      { key: 'paymentItems', label: 'Payment lines', lines: true },
    ],
  },
  {
    title: 'Clarifications and next steps',
    fields: [
      { key: 'clarificationsHeading', label: 'Clarifications heading' },
      { key: 'clarifications', label: 'Clarifications', lines: true },
      { key: 'nextStepsHeading', label: 'Next steps heading' },
      { key: 'nextSteps', label: 'Next steps', multiline: true },
    ],
  },
  {
    title: 'Signature',
    fields: [
      { key: 'acceptedHeading', label: 'Accepted heading' },
      { key: 'customerSignature', label: 'Customer signature line', multiline: true },
      { key: 'contractorLabel', label: 'Contractor label' },
      { key: 'contractorSignature', label: 'Contractor signature line', multiline: true },
      { key: 'contactLine', label: 'Contact line', multiline: true, hint: 'Use {phone} and {email} for the company phone and email.' },
    ],
  },
  {
    title: 'Monitoring attachment',
    fields: [
      { key: 'attachmentTitle', label: 'Attachment title' },
      { key: 'attachmentHeading', label: 'Attachment heading' },
      { key: 'attachmentNote', label: 'Attachment note' },
      { key: 'agreementMissing', label: 'Text when the agreement file cannot be read', multiline: true },
    ],
  },
];

const STRING_KEYS = Object.keys(DEFAULT_BID_TEMPLATE).filter(
  (key) => !BID_TEMPLATE_LIST_KEYS.includes(key),
);

function textLines(value) {
  return String(value)
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+$/g, ''))
    .filter((line) => line.trim());
}

/** A saved template, with any omitted line filled from the standard bid. */
export function normalizeBidTemplate(input) {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const template = { ...DEFAULT_BID_TEMPLATE, clarifications: [...DEFAULT_BID_TEMPLATE.clarifications] };
  BID_TEMPLATE_LIST_KEYS.forEach((key) => {
    template[key] = [...DEFAULT_BID_TEMPLATE[key]];
  });
  STRING_KEYS.forEach((key) => {
    if (typeof source[key] === 'string') template[key] = source[key];
  });
  BID_TEMPLATE_LIST_KEYS.forEach((key) => {
    if (Array.isArray(source[key])) {
      template[key] = source[key].flatMap((line) => textLines(line));
    } else if (typeof source[key] === 'string') {
      template[key] = textLines(source[key]);
    }
  });
  return template;
}

export function listAsText(lines) {
  return (Array.isArray(lines) ? lines : []).join('\n');
}

/** Form values keep list fields as the text area the editor shows. */
export function bidTemplateForm(input) {
  const template = normalizeBidTemplate(input);
  const form = { ...template };
  BID_TEMPLATE_LIST_KEYS.forEach((key) => {
    form[key] = listAsText(template[key]);
  });
  return form;
}

export function applyContactLine(template) {
  const text = normalizeBidTemplate(template);
  return String(text.contactLine)
    .split('{phone}').join(text.phone)
    .split('{email}').join(text.email);
}
