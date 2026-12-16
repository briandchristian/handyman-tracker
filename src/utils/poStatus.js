/** Status chip colors and icons on the purchase-order list and the order itself. */
export function getStatusBadge(status) {
  const badges = {
    Draft: 'bg-gray-100 text-gray-800',
    Sent: 'bg-blue-100 text-blue-800',
    Confirmed: 'bg-yellow-100 text-yellow-800',
    Received: 'bg-green-100 text-green-800',
    Paid: 'bg-green-600 text-white',
    Cancelled: 'bg-red-100 text-red-800',
  };
  return badges[status] || 'bg-gray-100 text-gray-800';
}

export function getStatusIcon(status) {
  const icons = {
    Draft: '📝',
    Sent: '📤',
    Confirmed: '✓',
    Received: '📦',
    Paid: '💰',
    Cancelled: '❌',
  };
  return icons[status] || '📄';
}
