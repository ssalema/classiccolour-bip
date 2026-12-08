/** Centralised React Query keys so invalidation stays consistent across features. */
export const queryKeys = {
  settings: ['settings'],
  privateSettings: ['private-settings'],
  dashboard: {
    all: ['dashboard'],
    billing: (range) => ['dashboard', 'billing', range],
    billingMonthly: (year) => ['dashboard', 'billing-monthly', year],
    billingYearly: ['dashboard', 'billing-yearly'],
    purchase: (range) => ['dashboard', 'purchase', range],
    purchaseMonthly: (year) => ['dashboard', 'purchase-monthly', year],
    purchaseYearly: ['dashboard', 'purchase-yearly'],
  },
  bills: {
    all: ['bills'],
    list: (params) => ['bills', 'list', params],
    detail: (id) => ['bills', 'detail', id],
    trash: (params) => ['bills', 'trash', params],
    nextNumber: (date) => ['bills', 'next-number', date],
    deliveryPersons: (search) => ['bills', 'delivery-persons', search],
  },
  customers: {
    all: ['customers'],
    list: (params) => ['customers', 'list', params],
    options: (search) => ['customers', 'options', search],
    lookup: (phone) => ['customers', 'lookup', phone],
    detail: (id) => ['customers', 'detail', id],
    ledger: (id, params) => ['customers', 'ledger', id, params],
  },
  products: {
    all: ['products'],
    list: (params) => ['products', 'list', params],
    options: (search, inactive) => ['products', 'options', search, Boolean(inactive)],
    lowStock: ['products', 'low-stock'],
    detail: (id) => ['products', 'detail', id],
    movements: (id, params) => ['products', 'movements', id, params],
    priceHistory: (id, params) => ['products', 'price-history', id, params],
  },
  companies: {
    all: ['companies'],
    list: (params) => ['companies', 'list', params],
    options: (search) => ['companies', 'options', search],
    detail: (id) => ['companies', 'detail', id],
    payments: (id, params) => ['companies', 'payments', id, params],
  },
  purchases: {
    all: ['purchases'],
    list: (params) => ['purchases', 'list', params],
    detail: (id) => ['purchases', 'detail', id],
  },
  ledgers: {
    all: ['ledgers'],
    catalog: ['ledgers', 'catalog'],
    parties: (kind) => ['ledgers', 'parties', kind],
    report: (type, params) => ['ledgers', 'report', type, params],
  },
  users: ['users'],
};

/**
 * Money, stock and counts are linked (a bill changes the customer, stock and dashboards), so every
 * write refreshes all business data. Lists refetch only when shown, so this stays cheap.
 */
export function invalidateBusinessData(queryClient) {
  return Promise.all(
    // Ledgers are read from the same transactions, so any write refreshes them too.
    ['dashboard', 'bills', 'customers', 'products', 'companies', 'purchases', 'ledgers'].map((key) =>
      queryClient.invalidateQueries({ queryKey: [key] }),
    ),
  );
}
