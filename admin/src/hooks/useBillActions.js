import { createElement, useCallback, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@mui/material';
import { useSnackbar } from 'notistack';
import { billApi } from '../api/services';
import { queryKeys } from '../api/queryKeys';
import { businessQuery, useBillBusiness } from '../components/bill/useBillBusiness';
import { getErrorMessage } from '../utils/errors';

/** A lazy code file that could not be downloaded, even after a retry. */
export class ChunkLoadError extends Error {
  constructor(cause) {
    super("Couldn't load the PDF tools. Check your connection and try again; if it keeps failing, reload the page.", { cause });
    this.name = 'ChunkLoadError';
  }
}

// The failed file's URL, which Chromium and Firefox put in the import error (Safari does not).
const FAILED_MODULE_URL = /(https?:\/\/[^\s'"]+?\.(?:m?js|jsx|ts|tsx))(?=$|[\s'"?#)])/;

/** Returns the URL only if it's this app's own code file, so an error message can't choose what code runs. */
function ownModuleUrl(candidate) {
  if (!candidate) return null;
  try {
    const url = new URL(candidate);
    const ownPath = url.pathname.startsWith(`${import.meta.env.BASE_URL}assets/`) || (import.meta.env.DEV && !url.pathname.startsWith('/@fs/'));
    return url.origin === window.location.origin && ownPath ? `${url.origin}${url.pathname}` : null;
  } catch {
    return null;
  }
}

/** Retries a failed import once with a fresh URL, since browsers cache the failed download. */
async function importWithRetry(load) {
  try {
    return await load();
  } catch (error) {
    const url = ownModuleUrl(String(error?.message ?? '').match(FAILED_MODULE_URL)?.[1]);
    if (url) {
      try {
        return await import(/* @vite-ignore */ `${url}?retry=${Date.now()}`);
      } catch {
        // Fall through to the friendly error.
      }
    }
    throw new ChunkLoadError(error);
  }
}

let documentModule = null;

/** Loads the print/PDF code, jsPDF and html2canvas in parallel. A failure isn't cached, so the next call retries. */
export function loadBillDocument() {
  documentModule ??= Promise.all([
    importWithRetry(() => import('../components/bill/billDocument')),
    importWithRetry(() => import('jspdf')),
    importWithRetry(() => import('html2canvas-pro')),
  ])
    .then(([doc, pdfModule, canvasModule]) => {
      doc.provideLibraries({ jsPDF: pdfModule.jsPDF, html2canvas: canvasModule.default });
      return doc;
    })
    .catch((error) => {
      documentModule = null;
      throw error;
    });
  return documentModule;
}

export const preloadBillDocument = () => {
  loadBillDocument().catch(() => {});
};

let lastActionError = null;

function notifyError(error, fallback, { enqueueSnackbar, closeSnackbar }) {
  if (lastActionError !== null) closeSnackbar(lastActionError);
  const chunkFailure = error?.name === 'ChunkLoadError';
  lastActionError = enqueueSnackbar(chunkFailure ? error.message : getErrorMessage(error, fallback), {
    variant: 'error',
    preventDuplicate: false,
    ...(chunkFailure && {
      autoHideDuration: 15000,
      action: (key) =>
        createElement(Button, { color: 'inherit', size: 'small', onClick: () => { closeSnackbar(key); window.location.reload(); } }, 'Reload'),
    }),
  });
}

/** iOS / Mac Safari need a fresh tap to open the finished file, so the message carries that button. */
function offerPendingFile(pending, { enqueueSnackbar, closeSnackbar }) {
  enqueueSnackbar(`${pending.filename} is ready`, {
    variant: 'success',
    autoHideDuration: 15000,
    action: (key) => createElement(Button, { color: 'inherit', size: 'small', onClick: () => { closeSnackbar(key); pending.open(); } }, pending.actionLabel),
  });
}

/** Print / PDF for bills. Accepts a list row (items fetched on demand) or a full bill. */
export function useBillActions() {
  const queryClient = useQueryClient();
  const { enqueueSnackbar, closeSnackbar } = useSnackbar();
  const { business: fallbackBusiness, logoUrl: fallbackLogo } = useBillBusiness();
  const [busy, setBusy] = useState(null); // `${id}:pdf` | `${id}:print`

  const resolveBill = useCallback(
    async (bill) => {
      if (Array.isArray(bill.items)) return bill;
      return queryClient.fetchQuery({
        queryKey: queryKeys.bills.detail(bill._id),
        queryFn: () => billApi.get(bill._id).then((r) => r.data),
        staleTime: 60 * 1000,
      });
    },
    [queryClient],
  );

  const run = useCallback(
    async (bill, kind) => {
      const key = `${bill._id ?? bill.billNo}:${kind}`;
      setBusy(key);
      try {
        const [full, doc, privateSettings] = await Promise.all([
          resolveBill(bill),
          loadBillDocument(),
          queryClient.fetchQuery(businessQuery).catch(() => null),
        ]);
        const business = { ...fallbackBusiness, ...(privateSettings ?? {}) };
        const logoUrl = business.logo?.url || fallbackLogo;
        if (kind === 'pdf') {
          const pending = await doc.downloadBillPdf({ bill: full, business, logoUrl });
          if (pending) offerPendingFile(pending, { enqueueSnackbar, closeSnackbar });
          else enqueueSnackbar(`${doc.billFileBase(full)}.pdf is ready`, { variant: 'success' });
        } else {
          const pending = await doc.printBill({ bill: full, business, logoUrl });
          if (pending) offerPendingFile(pending, { enqueueSnackbar, closeSnackbar });
        }
      } catch (error) {
        notifyError(error, kind === 'pdf' ? 'Could not generate PDF' : 'Could not print the bill', { enqueueSnackbar, closeSnackbar });
      } finally {
        setBusy(null);
      }
    },
    [resolveBill, queryClient, fallbackBusiness, fallbackLogo, enqueueSnackbar, closeSnackbar],
  );

  return {
    downloadPdf: (bill) => run(bill, 'pdf'),
    print: (bill) => run(bill, 'print'),
    /** Warms the print code and the bill so the click doesn't wait. */
    prefetch: (bill) => {
      preloadBillDocument();
      resolveBill(bill).catch(() => {});
    },
    isBusy: (bill, kind) => busy === `${bill._id ?? bill.billNo}:${kind}`,
  };
}
