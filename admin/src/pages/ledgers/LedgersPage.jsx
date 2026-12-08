import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { useSnackbar } from 'notistack';
import {
  Box, Button, ButtonBase, Card, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, LinearProgress, Skeleton, Typography,
  useMediaQuery,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import {
  Banknote, BookOpenText, Boxes, Building2, Download, Eye, FileSpreadsheet, Hourglass, Landmark, Printer, ReceiptText, RotateCcw, ShoppingCart,
  SlidersHorizontal, Users, Wallet,
} from 'lucide-react';
import { ledgerApi } from '../../api/services';
import { queryKeys } from '../../api/queryKeys';
import { PageHeader } from '../../components/common/PageHeader';
import { EmptyState, ErrorState } from '../../components/common/TableStates';
import { ActionIconButton } from '../../components/common/ActionIconButton';
import { DialogCloseButton } from '../../components/common/DialogCloseButton';
import { useBillBusiness } from '../../components/bill/useBillBusiness';
import { cardPadding, radius } from '../../theme/theme';
import { getErrorMessage } from '../../utils/errors';
import { MultiSelectField, PartyPicker, PeriodField, Segmented } from './LedgerControls';
import { LedgerCustomizeDialog, defaultPrefs } from './LedgerCustomizeDialog';
import { LedgerNotices, LedgerReportView, LedgerTotals } from './LedgerReportView';
import { PERIOD_PRESETS, columnsFor, ledgerFileBase, resolvePeriod } from './ledgerFormat';

const ICONS = {
  customer: Users,
  supplier: Building2,
  cash: Banknote,
  bank: Landmark,
  sales: ReceiptText,
  purchase: ShoppingCart,
  stock: Boxes,
  outstanding: Hourglass,
  advance: Wallet,
};

const TYPES = Object.keys(ICONS);
const VIEWS = [
  { value: 'detailed', label: 'Detailed' },
  { value: 'summary', label: 'Summary' },
];
const PARTY_TYPES = [
  { value: 'customer', label: 'Customers' },
  { value: 'supplier', label: 'Suppliers' },
];

// Preferences (columns, entries, PDF layout), remembered per ledger type on this device.

const PREFS_KEY = 'cc.ledgerPrefs';

function readAllPrefs() {
  try {
    return JSON.parse(localStorage.getItem(PREFS_KEY)) ?? {};
  } catch {
    return {};
  }
}

function useLedgerPrefs(type) {
  const [all, setAll] = useState(readAllPrefs);
  const prefs = useMemo(() => {
    const base = defaultPrefs(type);
    const saved = all[type];
    if (!saved) return base;
    const allowed = new Set(columnsFor(type).map((c) => c.key));
    return { ...base, ...saved, columns: Array.isArray(saved.columns) ? saved.columns.filter((k) => allowed.has(k)) : base.columns };
  }, [all, type]);
  const setPrefs = useCallback(
    (next) =>
      setAll((current) => {
        const updated = { ...current, [type]: next };
        try {
          localStorage.setItem(PREFS_KEY, JSON.stringify(updated));
        } catch {
          // Storage unavailable: the choice lasts for this visit only.
        }
        return updated;
      }),
    [type],
  );
  return [prefs, setPrefs];
}

// What is being asked for, kept in the URL so it survives a refresh and can be bookmarked.

const listParam = (value) => (value ? value.split(',').filter(Boolean) : []);

function useLedgerParams() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawType = searchParams.get('type');
  const state = {
    type: TYPES.includes(rawType) ? rawType : 'customer',
    view: searchParams.get('view') === 'summary' ? 'summary' : 'detailed',
    party: /^[a-f\d]{24}$/i.test(searchParams.get('party') ?? '') ? searchParams.get('party') : '',
    partyType: searchParams.get('ptype') === 'supplier' ? 'supplier' : 'customer',
    period: searchParams.get('period') || PERIOD_PRESETS.THIS_FY,
    from: searchParams.get('from') ?? '',
    to: searchParams.get('to') ?? '',
    types: listParam(searchParams.get('types')),
    modes: listParam(searchParams.get('modes')),
  };
  // The report is built only once the user asks for it (Show ledger, or a link that says so).
  const shown = searchParams.get('show') === '1';
  /** Writes every chosen filter at once and shows the ledger. */
  const apply = useCallback(
    (f) => {
      const p = new URLSearchParams();
      p.set('type', f.type);
      if (f.view !== 'detailed') p.set('view', f.view);
      if (f.party) p.set('party', f.party);
      if (f.type === 'outstanding' && f.partyType !== 'customer') p.set('ptype', f.partyType);
      if (f.period !== PERIOD_PRESETS.THIS_FY) p.set('period', f.period);
      if (f.period === PERIOD_PRESETS.CUSTOM) {
        if (f.from) p.set('from', f.from);
        if (f.to) p.set('to', f.to);
      }
      if (f.types.length) p.set('types', f.types.join(','));
      if (f.modes.length) p.set('modes', f.modes.join(','));
      p.set('show', '1');
      setSearchParams(p, { replace: true });
    },
    [setSearchParams],
  );
  const update = useCallback(
    (changes) =>
      setSearchParams(
        (prev) => {
          const p = new URLSearchParams(prev);
          const set = (k, v) => (v === '' || v === undefined || v === null || (Array.isArray(v) && !v.length) ? p.delete(k) : p.set(k, Array.isArray(v) ? v.join(',') : String(v)));
          for (const [k, v] of Object.entries(changes)) set(k === 'partyType' ? 'ptype' : k, v);
          // Another ledger has other parties and transaction types.
          if ('type' in changes) ['party', 'types', 'modes', 'ptype'].forEach((k) => p.delete(k));
          if ('partyType' in changes) p.delete('party');
          if ('period' in changes && changes.period !== PERIOD_PRESETS.CUSTOM) ['from', 'to'].forEach((k) => p.delete(k));
          return p;
        },
        { replace: true },
      ),
    [setSearchParams],
  );
  return [state, update, { shown, apply, key: searchParams.toString() }];
}

