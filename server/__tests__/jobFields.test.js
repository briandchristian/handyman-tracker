/**
 * Red marks a value the job needs now.
 * Yellow marks a step that is not completed yet.
 * Green marks a value that is filled in and done.
 * A blank unused line does not. A started line does, and so does a
 * finished job that is still missing its date, payment, hours, bill, or cost.
 */

import {
  fieldToneClass,
  hoursWorkflowMessage,
  hoursWorkflowTone,
  lineCardNeedsAttention,
  lineCardTone,
  lineFieldTone,
  lineNeedsAttention,
  materialCostNeedsAttention,
  missingProfitFields,
  projectBillNeedsAttention,
  bidFieldTones,
  chargeLineTones,
  projectWorkflowTones,
  serviceJobFieldTones,
  serviceJobFieldsNeedAttention,
  siteForNewJob,
  subcontractorFieldTones,
} from '../lib/jobFields.js';

describe('job fields that need attention', () => {
  test('uses red for missing, yellow for not completed, and green for done', () => {
    expect(fieldToneClass('missing')).toBe('bg-red-100 border-red-300');
    expect(fieldToneClass({ missing: true, populated: true })).toBe('bg-red-100 border-red-300');
    expect(fieldToneClass('incomplete')).toBe('bg-yellow-100 border-yellow-300');
    expect(fieldToneClass('done')).toBe('bg-emerald-200 border-emerald-600');
    expect(fieldToneClass()).toBe('');
  });

  test('hours are yellow until the job is finished, then red until they are logged', () => {
    expect(hoursWorkflowTone({ status: 'scheduled', timeEntryCount: 0 })).toBe('incomplete');
    expect(hoursWorkflowMessage('incomplete')).toMatch(/not completed/i);
    expect(hoursWorkflowTone({ status: 'invoiced', timeEntryCount: 0 })).toBe('missing');
    expect(hoursWorkflowMessage('missing')).toMatch(/Add the hours/i);
    expect(hoursWorkflowTone({ status: 'paid', timeEntryCount: 2 })).toBe('done');
    expect(serviceJobFieldTones({
      name: 'Cameras',
      status: 'scheduled',
      hourlyRate: 60,
    }, { timeEntryCount: 0 }).time).toBe('incomplete');
    expect(serviceJobFieldTones({
      name: 'Cameras',
      status: 'scheduled',
      hourlyRate: 60,
      completedDate: '',
    }).completedDate).toBe('incomplete');
    expect(serviceJobFieldTones({ name: '', taxRate: '' }).taxRate).toBe('incomplete');
    expect(serviceJobFieldTones({ name: 'Cameras', taxRate: '' }).taxRate).toBe('incomplete');
    expect(serviceJobFieldTones({ name: 'Cameras', taxRate: null }).taxRate).toBe('incomplete');
    expect(serviceJobFieldTones({ name: 'Cameras', status: 'invoiced', taxRate: null }).taxRate).toBe('missing');
    expect(serviceJobFieldTones({ name: 'Cameras', taxRate: 0 }).taxRate).toBe('done');
    expect(serviceJobFieldTones({ name: 'Cameras', taxRate: 9.25 }).taxRate).toBe('done');
    expect(serviceJobFieldTones({ name: '', siteName: '' }).siteName).toBe('incomplete');
    expect(serviceJobFieldTones({ name: 'Cameras', siteCity: '' }).siteCity).toBe('missing');
    expect(serviceJobFieldTones({ name: 'Cameras', siteAddress: '400 Clubhouse Lane' }).siteAddress).toBe('done');
  });

  test('a new job copies the one saved site and leaves a missing part blank', () => {
    const jobs = [{
      siteName: 'Maple Ridge',
      siteAddress: '400 Clubhouse Lane',
      siteCity: '',
    }];
    expect(siteForNewJob({ address: '9 Office Rd' }, jobs)).toMatchObject({
      siteName: 'Maple Ridge',
      siteAddress: '400 Clubhouse Lane',
      siteCity: '',
    });
    expect(siteForNewJob({ address: '123 Main St' }, []).siteAddress).toBe('123 Main St');
    const sites = siteForNewJob({ address: '9 Office Rd' }, [
      { siteName: 'Maple Ridge', siteAddress: '400 Clubhouse Lane', siteCity: 'Franklin' },
      { siteName: 'Downtown', siteAddress: '1 Main', siteCity: 'Nashville' },
    ]);
    expect(sites.siteName).toBe('');
    expect(sites.siteAddress).toBe('');
    expect(sites.sites).toHaveLength(2);
  });

  test('colors every field on a bid, a project, and a Brinks ticket', () => {
    expect(bidFieldTones({
      name: 'Clubhouse cameras',
      description: 'Quote',
      quotedAmount: 780,
      lines: [{ description: 'Dome camera', quantity: 2, estimate: 180 }],
    })).toEqual({
      name: 'done',
      description: 'done',
      quoted: 'done',
      estimatedHours: 'incomplete',
      hourlyRate: 'missing',
      markup: 'missing',
      lines: [{ description: 'done', quantity: 'done', paid: 'missing', estimate: 'done' }],
    });
    expect(projectWorkflowTones({ status: 'Pending' })).toEqual({
      bid: 'incomplete',
      bill: 'incomplete',
      tax: 'incomplete',
      paid: 'incomplete',
      schedule: 'incomplete',
    });
    expect(projectWorkflowTones({
      status: 'Billed',
      bidAmount: 750,
      billAmount: 800,
      taxRate: 0,
      paidToDate: 0,
      scheduleDate: '2026-11-02',
    })).toEqual({
      bid: 'done',
      bill: 'done',
      tax: 'done',
      paid: 'incomplete',
      schedule: 'done',
    });
    expect(subcontractorFieldTones({
      principal: 'Brinks',
      workOrderNumber: 'BR-4401',
      status: 'assigned',
      siteName: 'West Clinic',
      siteAddress: '80 West Ave',
      siteCity: 'Nashville',
      hourlyRate: 65,
      hoursWorked: 0,
      travelPay: 0,
    })).toMatchObject({
      principal: 'done',
      workOrderNumber: 'done',
      completionNumber: 'incomplete',
      siteName: 'done',
      hours: 'incomplete',
      hourlyRate: 'done',
      travel: 'done',
      paidAmount: 'incomplete',
      lines: [],
    });
    expect(chargeLineTones({ description: 'Camera', quantity: 1, price: 50 })).toMatchObject({
      description: 'done',
      price: 'done',
      paid: 'incomplete',
      sku: 'incomplete',
    });
  });

  test('leaves a blank line alone and marks a started line that is incomplete', () => {
    expect(lineCardNeedsAttention({ description: '', price: '', paid: '' })).toBe(false);
    expect(lineCardTone({ description: 'Camera', quantity: 1, price: 50 })).toBe('incomplete');
    expect(lineCardTone({
      description: 'Camera',
      sku: 'CAM-1',
      quantity: 1,
      price: 50,
      paid: 20,
    })).toBe('done');
    expect(lineNeedsAttention({ description: 'Camera', quantity: 1, price: 50 })).toEqual({
      description: false,
      quantity: false,
      price: false,
      paid: true,
      supplier: false,
    });
    expect(lineFieldTone({ description: 'Camera', quantity: 1, price: 50 }, 'paid')).toBe('incomplete');
    expect(lineFieldTone({
      description: 'Camera',
      sku: 'CAM-1',
      quantity: 1,
      price: 50,
      paid: 0,
    }, 'paid')).toBe('done');
    expect(lineFieldTone({
      description: 'Camera',
      sku: 'CAM-1',
      quantity: 1,
      price: 0,
      paid: 20,
    }, 'price')).toBe('incomplete');
    expect(lineCardTone({
      description: 'Camera',
      sku: 'CAM-1',
      quantity: 1,
      price: 0,
      paid: 20,
    })).toBe('incomplete');
    expect(lineNeedsAttention({
      description: 'Camera',
      sku: 'CAM-1',
      quantity: 1,
      price: 0,
      paid: 20,
    }).price).toBe(true);
    expect(lineNeedsAttention({
      description: 'Camera',
      sku: 'CAM-1',
      quantity: 1,
      price: 50,
      paid: '',
    }).paid).toBe(true);
    expect(lineNeedsAttention({
      sku: 'CAM-1',
      quantity: '',
      price: '',
      inventoryDisposition: 'stock',
      supplierId: '',
    })).toMatchObject({
      description: true,
      quantity: true,
      price: true,
      paid: true,
      supplier: true,
    });
  });

  test('marks the dates, payment, rate, and hours a service job still needs', () => {
    expect(serviceJobFieldsNeedAttention({
      name: 'Cameras',
      status: 'scheduled',
      hourlyRate: '',
      scheduledDate: '',
    })).toMatchObject({
      name: false,
      laborRate: true,
      scheduledDate: true,
      completedDate: false,
      time: false,
    });
    expect(serviceJobFieldsNeedAttention({
      name: 'Cameras',
      status: 'paid',
      hourlyRate: 60,
      completedDate: '',
      paidAmount: '',
      paidDate: '',
    }, { timeEntryCount: 0 })).toMatchObject({
      completedDate: true,
      received: true,
      paidDate: true,
      time: true,
      laborRate: false,
    });
    expect(serviceJobFieldsNeedAttention({
      name: 'Cameras',
      status: 'paid',
      hourlyRate: 60,
      completedDate: '2026-11-24',
      paidAmount: 120,
      paidDate: '2026-11-25',
    }, { timeEntryCount: 2 }).time).toBe(false);
  });

  test('marks a project bill and a blank material cost', () => {
    expect(projectBillNeedsAttention({ status: 'Scheduled', billAmount: '' })).toBe(false);
    expect(projectBillNeedsAttention({ status: 'Billed', billAmount: '' })).toBe(true);
    expect(projectBillNeedsAttention({ status: 'Completed', billAmount: 400 })).toBe(false);
    expect(materialCostNeedsAttention({ item: 'Wire', quantity: 1, cost: '' })).toBe(true);
    expect(materialCostNeedsAttention({ item: 'Wire', quantity: 1, cost: 0 })).toBe(false);
    expect(materialCostNeedsAttention({ item: '', quantity: 0, cost: '' })).toBe(false);
  });

  test('names the Job profit cells that are still missing', () => {
    expect(missingProfitFields({
      recordKind: 'service',
      workflowStatus: 'paid',
      billed: 0,
      materialsMissingCost: true,
      laborRequired: true,
      laborKnown: false,
    })).toEqual(['billed', 'materialCost', 'labor']);
    expect(missingProfitFields({
      recordKind: 'project',
      status: 'Scheduled',
      billed: 0,
    })).toEqual([]);
    expect(missingProfitFields({
      recordKind: 'project',
      status: 'Billed',
      billed: 200,
    })).toEqual([]);
  });
});
