import { http, unwrap } from './http';

/** Drops empty params so the API receives only real filters. */
const clean = (params = {}) =>
  Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '' && v !== 'all'));

/** A 2 MB image takes ~41s to upload on Slow 3G, so uploads get more than the 30s default. */
const UPLOAD_TIMEOUT_MS = 120_000;

/** Multipart POST of one file under `file`, reporting upload progress as 0-100. */
const uploadFile = (url, file, onProgress) => {
  const form = new FormData();
  form.append('file', file);
  return unwrap(
    http.post(url, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: UPLOAD_TIMEOUT_MS,
      onUploadProgress: (e) => e.total && onProgress?.(Math.round((e.loaded / e.total) * 100)),
    }),
  );
};

const get = (url, params) => unwrap(http.get(url, { params: clean(params) }));

export const authApi = {
  login: (body) => unwrap(http.post('/auth/login', body)),
  logout: () => unwrap(http.post('/auth/logout')),
};

export const dashboardApi = {
  billing: (range) => get('/dashboard/billing', range),
  billingMonthly: (year) => get('/dashboard/billing/monthly', { year }),
  billingYearly: () => get('/dashboard/billing/yearly'),
  purchase: (range) => get('/dashboard/purchase', range),
  purchaseMonthly: (year) => get('/dashboard/purchase/monthly', { year }),
  purchaseYearly: () => get('/dashboard/purchase/yearly'),
};

export const billApi = {
  list: (params) => get('/bills', params),
  summary: (params) => get('/bills/summary', params),
  get: (id) => get(`/bills/${id}`),
  nextNumber: (date) => get('/bills/next-number', { date }),
  deliveryPersons: (search) => get('/bills/delivery-persons', { search }),
  create: (body) => unwrap(http.post('/bills', body)),
  update: (id, body) => unwrap(http.put(`/bills/${id}`, body)),
  addPayment: (id, body) => unwrap(http.post(`/bills/${id}/payments`, body)),
  /** Settles a bill (body: refund choice for money paid) and moves it to the recycle bin. */
  remove: (id, body) => unwrap(http.delete(`/bills/${id}`, { data: body })),
  listDeleted: (params) => get('/bills/trash', params),
  restore: (id) => unwrap(http.post(`/bills/trash/${id}/restore`)),
  purge: (id) => unwrap(http.delete(`/bills/trash/${id}`)),
  restoreMany: (ids) => unwrap(http.post('/bills/trash/restore', { ids })),
  purgeMany: (ids) => unwrap(http.post('/bills/trash/purge', { ids })),
};

export const customerApi = {
  list: (params) => get('/customers', params),
  options: (search) => get('/customers/options', { search }),
  lookup: (phone) => get('/customers/lookup', { phone }),
  get: (id) => get(`/customers/${id}`),
  create: (body) => unwrap(http.post('/customers', body)),
  update: (id, body) => unwrap(http.put(`/customers/${id}`, body)),
  remove: (id) => unwrap(http.delete(`/customers/${id}`)),
  ledger: (id, params) => get(`/customers/${id}/payments`, params),
  receivePayment: (id, body) => unwrap(http.post(`/customers/${id}/payments`, body)),
  applyAdvance: (id) => unwrap(http.post(`/customers/${id}/apply-advance`)),
  refund: (id, body) => unwrap(http.post(`/customers/${id}/refund`, body)),
};

export const productApi = {
  list: (params) => get('/products', params),
  options: (search, includeInactive) => get('/products/options', { search, includeInactive: includeInactive ? 'true' : undefined }),
  lowStock: () => get('/products/low-stock'),
  get: (id) => get(`/products/${id}`),
  create: (body) => unwrap(http.post('/products', body)),
  // Bulk upload from a sheet: check the names, then add the rows.
  bulkPreview: (names) => unwrap(http.post('/products/bulk/preview', { names })),
  bulkCreate: (items) => unwrap(http.post('/products/bulk', { items })),
  update: (id, body) => unwrap(http.put(`/products/${id}`, body)),
  remove: (id) => unwrap(http.delete(`/products/${id}`)),
  uploadImage: (id, file, onProgress) => uploadFile(`/products/${id}/image`, file, onProgress),
  removeImage: (id) => unwrap(http.delete(`/products/${id}/image`)),
  adjustStock: (id, body) => unwrap(http.post(`/products/${id}/adjust-stock`, body)),
  movements: (id, params) => get(`/products/${id}/movements`, params),
  priceHistory: (id, params) => get(`/products/${id}/price-history`, params),
};

export const companyApi = {
  list: (params) => get('/companies', params),
  options: (search) => get('/companies/options', { search }),
  get: (id) => get(`/companies/${id}`),
  create: (body) => unwrap(http.post('/companies', body)),
  update: (id, body) => unwrap(http.put(`/companies/${id}`, body)),
  remove: (id) => unwrap(http.delete(`/companies/${id}`)),
  payments: (id, params) => get(`/companies/${id}/payments`, params),
  pay: (id, body) => unwrap(http.post(`/companies/${id}/payments`, body)),
};

export const purchaseApi = {
  list: (params) => get('/purchases', params),
  get: (id) => get(`/purchases/${id}`),
  create: (body) => unwrap(http.post('/purchases', body)),
  update: (id, body) => unwrap(http.put(`/purchases/${id}`, body)),
  remove: (id) => unwrap(http.delete(`/purchases/${id}`)),
  addPayment: (id, body) => unwrap(http.post(`/purchases/${id}/payments`, body)),
  voidPayment: (id, paymentId, body) => unwrap(http.post(`/purchases/${id}/payments/${paymentId}/void`, body)),
};

export const ledgerApi = {
  catalog: () => get('/ledgers/catalog'),
  parties: (kind) => get(`/ledgers/parties/${kind}`),
  /** Reports can be large and are built from every transaction, so they get a longer timeout. */
  report: (type, params) => unwrap(http.get(`/ledgers/${type}`, { params: clean(params), timeout: 90_000 })),
};

export const settingsApi = {
  public: () => get('/settings/public'),
  get: () => get('/settings'),
  update: (body) => unwrap(http.put('/settings', body)),
  uploadAsset: (asset, file, onProgress) => uploadFile(`/settings/${asset}`, file, onProgress),
  removeAsset: (asset) => unwrap(http.delete(`/settings/${asset}`)),
};

export const userApi = {
  list: () => get('/users'),
  create: (body) => unwrap(http.post('/users', body)),
  update: (id, body) => unwrap(http.put(`/users/${id}`, body)),
  resetPassword: (id, body) => unwrap(http.post(`/users/${id}/reset-password`, body)),
  uploadAvatar: (id, file, onProgress) => uploadFile(`/users/${id}/avatar`, file, onProgress),
  removeAvatar: (id) => unwrap(http.delete(`/users/${id}/avatar`)),
  remove: (id) => unwrap(http.delete(`/users/${id}`)),
};
