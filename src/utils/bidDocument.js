/**
 * Bid PDF shared by the project worksheet and a customer quote.
 * The printed price is the quoted amount. Line estimates are worksheet math
 * and stay off the page. A quote does not become job revenue.
 * Description wraps inside the left and right margins.
 * Wording other than the customer's own fields comes from the bid template.
 */
import { format } from 'date-fns';
import { jsPDF } from 'jspdf';
import axios from 'axios';
import { authConfig } from '../services/apiClient';
import { strFromU8, unzipSync } from 'fflate';
import API_BASE_URL from '../config/api';
import { adiItemNumberFromSku } from './adiIntegration.js';
import { applyContactLine, normalizeBidTemplate } from './bidTemplate.js';
import { jobQuotedAmount } from '../../server/lib/accountingSummary.js';

export const MONITORING_AGREEMENT_DOCX_URL = '/ALARM MONITORING SERVICES AGREEMENT.docx';

function money(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function nonNegative(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) return 0;
  return amount;
}

export function bidLineAmount(line = {}) {
  return money(nonNegative(line.quantity) * nonNegative(line.estimate));
}

export function bidLinesTotal(lines = []) {
  return money((Array.isArray(lines) ? lines : []).reduce((sum, line) => sum + bidLineAmount(line), 0));
}

/** A typed quoted amount is the quote. With none, the line total is the quote. */
export function quotedAmountForBid(bid = {}) {
  const raw = bid?.quotedAmount;
  if (raw !== '' && raw != null) return money(nonNegative(raw));
  return bidLinesTotal(bid?.lines);
}

function printLines(lines = []) {
  return (Array.isArray(lines) ? lines : []).map((line) => ({
    description: String(line?.description ?? line?.item ?? '').trim(),
    quantity: nonNegative(line?.quantity),
    sku: String(line?.sku || '').trim(),
  }));
}

function issuedDate(value) {
  const date = value instanceof Date ? value : new Date(value || Date.now());
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

/**
 * Customer quote. The quote number already on the bid is the number that prints.
 * The bid amount is the quoted amount on the bid.
 * A bid with no quoted amount uses the sum of each line, quantity times its estimate.
 */
export function buildCustomerBidDocument({
  customer = {},
  bid = {},
  date,
  includeMonitoringAgreement = false,
} = {}) {
  return {
    customerName: String(customer?.name || '').trim(),
    projectName: String(bid?.name || '').trim(),
    address: String(customer?.address || '').trim(),
    phone: String(customer?.phone || '').trim(),
    description: String(bid?.description || '').trim(),
    quoteNumber: bid?.quoteNumber ?? '',
    date: date ? issuedDate(date) : new Date(),
    proposedSystemText: '',
    lines: printLines(bid?.lines),
    bidAmount: quotedAmountForBid(bid),
    includeMonitoringAgreement: Boolean(includeMonitoringAgreement),
  };
}

/**
 * Project worksheet. Lines come from the bid worksheet. The bid amount is the
 * project quote, which is separate from materials used on the job.
 */
export function buildProjectBidDocument({
  customer = {},
  project = {},
  quoteNumber = '',
  date,
  proposedSystemText = '',
  includeMonitoringAgreement = false,
} = {}) {
  return {
    customerName: String(customer?.name || '').trim(),
    projectName: String(project?.name || '').trim(),
    address: String(customer?.address || '').trim(),
    phone: String(customer?.phone || '').trim(),
    description: String(project?.description || '').trim(),
    quoteNumber,
    date: date ? issuedDate(date) : new Date(),
    proposedSystemText: String(proposedSystemText || '').trim(),
    lines: printLines(project?.bidMaterials),
    bidAmount: jobQuotedAmount(project),
    includeMonitoringAgreement: Boolean(includeMonitoringAgreement),
  };
}

function extractDocxPlainText(arrayBuffer) {
  try {
    const files = unzipSync(new Uint8Array(arrayBuffer));
    const xmlBytes = files['word/document.xml'];
    if (!xmlBytes) return [];
    const xml = strFromU8(xmlBytes);
    const paragraphs = xml.match(/<w:p[\s\S]*?<\/w:p>/g) || [];
    return paragraphs
      .map((paragraph) => {
        const texts = [...paragraph.matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g)].map((match) => match[1] || '');
        return texts.join('').replace(/\s+/g, ' ').trim();
      })
      .filter(Boolean);
  } catch (err) {
    console.error('Failed to parse monitoring agreement DOCX:', err);
    return [];
  }
}

