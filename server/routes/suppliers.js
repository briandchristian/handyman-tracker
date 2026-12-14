/** Suppliers and the ADI price, order, and inquiry calls. */
import crypto from 'crypto';

import { fetchAdiPriceAndInventoryDetails } from '../lib/suppliers/adiPriceInventory.js';
import { adiGenerateOrderLogLine, fetchAdiOrderGeneration } from '../lib/suppliers/adiOrderGeneration.js';
import { adiOrderInquiryLogLine, fetchAdiOrderInquiry } from '../lib/suppliers/adiOrderInquiry.js';
import { InventoryItem, PurchaseOrder, Supplier } from '../models/index.js';
import { authMiddleware } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';

export function registerSupplierRoutes(app) {
  // ===== SUPPLIER ROUTES =====

  // Get all suppliers with stats
  app.get('/api/suppliers', authMiddleware, asyncHandler(async (req, res) => {
      const { category, favorites, search } = req.query;

      let query = { isActive: true };
      if (category) query.categories = category;
      if (favorites === 'true') query.isFavorite = true;
      if (search) query.name = { $regex: search, $options: 'i' };

      const suppliers = await Supplier.find(query).sort({ name: 1 });

      // Calculate stats
      const totalSuppliers = suppliers.length;
      const openPOs = await PurchaseOrder.countDocuments({ 
        status: { $in: ['Draft', 'Sent', 'Confirmed'] } 
      });

      const thisMonth = new Date();
      thisMonth.setDate(1);
      thisMonth.setHours(0, 0, 0, 0);

      const monthlySpend = await PurchaseOrder.aggregate([
        { $match: { orderDate: { $gte: thisMonth }, status: { $ne: 'Cancelled' } } },
        { $group: { _id: null, total: { $sum: '$total' } } }
      ]);

      const lowStockItems = await InventoryItem.countDocuments({
        $expr: { $lt: ['$currentStock', '$parLevel'] },
        parLevel: { $gt: 0 }
      });

      res.json({
        suppliers,
        stats: {
          totalSuppliers,
          openPOs,
          monthlySpend: monthlySpend[0]?.total || 0,
          lowStockItems
        }
      });
    }, { log: 'Error fetching suppliers:' }));

  // Get single supplier with details
  app.get('/api/suppliers/:id', authMiddleware, asyncHandler(async (req, res) => {
      const supplier = await Supplier.findById(req.params.id);
      if (!supplier) {
        return res.status(404).json({ msg: 'Supplier not found' });
      }

      // Get order history
      const orders = await PurchaseOrder.find({ supplier: req.params.id })
        .sort({ orderDate: -1 })
        .limit(20);

      res.json({ supplier, orders });
    }, { log: 'Error fetching supplier:' }));

  // Create supplier
  app.post('/api/suppliers', authMiddleware, asyncHandler(async (req, res) => {
      const supplier = new Supplier(req.body);
      await supplier.save();
      res.status(201).json(supplier);
    }, { log: 'Error creating supplier:' }));

  // Update supplier
  app.put('/api/suppliers/:id', authMiddleware, asyncHandler(async (req, res) => {
      const supplier = await Supplier.findByIdAndUpdate(
        req.params.id,
        req.body,
        { new: true }
      );
      if (!supplier) {
        return res.status(404).json({ msg: 'Supplier not found' });
      }
      res.json(supplier);
    }, { log: 'Error updating supplier:' }));

  // Delete supplier
  app.delete('/api/suppliers/:id', authMiddleware, asyncHandler(async (req, res) => {
      const supplier = await Supplier.findByIdAndUpdate(
        req.params.id,
        { isActive: false },
        { new: true }
      );
      if (!supplier) {
        return res.status(404).json({ msg: 'Supplier not found' });
      }
      res.json({ msg: 'Supplier archived' });
    }, { log: 'Error deleting supplier:' }));

  // Toggle favorite
  app.put('/api/suppliers/:id/favorite', authMiddleware, asyncHandler(async (req, res) => {
      const supplier = await Supplier.findById(req.params.id);
      if (!supplier) {
        return res.status(404).json({ msg: 'Supplier not found' });
      }
      supplier.isFavorite = !supplier.isFavorite;
      await supplier.save();
      res.json(supplier);
    }, { log: 'Error toggling favorite:' }));

  // ===== ADI SUPPLIER INTEGRATION ROUTES =====
  /**
   * Phase 2 (Price & Inventory): proxy endpoint for ADI price/inventory lookups.
   * Uses env-backed ADI credentials and reuses shared auth-signature generation.
   */
  app.post('/api/suppliers/adi/price-inventory', authMiddleware, async (req, res) => {
    try {
      const credentials = {
        apiKey: process.env.ADI_API_KEY,
        apiPassword: process.env.ADI_API_PASSWORD,
        apiSecretKey: process.env.ADI_API_SECRET_KEY,
      };

      if (!credentials.apiKey || !credentials.apiPassword || !credentials.apiSecretKey) {
        return res.status(500).json({ msg: 'ADI API credentials are not configured.' });
      }

      const { customerNumber, customerSuffix, itemList, clientRequestId, timestamp } = req.body || {};

      const adiRequest = {
        credentials,
        customerNumber,
        customerSuffix,
        itemList,
      };
      if (clientRequestId !== undefined) adiRequest.clientRequestId = clientRequestId;
      if (timestamp !== undefined) adiRequest.timestamp = timestamp;

      const adiResponse = await fetchAdiPriceAndInventoryDetails(adiRequest);

      return res.json(adiResponse);
    } catch (err) {
      const message = err?.message || 'Failed to fetch ADI price and inventory details.';
      const isValidationError =
        message.includes('required') ||
        message.includes('cannot contain more than 50 items') ||
        message.includes('must be a positive number');

      if (isValidationError) {
        return res.status(400).json({ msg: message });
      }

      return res.status(502).json({ msg: 'ADI request failed.', details: message });
    }
  });

  /**
   * Phase 3 (Order Generation): proxy endpoint for ADI order placement.
   * Uses env-backed ADI credentials and shared signature generation.
   */
  app.post('/api/suppliers/adi/order-generation', authMiddleware, async (req, res) => {
    const body = req.body || {};
    const clientRequestId = body.clientRequestId || crypto.randomUUID();
    const logGenerateResult = (returnCode, returnMessage) => {
      console.log(adiGenerateOrderLogLine({
        poNumber: body.poNumber,
        customerNumber: body.customerNumber,
        clientRequestId,
        returnCode,
        returnMessage,
      }));
    };

    let claimedPo = null;
    const releaseSendLock = async () => {
      if (!claimedPo) return;
      await PurchaseOrder.updateOne(
        { _id: claimedPo._id },
        { $set: { adiSendLock: '' } }
      );
      claimedPo = null;
    };

    try {
      const credentials = {
        apiKey: process.env.ADI_API_KEY,
        apiPassword: process.env.ADI_API_PASSWORD,
        apiSecretKey: process.env.ADI_API_SECRET_KEY,
      };

      if (!credentials.apiKey || !credentials.apiPassword || !credentials.apiSecretKey) {
        return res.status(500).json({ msg: 'ADI API credentials are not configured.' });
      }

      const poNumber = body.poNumber == null ? '' : String(body.poNumber).trim();
      if (poNumber) {
        const existing = await PurchaseOrder.findOne({ poNumber });
        const savedOrderNumber = existing?.adiIntegration?.adiOrderNumber
          ? String(existing.adiIntegration.adiOrderNumber).trim()
          : '';
        if (savedOrderNumber) {
          logGenerateResult(existing.adiIntegration.lastGenerateReturnCode || '', 'already placed');
          return res.status(409).json({
            msg: 'This purchase order was already sent to ADI.',
            ADIOrderNumber: savedOrderNumber,
            ReturnCode: existing.adiIntegration.lastGenerateReturnCode || '',
            ReturnMessage: existing.adiIntegration.lastGenerateReturnMessage || '',
          });
        }
        if (existing?.adiSendLock) {
          logGenerateResult('', 'send already in progress');
          return res.status(409).json({
            msg: 'This purchase order is already being sent to ADI.',
          });
        }
        if (existing) {
          // Native update so a missing lock matches. Mongoose casts this query
          // and then a brand-new purchase order looks already locked.
          const claim = await PurchaseOrder.collection.updateOne(
            {
              _id: existing._id,
              $or: [
                { adiSendLock: { $exists: false } },
                { adiSendLock: '' },
                { adiSendLock: null },
              ],
            },
            { $set: { adiSendLock: clientRequestId } }
          );
          if (claim.modifiedCount !== 1) {
            logGenerateResult('', 'send already in progress');
            return res.status(409).json({
              msg: 'This purchase order is already being sent to ADI.',
            });
          }
          claimedPo = existing;
        }
      }

      const {
        customerNumber,
        customerSuffix,
        referenceNumber,
        shipmentPickupIndicator,
        shipmentComplete,
        shipmentCarrier,
        shipmentMethod,
        pickupDC,
        promoCode,
        promoCodeType,
        emailAddress,
        dropShipmentName,
        dropShipmentAddress1,
        dropShipmentAddress2,
        dropShipmentAddress3,
        dropShipmentCity,
        dropShipmentStateProvince,
        dropShipmentZipcode,
        dropShipmentCountryCode,
        orderList,
        timestamp,
      } = req.body || {};

      const adiRequest = {
        credentials,
        customerNumber,
        customerSuffix,
        poNumber,
        referenceNumber,
        shipmentPickupIndicator,
        shipmentComplete,
        shipmentCarrier,
        shipmentMethod,
        pickupDC,
        promoCode,
        promoCodeType,
        emailAddress,
        dropShipmentName,
        dropShipmentAddress1,
        dropShipmentAddress2,
        dropShipmentAddress3,
        dropShipmentCity,
        dropShipmentStateProvince,
        dropShipmentZipcode,
        dropShipmentCountryCode,
        orderList,
        clientRequestId,
      };
      if (timestamp !== undefined) adiRequest.timestamp = timestamp;

      const adiResponse = await fetchAdiOrderGeneration(adiRequest);
      const returnCode = adiResponse?.ReturnCode ?? '';
      const returnMessage = adiResponse?.ReturnMessage ?? '';
      const orderNumber = String(adiResponse?.ADIOrderNumber || '').trim();
      const accepted = Boolean(orderNumber) || returnCode === '00' || returnCode === '0';
      logGenerateResult(returnCode, returnMessage);

      if (claimedPo && accepted) {
        await PurchaseOrder.updateOne(
          { _id: claimedPo._id },
          {
            $set: {
              'adiIntegration.adiOrderNumber': orderNumber,
              'adiIntegration.lastGenerateReturnCode': String(returnCode),
              'adiIntegration.lastGenerateReturnMessage': String(returnMessage),
              adiSendLock: clientRequestId,
            },
          }
        );
      } else if (claimedPo) {
        await PurchaseOrder.updateOne(
          { _id: claimedPo._id },
          {
            $set: {
              adiSendLock: '',
              'adiIntegration.lastGenerateReturnCode': String(returnCode),
              'adiIntegration.lastGenerateReturnMessage': String(returnMessage),
            },
          }
        );
      }

      return res.json(adiResponse);
    } catch (err) {
      const message = err?.message || 'Failed to generate ADI order.';
      logGenerateResult('', message);
      const isValidationError =
        message.includes('required') ||
        message.includes('must be') ||
        message.includes('cannot');

      if (isValidationError) {
        await releaseSendLock();
        return res.status(400).json({ msg: message });
      }

      return res.status(502).json({ msg: 'ADI request failed.', details: message });
    }
  });

  /**
   * Phase 4 (Order Inquiry): proxy endpoint for ADI order tracking/inquiry.
   * Uses env-backed ADI credentials and shared signature generation.
   */
  app.post('/api/suppliers/adi/order-inquiry', authMiddleware, async (req, res) => {
    const body = req.body || {};
    const clientRequestId = body.clientRequestId || crypto.randomUUID();
    const logInquiryResult = (reply, returnMessage) => {
      console.log(adiOrderInquiryLogLine({
        customerNumber: body.customerNumber,
        adiOrderNumber: body.adiOrderNumber,
        clientRequestId,
        returnCode: reply?.ReturnCode ?? '',
        returnMessage: returnMessage ?? reply?.ReturnMessage ?? '',
        reply: reply || { message: returnMessage },
      }));
    };

    try {
      const credentials = {
        apiKey: process.env.ADI_API_KEY,
        apiPassword: process.env.ADI_API_PASSWORD,
        apiSecretKey: process.env.ADI_API_SECRET_KEY,
      };

      if (!credentials.apiKey || !credentials.apiPassword || !credentials.apiSecretKey) {
        return res.status(500).json({ msg: 'ADI API credentials are not configured.' });
      }

      const {
        customerNumber,
        customerSuffix,
        adiOrderNumber,
        timestamp,
      } = req.body || {};

      const adiRequest = {
        credentials,
        customerNumber,
        customerSuffix,
        adiOrderNumber,
        clientRequestId,
      };
      if (timestamp !== undefined) adiRequest.timestamp = timestamp;

      const adiResponse = await fetchAdiOrderInquiry(adiRequest);
      logInquiryResult(adiResponse);

      return res.json(adiResponse);
    } catch (err) {
      const message = err?.message || 'Failed to fetch ADI order inquiry details.';
      logInquiryResult(null, message);
      const isValidationError = message.includes('required') || message.includes('must be');

      if (isValidationError) {
        return res.status(400).json({ msg: message });
      }

      return res.status(502).json({ msg: 'ADI request failed.', details: message });
    }
  });

}
