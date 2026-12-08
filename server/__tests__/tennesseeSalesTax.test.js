/**
 * Tennessee sales-and-use worksheet for repair of tangible personal property.
 * SLS 450 for periods beginning on or after January 1, 2026.
 * State tax is 7%. Local tax is 2.75% at the job's city, so the combined rate is 9.75%.
 * Gross sales include cash and credit sales and leave the tax itself out.
 * Accrual, on the completed date, is what gets typed into TNTAP.
 * Cash, on the paid date, is what was collected in that same range.
 * Labor and travel are taxable services. A line marked off is an other exemption.
 * A tax-exempt customer, such as a church, is Schedule A line 4.
 * That exemption covers the bill. Real-property work still owes use tax on the material cost.
 * Local tax stops at $1,600 on each unit of tangible personal property.
 * State single-article tax is 2.75% on the band from $1,600 to $3,200 of that unit.
 * Services do not get that cap. The return rounds to the nearest dollar.
 * The CSV is a worksheet. TNTAP has no sales-tax CSV upload for an in-state dealer.
 */

import {
  buildTennesseeSalesTax,
  salesFromCustomers,
  tennesseeSalesTaxCsv,
} from '../lib/tennesseeSalesTax.js';

function sale(overrides = {}) {
  return {
    id: 'job1',
    customerName: 'Maple Ridge HOA',
    accountNumber: 'A-1001',
    jobNumber: 'A-1001-J0001',
    jobName: 'Clubhouse cameras',
    siteCity: 'Franklin',
    taxExempt: false,
    status: 'completed',
    completedDate: '2026-11-12',
    paidDate: '',
    paidAmount: null,
    amountDue: 109.75,
    taxRate: 9.75,
    tax: 9.75,
    laborPay: 0,
    travelPay: 0,
    chargeLines: [{ description: 'Camera', quantity: 1, price: 100, taxable: true }],
    ...overrides,
  };
}

