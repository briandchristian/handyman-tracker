/**
 * A job expense or time row points at one customer and one project.
 * Those ids stay put on update. A missing pair is rejected.
 */
import mongoose from 'mongoose';

import { parseRangeBound } from './dateRange.js';
import { Customer } from '../models/index.js';

export async function assertJobRef(customerId, projectId) {
  if (!customerId && !projectId) return { customerId: undefined, projectId: undefined };
  if (!customerId || !projectId) {
    return { error: { status: 400, msg: 'customerId and projectId are required together' } };
  }
  if (!mongoose.Types.ObjectId.isValid(customerId) || !mongoose.Types.ObjectId.isValid(projectId)) {
    return { error: { status: 400, msg: 'Invalid customer or project id' } };
  }
  const customer = await Customer.findById(customerId);
  if (!customer) return { error: { status: 404, msg: 'Customer not found' } };
  const project = customer.projects.id(projectId) || customer.serviceJobs.id(projectId);
  if (!project) return { error: { status: 404, msg: 'Project not found' } };
  return { customerId: customer._id, projectId: project._id };
}

/** Job expense/hours rows keep their original customerId/projectId on PUT. */
export function jobRefMoveError(existing, body) {
  if (!existing || !body || typeof body !== 'object') return null;
  const hasCustomer = Object.prototype.hasOwnProperty.call(body, 'customerId');
  const hasProject = Object.prototype.hasOwnProperty.call(body, 'projectId');
  if (hasCustomer && String(body.customerId || '') !== String(existing.customerId || '')) {
    return { status: 400, msg: 'Cannot move this row to a different customer' };
  }
  if (hasProject && String(body.projectId || '') !== String(existing.projectId || '')) {
    return { status: 400, msg: 'Cannot move this row to a different project' };
  }
  return null;
}

export function dateQuery(from, to) {
  const start = parseRangeBound(from, false);
  const end = parseRangeBound(to, true);
  if (!start && !end) return null;
  const range = {};
  if (start) range.$gte = start;
  if (end) range.$lte = end;
  return range;
}

export function findCustomerProject(customer, projectId) {
  if (!customer) return { error: { status: 404, msg: 'Customer not found' } };
  const project = customer.projects.id(projectId);
  if (!project) return { error: { status: 404, msg: 'Project not found' } };
  return { customer, project };
}