const FILTER_KEYS = ['type', 'party', 'partyType', 'period', 'from', 'to', 'types', 'modes'];
const sameFilters = (a, b) => FILTER_KEYS.every((k) => JSON.stringify(a[k]) === JSON.stringify(b[k]));

/** Filters being chosen but not shown yet. Same rules as the URL: a new ledger or party type starts clean. */
function nextDraft(draft, changes) {
  const next = { ...draft, ...changes };
  if ('type' in changes) Object.assign(next, { party: '', types: [], modes: [], partyType: 'customer' });
  if ('partyType' in changes) next.party = '';
  if ('period' in changes && changes.period !== PERIOD_PRESETS.CUSTOM) Object.assign(next, { from: '', to: '' });
  return next;
}

function LedgerTypePicker({ catalog, value, onChange }) {
  return (
    <Box
      role="radiogroup"
      aria-label="Ledger type"
      sx={{
        display: 'grid',
        gap: 1,
        gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: 'repeat(3, minmax(0, 1fr))', md: 'repeat(5, minmax(0, 1fr))', xl: 'repeat(9, minmax(0, 1fr))' },
        mb: 2,
      }}
    >
      {(catalog ?? TYPES.map((key) => ({ key, label: '' }))).map((l) => {
        const Icon = ICONS[l.key];
        const selected = l.key === value;
        return (
          <ButtonBase
            key={l.key}
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(l.key)}
            sx={(t) => ({
              justifyContent: 'flex-start',
              gap: 1.25,
              px: 1.5,
              py: 1.25,
              borderRadius: radius.lg,
              border: 1,
              borderColor: selected ? 'primary.main' : 'divider',
              bgcolor: selected ? alpha(t.palette.primary.main, 0.08) : 'background.paper',
              color: selected ? 'primary.main' : 'text.primary',
              textAlign: 'left',
              minHeight: 52,
              transition: 'background-color .15s, border-color .15s',
              '&:hover': { borderColor: 'primary.main' },
              '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
            })}
          >
            <Box sx={{ display: 'grid', placeItems: 'center', flexShrink: 0 }}>
              <Icon size={20} strokeWidth={selected ? 2.2 : 1.8} />
            </Box>
            <Typography variant="body2" sx={{ fontWeight: selected ? 700 : 500, lineHeight: 1.25 }}>
              {l.label ? l.label.replace(' Ledger', '') : <Skeleton width={70} />}
            </Typography>
          </ButtonBase>
        );
      })}
    </Box>
  );
}