function classifyContractLine(line) {
  const trimmed = (line || '').trim();
  if (!trimmed) return { type: 'blank', text: '' };
  if (/^[-*•]\s+/.test(trimmed)) return { type: 'bullet', text: trimmed.replace(/^[-*•]\s+/, '') };
  if (/^(\d+[\.\)]|[A-Za-z][\.\)])\s+/.test(trimmed)) return { type: 'numbered', text: trimmed };
  if (
    /:$/.test(trimmed) ||
    (trimmed.length <= 90 && trimmed === trimmed.toUpperCase() && /[A-Z]/.test(trimmed))
  ) {
    return { type: 'heading', text: trimmed };
  }
  return { type: 'paragraph', text: trimmed };
}

export function layoutBidPdfHeader(doc, headerLogo, left, right, headerY, template) {
  const company = normalizeBidTemplate(template);
  const maxLogoW = 42;
  const maxLogoH = 32;
  let drawW = 0;
  let drawH = 0;

  if (headerLogo?.naturalWidth && headerLogo?.naturalHeight) {
    const scale = Math.min(maxLogoW / headerLogo.naturalWidth, maxLogoH / headerLogo.naturalHeight);
    drawW = headerLogo.naturalWidth * scale;
    drawH = headerLogo.naturalHeight * scale;
    doc.addImage(headerLogo, 'PNG', left, headerY, drawW, drawH);
  }

  const textX = left + drawW + 5;
  const textMaxW = right - textX;
  let ty = headerY + 5;

  doc.setFontSize(12);
  doc.setFont('helvetica', 'bold');
  const names = [company.companyNameLine1, company.companyNameLine2, company.companyNameLine3]
    .map((line) => String(line || '').trim())
    .filter(Boolean);
  names.forEach((line, index) => {
    doc.text(line, textX, ty);
    ty += index === names.length - 1 ? 7 : 6;
  });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const writeHeaderLines = (value) => {
    const text = String(value || '').trim();
    if (!text) return;
    doc.splitTextToSize(text, textMaxW).forEach((line) => {
      doc.text(line, textX, ty);
      ty += 4.5;
    });
  };
  writeHeaderLines(company.subtitle);
  writeHeaderLines(company.license);
  writeHeaderLines(company.phone);
  ty += 1.5;

  return Math.max(ty, headerY + drawH) + 8;
}

export function loadBidHeaderImage() {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = '/logo.png';
  });
}

async function loadMonitoringAgreementLines() {
  try {
    const response = await fetch(MONITORING_AGREEMENT_DOCX_URL);
    if (!response.ok) {
      console.error('Monitoring agreement download failed:', response.status);
      return [];
    }
    return extractDocxPlainText(await response.arrayBuffer());
  } catch (err) {
    console.error('Monitoring agreement fetch failed:', err);
    return [];
  }
}

function writeWrapped(doc, text, x, width, cursor, ensurePageSpace, step) {
  const parts = doc.splitTextToSize(String(text ?? ''), Math.max(width, 1));
  const lines = Array.isArray(parts) && parts.length ? parts : [String(text ?? '')];
  lines.forEach((line) => {
    ensurePageSpace(step + 1);
    doc.text(line, x, cursor.y);
    cursor.y += step;
  });
}

function writeSection(doc, heading, lines, left, right, cursor, ensurePageSpace) {
  const items = (Array.isArray(lines) ? lines : []).filter((line) => String(line).trim());
  if (!String(heading || '').trim() && items.length === 0) return;
  doc.setFontSize(11);
  if (String(heading || '').trim()) {
    doc.setFont('helvetica', 'bold');
    writeWrapped(doc, heading, left, right - left, cursor, ensurePageSpace, 6);
  }
  doc.setFont('helvetica', 'normal');
  items.forEach((line) => {
    writeWrapped(doc, line, left + 2, right - left - 2, cursor, ensurePageSpace, 5);
  });
  cursor.y += 3;
}

