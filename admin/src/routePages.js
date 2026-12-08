// Route-level code splitting: each page ships in its own chunk.
export const pages = {
  login: () => import('./pages/auth/LoginPage'),
  billingDashboard: () => import('./pages/dashboard/BillingDashboardPage'),
  purchaseDashboard: () => import('./pages/dashboard/PurchaseDashboardPage'),
  bills: () => import('./pages/bills/BillsPage'),
  billEditor: () => import('./pages/bills/BillEditorPage'),
  billDetail: () => import('./pages/bills/BillDetailPage'),
  billRecycleBin: () => import('./pages/bills/BillRecycleBinPage'),
  customers: () => import('./pages/customers/CustomersPage'),
  customerDetail: () => import('./pages/customers/CustomerDetailPage'),
  purchases: () => import('./pages/purchases/PurchasesPage'),
  purchaseEditor: () => import('./pages/purchases/PurchaseEditorPage'),
  purchaseDetail: () => import('./pages/purchases/PurchaseDetailPage'),
  companies: () => import('./pages/companies/CompaniesPage'),
  companyDetail: () => import('./pages/companies/CompanyDetailPage'),
  products: () => import('./pages/products/ProductsPage'),
  productDetail: () => import('./pages/products/ProductDetailPage'),
  ledgers: () => import('./pages/ledgers/LedgersPage'),
  settings: () => import('./pages/settings/SettingsPage'),
  notFound: () => import('./pages/NotFoundPage'),
};

const PRELOADS = [
  [/^\/login\/?$/, [pages.login]],
  [/^\/dashboard\/billing\/?$/, [pages.billingDashboard]],
  [/^\/dashboard\/purchase\/?$/, [pages.purchaseDashboard]],
  [/^\/bills\/recycle-bin\/?$/, [pages.billRecycleBin]],
  [/^\/bills\/new\/?$/, [pages.billEditor]],
  [/^\/bills\/[^/]+\/edit\/?$/, [pages.billEditor]],
  [/^\/bills\/[^/]+\/?$/, [pages.billDetail]],
  [/^\/bills\/?$/, [pages.bills]],
  [/^\/customers\/?$/, [pages.customers]],
  [/^\/customers\/[^/]+\/?$/, [pages.customerDetail]],
  [/^\/purchases\/new\/?$/, [pages.purchaseEditor]],
  [/^\/purchases\/[^/]+\/edit\/?$/, [pages.purchaseEditor]],
  [/^\/purchases\/[^/]+\/?$/, [pages.purchaseDetail]],
  [/^\/purchases\/?$/, [pages.purchases]],
  [/^\/companies\/?$/, [pages.companies]],
  [/^\/companies\/[^/]+\/?$/, [pages.companyDetail]],
  [/^\/products\/?$/, [pages.products]],
  [/^\/products\/[^/]+\/?$/, [pages.productDetail]],
  [/^\/ledgers\/?$/, [pages.ledgers]],
  [/^\/settings\/?$/, [pages.settings]],
];

/** The signed-in shell (sidebar, top bar). Its own chunk, so the login page never downloads it. */
export const loadAppLayout = () => import('./components/layout/AppLayout').then((m) => ({ default: m.AppLayout }));

/** Preloads page chunks for the opened URL in parallel with the session refresh. */
export function preloadRoute(pathname) {
  const match = PRELOADS.find(([pattern]) => pattern.test(pathname));
  // Errors are ignored; React.lazy retries and reports them on render.
  match?.[1].forEach((load) => load().catch(() => {}));
  // All pages except login use the shell; on login it loads when idle so first paint isn't delayed.
  if (!/^\/login\/?$/.test(pathname)) loadAppLayout().catch(() => {});
  else whenIdle(() => loadAppLayout().catch(() => {}));
}

function whenIdle(run) {
  if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 5000 });
  else setTimeout(run, 2000);
}

/** Loads every signed-in page chunk once the browser is idle, so navigation never waits. */
export function preloadAllPages() {
  const run = () => {
    Object.entries(pages).forEach(([name, load]) => name !== 'login' && load().catch(() => {}));
    loadAppLayout().catch(() => {});
  };
  whenIdle(run);
}