function PdfPreviewDialog({ preview, onClose, onPrint, onDownload }) {
  const fullScreen = useMediaQuery((t) => t.breakpoints.down('md'));
  return (
    <Dialog open={Boolean(preview)} onClose={onClose} fullWidth maxWidth="lg" fullScreen={fullScreen}>
      <DialogTitle sx={{ pr: 7 }}>Preview · {preview?.title}</DialogTitle>
      <DialogCloseButton onClose={onClose} />
      <DialogContent sx={{ p: 0, height: { xs: 'auto', md: '78vh' }, flex: 1, bgcolor: 'surface.muted' }}>
        {preview && <Box component="iframe" title="Ledger preview" src={preview.url} sx={{ border: 0, width: '100%', height: '100%', minHeight: 480, display: 'block' }} />}
      </DialogContent>
      <DialogActions>
        <Button startIcon={<Printer size={18} />} onClick={onPrint}>Print</Button>
        <Button variant="contained" startIcon={<Download size={18} />} onClick={onDownload}>Download PDF</Button>
      </DialogActions>
    </Dialog>
  );
}

export default function LedgersPage() {
  const { enqueueSnackbar } = useSnackbar();
  const [params, update, { shown, apply, key: urlKey }] = useLedgerParams();
  const { type, view, party, partyType, period, from, to, types, modes } = params;
  // What the user is choosing; the report only follows it when "Show ledger" is pressed.
  const [draft, setDraft] = useState(params);
  useEffect(() => {
    setDraft(params);
    // Re-sync only when the address itself changes (shown ledger, drill-down, type switch).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlKey]);
  const changeDraft = (changes) => setDraft((d) => nextDraft(d, changes));
  const dirty = !shown || !sameFilters(draft, params);
  const [prefs, setPrefs] = useLedgerPrefs(type);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [busy, setBusy] = useState(null);
  const [preview, setPreview] = useState(null);
  const { business, logoUrl } = useBillBusiness();
  const fyStartMonth = business?.billing?.fyStartMonth ?? 4;

  const catalogQuery = useQuery({
    queryKey: queryKeys.ledgers.catalog,
    queryFn: () => ledgerApi.catalog().then((r) => r.data),
    staleTime: Infinity,
  });
  const ledger = catalogQuery.data?.find((l) => l.key === type);
  const kindFor = (pt) => (ledger?.party === 'partyType' ? (pt === 'supplier' ? 'company' : 'customer') : ledger?.party);
  const partyKind = kindFor(partyType);
  const draftPartyKind = kindFor(draft.partyType);

  const range = useMemo(() => resolvePeriod({ period, from, to }, fyStartMonth), [period, from, to, fyStartMonth]);

  const query = useMemo(
    () => ({
      view,
      party: partyKind ? party : undefined,
      partyType: type === 'outstanding' ? partyType : undefined,
      from: range.from,
      to: range.to,
      types: types.join(','),
      modes: ledger?.modes?.length ? modes.join(',') : undefined,
      showCancelled: String(prefs.showCancelled),
      showAdjustments: String(prefs.showAdjustments),
      hideEmpty: String(prefs.hideEmpty),
    }),
    [view, partyKind, party, type, partyType, range.from, range.to, types, modes, ledger, prefs.showCancelled, prefs.showAdjustments, prefs.hideEmpty],
  );

  const reportQuery = useQuery({
    queryKey: queryKeys.ledgers.report(type, query),
    queryFn: () => ledgerApi.report(type, query).then((r) => r.data),
    enabled: Boolean(ledger) && shown,
    // Always rebuilt from the latest transactions: refetch on every visit and when the tab comes back.
    staleTime: 0,
    refetchOnWindowFocus: true,
    // Keep the old report on screen while the same ledger refetches with new filters.
    placeholderData: (prev, prevQuery) => (prevQuery?.queryKey?.[2] === type ? prev : undefined),
  });
  const report = shown ? reportQuery.data : undefined;
  const ready = Boolean(report) && !reportQuery.isPlaceholderData;

  const showLedger = () => {
    if (!dirty) reportQuery.refetch();
    else apply({ ...draft, view });
  };

  // A party id from a link that the API rejected (deleted record) falls back to "all".
  useEffect(() => {
    if (reportQuery.error?.response?.status === 404 && party) update({ party: '' });
  }, [reportQuery.error, party, update]);

  const filtersChanged = shown || Boolean(
    draft.party || draft.types.length || draft.modes.length || view !== 'detailed' || draft.period !== PERIOD_PRESETS.THIS_FY || draft.partyType !== 'customer',
  );
  const fileBase = report ? ledgerFileBase(report, range.label) : 'Ledger';

  const exportArgs = () => ({ business, logoUrl, periodLabel: range.label, columns: prefs.columns, options: prefs });

  const run = async (kind, task) => {
    if (!report || busy) return;
    setBusy(kind);
    try {
      await task();
    } catch {
      enqueueSnackbar(kind === 'excel' ? 'Could not create the Excel file. Please try again.' : 'Could not create the PDF. Please try again.', { variant: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const makePdfBlob = async () => {
    const { buildLedgerPdf } = await import('./ledgerPdf');
    const pdf = await buildLedgerPdf(report, exportArgs());
    return pdf.output('blob');
  };

  const handlePreview = () =>
    run('preview', async () => {
      const blob = await makePdfBlob();
      const { canPrintInFrame, openPdf } = await import('./ledgerPdf');
      // Phones can't show a PDF inside the page: open it in the viewer instead.
      if (!canPrintInFrame()) {
        openPdf(blob, `${fileBase}.pdf`);
        return;
      }
      setPreview((old) => {
        if (old) URL.revokeObjectURL(old.url);
        return { blob, url: URL.createObjectURL(blob), title: fileBase };
      });
    });

  const closePreview = () =>
    setPreview((old) => {
      if (old) setTimeout(() => URL.revokeObjectURL(old.url), 1000);
      return null;
    });

  const handlePrint = (blob) =>
    run('print', async () => {
      const { printPdf } = await import('./ledgerPdf');
      await printPdf(blob ?? (await makePdfBlob()), `${fileBase}.pdf`);
    });

  const handlePdf = (blob) =>
    run('pdf', async () => {
      const { downloadBlob } = await import('./ledgerPdf');
      downloadBlob(blob ?? (await makePdfBlob()), `${fileBase}.pdf`);
    });

  const handleExcel = () =>
    run('excel', async () => {
      const [{ buildLedgerWorkbook }, { downloadBlob }] = await Promise.all([import('./ledgerExcel'), import('./ledgerPdf')]);
      downloadBlob(buildLedgerWorkbook(report, exportArgs()), `${fileBase}.xlsx`);
    });

  const exportDisabled = !ready || Boolean(busy);
  const spinner = (kind, icon) => (busy === kind ? <CircularProgress size={16} color="inherit" /> : icon);

  return (
    <>
      <PageHeader
        title="Ledgers"
        subtitle="Build any ledger from the live books, then preview, print or download it."
        actions={(
          <>
            <Button variant="outlined" startIcon={spinner('preview', <Eye size={18} />)} disabled={exportDisabled} onClick={handlePreview}>Preview</Button>
            <Button variant="outlined" startIcon={spinner('print', <Printer size={18} />)} disabled={exportDisabled} onClick={() => handlePrint()}>Print</Button>
            <Button variant="outlined" startIcon={spinner('excel', <FileSpreadsheet size={18} />)} disabled={exportDisabled} onClick={handleExcel}>Excel</Button>
            <Button variant="contained" startIcon={spinner('pdf', <Download size={18} />)} disabled={exportDisabled} onClick={() => handlePdf()}>PDF</Button>
          </>
        )}
      />

      {/* Another ledger type starts over: clean filters, nothing shown until asked. */}
      <LedgerTypePicker catalog={catalogQuery.data} value={type} onChange={(t) => t !== type && update({ type: t, show: '' })} />

      <Card sx={{ p: cardPadding, mb: 3 }}>
        <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start', justifyContent: 'space-between', mb: 2, flexWrap: 'wrap' }}>
          <Box sx={{ minWidth: 0, flex: '1 1 300px' }}>
            <Typography variant="subtitle1" component="h2">{ledger?.label ?? <Skeleton width={160} />}</Typography>
            <Typography variant="body2" color="text.secondary">{ledger?.description ?? <Skeleton width={260} />}</Typography>
          </Box>
          <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', width: { xs: '100%', sm: 'auto' } }}>
            <Segmented ariaLabel="Ledger view" value={view} options={VIEWS} onChange={(v) => update({ view: v === 'detailed' ? '' : v })} />
            <Button variant="outlined" startIcon={<SlidersHorizontal size={18} />} onClick={() => setCustomizeOpen(true)} disabled={!ledger} sx={{ flexShrink: 0 }}>
              Customize
            </Button>
            {filtersChanged && (
              <ActionIconButton title="Clear filters" size="md" onClick={() => update({ type, view: '', period: '', show: '' })}>
                <RotateCcw size={18} />
              </ActionIconButton>
            )}
          </Box>
        </Box>

        <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(4, minmax(0, 1fr))' }, alignItems: 'start' }}>
          {type === 'outstanding' && (
            <Segmented ariaLabel="Outstanding of" value={draft.partyType} options={PARTY_TYPES} onChange={(v) => changeDraft({ partyType: v })} />
          )}
          {draftPartyKind && (
            <PartyPicker key={`${type}-${draftPartyKind}`} kind={draftPartyKind} value={draft.party} known={report?.party} onChange={(id) => changeDraft({ party: id })} />
          )}
          <PeriodField period={draft.period} from={draft.from} to={draft.to} fyStartMonth={fyStartMonth} onChange={changeDraft} />
          {ledger && ledger.types.length > 1 && (
            <MultiSelectField label="Transaction type" allLabel="All transactions" options={ledger.types} value={draft.types} onChange={(v) => changeDraft({ types: v })} />
          )}
          {ledger?.modes?.length > 0 && (
            <MultiSelectField label="Payment mode" allLabel="All modes" options={ledger.modes} value={draft.modes} onChange={(v) => changeDraft({ modes: v })} />
          )}
        </Box>

        <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap', mt: 2 }}>
          {shown && dirty && (
            <Typography variant="body2" color="warning.main" sx={{ mr: 'auto' }}>
              Filters changed. Show the ledger again to see them applied.
            </Typography>
          )}
          <Button
            variant="contained"
            size="large"
            startIcon={reportQuery.isFetching && shown ? <CircularProgress size={18} color="inherit" /> : <BookOpenText size={18} />}
            disabled={!ledger}
            onClick={showLedger}
            sx={{ width: { xs: '100%', sm: 'auto' }, minWidth: 180 }}
          >
            {shown && dirty ? 'Update ledger' : 'Show ledger'}
          </Button>
        </Box>
      </Card>

      {catalogQuery.error && !catalogQuery.data && (
        <Card><ErrorState message={getErrorMessage(catalogQuery.error)} onRetry={catalogQuery.refetch} /></Card>
      )}

      {ledger && !shown && (
        <Card>
          <EmptyState
            icon={BookOpenText}
            title={`Choose what you need in the ${ledger.label.toLowerCase()}`}
            description={`Pick ${draftPartyKind ? `the ${draftPartyKind === 'company' ? 'supplier' : draftPartyKind} (or leave it blank for all), ` : ''}the period and any filters above, then press Show ledger.`}
          />
        </Card>
      )}

      {ledger && shown && (
        <Box sx={{ position: 'relative' }}>
          {reportQuery.isFetching && report && <LinearProgress sx={{ position: 'absolute', top: -12, left: 0, right: 0, height: 2, borderRadius: 1 }} />}
          <LedgerTotals report={report} loading={!report} />
          {reportQuery.error && !report && (
            <Card><ErrorState message={getErrorMessage(reportQuery.error)} onRetry={reportQuery.refetch} /></Card>
          )}
          {!report && !reportQuery.error && (
            <Card sx={{ p: cardPadding }}>
              {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} height={34} />)}
            </Card>
          )}
          {report && (
            <Box sx={{ opacity: reportQuery.isPlaceholderData ? 0.6 : 1, transition: 'opacity .2s' }}>
              <LedgerNotices report={report} />
              <LedgerReportView
                key={`${type}-${view}-${party}`}
                report={report}
                columns={prefs.columns}
                onOpenAccount={partyKind ? (id) => update({ party: id, view: '' }) : undefined}
              />
            </Box>
          )}
        </Box>
      )}

      <LedgerCustomizeDialog
        open={customizeOpen}
        onClose={() => setCustomizeOpen(false)}
        type={type}
        ledger={ledger}
        prefs={prefs}
        onChange={setPrefs}
      />
      <PdfPreviewDialog
        preview={preview}
        onClose={closePreview}
        onPrint={() => handlePrint(preview?.blob)}
        onDownload={() => handlePdf(preview?.blob)}
      />
    </>
  );
}
