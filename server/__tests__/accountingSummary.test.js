import { buildAccountingSummary, materialCost, bidWorksheetTotal, serviceJobForAccounting, partsSold } from '../lib/accountingSummary.js';
import { subcontractorJobForAccounting, subcontractorPartsJob } from '../lib/jobParts.js';

describe('accountingSummary', () => {
  test('computes material cost as qty × unit cost', () => {
    expect(
      materialCost({
        materials: [
          { quantity: 2, cost: 10 },
          { quantity: 1, cost: 5.5 },
        ],
      })
    ).toBe(25.5);
  });

  test('builds AR, AP, tax, and job profit from source records', () => {
    const summary = buildAccountingSummary({
      projects: [
        {
          name: 'Alarm',
          customerName: 'Jane',
          accountNumber: 'A-1042',
          jobNumber: 'J-208',
          status: 'Billed',
          billAmount: 200,
          paidToDate: 50,
          taxRate: 10,
          materials: [{ quantity: 2, cost: 20 }],
        },
        {
          name: 'Quote only',
          customerName: 'Bob',
          status: 'Pending',
          billAmount: 0,
          materials: [],
        },
      ],
      purchaseOrders: [
        { status: 'Received', total: 80 },
        { status: 'Paid', total: 40 },
      ],
      supplierPayments: [{ amount: 40 }],
    });

    expect(summary.ar).toEqual({ billed: 200, paid: 50, balance: 150 });
    expect(summary.ap).toEqual({ receivedUnpaid: 80, paid: 40, balance: 80 });
    expect(summary.taxCollected).toBe(20);
    expect(summary.jobs[0]).toMatchObject({
      projectName: 'Alarm',
      jobNumber: 'J-208',
      accountNumber: 'A-1042',
      jobLabel: 'J-208 · Alarm',
      customerLabel: 'Jane · A-1042',
      materialCost: 40,
      profit: 160,
      tax: 20,
    });
    expect(summary.direct).toMatchObject({ materials: 40, labor: 0, expenses: 0, total: 40 });
    expect(summary.indirect.total).toBe(0);
    expect(summary.period.revenue).toBe(200);
  });

  test('classifies job expenses as direct and cost-center-only as indirect', () => {
    const summary = buildAccountingSummary({
      projects: [
        {
          _id: 'job1',
          customerId: 'c1',
          name: 'Alarm',
          customerName: 'Jane',
          status: 'Billed',
          billAmount: 500,
          materials: [{ quantity: 1, cost: 100 }],
        },
      ],
      expenses: [
        { amount: 25, costCenterCode: 'FUEL', projectId: 'job1', customerId: 'c1' },
        { amount: 200, costCenterCode: 'OFFICE' },
      ],
    });
    expect(summary.jobs[0]).toMatchObject({
      materialCost: 100,
      directExpenseCost: 25,
      laborCost: 0,
      jobCost: 125,
      profit: 400,
      contribution: 375,
    });
    expect(summary.direct).toMatchObject({ materials: 100, expenses: 25, total: 125 });
    expect(summary.indirect.total).toBe(200);
    expect(summary.indirect.byCostCenter).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'OFFICE', expenses: 200, total: 200 })])
    );
  });

  test('direct labor and bidding hours split contribution vs overhead', () => {
    const summary = buildAccountingSummary({
      projects: [
        {
          _id: 'job1',
          name: 'Alarm',
          status: 'Billed',
          billAmount: 400,
          workType: 'installation',
          materials: [{ quantity: 1, cost: 50 }],
        },
      ],
      laborEntries: [
        { workType: 'install', projectId: 'job1', hours: 2, hourlyCost: 40 },
        { workType: 'bidding', hours: 5, hourlyCost: 30 },
      ],
    });
    expect(summary.jobs[0]).toMatchObject({
      laborCost: 80,
      jobCost: 130,
      profit: 350,
      contribution: 270,
      workType: 'installation',
    });
    expect(summary.direct).toMatchObject({ materials: 50, labor: 80, total: 130, laborHours: 2 });
    expect(summary.indirect).toMatchObject({ labor: 150, total: 150, laborHours: 5 });
    expect(summary.period.overheadRatePerHour).toBe(75);
    expect(summary.period.overheadRateOnCost).toBe(1.15);
  });

  test('date range filters expenses, labor, and jobs without changing AR', () => {
    const summary = buildAccountingSummary({
      projects: [
        {
          _id: 'old',
          name: 'Old',
          status: 'Billed',
          billAmount: 900,
          createdAt: '2026-08-10T00:00:00.000Z',
          materials: [{ quantity: 1, cost: 10 }],
        },
        {
          _id: 'sep',
          name: 'September',
          status: 'Billed',
          billAmount: 300,
          createdAt: '2026-09-12T00:00:00.000Z',
          materials: [{ quantity: 1, cost: 20 }],
        },
      ],
      expenses: [
        { amount: 50, costCenterCode: 'OFFICE', date: '2026-09-05T00:00:00.000Z' },
        { amount: 9, costCenterCode: 'OFFICE', date: '2026-08-01T00:00:00.000Z' },
      ],
      from: '2026-09-01',
      to: '2026-09-30',
    });
    expect(summary.jobs.map((job) => job.projectName)).toEqual(['September']);
    expect(summary.direct.materials).toBe(20);
    expect(summary.indirect.total).toBe(50);
    expect(summary.period.revenue).toBe(300);
    expect(summary.ar.billed).toBe(1200);
  });

  test('Job Profit uses billed amount, not the bid, for a labor-only job', () => {
    const summary = buildAccountingSummary({
      projects: [
        {
          _id: 'job1',
          name: 'Service call',
          customerName: 'Acme',
          status: 'Billed',
          bidAmount: 2500,
          billAmount: 7400,
          materials: [],
        },
      ],
      laborEntries: [
        { workType: 'service', projectId: 'job1', hours: 10, hourlyCost: 40 },
      ],
    });

    expect(summary.jobs[0]).toMatchObject({
      billed: 7400,
      quoted: 2500,
      materialCost: 0,
      laborCost: 400,
      profit: 7400,
      contribution: 7000,
    });
    expect(summary.period.revenue).toBe(7400);
    expect(summary.jobs[0].billed).not.toBe(summary.jobs[0].quoted);
  });

  test('materialCost never uses billed, bid, or marked-up sell totals', () => {
    expect(
      materialCost({
        billAmount: 7400,
        bidAmount: 2500,
        materials: [{ quantity: 1, cost: 0, markup: 100 }],
      })
    ).toBe(0);

    const summary = buildAccountingSummary({
      projects: [
        {
          name: '3 Cameras Installation bid',
          customerName: "Animal Rescue (Cash's Crew Rescue)",
          status: 'Billed',
          bidAmount: 2500,
          billAmount: 7400,
          materials: [{ quantity: 1, cost: 100, markup: 100 }],
        },
      ],
    });

    expect(summary.jobs[0]).toMatchObject({
      quoted: 2500,
      billed: 7400,
      materialCost: 100,
      profit: 7300,
    });
  });

  test('leftover material lines that match billed are still counted as cost', () => {
    const summary = buildAccountingSummary({
      projects: [
        {
          name: '3 Cameras Installation bid',
          status: 'Billed',
          bidAmount: 2500,
          billAmount: 7400,
          materials: [{ quantity: 1, cost: 7400 }],
        },
      ],
    });

    expect(summary.jobs[0]).toMatchObject({
      billed: 7400,
      materialCost: 7400,
      profit: 0,
      contribution: 0,
    });
  });

  test('unbilled quotes do not count as Job Profit revenue', () => {
    const summary = buildAccountingSummary({
      projects: [
        {
          name: 'Quote only',
          status: 'Bidded',
          bidAmount: 2500,
          billAmount: 0,
          materials: [{ quantity: 1, cost: 2500 }],
        },
      ],
    });

    expect(summary.jobs[0]).toMatchObject({
      billed: 0,
      quoted: 2500,
      materialCost: 2500,
      profit: -2500,
    });
    expect(summary.period.revenue).toBe(0);
  });

  test('bid worksheet estimates do not count as Job Profit material cost', () => {
    const project = {
      name: '3 Cameras Installation bid',
      status: 'Billed',
      bidAmount: 2500,
      billAmount: 7400,
      bidMaterials: [{ item: 'Cameras (quote)', quantity: 3, estimate: 800 }],
      materials: [{ item: 'Cable used', quantity: 1, cost: 40 }],
    };

    expect(bidWorksheetTotal(project)).toBe(2400);
    expect(materialCost(project)).toBe(40);

    const summary = buildAccountingSummary({ projects: [project] });
    expect(summary.jobs[0]).toMatchObject({
      quoted: 2500,
      billed: 7400,
      materialCost: 40,
      profit: 7360,
    });
  });

  test('a paid service-job ticket is revenue and cash, and an open quote is not', () => {
    const ticket = serviceJobForAccounting(
      {
        _id: 'job-ticket',
        name: 'Replace keypad',
        jobNumber: 'A-1044-J0001',
        workType: 'service',
        status: 'scheduled',
        amountDue: 160,
        paidAmount: 160,
        paidDate: '2026-10-23',
        chargeLines: [{ description: 'Keypad', quantity: 1, price: 85 }],
      },
      { _id: 'cust', name: 'Fashion Exchange', accountNumber: 'A-1044' }
    );
    const summary = buildAccountingSummary({
      projects: [
        ticket,
        {
          name: 'Cameras',
          jobNumber: 'A-1044-B0001',
          status: 'Pending',
          bidAmount: 9100,
          billAmount: 0,
        },
      ],
    });

    expect(ticket).toMatchObject({
      billAmount: 160,
      paidToDate: 160,
      status: 'Billed',
      customerName: 'Fashion Exchange',
    });
    expect(summary.jobs.find((job) => job.jobNumber === 'A-1044-J0001')).toMatchObject({
      billed: 160,
      paid: 160,
      balance: 0,
      quoted: 0,
    });
    expect(summary.period.revenue).toBe(160);
    expect(summary.ar).toEqual({ billed: 160, paid: 160, balance: 0 });
    expect(summary.jobs.find((job) => job.jobNumber === 'A-1044-B0001')).toMatchObject({
      billed: 0,
      quoted: 9100,
    });
  });

  test('a service job imported from a bid reports that bid quoted amount', () => {
    const customer = {
      _id: 'cust',
      name: 'Mike Dibble',
      accountNumber: 'A-1006',
      bids: [{
        _id: 'bid-1',
        quoteNumber: 'A-1006-B0001',
        quotedAmount: 500,
        linesTotal: 700,
      }],
    };
    const ticket = serviceJobForAccounting(
      {
        _id: 'job-ticket',
        name: 'IP Cameras for property',
        jobNumber: 'A-1006-J0001',
        status: 'scheduled',
        amountDue: 1124,
        paidAmount: 1124,
        bidId: 'bid-1',
        chargeLines: [
          { description: 'switch', quantity: 1, price: 500 },
          { description: 'wire', quantity: 1, price: 200 },
        ],
      },
      customer
    );
    const summary = buildAccountingSummary({ projects: [ticket] });

    expect(ticket.bidAmount).toBe(500);
    expect(summary.jobs[0]).toMatchObject({
      quoted: 500,
      billed: 1124,
      profit: 1124,
    });
    expect(serviceJobForAccounting(
      { name: 'No bid', status: 'paid', amountDue: 40, bidId: 'missing' },
      customer
    ).bidAmount).toBe(0);
  });

  test('part paid is material cost and part sold is revenue for jobs and subcontractor parts', () => {
    const project = {
      name: 'Alarm',
      customerName: 'Jane',
      status: 'Pending',
      billAmount: 0,
      materials: [{ quantity: 2, cost: 10, sold: 25 }],
      createdAt: '2026-06-01',
    };
    expect(partsSold(project)).toBe(50);
    expect(materialCost(project)).toBe(20);
    const summary = buildAccountingSummary({
      projects: [
        project,
        subcontractorPartsJob({
          principal: 'Brinks',
          workOrderNumber: 'BRK-9',
          siteName: 'Lobby',
          laborPay: 100,
          equipmentLines: [{ description: 'Contact', quantity: 1, cost: 8, sold: 15 }],
          createdAt: '2026-06-02',
        }),
      ],
    });
    expect(summary.jobs.find((job) => job.projectName === 'Alarm')).toMatchObject({
      billed: 50,
      materialCost: 20,
      partsSold: 50,
      profit: 30,
    });
    expect(summary.jobs.find((job) => job.jobNumber === 'BRK-9')).toMatchObject({
      billed: 15,
      materialCost: 8,
      partsSold: 15,
      profit: 7,
    });
    expect(summary.direct.materials).toBe(28);
    expect(summary.period.revenue).toBe(65);
  });

  test('a service job line with a cost is material cost and a price-only line is only billed', () => {
    const ticket = serviceJobForAccounting({
      name: 'Cameras',
      jobNumber: 'A-1006-J0001',
      status: 'paid',
      amountDue: 1060,
      paidAmount: 1060,
      chargeLines: [
        { description: 'Switch', quantity: 1, price: 500 },
        { description: 'Hub', quantity: 1, price: 328, paid: 265 },
      ],
      parts: [{ description: 'Contact', quantity: 3, paid: 13.92, sold: 32 }],
    }, { name: 'Mike Dibble' });
    const summary = buildAccountingSummary({ projects: [ticket] });
    expect(summary.jobs[0]).toMatchObject({
      billed: 1060,
      materialCost: 306.76,
      partsSold: 424,
      profit: 753.24,
    });
  });

  test('a scheduled service job still posts its parts', () => {
    const ticket = serviceJobForAccounting({
      name: 'Panel',
      jobNumber: 'A-1-J0001',
      status: 'scheduled',
      amountDue: 40,
      paidAmount: null,
      parts: [{ description: 'Contact', quantity: 2, paid: 8, sold: 20 }],
    }, { name: 'Ada' });
    expect(ticket).toMatchObject({
      billAmount: 40,
      materials: [{ quantity: 2, cost: 8 }],
    });
    const summary = buildAccountingSummary({ projects: [ticket] });
    expect(summary.jobs[0]).toMatchObject({ materialCost: 16, billed: 40, partsSold: 40, profit: 24 });
  });

  test('customer labor on a service job stays in the bill and is not a labor cost', () => {
    const ticket = serviceJobForAccounting({
      _id: 'job1',
      name: 'IP Cameras for property',
      jobNumber: 'A-1006-J0001',
      status: 'scheduled',
      amountDue: 1344,
      paidAmount: 1124,
      hoursWorked: 2,
      hourlyRate: 85,
      laborPay: 170,
      travelPay: 50,
      parts: [{ description: 'Hub', quantity: 1, paid: 265, sold: 328 }],
    }, { _id: 'c1', name: 'Mike Dibble', accountNumber: 'A-1006' });
    const summary = buildAccountingSummary({ projects: [ticket] });
    expect(summary.jobs[0]).toMatchObject({
      laborCost: 0,
      billed: 1344,
      materialCost: 265,
      profit: 1079,
      contribution: 1079,
    });
    expect(summary.direct.labor).toBe(0);
    expect(summary.direct.laborHours).toBe(0);
  });

  test('job labor cost is the pay rate on time entries, including warranty, not the customer rate', () => {
    const ticket = serviceJobForAccounting({
      _id: 'church',
      name: 'Church cameras',
      status: 'invoiced',
      amountDue: 240,
      hoursWorked: 2,
      hourlyRate: 120,
      laborPay: 240,
    }, { _id: 'c1', name: 'Church' });
    const summary = buildAccountingSummary({
      projects: [ticket],
      laborEntries: [
        { workType: 'install', projectId: 'church', customerId: 'c1', hours: 2, hourlyCost: 35 },
        { workType: 'warranty', projectId: 'church', customerId: 'c1', hours: 1, hourlyCost: 35 },
        { workType: 'bidding', hours: 1, hourlyCost: 35 },
      ],
    });
    expect(summary.jobs[0]).toMatchObject({
      billed: 240,
      laborCost: 105,
      contribution: 135,
    });
    expect(summary.direct.labor).toBe(105);
    expect(summary.direct.laborHours).toBe(3);
    expect(summary.indirect.labor).toBe(35);
  });

  test('an expense follows a service job or a subcontractor work order', () => {
    const summary = buildAccountingSummary({
      projects: [
        {
          _id: 'svc1',
          name: 'Cameras',
          customerId: 'c1',
          status: 'Billed',
          billAmount: 100,
        },
        subcontractorPartsJob({
          _id: 'wo1',
          workOrderNumber: 'BRK-1',
          siteName: 'Lobby',
          principal: 'Brinks',
          equipmentLines: [{ description: 'Contact', quantity: 1, cost: 8, sold: 15 }],
        }),
      ],
      expenses: [
        { amount: 12, costCenterCode: 'FUEL', customerId: 'c1', projectId: 'svc1' },
        { amount: 9, costCenterCode: 'FUEL', subcontractorWorkOrderId: 'wo1' },
      ],
    });
    expect(summary.jobs.find((job) => job.projectName === 'Cameras')).toMatchObject({
      directExpenseCost: 12,
    });
    expect(summary.jobs.find((job) => job.jobNumber === 'BRK-1')).toMatchObject({
      directExpenseCost: 9,
      laborCost: 0,
      laborVariance: null,
    });
    expect(summary.direct.expenses).toBe(21);
  });

  test('sales tax already inside a service job amount due is not applied again', () => {
    const ticket = serviceJobForAccounting({
      name: 'Keypad',
      status: 'invoiced',
      amountDue: 171.8,
      tax: 13.1,
      taxRate: 8.25,
      paidAmount: 171.8,
    }, { _id: 'c', name: 'Ada' });
    expect(ticket.billAmount).toBe(171.8);
    expect(ticket.taxRate).toBe(0);
    expect(ticket.salesTax).toBe(13.1);
    const summary = buildAccountingSummary({ projects: [ticket] });
    expect(summary.jobs[0]).toMatchObject({ billed: 171.8, tax: 13.1 });
    expect(summary.taxCollected).toBe(13.1);
  });

  test('subcontractor labor cost is the worker pay rate and variance is the rate difference', () => {
    const ticket = subcontractorJobForAccounting({
      _id: 'wo-king',
      workOrderNumber: '125346531',
      principal: 'Brinks',
      status: 'paid',
      hoursWorked: 6,
      hourlyRate: 85,
      laborCostRate: 35,
      travelPay: 75,
      paidAmount: 1273,
      equipmentLines: [
        { description: 'Panel', quantity: 1, cost: 250 },
        { description: 'Camera', quantity: 2, cost: 203 },
        { description: 'Card', quantity: 1, cost: 32 },
      ],
    });
    const summary = buildAccountingSummary({ projects: [ticket] });
    expect(summary.jobs[0]).toMatchObject({
      billed: 1273,
      materialCost: 688,
      laborCost: 210,
      laborVariance: 300,
      profit: 585,
      contribution: 375,
      paid: 1273,
      balance: 0,
    });
    expect(summary.direct.labor).toBe(210);
    expect(summary.direct.laborHours).toBe(6);
    expect(summary.period.revenue).toBe(1273);
    expect(summary.period.contribution).toBe(375);
  });

  test('a Brinks receipt splits one payment across jobs and stays out of revenue', () => {
    const king = subcontractorJobForAccounting({
      _id: 'wo-king',
      workOrderNumber: '125346531',
      siteName: 'John King',
      completedDate: '2026-11-10',
      paidAmount: 1,
      hoursWorked: 6,
      hourlyRate: 85,
      travelPay: 75,
      laborCostRate: 35,
      equipmentLines: [{ description: 'Panel', quantity: 1, cost: 688 }],
    });
    const short = subcontractorJobForAccounting({
      _id: 'wo-short',
      workOrderNumber: 'q5qqewr',
      siteName: 'Lobby',
      completedDate: '2026-11-05',
      hoursWorked: 1,
      hourlyRate: 85,
      equipmentLines: [{ description: 'Sensor', quantity: 1, cost: 100 }],
    });
    const legacy = subcontractorJobForAccounting({
      _id: 'wo-old',
      workOrderNumber: 'LEGACY',
      completedDate: '2026-11-01',
      paidAmount: 50,
      hoursWorked: 1,
      hourlyRate: 50,
    });
    const summary = buildAccountingSummary({
      projects: [king, short, legacy],
      from: '2026-11-01',
      to: '2026-11-30',
      brinksReceipts: [
        {
          _id: 'r1',
          receiptDate: '2026-11-18',
          reference: 'CHK-9',
          amount: 1688,
          allocations: [
            { workOrderId: 'wo-king', amount: 1273 },
            { workOrderId: 'wo-short', amount: 415 },
          ],
        },
        {
          _id: 'r-dec',
          receiptDate: '2026-12-02',
          amount: 20,
          allocations: [{ workOrderId: 'wo-king', amount: 20 }],
        },
      ],
    });
    const jobs = Object.fromEntries(summary.jobs.map((job) => [job.jobNumber, job]));
    expect(jobs['125346531'].paid).toBe(1293);
    expect(jobs['125346531'].billed).toBe(1273);
    expect(jobs.q5qqewr.paid).toBe(415);
    expect(jobs.LEGACY.paid).toBe(50);
    expect(summary.period.brinksReceipts).toEqual([
      expect.objectContaining({
        reference: 'CHK-9',
        receiptDate: '2026-11-18',
        amount: 1688,
        allocations: [
          expect.objectContaining({
            workOrderId: 'wo-king',
            amount: 1273,
            jobLabel: '125346531 · John King',
            billed: 1273,
            variance: 0,
          }),
          expect.objectContaining({
            workOrderId: 'wo-short',
            amount: 415,
            jobLabel: 'q5qqewr · Lobby',
            billed: 185,
            variance: 230,
          }),
        ],
        assigned: 1688,
        variance: 0,
        complete: false,
      }),
    ]);
    expect(summary.period.subcontractorIncome).toBe(1738);
    expect(summary.period.revenue).toBe(summary.jobs.reduce((sum, job) => sum + job.billed, 0));
  });

  test('subcontractor income is the payment recorded on the ticket, on the paid date', () => {
    const paidInNovember = subcontractorJobForAccounting({
      _id: 'wo-king',
      workOrderNumber: '125346531',
      completedDate: '2026-11-10',
      paidAmount: 1273,
      paidDate: '2026-11-18',
      hoursWorked: 6,
      hourlyRate: 85,
      travelPay: 75,
      laborCostRate: 35,
      equipmentLines: [{ description: 'Panel', quantity: 1, cost: 688 }],
    });
    const paidInDecember = subcontractorJobForAccounting({
      _id: 'wo-later',
      workOrderNumber: 'LATER',
      completedDate: '2026-11-02',
      paidAmount: 200,
      paidDate: '2026-12-02',
      hoursWorked: 1,
      hourlyRate: 50,
    });
    const summary = buildAccountingSummary({
      projects: [paidInNovember, paidInDecember],
      from: '2026-11-01',
      to: '2026-11-30',
      checkingLines: [{
        postedDate: '2026-11-18',
        amount: 1473,
        status: 'excluded',
        categoryCode: 'BRINKS',
      }],
    });
    expect(summary.period.subcontractorIncome).toBe(1273);
    expect(summary.period.otherIncome).toBe(0);
    expect(summary.period.revenue).toBe(1323);
  });

  test('subcontractor hours without a pay rate leave labor unknown', () => {
    const ticket = subcontractorJobForAccounting({
      _id: 'wo-open',
      workOrderNumber: 'BRK-OPEN',
      hoursWorked: 4,
      hourlyRate: 65,
      equipmentLines: [{ description: 'Keypad', quantity: 1, cost: 80, sold: 120 }],
    });
    const summary = buildAccountingSummary({ projects: [ticket] });
    expect(summary.jobs[0]).toMatchObject({
      billed: 380,
      laborCost: 0,
      laborVariance: null,
      missingFields: ['labor'],
    });
    expect(summary.direct.labor).toBe(0);
  });

  test('a Brinks deposit does not count ticket labor or equipment a second time', () => {
    const ticket = subcontractorJobForAccounting({
      _id: 'wo1',
      workOrderNumber: 'BRK-9',
      hoursWorked: 4,
      hourlyRate: 65,
      laborCostRate: 45,
      travelPay: 40,
      equipmentLines: [{ description: 'Keypad', quantity: 1, cost: 80, sold: 120 }],
    });
    const summary = buildAccountingSummary({
      projects: [ticket],
      checkingLines: [{
        postedDate: '2026-06-03',
        amount: 400,
        status: 'excluded',
        categoryCode: 'BRINKS',
        subcontractorWorkOrderId: 'wo1',
      }],
    });
    expect(summary.jobs[0]).toMatchObject({
      billed: 420,
      laborCost: 180,
      laborVariance: 80,
    });
    expect(summary.period.subcontractorIncome).toBe(0);
    expect(summary.period.revenue).toBe(420);
    expect(summary.period.contribution).toBe(160);
  });

  test('a Brinks bank deposit stays off subcontractor income', () => {
    const summary = buildAccountingSummary({
      projects: [
        subcontractorPartsJob({
          _id: 'wo1',
          workOrderNumber: 'BRK-9',
          equipmentLines: [{ description: 'Contact', quantity: 1, cost: 8, sold: 15 }],
        }),
      ],
      checkingLines: [{
        postedDate: '2026-06-03',
        amount: 100,
        status: 'excluded',
        categoryCode: 'BRINKS',
        subcontractorWorkOrderId: 'wo1',
      }],
    });
    expect(summary.jobs[0].billed).toBe(15);
    expect(summary.period.subcontractorIncome).toBe(0);
    expect(summary.period.otherIncome).toBe(0);
    expect(summary.period.revenue).toBe(15);
  });

  test('a scheduled ticket with parts has not collected sales tax yet', () => {
    const ticket = serviceJobForAccounting({
      name: 'Panel',
      status: 'scheduled',
      amountDue: 40,
      tax: 3,
      paidAmount: null,
      parts: [{ description: 'Contact', quantity: 1, paid: 8, sold: 20 }],
    }, { name: 'Ada' });
    expect(ticket.salesTax).toBe(0);
    expect(buildAccountingSummary({ projects: [ticket] }).taxCollected).toBe(0);
  });

  test('a scheduled ticket with no payment stays off the books', () => {
    expect(serviceJobForAccounting({
      name: 'Future visit',
      status: 'scheduled',
      amountDue: 80,
      paidAmount: null,
    })).toBeNull();
  });

  test('a purchase filed as inventory stays an asset until the sale recognizes cost of goods sold', () => {
    const purchase = {
      _id: 'buy',
      postedDate: '2026-05-02',
      amount: -10,
      status: 'categorized',
      categoryCode: 'INVENTORY',
      description: 'LOCK',
    };
    const sale = {
      _id: 'sell',
      postedDate: '2026-06-15',
      amount: 25,
      status: 'categorized',
      categoryCode: 'SALES',
      inventoryLineIds: ['buy'],
    };
    const may = buildAccountingSummary({
      checkingLines: [purchase, sale],
      from: '2026-05-01',
      to: '2026-05-31',
    });
    expect(may.period.sales).toBe(0);
    expect(may.period.cogs).toBe(0);
    expect(may.period.revenue).toBe(0);
    expect(may.direct.expenses).toBe(0);
    expect(may.indirect.byCostCenter).toEqual([]);
    expect(may.inventory.onHand).toBe(10);

    const june = buildAccountingSummary({
      checkingLines: [purchase, sale],
      from: '2026-06-01',
      to: '2026-06-30',
    });
    expect(june.period.sales).toBe(25);
    expect(june.period.cogs).toBe(10);
    expect(june.period.revenue).toBe(25);
    expect(june.period.otherIncome).toBe(0);
    expect(june.period.contribution).toBe(15);
    expect(june.inventory.onHand).toBe(0);
    expect(june.indirect.byCostCenter).toEqual([]);
  });

  test('a bank deposit filed as Brinks is not subcontractor income', () => {
    const summary = buildAccountingSummary({
      checkingLines: [{
        postedDate: '2026-06-03',
        amount: 640,
        status: 'excluded',
        categoryCode: 'BRINKS',
        subcontractorWorkOrderId: 'wo1',
      }],
    });
    expect(summary.period.subcontractorIncome).toBe(0);
    expect(summary.period.revenue).toBe(0);
    expect(summary.period.otherIncome).toBe(0);
    expect(summary.indirect.byCostCenter).toEqual([]);
    expect(summary.direct.expenses).toBe(0);
  });

  test('a categorized checking withdrawal hits the P&L and a reconciled one does not', () => {
    const summary = buildAccountingSummary({
      projects: [],
      checkingLines: [
        {
          postedDate: '2026-06-03',
          amount: -45.2,
          status: 'categorized',
          categoryCode: 'FUEL',
        },
        {
          postedDate: '2026-06-04',
          amount: -45.2,
          status: 'matched',
          categoryCode: '',
          match: { kind: 'expense', id: 'e1' },
        },
        {
          postedDate: '2026-06-05',
          amount: -12,
          status: 'uncategorized',
        },
        {
          postedDate: '2026-06-06',
          amount: 500,
          status: 'categorized',
          categoryCode: 'INCOME',
        },
        {
          postedDate: '2026-06-07',
          amount: -200,
          status: 'excluded',
          categoryCode: 'TRANSFER',
        },
        {
          postedDate: '2026-06-08',
          amount: -30,
          status: 'categorized',
          categoryCode: 'TOOLS',
          projectId: 'job1',
        },
      ],
    });
    expect(summary.indirect.byCostCenter).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'FUEL', expenses: 45.2 })])
    );
    expect(summary.direct.expenses).toBe(30);
    expect(summary.period.otherIncome).toBe(500);
    expect(summary.period.revenue).toBe(500);
    expect(summary.checking).toMatchObject({ uncategorized: 1, suggested: 0 });
  });

  test('status paid with no amount entered counts the ticket total as collected', () => {
    const summary = buildAccountingSummary({
      projects: [
        serviceJobForAccounting({
          name: 'Panel',
          jobNumber: 'A-1044-J0002',
          status: 'paid',
          amountDue: 80,
          paidAmount: null,
        }),
      ],
    });
    expect(summary.jobs[0]).toMatchObject({ billed: 80, paid: 80, balance: 0 });
    expect(summary.ar.balance).toBe(0);
  });

  test('marks job profit complete only when the status is finished and costs are known', () => {
    const paid = serviceJobForAccounting({
      _id: 'j1',
      name: 'Cameras',
      status: 'paid',
      amountDue: 120,
      hoursWorked: 2,
      chargeLines: [{ description: 'Camera', sku: 'CAM-1', quantity: 1, price: 50, paid: 20 }],
    }, { _id: 'c1', name: 'Church' });
    const missingCost = serviceJobForAccounting({
      _id: 'j2',
      name: 'Door',
      status: 'paid',
      amountDue: 40,
      chargeLines: [{ description: 'Contact', sku: 'DC-1', quantity: 1, price: 40, paid: '' }],
    }, { _id: 'c1', name: 'Church' });
    const invoiced = serviceJobForAccounting({
      _id: 'j3',
      name: 'Panel',
      status: 'invoiced',
      amountDue: 80,
      chargeLines: [{ description: 'Panel', sku: 'PNL-1', quantity: 1, price: 80, paid: 30 }],
    }, { _id: 'c1', name: 'Church' });
    const summary = buildAccountingSummary({
      projects: [
        paid,
        missingCost,
        invoiced,
        {
          _id: 'p1',
          name: 'Install',
          status: 'Billed',
          billAmount: 200,
          materials: [{ item: 'Wire', quantity: 1, cost: 10 }],
        },
        {
          _id: 'p2',
          name: 'Open bill',
          status: 'Billed',
          billAmount: 90,
          materials: [{ item: 'Pad', quantity: 1, cost: '' }],
        },
        {
          _id: 'p3',
          name: 'Done not billed',
          status: 'Completed',
          billAmount: 50,
          materials: [{ item: 'Box', quantity: 1, cost: 5 }],
        },
      ],
      laborEntries: [{
        hours: 2,
        hourlyCost: 35,
        workType: 'install',
        customerId: 'c1',
        projectId: 'j1',
      }],
    });
    expect(summary.jobs.find((job) => job.projectName === 'Cameras')).toMatchObject({
      displayStatus: 'Paid',
      profitComplete: true,
    });
    expect(summary.jobs.find((job) => job.projectName === 'Door')).toMatchObject({
      displayStatus: 'Paid',
      profitComplete: false,
      missingFields: ['materialCost'],
    });
    expect(summary.jobs.find((job) => job.projectName === 'Panel')).toMatchObject({
      displayStatus: 'Invoiced',
      profitComplete: false,
    });
    expect(summary.jobs.find((job) => job.projectName === 'Install')).toMatchObject({
      displayStatus: 'Billed',
      profitComplete: true,
    });
    expect(summary.jobs.find((job) => job.projectName === 'Open bill').profitComplete).toBe(false);
    expect(summary.jobs.find((job) => job.projectName === 'Done not billed')).toMatchObject({
      displayStatus: 'Completed',
      profitComplete: false,
    });
  });
});