/**
 * Draw the bid: header, quote line, customer, materials, price, terms, and signature.
 * Monitoring agreement text is optional and starts on its own page.
 */
export function renderBidDocument(doc, document = {}, { headerLogo = null, agreementLines = [], template } = {}) {
  const wording = normalizeBidTemplate(template);
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const left = 14;
  const right = pageWidth - 14;
  const contentWidth = right - left;
  const bottomMargin = 14;
  const defaultTopY = 20;
  const cursor = { y: layoutBidPdfHeader(doc, headerLogo, left, right, 10, wording) };

  const ensurePageSpace = (neededHeight = 8) => {
    if (cursor.y + neededHeight > pageHeight - bottomMargin) {
      doc.addPage();
      cursor.y = defaultTopY;
    }
  };

  const issued = issuedDate(document.date);
  const quoteMetaLine = `${wording.dateLabel}: ${format(issued, 'M/d/yyyy')} | ${wording.quoteLabel}: ${document.quoteNumber ?? ''} | ${wording.validFor}`;
  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  ensurePageSpace(8);
  doc.text(quoteMetaLine, left, cursor.y);
  cursor.y += 8;

  doc.setFontSize(18);
  doc.setFont('helvetica', 'normal');
  ensurePageSpace(9);
  doc.text(`${wording.bidLabel}: ${document.customerName || wording.missingValue}`, left, cursor.y);
  cursor.y += 9;

  doc.setFontSize(11);
  ensurePageSpace(21);
  doc.text(`${wording.projectLabel}: ${document.projectName || wording.missingValue}`, left, cursor.y);
  cursor.y += 7;
  doc.text(`${wording.addressLabel}: ${document.address || wording.missingValue}`, left, cursor.y);
  cursor.y += 7;
  doc.text(`${wording.phoneLabel}: ${document.phone || wording.missingValue}`, left, cursor.y);
  cursor.y += 7;
  const descriptionText = `${wording.descriptionLabel}: ${document.description || wording.missingDescription}`;
  writeWrapped(doc, descriptionText, left, contentWidth, cursor, ensurePageSpace, 6);
  cursor.y += 1;
  doc.setDrawColor(38, 131, 198);
  doc.line(left, cursor.y, right, cursor.y);
  cursor.y += 8;

  if (document.proposedSystemText) {
    ensurePageSpace(16);
    doc.setFont('helvetica', 'bold');
    writeWrapped(doc, wording.proposedSystemLabel, left, contentWidth, cursor, ensurePageSpace, 6);
    doc.setFont('helvetica', 'normal');
    doc.splitTextToSize(document.proposedSystemText, right - left).forEach((line) => {
      ensurePageSpace(6);
      doc.text(line, left, cursor.y);
      cursor.y += 5;
    });
    cursor.y += 6;
  }

  ensurePageSpace(12);
  doc.setFontSize(13);
  writeWrapped(doc, wording.materialsHeading, left, contentWidth, cursor, ensurePageSpace, 8);
  doc.setFontSize(10.5);

  const materials = Array.isArray(document.lines) ? document.lines : [];
  const tableWidth = right - left;
  const itemColW = 20;
  const qtyColW = 22;
  const descColW = tableWidth - itemColW - qtyColW;
  const itemX = left + 2;
  const descX = left + itemColW + 2;
  const qtyX = right - 4;
  const rowPadY = 3;
  const lineH = 5;
  const headerH = 8;
  const headerBlue = [38, 131, 198];
  const stripeBlue = [230, 240, 249];

  const drawMaterialsHeader = () => {
    ensurePageSpace(headerH + 2);
    doc.setFont('helvetica', 'normal');
    doc.setFillColor(...headerBlue);
    doc.rect(left, cursor.y, tableWidth, headerH, 'F');
    doc.setDrawColor(38, 131, 198);
    doc.rect(left, cursor.y, tableWidth, headerH);
    doc.line(left + itemColW, cursor.y, left + itemColW, cursor.y + headerH);
    doc.line(right - qtyColW, cursor.y, right - qtyColW, cursor.y + headerH);
    doc.setTextColor(255, 255, 255);
    doc.text(wording.itemColumn, itemX, cursor.y + 5.3);
    doc.text(wording.descriptionColumn, descX, cursor.y + 5.3);
    doc.text(wording.quantityColumn, qtyX, cursor.y + 5.3, { align: 'right' });
    doc.setTextColor(0, 0, 0);
    cursor.y += headerH;
  };
  drawMaterialsHeader();

  if (materials.length === 0) {
    const rowH = rowPadY * 2 + lineH;
    doc.rect(left, cursor.y, tableWidth, rowH);
    doc.line(left + itemColW, cursor.y, left + itemColW, cursor.y + rowH);
    doc.line(right - qtyColW, cursor.y, right - qtyColW, cursor.y + rowH);
    doc.text(wording.emptyItem, itemX, cursor.y + rowPadY + 3.8);
    doc.text(wording.emptyMaterials, descX, cursor.y + rowPadY + 3.8);
    doc.text('0', qtyX, cursor.y + rowPadY + 3.8, { align: 'right' });
    cursor.y += rowH;
  } else {
    materials.forEach((line, index) => {
      const partNumber = adiItemNumberFromSku(line.sku);
      const label = line.description || wording.materialFallback;
      const descText = partNumber ? `${label} · ${partNumber}` : label;
      const descLines = doc.splitTextToSize(descText, descColW - 4);
      const rowH = Math.max(rowPadY * 2 + (descLines.length * lineH), rowPadY * 2 + lineH);
      if (cursor.y + rowH > pageHeight - bottomMargin) {
        doc.addPage();
        cursor.y = defaultTopY;
        drawMaterialsHeader();
      }
      if (index % 2 === 0) {
        doc.setFillColor(...stripeBlue);
        doc.rect(left, cursor.y, tableWidth, rowH, 'F');
      }
      doc.rect(left, cursor.y, tableWidth, rowH);
      doc.line(left + itemColW, cursor.y, left + itemColW, cursor.y + rowH);
      doc.line(right - qtyColW, cursor.y, right - qtyColW, cursor.y + rowH);
      doc.text(String(index + 1), itemX, cursor.y + rowPadY + 3.8);
      descLines.forEach((descLine, lineIndex) => {
        doc.text(descLine, descX, cursor.y + rowPadY + 3.8 + (lineIndex * lineH));
      });
      doc.text(String(line.quantity || 0), qtyX, cursor.y + rowPadY + 3.8, { align: 'right' });
      cursor.y += rowH;
    });
  }

  cursor.y += 8;
  doc.setFontSize(12);
  ensurePageSpace(8);
  doc.setTextColor(38, 131, 198);
  writeWrapped(
    doc,
    `${wording.bidAmountLabel}: $${(Number(document.bidAmount) || 0).toFixed(2)}`,
    left,
    contentWidth,
    cursor,
    ensurePageSpace,
    6,
  );
  doc.setTextColor(0, 0, 0);
  ensurePageSpace(10);
  doc.setDrawColor(38, 131, 198);
  doc.line(left, cursor.y, right, cursor.y);
  cursor.y += 8;

  doc.setFontSize(11);
  writeSection(doc, wording.includedHeading, wording.includedItems, left, right, cursor, ensurePageSpace);
  writeSection(doc, wording.excludedHeading, wording.excludedItems, left, right, cursor, ensurePageSpace);
  writeSection(doc, wording.paymentHeading, wording.paymentItems, left, right, cursor, ensurePageSpace);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  writeWrapped(doc, wording.clarificationsHeading, left, contentWidth, cursor, ensurePageSpace, 6);
  doc.setFont('helvetica', 'normal');
  wording.clarifications.forEach((line) => {
    writeWrapped(doc, line, left, contentWidth, cursor, ensurePageSpace, 5);
    cursor.y += 2;
  });
  cursor.y += 2;

  doc.setFont('helvetica', 'bold');
  writeWrapped(doc, wording.nextStepsHeading, left, contentWidth, cursor, ensurePageSpace, 6);
  doc.setFont('helvetica', 'normal');
  String(wording.nextSteps || '').split(/\r?\n/).forEach((paragraph) => {
    if (!paragraph.trim()) {
      cursor.y += 2;
      return;
    }
    writeWrapped(doc, paragraph, left, contentWidth, cursor, ensurePageSpace, 5);
  });
  cursor.y += 6;

  doc.setFont('helvetica', 'bold');
  writeWrapped(doc, wording.acceptedHeading, left, contentWidth, cursor, ensurePageSpace, 6);
  cursor.y += 1;
  doc.setFont('helvetica', 'normal');
  writeWrapped(doc, wording.customerSignature, left, contentWidth, cursor, ensurePageSpace, 6);
  cursor.y += 1;
  doc.setFont('helvetica', 'bold');
  writeWrapped(doc, wording.contractorLabel, left, contentWidth, cursor, ensurePageSpace, 6);
  doc.setFont('helvetica', 'normal');
  writeWrapped(doc, wording.contractorSignature, left, contentWidth, cursor, ensurePageSpace, 6);
  cursor.y += 1;
  writeWrapped(doc, applyContactLine(wording), left, contentWidth, cursor, ensurePageSpace, 6);

  if (!document.includeMonitoringAgreement) return;

  doc.addPage();
  cursor.y = 20;
  doc.setFillColor(235, 241, 252);
  doc.setDrawColor(22, 58, 120);
  doc.rect(left, cursor.y - 6, right - left, 22, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(wording.attachmentTitle, left + (right - left) / 2, cursor.y + 1, { align: 'center' });
  doc.setFontSize(11);
  doc.text(wording.attachmentHeading, left + (right - left) / 2, cursor.y + 8, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(wording.attachmentNote, left + (right - left) / 2, cursor.y + 14, { align: 'center' });
  cursor.y += 24;
  doc.setDrawColor(22, 58, 120);
  doc.line(left, cursor.y, right, cursor.y);
  cursor.y += 8;

  doc.setFont('helvetica', 'bold');
  ensurePageSpace(8);
  doc.text(wording.attachmentHeading, left, cursor.y);
  cursor.y += 7;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);

  const linesToRender = agreementLines.length > 0
    ? agreementLines
    : [wording.agreementMissing];

  linesToRender.forEach((line) => {
    const classified = classifyContractLine(line);
    if (classified.type === 'blank') {
      cursor.y += 2;
      return;
    }
    if (classified.type === 'heading') {
      ensurePageSpace(8);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.text(classified.text, left, cursor.y);
      cursor.y += 6;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      return;
    }
    const text = classified.type === 'bullet' ? `• ${classified.text}` : classified.text;
    const x = classified.type === 'bullet' || classified.type === 'numbered' ? left + 2 : left;
    const width = classified.type === 'bullet' || classified.type === 'numbered' ? right - left - 2 : right - left;
    doc.splitTextToSize(text, width).forEach((wrapped) => {
      ensurePageSpace(6);
      doc.text(wrapped, x, cursor.y);
      cursor.y += 5;
    });
    cursor.y += 1;
  });
}

/** Saved bid wording. A missing or failed load keeps the standard wording. */
export async function loadBidTemplate() {
  try {
    const token = typeof localStorage !== 'undefined' ? localStorage.getItem('token') : '';
    const res = await axios.get(`${API_BASE_URL}/api/settings/bid-template`, authConfig({}, token || ''));
    const saved = res?.data?.template;
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return normalizeBidTemplate();
    return normalizeBidTemplate(saved);
  } catch {
    return normalizeBidTemplate();
  }
}

/** Open the bid PDF in a new tab. A later generate reuses the quote number already on the document. */
export async function openBidDocument(document) {
  const doc = new jsPDF();
  const [headerLogo, template] = await Promise.all([
    loadBidHeaderImage(),
    loadBidTemplate(),
  ]);
  const agreementLines = document?.includeMonitoringAgreement
    ? await loadMonitoringAgreementLines()
    : [];
  renderBidDocument(doc, document, { headerLogo, agreementLines, template });
  const pdfUrl = URL.createObjectURL(doc.output('blob'));
  window.open(pdfUrl, '_blank');
  return doc;
}
