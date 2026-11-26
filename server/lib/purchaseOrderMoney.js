/**
 * Purchase-order money is calculated here so a saved order cannot
 * disagree with its lines. Line total is quantity times unit price.
 * The order total is that subtotal plus tax and shipping.
 * A caller-supplied header total is not trusted.
 */

function money(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function nonNegative(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) return 0;
  return amount;
}

export function purchaseOrderMoney(body = {}) {
  const items = (Array.isArray(body.items) ? body.items : []).map((item) => {
    const quantity = nonNegative(item?.quantity);
    const unitPrice = money(nonNegative(item?.unitPrice));
    return {
      ...item,
      quantity,
      unitPrice,
      total: money(quantity * unitPrice),
    };
  });
  const subtotal = money(items.reduce((sum, item) => sum + item.total, 0));
  const tax = money(nonNegative(body.tax));
  const shipping = money(nonNegative(body.shipping));
  return {
    items,
    subtotal,
    tax,
    shipping,
    total: money(subtotal + tax + shipping),
  };
}