describe('tennesseeSalesTax', () => {
  test('builds the accrual return for TNTAP and keeps a cash view beside it', () => {
    const report = buildTennesseeSalesTax({
      from: '2026-11-01',
      to: '2026-11-30',
      jobs: [
        sale(),
        sale({
          id: 'job2',
          jobNumber: 'A-1001-J0002',
          status: 'paid',
          completedDate: '2026-10-20',
          paidDate: '2026-11-04',
          paidAmount: 109.75,
          tax: 9.75,
        }),
        sale({
          id: 'job3',
          status: 'scheduled',
          completedDate: '',
          scheduledDate: '2026-11-18',
        }),
      ],
    });

    expect(report.kind).toBe('tennessee-sales-tax');
    expect(report.dueDate).toBe('2026-12-20');
    expect(report.accrual.sales.map((row) => row.jobNumber)).toEqual(['A-1001-J0001']);
    expect(report.accrual.taxable).toBe(100);
    expect(report.accrual.statutoryTax).toBe(9.75);
    expect(report.cash.sales.map((row) => row.jobNumber)).toEqual(['A-1001-J0002']);
    expect(report.cash.chargedTax).toBe(9.75);
    expect(report.return.lines.find((line) => line.line === '1').amount).toBe(100);
    expect(report.return.lines.find((line) => line.line === '8').amount).toBe(7);
    expect(report.return.lines.find((line) => line.line === '10').amount).toBe(3);
    expect(report.return.lines.find((line) => line.line === '23').amount).toBe(10);
    expect(report.return.totalDue).toBe(10);
  });

  test('puts a church on Schedule A and a permit on other exemptions', () => {
    const report = buildTennesseeSalesTax({
      from: '2026-11-01',
      to: '2026-11-30',
      jobs: [
        sale({
          id: 'church',
          customerName: 'First Church',
          taxExempt: true,
          taxRate: 0,
          tax: 0,
          amountDue: 150,
          laborPay: 50,
          chargeLines: [{ description: 'Contact', quantity: 1, price: 100 }],
        }),
        sale({
          id: 'permit',
          jobNumber: 'A-1001-J0004',
          laborPay: 40,
          travelPay: 0,
          tax: 13.65,
          amountDue: 178.65,
          chargeLines: [
            { description: 'Camera', quantity: 1, price: 100, taxable: true },
            { description: 'County permit', quantity: 1, price: 25, taxable: false },
          ],
        }),
      ],
    });

    expect(report.accrual.gross).toBe(315);
    expect(report.accrual.exemptNonprofit).toBe(150);
    expect(report.accrual.exemptOther).toBe(25);
    expect(report.accrual.taxable).toBe(140);
    expect(report.accrual.statutoryTax).toBe(13.65);
    const scheduleA = report.return.scheduleA;
    expect(scheduleA.find((line) => line.line === '4').amount).toBe(150);
    expect(scheduleA.find((line) => line.line === '9').amount).toBe(25);
    expect(scheduleA.find((line) => line.line === '11').amount).toBe(175);
    expect(report.return.lines.find((line) => line.line === '7').amount).toBe(140);
    expect(report.return.lines.find((line) => line.line === '4').amount).toBe(0);
  });

  test('charges a church use tax on the material cost and exempts the bill', () => {
    const report = buildTennesseeSalesTax({
      from: '2026-11-01',
      to: '2026-11-30',
      jobs: [
        sale({
          customerName: 'First Church',
          taxExempt: true,
          taxRate: 0,
          tax: 0,
          amountDue: 200,
          laborPay: 50,
          travelPay: 10,
          chargeLines: [
            { description: 'Camera', quantity: 2, price: 60, paid: 25 },
            { description: 'Permit', quantity: 1, price: 20, taxable: false },
          ],
        }),
      ],
    });

    expect(report.accrual.gross).toBe(200);
    expect(report.accrual.exemptNonprofit).toBe(200);
    expect(report.accrual.contractorUse).toBe(50);
    expect(report.accrual.taxable).toBe(50);
    expect(report.accrual.stateTax).toBe(3.5);
    expect(report.accrual.localTax).toBe(1.38);
    expect(report.accrual.statutoryTax).toBe(4.88);
    expect(report.return.lines.find((line) => line.line === '1').amount).toBe(200);
    expect(report.return.lines.find((line) => line.line === '4').amount).toBe(50);
    expect(report.return.scheduleA.find((line) => line.line === '4').amount).toBe(200);
    expect(report.return.lines.find((line) => line.line === '7').amount).toBe(50);
  });

  test('caps church material use tax at the single-article limits and warns when cost is missing', () => {
    const capped = buildTennesseeSalesTax({
      from: '2026-11-01',
      to: '2026-11-30',
      jobs: [
        sale({
          customerName: 'First Church',
          taxExempt: true,
          taxRate: 0,
          tax: 0,
          chargeLines: [{ description: 'Panel', quantity: 1, price: 2500, paid: 2000 }],
        }),
      ],
    });
    expect(capped.accrual.contractorUse).toBe(2000);
    expect(capped.accrual.localExcess).toBe(400);
    expect(capped.accrual.stateTax).toBe(140);
    expect(capped.accrual.localTax).toBe(44);
    expect(capped.accrual.singleArticleTax).toBe(11);
    expect(capped.accrual.statutoryTax).toBe(195);

    const missing = buildTennesseeSalesTax({
      from: '2026-11-01',
      to: '2026-11-30',
      jobs: [
        sale({
          customerName: 'First Church',
          taxExempt: true,
          taxRate: 0,
          tax: 0,
          chargeLines: [{ description: 'Camera', quantity: 1, price: 100 }],
        }),
      ],
    });
    expect(missing.accrual.contractorUse).toBe(0);
    expect(missing.accrual.statutoryTax).toBe(0);
    expect(missing.warnings.some((warning) => /material cost/i.test(warning))).toBe(true);
  });

  test('caps local tax at $1,600 per unit and taxes the state single-article band', () => {
    const report = buildTennesseeSalesTax({
      from: '2026-11-01',
      to: '2026-11-30',
      jobs: [
        sale({
          chargeLines: [{ description: 'Panel', quantity: 2, price: 2000, taxable: true }],
          tax: 390,
          amountDue: 4390,
        }),
      ],
    });

    expect(report.accrual.localExcess).toBe(800);
    expect(report.accrual.stateSingleArticleBase).toBe(800);
    expect(report.accrual.stateTax).toBe(280);
    expect(report.accrual.localTax).toBe(88);
    expect(report.accrual.singleArticleTax).toBe(22);
    expect(report.accrual.statutoryTax).toBe(390);
    expect(report.return.scheduleB.find((line) => line.line === '4').amount).toBe(800);
    expect(report.return.scheduleC.find((line) => line.line === '2').amount).toBe(22);
  });

  test('reports excess tax collected when a unit is over $3,200', () => {
    const report = buildTennesseeSalesTax({
      from: '2026-11-01',
      to: '2026-11-30',
      jobs: [
        sale({
          chargeLines: [{ description: 'Recorder', quantity: 1, price: 5000, taxable: true }],
          tax: 487.5,
          amountDue: 5487.5,
        }),
      ],
    });

    expect(report.accrual.statutoryTax).toBe(438);
    expect(report.accrual.excessCollected).toBe(49.5);
    expect(report.accrual.shortfall).toBe(0);
    expect(report.return.lines.find((line) => line.line === '11').amount).toBe(50);
  });

  test('shows the shortfall when the invoice taxed parts only', () => {
    const report = buildTennesseeSalesTax({
      from: '2026-11-01',
      to: '2026-11-30',
      jobs: [
        sale({
          taxRate: 9.25,
          tax: 9.25,
          laborPay: 100,
          travelPay: 35,
          amountDue: 244.25,
          chargeLines: [{ description: 'Camera', quantity: 1, price: 100, taxable: true }],
        }),
      ],
    });

    expect(report.accrual.taxable).toBe(235);
    expect(report.accrual.statutoryTax).toBe(22.91);
    expect(report.accrual.chargedTax).toBe(9.25);
    expect(report.accrual.shortfall).toBe(13.66);
    expect(report.warnings.some((warning) => /9\.25/.test(warning))).toBe(true);
    expect(report.accrual.cities).toEqual([
      expect.objectContaining({ city: 'Franklin', taxable: 235, salesCount: 1 }),
    ]);
  });

  test('allocates a partial payment to the cash view and flags a missing city', () => {
    const report = buildTennesseeSalesTax({
      from: '2026-11-01',
      to: '2026-11-30',
      jobs: [
        sale({
          siteCity: '',
          status: 'paid',
          paidDate: '2026-11-20',
          paidAmount: 54.88,
          amountDue: 109.75,
          tax: 9.75,
        }),
      ],
    });

    expect(report.cash.chargedTax).toBe(4.88);
    expect(report.cash.statutoryTax).toBe(4.88);
    expect(report.warnings.some((warning) => /city/i.test(warning))).toBe(true);
    expect(report.accrual.cities[0].city).toBe('City missing');
  });

  test('counts a saved Date completed on the 4th and paid on the 11th in December', () => {
    const report = buildTennesseeSalesTax({
      from: '2026-12-01',
      to: '2026-12-31',
      jobs: [
        sale({
          jobNumber: 'A-1006-J0001',
          status: 'paid',
          completedDate: new Date('2026-12-04T00:00:00.000Z'),
          paidDate: new Date('2026-12-11T00:00:00.000Z'),
          paidAmount: 109.75,
          tax: 19.5,
          amountDue: 219.5,
          chargeLines: [{ description: 'Camera', quantity: 1, price: 200, taxable: true }],
        }),
      ],
    });

    expect(report.undated).toEqual([]);
    expect(report.warnings.filter((warning) => /completed date/i.test(warning))).toEqual([]);
    expect(report.accrual.sales.map((row) => row.date)).toEqual(['2026-12-04']);
    expect(report.cash.sales.map((row) => row.date)).toEqual(['2026-12-11']);
  });

  test('leaves a completed job with no date out of every month', () => {
    const report = buildTennesseeSalesTax({
      from: '2026-11-01',
      to: '2026-11-30',
      jobs: [sale({ completedDate: '', paidDate: '' })],
    });
    expect(report.accrual.sales).toEqual([]);
    expect(report.undated).toHaveLength(1);
    expect(report.warnings.some((warning) => /date/i.test(warning))).toBe(true);
  });

  test('reads service jobs off customers, including older part rows', () => {
    const jobs = salesFromCustomers([
      {
        name: 'Jane',
        accountNumber: 'A-9',
        taxExempt: true,
        serviceJobs: [{
          _id: 'abc',
          name: 'Panel',
          jobNumber: 'A-9-J0001',
          siteCity: 'Franklin',
          status: 'invoiced',
          completedDate: '2026-11-02',
          parts: [{ description: 'Contact', quantity: 1, sold: 40 }],
          tax: 0,
          taxRate: 0,
        }],
      },
    ]);
    expect(jobs).toEqual([
      expect.objectContaining({
        id: 'abc',
        customerName: 'Jane',
        taxExempt: true,
        siteCity: 'Franklin',
        chargeLines: [expect.objectContaining({ description: 'Contact', price: 40, quantity: 1 })],
      }),
    ]);
  });

  test('writes a worksheet that names the TNTAP lines and says it is not an upload', () => {
    const report = buildTennesseeSalesTax({
      from: '2026-11-01',
      to: '2026-11-30',
      jobs: [sale()],
    });
    const csv = tennesseeSalesTaxCsv(report);
    expect(csv).toMatch(/not a TNTAP upload/i);
    expect(csv).toMatch(/Line 8/);
    expect(csv).toMatch(/Franklin/);
    expect(csv).toMatch(/A-1001-J0001/);
    expect(report.fileName).toBe('tennessee-sales-tax-2026-11-01-to-2026-11-30.csv');
  });
});
