import { lazy, Suspense } from 'react';
import { createBrowserRouter, useParams } from 'react-router';
import { GuestRoute, HomeRedirect, ProtectedRoute, RequirePermission } from './components/guards/RouteGuards';
import { RouteError } from './components/common/RouteError';
import {
  AppShellSkeleton, DashboardSkeleton, DetailPageSkeleton, EditorPageSkeleton, ListPageSkeleton, LoginSkeleton,
  SettingsPageSkeleton, SimplePageSkeleton,
} from './components/common/Skeletons';
import { P } from './config/permissions';
import { loadAppLayout, pages, preloadRoute } from './routePages';

const AppLayout = lazy(loadAppLayout);

const LoginPage = lazy(pages.login);
const BillingDashboardPage = lazy(pages.billingDashboard);
const PurchaseDashboardPage = lazy(pages.purchaseDashboard);
const BillsPage = lazy(pages.bills);
const BillEditorPage = lazy(pages.billEditor);
const BillDetailPage = lazy(pages.billDetail);
const BillRecycleBinPage = lazy(pages.billRecycleBin);
const CustomersPage = lazy(pages.customers);
const CustomerDetailPage = lazy(pages.customerDetail);
const PurchasesPage = lazy(pages.purchases);
const PurchaseEditorPage = lazy(pages.purchaseEditor);
const PurchaseDetailPage = lazy(pages.purchaseDetail);
const CompaniesPage = lazy(pages.companies);
const CompanyDetailPage = lazy(pages.companyDetail);
const ProductsPage = lazy(pages.products);
const ProductDetailPage = lazy(pages.productDetail);
const LedgersPage = lazy(pages.ledgers);
const SettingsPage = lazy(pages.settings);
const NotFoundPage = lazy(pages.notFound);

preloadRoute(window.location.pathname);

/** Lazy page behind a permission check, falling back to a skeleton shaped like the page. */
const page = (element, Fallback, perm) => {
  const content = <Suspense fallback={<Fallback />}>{element}</Suspense>;
  return perm ? <RequirePermission perm={perm}>{content}</RequirePermission> : content;
};

// Keyed by id so switching between editors doesn't reuse the old form.
function EditBillRoute() {
  const { id } = useParams();
  return <BillEditorPage key={`edit-${id}`} />;
}
function EditPurchaseRoute() {
  const { id } = useParams();
  return <PurchaseEditorPage key={`edit-${id}`} />;
}

export const router = createBrowserRouter([
  {
    element: <GuestRoute />,
    errorElement: <RouteError />,
    children: [{ path: '/login', element: page(<LoginPage />, LoginSkeleton) }],
  },
  {
    element: <ProtectedRoute />,
    errorElement: <RouteError />,
    children: [
      {
        element: (
          <Suspense fallback={<AppShellSkeleton />}>
            <AppLayout />
          </Suspense>
        ),
        children: [
          {
            // Pathless error boundary keeps the sidebar and top bar usable.
            errorElement: <RouteError inline />,
            children: [
              { index: true, element: <HomeRedirect /> },
              { path: 'dashboard/billing', element: page(<BillingDashboardPage />, DashboardSkeleton, [P.BILLING_DASHBOARD]) },
              { path: 'dashboard/purchase', element: page(<PurchaseDashboardPage />, DashboardSkeleton, [P.PURCHASE_DASHBOARD]) },
              { path: 'bills', element: page(<BillsPage />, ListPageSkeleton, [P.BILLS_VIEW]) },
              { path: 'bills/recycle-bin', element: page(<BillRecycleBinPage />, ListPageSkeleton, [P.BILLS_DELETE]) },
              { path: 'bills/new', element: page(<BillEditorPage key="new" />, EditorPageSkeleton, [P.BILLS_CREATE]) },
              { path: 'bills/:id', element: page(<BillDetailPage />, DetailPageSkeleton, [P.BILLS_VIEW]) },
              { path: 'bills/:id/edit', element: page(<EditBillRoute />, EditorPageSkeleton, [P.BILLS_EDIT]) },
              { path: 'customers', element: page(<CustomersPage />, ListPageSkeleton, [P.CUSTOMERS_VIEW]) },
              { path: 'customers/:id', element: page(<CustomerDetailPage />, DetailPageSkeleton, [P.CUSTOMERS_VIEW]) },
              { path: 'purchases', element: page(<PurchasesPage />, ListPageSkeleton, [P.PURCHASES_VIEW]) },
              { path: 'purchases/new', element: page(<PurchaseEditorPage key="new" />, EditorPageSkeleton, [P.PURCHASES_MANAGE]) },
              { path: 'purchases/:id', element: page(<PurchaseDetailPage />, DetailPageSkeleton, [P.PURCHASES_VIEW]) },
              { path: 'purchases/:id/edit', element: page(<EditPurchaseRoute />, EditorPageSkeleton, [P.PURCHASES_MANAGE]) },
              { path: 'companies', element: page(<CompaniesPage />, ListPageSkeleton, [P.COMPANIES_VIEW]) },
              { path: 'companies/:id', element: page(<CompanyDetailPage />, DetailPageSkeleton, [P.COMPANIES_VIEW]) },
              { path: 'products', element: page(<ProductsPage />, ListPageSkeleton, [P.PRODUCTS_VIEW]) },
              { path: 'products/:id', element: page(<ProductDetailPage />, DetailPageSkeleton, [P.PRODUCTS_VIEW]) },
              { path: 'ledgers', element: page(<LedgersPage />, ListPageSkeleton, [P.LEDGERS_VIEW]) },
              { path: 'settings', element: page(<SettingsPage />, SettingsPageSkeleton, [P.SETTINGS_MANAGE, P.USERS_MANAGE]) },
              { path: '*', element: page(<NotFoundPage />, SimplePageSkeleton) },
            ],
          },
        ],
      },
    ],
  },
]);
