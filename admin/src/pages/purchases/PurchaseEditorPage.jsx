import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { Controller, useFieldArray, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, Autocomplete, Box, Button, Card, Divider, FormControlLabel, IconButton, InputAdornment, MenuItem, Stack, Switch, TextField, Tooltip, Typography,
} from '@mui/material';
import { Building2, Info, Plus, Trash2 } from 'lucide-react';
import { companyApi, purchaseApi } from '../../api/services';
import { queryKeys } from '../../api/queryKeys';
import { PageHeader } from '../../components/common/PageHeader';
import { PageError } from '../../components/common/PageError';
import { SectionHeader } from '../../components/common/SectionHeader';
import { LocalizedDatePicker } from '../../components/common/LocalizedDatePicker';
import { ProductPicker } from '../../components/common/ProductPicker';
import { GstRateSelect } from '../../components/common/GstRateSelect';
import { RoundOffBox, formatRoundOff, roundOffModeOf } from '../../components/common/RoundOffBox';
import { UnsavedChangesDialog } from '../../components/common/UnsavedChangesDialog';
import { FormActionBar, editorFormKeyDown, itemRowKeyDown, noNumberWheelRef } from '../../components/common/FormActionBar';
import { EditorPageSkeleton } from '../../components/common/Skeletons';
import { useApiMutation } from '../../hooks/useApiMutation';
import { useDebounce } from '../../hooks/useDebounce';
import { PAYMENT_MODES, PAYMENT_MODE_LABELS, ROUTES } from '../../config/constants';
import { cardPadding, radius } from '../../theme/theme';
import { appTime, now } from '../../utils/appTime';
import { formatCurrency, formatNumber, roundMoney } from '../../utils/format';
import { applyServerErrors } from '../../utils/errors';
import { newRequestId } from '../../utils/requestId';
import { CompanyFormDialog } from '../companies/CompanyFormDialog';
import { applyRoundOff } from '../bills/billMath';

const MAX_QTY = 100000;
// `product` is a saved product; `productName` is the typed text (a new product when nothing is picked).
// `discountAmount` is rupees off the whole row, not per unit.
// `gstPercent` is the row's own GST rate, used only when the purchase has GST on.
const emptyRow = () => ({ _id: undefined, product: null, productName: '', qty: '', rate: '', discountAmount: '', gstPercent: '' });
/** Rows a new purchase starts with. Rows left empty are skipped on save. */
const DEFAULT_ROWS = 5;
/** A row nobody has typed into (or picked a product for). */
const isBlankRow = (row) => !row?.product && ['productName', 'qty', 'rate', 'discountAmount'].every((k) => String(row?.[k] ?? '').trim() === '');
const padRows = (rows) => [...rows, ...Array.from({ length: Math.max(0, DEFAULT_ROWS - rows.length) }, emptyRow)];
/** Form row index of each row that is sent (blank rows are dropped), so server errors land on the right row. */
const sentRowIndexes = (rows = []) => rows.flatMap((row, index) => (isBlankRow(row) ? [] : [index]));
const remapItemField = (field, indexes) =>
  field.replace(/^items\.(\d+)(?=\.|$)/, (match, n) => (indexes[Number(n)] === undefined ? match : `items.${indexes[Number(n)]}`));
const ITEM_GRID = 'minmax(0, 3fr) minmax(0, 1.1fr) minmax(0, 1.3fr) minmax(0, 1fr) minmax(0, 1.3fr) 40px';
// With GST on, each row also shows its taxable amount, GST % and tax. The columns get a minimum
// width and the list scrolls sideways on narrower screens, rather than squeezing the inputs.
const GST_ITEM_GRID = 'minmax(170px, 2.6fr) minmax(64px, 0.8fr) minmax(92px, 1.1fr) minmax(88px, 1fr) minmax(88px, 1fr) minmax(92px, 1fr) minmax(104px, 1.1fr) minmax(92px, 1.1fr) 40px';
const GST_GRID_MIN_WIDTH = 900;
const ITEM_HEADERS = ['Product', 'Qty', 'Rate', 'Discount ₹', 'Amount', ''];
const GST_ITEM_HEADERS = ['Product', 'Qty', 'Rate', 'Discount ₹', 'Taxable', 'GST %', 'Tax', 'Amount', ''];
const num = (v) => Number(v) || 0;
/** A saved row's discount in rupees: older purchases stored a %, which is turned into the rupees it took off. */
const legacyDiscount = (i) => roundMoney(num(i.discountAmount) + roundMoney(num(i.qty) * num(i.rate)) - roundMoney(num(i.qty) * num(i.rate) * (1 - num(i.discountPercent) / 100)));
/** qty × rate less the row's rupee discount, to the paisa (same rule as the server): the row's taxable amount. */
const rowAmount = (qty, rate, discountAmount) => roundMoney(Math.max(0, roundMoney(num(qty) * num(rate)) - roundMoney(num(discountAmount))));
/** A row's GST on its taxable amount, half CGST and half SGST, each to the paisa (same rule as the server). */
const rowTax = (taxable, gstPercent, gstEnabled) => {
  const half = gstEnabled ? num(gstPercent) / 2 : 0;
  const cgst = roundMoney((taxable * half) / 100);
  return { half, cgst, sgst: cgst, tax: roundMoney(cgst * 2) };
};

/**
 * Same rule as the server: row discounts first, then each row's GST at its own rate on its taxable
 * amount. CGST and SGST are the sums of the rows' halves; the total is taxable + tax (+ round off).
 */
function purchaseTotals(items = [], { gstEnabled, roundOff = 'none' } = {}) {
  let subtotal = 0;
  let net = 0;
  let cgst = 0;
  for (const i of items) {
    const taxable = rowAmount(i.qty, i.rate, i.discountAmount);
    subtotal += roundMoney(num(i.qty) * num(i.rate));
    net += taxable;
    cgst += rowTax(taxable, i.gstPercent, gstEnabled).cgst;
  }
  subtotal = roundMoney(subtotal);
  net = roundMoney(net);
  cgst = roundMoney(cgst);
  const rounding = applyRoundOff(roundMoney(net + 2 * cgst), roundOff);
  return {
    subtotal, discount: roundMoney(subtotal - net), net, cgst, sgst: cgst, tax: roundMoney(2 * cgst), rounding, roundOff: rounding.roundOff, total: rounding.total,
  };
}

// `gstin` is not a purchase field: the server sends it when a GST purchase's company has no GSTIN, and the company form opens instead.
const needsGstinError = (error) => (error?.response?.data?.errors ?? []).some((e) => e?.field === 'gstin');
const GSTIN_NOTE = "A GST purchase needs the company's GSTIN. Add it to continue.";

const itemSchema = z
  .object({
    _id: z.string().optional(),
    product: z.object({ _id: z.string(), name: z.string() }).nullable(),
    productName: z.string().trim().max(150, 'Name is too long'),
    qty: z.coerce.number({ error: 'Enter qty' }).int('Whole numbers only').gt(0, 'Qty must be more than 0').max(MAX_QTY, 'Too large'),
    rate: z.coerce.number({ error: 'Enter rate' }).min(0, 'Rate cannot be negative'),
    discountAmount: z.coerce.number({ error: 'Enter discount' }).min(0, 'Cannot be negative'),
    // Blank = no rate chosen; required only when GST is on (checked on the whole form below).
    gstPercent: z.coerce.number().min(0, 'Cannot be negative').max(100, 'Max 100%'),
  })
  .superRefine((row, ctx) => {
    if (!row.product && !row.productName) ctx.addIssue({ code: 'custom', path: ['product'], message: 'Choose or type a product' });
    if (row.discountAmount > roundMoney(row.qty * row.rate)) ctx.addIssue({ code: 'custom', path: ['discountAmount'], message: 'More than the row amount' });
  });

const schema = z
  .object({
    company: z.object({ _id: z.string(), name: z.string() }, { error: 'Choose a company' }).nullable(),
    invoiceNo: z.string().trim().max(60, 'Too long'),
    date: z.any().refine((d) => d && d.isValid?.(), 'Enter a valid date').refine((d) => !d?.isAfter?.(now(), 'day'), 'Date cannot be in the future'),
    // Untouched rows are skipped, not errors: the editor starts with a few empty rows.
    items: z
      .array(z.any())
      .superRefine((rows, ctx) => {
        let filled = 0;
        rows.forEach((row, index) => {
          if (isBlankRow(row)) return;
          filled += 1;
          const result = itemSchema.safeParse(row);
          if (!result.success) {
            result.error.issues.forEach((issue) => ctx.addIssue({ code: 'custom', path: [index, ...issue.path], message: issue.message }));
          }
        });
        if (!filled) ctx.addIssue({ code: 'custom', message: 'Add at least one product' });
      })
      // `row` keeps the form row index, so form-level errors land on the right row.
      .transform((rows) => rows.flatMap((row, index) => (isBlankRow(row) ? [] : [{ ...itemSchema.parse(row), row: index }]))),
    notes: z.string().trim().max(300, 'Too long'),
    gstEnabled: z.boolean(),
    roundOff: z.enum(['none', 'down', 'up']),
    paidAmount: z.coerce.number().min(0, 'Cannot be negative'),
    mode: z.enum(PAYMENT_MODES),
    reference: z.string().trim().max(80, 'Too long'),
  })
  .superRefine((v, ctx) => {
    if (!v.company) ctx.addIssue({ code: 'custom', path: ['company'], message: 'Choose a company' });
    if (v.gstEnabled) {
      v.items.forEach((i) => i.gstPercent > 0 || ctx.addIssue({ code: 'custom', path: ['items', i.row, 'gstPercent'], message: 'Choose GST %' }));
    }
    const { total } = purchaseTotals(v.items, v);
    if (v.paidAmount > total + 0.004) ctx.addIssue({ code: 'custom', path: ['paidAmount'], message: `Cannot be more than ${formatCurrency(total)}` });
  });

function SummaryLine({ label, value, tone, strong = false }) {
  return (
    <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
      <Typography variant="body2" color={strong ? 'text.primary' : 'text.secondary'} sx={{ fontWeight: strong ? 700 : 400 }}>{label}</Typography>
      <Typography variant="body2" sx={{ fontWeight: strong ? 700 : 600, fontVariantNumeric: 'tabular-nums', color: tone }}>{value}</Typography>
    </Box>
  );
}

/** Searchable supplier field. */
function CompanyField({ value, onChange, error, disabled, onAddNew }) {
  const [text, setText] = useState('');
  const search = useDebounce(text, 250);
  const { data: options = [], isFetching } = useQuery({
    queryKey: queryKeys.companies.options(search),
    queryFn: () => companyApi.options(search).then((r) => r.data),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
    enabled: !disabled,
  });
  return (
    <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
      <Autocomplete
        sx={{ flex: 1 }}
        size="small"
        disabled={disabled}
        options={options}
        loading={isFetching}
        value={value}
        onChange={(_, v) => onChange(v ? { _id: v._id, name: v.name } : null)}
        onInputChange={(_, v, reason) => reason === 'input' && setText(v)}
        filterOptions={(x) => x}
        isOptionEqualToValue={(a, b) => a._id === b._id}
        getOptionLabel={(o) => o?.name ?? ''}
        noOptionsText={search ? 'No company found. Add it with the button.' : 'Type to search'}
        renderInput={(params) => <TextField {...params} label="Company (supplier)" required error={Boolean(error)} helperText={error?.message ?? (disabled ? 'The supplier cannot be changed after saving.' : undefined)} />}
      />
      {!disabled && (
        <Tooltip title="Add new company">
          <IconButton onClick={onAddNew} aria-label="Add new company" sx={{ border: 1, borderColor: 'divider', width: 40, height: 40 }}>
            <Building2 size={18} />
          </IconButton>
        </Tooltip>
      )}
    </Box>
  );
}

/** A worked-out figure in an item row (taxable, tax, amount). On phones, where there is no header row, it carries its own label. */
function RowFigure({ label, value, strong = false, children }) {
  return (
    <Box sx={{ minHeight: 40, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: { xs: 'flex-start', md: 'flex-end' }, textAlign: { md: 'right' }, minWidth: 0 }}>
      <Typography variant="caption" color="text.secondary" sx={{ display: { md: 'none' } }}>{label}</Typography>
      <Typography variant={strong ? 'body1' : 'body2'} sx={{ fontWeight: strong ? 600 : 500, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{value}</Typography>
      {children}
    </Box>
  );
}

function ItemRow({ index, control, register, errors, remove, canRemove, setValue, onEnter, gstEnabled }) {
  const product = useWatch({ control, name: `items.${index}.product` });
  const productName = useWatch({ control, name: `items.${index}.productName` });
  const qty = useWatch({ control, name: `items.${index}.qty` });
  const rate = useWatch({ control, name: `items.${index}.rate` });
  const discountAmount = useWatch({ control, name: `items.${index}.discountAmount` });
  const gstPercent = useWatch({ control, name: `items.${index}.gstPercent` });
  const rowErrors = errors?.items?.[index];
  // Taxable amount: qty × rate − discount. GST is charged on it at this row's own rate.
  const amount = rowAmount(qty, rate, discountAmount);
  const tax = rowTax(amount, gstPercent, gstEnabled);

  return (
    <Box
      data-item-row={index}
      onKeyDown={(e) => itemRowKeyDown(e, index, onEnter)}
      sx={{
        display: 'grid',
        gap: gstEnabled ? 1.25 : 1.5,
        alignItems: 'start',
        gridTemplateColumns: { xs: '1fr 1fr', md: gstEnabled ? GST_ITEM_GRID : ITEM_GRID },
        p: { xs: 1.5, md: 0 },
        border: { xs: 1, md: 0 },
        borderColor: 'divider',
        borderRadius: radius.md,
      }}
    >
      <Box sx={{ gridColumn: { xs: '1 / -1', md: 'auto' }, display: 'flex', gap: 1, alignItems: 'flex-start' }}>
        <Typography variant="caption" color="text.secondary" sx={{ pt: 1.25, width: 18, flexShrink: 0, fontWeight: 600 }}>{index + 1}</Typography>
        <ProductPicker
          sx={{ flex: 1, minWidth: 0 }}
          freeSolo
          value={product}
          inputValue={productName ?? ''}
          placeholder="Search or type a new product"
          priceField="purchasePrice"
          error={Boolean(rowErrors?.product || rowErrors?.productName)}
          helperText={
            rowErrors?.product?.message ?? rowErrors?.productName?.message
            ?? (product ? `In stock: ${formatNumber(product.stock ?? 0)}` : productName?.trim() ? 'New product · added to your catalogue on save' : undefined)
          }
          onInputChange={(text) => {
            setValue(`items.${index}.productName`, text, { shouldDirty: true });
            // Typing over a picked product makes the row a typed name again.
            if (product && text !== product.name) setValue(`items.${index}.product`, null, { shouldDirty: true });
            // Clearing the product clears the rate and GST % that came with it.
            if (!text.trim()) {
              setValue(`items.${index}.rate`, '', { shouldDirty: true });
              setValue(`items.${index}.gstPercent`, '', { shouldDirty: true });
            }
          }}
          onChange={(p) => {
            setValue(`items.${index}.product`, p, { shouldDirty: true, shouldValidate: Boolean(rowErrors) });
            if (p) setValue(`items.${index}.productName`, p.name, { shouldDirty: true });
            // Prefill the latest cost and the product's GST %; both stay editable.
            if (p && !(Number(rate) > 0)) setValue(`items.${index}.rate`, p.purchasePrice ?? 0, { shouldDirty: true });
            if (p && Number(p.gstPercent) > 0 && !(Number(gstPercent) > 0)) {
              setValue(`items.${index}.gstPercent`, Number(p.gstPercent), { shouldDirty: true, shouldValidate: Boolean(rowErrors?.gstPercent) });
            }
          }}
        />
      </Box>
      <TextField
        label="Qty"
        type="number"
        {...register(`items.${index}.qty`)}
        error={Boolean(rowErrors?.qty)}
        helperText={rowErrors?.qty?.message}
        slotProps={{
          htmlInput: { step: 1, min: 0, inputMode: 'numeric' },
        }}
      />
      <TextField
        label="Rate"
        type="number"
        {...register(`items.${index}.rate`)}
        error={Boolean(rowErrors?.rate)}
        helperText={rowErrors?.rate?.message}
        slotProps={{ input: { startAdornment: <InputAdornment position="start">₹</InputAdornment> }, htmlInput: { step: 0.01, min: 0, inputMode: 'decimal' } }}
      />
      <TextField
        label="Discount"
        type="number"
        {...register(`items.${index}.discountAmount`)}
        error={Boolean(rowErrors?.discountAmount)}
        helperText={rowErrors?.discountAmount?.message}
        slotProps={{
          input: { startAdornment: <InputAdornment position="start">₹</InputAdornment> },
          htmlInput: { step: 0.01, min: 0, inputMode: 'decimal', 'aria-label': `Discount in rupees for row ${index + 1}` },
        }}
      />
      {gstEnabled ? (
        <>
          <RowFigure label="Taxable" value={formatCurrency(amount)} />
          <GstRateSelect control={control} name={`items.${index}.gstPercent`} helperText={null} ariaLabel={`GST % for row ${index + 1}`} />
          <RowFigure label="Tax" value={formatCurrency(tax.tax)}>
            {tax.cgst > 0 && (
              <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.35, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                CGST {formatCurrency(tax.cgst)}<br />SGST {formatCurrency(tax.sgst)}
              </Typography>
            )}
          </RowFigure>
          <RowFigure label="Amount" value={formatCurrency(roundMoney(amount + tax.tax))} strong />
        </>
      ) : (
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: { xs: 'flex-start', md: 'flex-end' }, height: 40, gridColumn: { xs: '1 / 2', md: 'auto' } }}>
          <Typography sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{formatCurrency(amount)}</Typography>
        </Box>
      )}
      <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
        <Tooltip title={canRemove ? 'Remove row' : 'At least one row is needed'}>
          <span>
            <IconButton aria-label={`Remove row ${index + 1}`} color="error" disabled={!canRemove} onClick={() => remove(index)} sx={{ width: 40, height: 40 }}>
              <Trash2 size={18} />
            </IconButton>
          </span>
        </Tooltip>
      </Box>
    </Box>
  );
}

function toForm(purchase) {
  const gstEnabled = Boolean(purchase.gst?.enabled);
  // Purchases saved before product-wise GST charged one rate on everything: each row starts with that rate.
  const purchaseRate = gstEnabled ? num(purchase.gst.percent ?? num(purchase.gst.cgstPercent) + num(purchase.gst.sgstPercent)) : 0;
  return {
    company: { _id: purchase.company, name: purchase.companyName },
    invoiceNo: purchase.invoiceNo ?? '',
    date: appTime(purchase.date),
    items: padRows(purchase.items.map((i) => ({
      _id: i._id,
      product: { _id: i.product, name: i.productName, stock: i.currentStock, gstPercent: i.productGstPercent },
      productName: i.productName,
      qty: i.qty,
      rate: i.rate,
      discountAmount: legacyDiscount(i) || '',
      gstPercent: gstEnabled ? (i.gstPercent ?? purchaseRate) || '' : '',
    }))),
    notes: purchase.notes ?? '',
    gstEnabled,
    roundOff: roundOffModeOf(purchase.roundOff),
    paidAmount: 0,
    mode: 'cash',
    reference: '',
  };
}

const NEW_DEFAULTS = () => ({
  company: null, invoiceNo: '', date: now(), items: padRows([]), notes: '', gstEnabled: false, roundOff: 'none', paidAmount: '', mode: 'cash', reference: '',
});

function Editor({ purchase }) {
  const isEdit = Boolean(purchase);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const requestId = useRef(newRequestId());
  const [companyDialog, setCompanyDialog] = useState(false);
  const [gstinFor, setGstinFor] = useState(null); // the company in the GSTIN form; null = closed
  const saveAfterGstin = useRef(false);
  const queryClient = useQueryClient();
  const [savedId, setSavedId] = useState(null);

  const defaults = useMemo(() => (isEdit ? toForm(purchase) : NEW_DEFAULTS()), [isEdit, purchase]);
  // The version the form was filled from. A background refetch may bring a newer `purchase`; sending that
  // version would let these older values overwrite someone else's changes without a conflict.
  const loadedVersion = useRef(purchase?.updatedAt);
  const { control, register, handleSubmit, setValue, setError, getValues, formState: { errors, isDirty, isSubmitting } } = useForm({
    resolver: zodResolver(schema),
    defaultValues: defaults,
  });
  const { fields, append, remove } = useFieldArray({ control, name: 'items' });

  // ---- Item rows: Enter moves to the next row's product box, opening a new row from the last one.
  const rowsRef = useRef(null);
  const focusRow = useRef(null);
  const focusProduct = (index) => {
    const input = rowsRef.current?.querySelector(`[data-item-row="${index}"] input`);
    if (!input) return false;
    input.focus();
    input.select?.();
    return true;
  };
  // A row opened by Enter or "Add row" exists in the DOM only after this render.
  useEffect(() => {
    if (focusRow.current !== null && focusProduct(focusRow.current)) focusRow.current = null;
  }, [fields.length]);
  const addRow = () => {
    focusRow.current = fields.length;
    append(emptyRow(), { shouldFocus: false });
  };
  const handleEnter = (index) => {
    if (index < fields.length - 1) focusProduct(index + 1);
    else addRow();
  };
  const items = useWatch({ control, name: 'items' });
  const gstEnabled = useWatch({ control, name: 'gstEnabled' });
  const roundOff = useWatch({ control, name: 'roundOff' });
  const totals = purchaseTotals(items, { gstEnabled, roundOff });
  /** Switching GST on fills each empty GST % from the row's product, where the product has one saved. */
  const fillGstFromProducts = () => {
    getValues('items').forEach((row, index) => {
      if (!(num(row.gstPercent) > 0) && num(row.product?.gstPercent) > 0) setValue(`items.${index}.gstPercent`, num(row.product.gstPercent), { shouldDirty: true });
    });
  };
  const { total } = totals;
  // Rows with a product picked or typed; empty rows don't count.
  const productCount = (items ?? []).filter((i) => i.product || i.productName?.trim()).length;
  const paid = Number(useWatch({ control, name: 'paidAmount' })) || 0;
  const mode = useWatch({ control, name: 'mode' });

  // ?company=<id> from a company page preselects the supplier.
  const presetCompany = !isEdit ? searchParams.get('company') : null;
  const { data: preset } = useQuery({
    queryKey: queryKeys.companies.detail(presetCompany),
    queryFn: () => companyApi.get(presetCompany).then((r) => r.data),
    enabled: Boolean(presetCompany),
  });
  useEffect(() => {
    if (preset) setValue('company', { _id: preset._id, name: preset.name });
  }, [preset, setValue]);

  // ---- GST purchases need the company's GSTIN: missing, the company form opens to add it.
  const companyId = useWatch({ control, name: 'company' })?._id ?? null;
  const companyQuery = useQuery({
    queryKey: queryKeys.companies.detail(companyId),
    queryFn: () => companyApi.get(companyId).then((r) => r.data),
    enabled: Boolean(companyId),
    staleTime: 30_000,
  });
  const gstin = companyQuery.data?.gstin ?? '';
  const gstinMissing = Boolean(companyId) && companyQuery.isSuccess && !gstin;

  const fetchCompany = (cid) =>
    queryClient.fetchQuery({ queryKey: queryKeys.companies.detail(cid), queryFn: () => companyApi.get(cid).then((r) => r.data), staleTime: 30_000 });
  const openGstinForm = (company, thenSave = false) => {
    if (!company?._id) return;
    saveAfterGstin.current = thenSave;
    setGstinFor(company);
  };
  const onGstinSaved = (saved) => {
    if (!saved?._id) return;
    queryClient.setQueryData(queryKeys.companies.detail(saved._id), (old) => ({ ...old, ...saved }));
    setValue('company', { _id: saved._id, name: saved.name }, { shouldDirty: true, shouldValidate: true });
    if (saveAfterGstin.current) {
      saveAfterGstin.current = false;
      submit();
    }
  };

  // Navigate only after the "saved" render, so the unsaved-changes guard is already off.
  useEffect(() => {
    if (savedId) navigate(ROUTES.purchaseDetail(savedId), { replace: true });
  }, [savedId, navigate]);

  const mutation = useApiMutation((body) => (isEdit ? purchaseApi.update(purchase._id, body) : purchaseApi.create(body)), {
    onSuccess: (res) => setSavedId(res.data?._id ?? purchase?._id),
  });

  const toIsoDate = (d) => {
    if (isEdit && appTime(purchase.date).isSame(d, 'day')) return purchase.date;
    return d.isSame(now(), 'day') ? new Date().toISOString() : d.hour(12).minute(0).second(0).toISOString();
  };

  const submit = handleSubmit(async (v) => {
    if (v.gstEnabled) {
      // Checked fresh: undefined means we could not check, and the server checks again.
      const company = await fetchCompany(v.company._id).catch(() => undefined);
      if (company && !company.gstin) {
        openGstinForm(company, true);
        return;
      }
    }
    const rows = v.items.map((i) => ({ ...(i._id ? { _id: i._id } : {}), ...(i.product ? { product: i.product._id } : { productName: i.productName }), qty: Number(i.qty), rate: roundMoney(i.rate), discountPercent: 0, discountAmount: roundMoney(i.discountAmount), gstPercent: v.gstEnabled ? num(i.gstPercent) : 0 }));
    const gst = { enabled: v.gstEnabled };
    const body = isEdit
      ? { invoiceNo: v.invoiceNo, date: toIsoDate(v.date), items: rows, gst, roundOff: v.roundOff, notes: v.notes, updatedAt: loadedVersion.current, requestId: requestId.current }
      : {
          company: v.company._id,
          invoiceNo: v.invoiceNo,
          date: toIsoDate(v.date),
          items: rows,
          gst,
          roundOff: v.roundOff,
          notes: v.notes,
          payment: { amount: roundMoney(v.paidAmount), mode: v.mode, reference: v.reference },
          requestId: requestId.current,
        };
    const rowIndexes = sentRowIndexes(getValues('items'));
    return mutation.mutateAsync(body).catch((error) => {
      if (needsGstinError(error)) fetchCompany(v.company._id).then((c) => openGstinForm(c, true)).catch(() => {});
      applyServerErrors(error, (field, e) => field !== 'gstin' && setError(remapItemField(field, rowIndexes), e));
    });
  });

  const back = isEdit ? ROUTES.purchaseDetail(purchase._id) : ROUTES.PURCHASES;

  return (
    <>
    <Box component="form" noValidate onSubmit={submit} onKeyDown={editorFormKeyDown} ref={noNumberWheelRef}>
      <PageHeader
        breadcrumbs={[{ label: 'Purchases', to: ROUTES.PURCHASES }, ...(isEdit ? [{ label: purchase.purchaseNo, to: back }] : []), { label: isEdit ? 'Edit' : 'New purchase' }]}
        title={isEdit ? `Edit ${purchase.purchaseNo}` : 'New purchase'}
        subtitle={isEdit ? purchase.companyName : 'Record stock received from a supplier.'}
      />

      <Box sx={{ display: 'grid', gap: { xs: 2, sm: 2.5 }, gridTemplateColumns: { xs: 'minmax(0,1fr)', lg: 'minmax(0, 8fr) minmax(0, 3.5fr)' }, alignItems: 'start' }}>
        <Box sx={{ display: 'grid', gap: { xs: 2, sm: 2.5 } }}>
          <Card sx={{ p: cardPadding }}>
            <SectionHeader title="Supplier & invoice" />
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>
              <Box sx={{ gridColumn: '1 / -1' }}>
                <Controller
                  name="company"
                  control={control}
                  render={({ field }) => (
                    <CompanyField value={field.value} onChange={field.onChange} error={errors.company} disabled={isEdit} onAddNew={() => setCompanyDialog(true)} />
                  )}
                />
              </Box>
              <TextField label="Supplier invoice no." {...register('invoiceNo')} error={Boolean(errors.invoiceNo)} helperText={errors.invoiceNo?.message ?? 'The same invoice cannot be entered twice for a supplier.'} />
              <Controller
                name="date"
                control={control}
                render={({ field, fieldState }) => (
                  <LocalizedDatePicker
                    label="Purchase date"
                    value={field.value}
                    onChange={field.onChange}
                    maxDate={now()}
                    slotProps={{ textField: { fullWidth: true, size: 'small', error: Boolean(fieldState.error), helperText: fieldState.error?.message, onBlur: field.onBlur } }}
                  />
                )}
              />
            </Box>
          </Card>

          <Card sx={{ p: cardPadding }}>
            <SectionHeader
              title="Items"
              subtitle="Pick a product, or type a new name: it is added to your catalogue when you save."
            />
            {/* With GST on the rows are wider than the card on smaller screens: they scroll sideways, header included. */}
            <Box sx={{ overflowX: { md: gstEnabled ? 'auto' : 'visible' }, mx: { md: gstEnabled ? -0.5 : 0 }, px: { md: gstEnabled ? 0.5 : 0 }, pt: { md: gstEnabled ? 0.75 : 0 }, pb: { md: gstEnabled ? 1 : 0 } }}>
              <Box sx={{ minWidth: { md: gstEnabled ? GST_GRID_MIN_WIDTH : 0 } }}>
                <Box sx={{ display: { xs: 'none', md: 'grid' }, gridTemplateColumns: gstEnabled ? GST_ITEM_GRID : ITEM_GRID, gap: gstEnabled ? 1.25 : 1.5, px: 0, pb: 1, mb: 1.5, borderBottom: 1, borderColor: 'divider' }}>
                  {(gstEnabled ? GST_ITEM_HEADERS : ITEM_HEADERS).map((h, i, all) => {
                    // Worked-out figures (taxable, tax, amount) are right-aligned like their values.
                    const right = gstEnabled ? [4, 6, 7].includes(i) : i === all.length - 2;
                    return <Typography key={h || i} variant="overline" color="text.secondary" sx={{ textAlign: right ? 'right' : 'left', pl: i === 0 ? 3.25 : 0, whiteSpace: 'nowrap' }}>{h}</Typography>;
                  })}
                </Box>
                <Box ref={rowsRef} sx={{ display: 'grid', gap: { xs: 1.5, md: 2 } }}>
                  {fields.map((f, index) => (
                    <ItemRow key={f.id} index={index} control={control} register={register} errors={errors} remove={remove} canRemove={fields.length > 1} setValue={setValue} onEnter={handleEnter} gstEnabled={gstEnabled} />
                  ))}
                </Box>
              </Box>
            </Box>
            {errors.items?.message && <Typography color="error" variant="body2" sx={{ mt: 1 }}>{errors.items.message}</Typography>}
            <Button sx={{ mt: 2 }} startIcon={<Plus size={16} />} onClick={addRow}>Add another product</Button>
          </Card>

          <Card sx={{ p: cardPadding }}>
            <TextField label="Notes" multiline minRows={2} {...register('notes')} error={Boolean(errors.notes)} helperText={errors.notes?.message} />
          </Card>
        </Box>

        <Box sx={{ display: 'grid', gap: { xs: 2, sm: 2.5 }, position: { lg: 'sticky' }, top: { lg: 88 } }}>
          <Card sx={{ p: cardPadding }}>
            <SectionHeader title="Summary" />
            <Box sx={{ display: 'grid', gap: 1 }}>
              <SummaryLine label="Products" value={productCount} />
              <SummaryLine label="Subtotal" value={formatCurrency(totals.subtotal)} />
              {totals.discount > 0 && <SummaryLine label="Discount" value={`− ${formatCurrency(totals.discount)}`} tone="success.main" />}
            </Box>
            <Divider sx={{ my: 1.5 }} />
            <Controller
              name="gstEnabled"
              control={control}
              render={({ field }) => (
                <FormControlLabel
                  sx={{ ml: 0, mr: 0, width: '100%', justifyContent: 'space-between' }}
                  labelPlacement="start"
                  label={<Typography variant="subtitle2">GST (CGST + SGST)</Typography>}
                  control={(
                    <Switch
                      checked={field.value}
                      onChange={(e) => {
                        field.onChange(e.target.checked);
                        if (e.target.checked) fillGstFromProducts();
                        if (e.target.checked && gstinMissing) openGstinForm(companyQuery.data);
                      }}
                    />
                  )}
                />
              )}
            />
            {gstEnabled && (
              <Box sx={{ display: 'grid', gap: 1.5, mt: 1.5 }}>
                {gstinMissing ? (
                  <Alert
                    severity="warning"
                    variant="outlined"
                    sx={{ py: 0, alignItems: 'center' }}
                    action={<Button color="inherit" size="small" onClick={() => openGstinForm(companyQuery.data)}>Add GSTIN</Button>}
                  >
                    GST purchases need the company&apos;s GSTIN.
                  </Alert>
                ) : gstin ? (
                  <SummaryLine label="Company GSTIN" value={gstin} />
                ) : null}
                <Typography variant="caption" color="text.secondary">
                  Set the GST % on each product. Each product&apos;s GST is split equally into CGST and SGST.
                </Typography>
                <Box sx={{ display: 'grid', gap: 1 }}>
                  <SummaryLine label="Taxable amount" value={formatCurrency(totals.net)} />
                  <SummaryLine label="CGST" value={formatCurrency(totals.cgst)} />
                  <SummaryLine label="SGST" value={formatCurrency(totals.sgst)} />
                  <SummaryLine label="Total GST" value={formatCurrency(totals.tax)} />
                </Box>
              </Box>
            )}
            {totals.roundOff !== 0 && (
              <Box sx={{ mt: 1.5 }}>
                <SummaryLine label="Round off" value={formatRoundOff(totals.roundOff)} />
              </Box>
            )}
            <Divider sx={{ my: 1.5 }} />
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <Typography variant="subtitle1">Total</Typography>
              <Typography variant="kpi" color="primary.main">{formatCurrency(total)}</Typography>
            </Box>
            {totals.rounding.hasPaise && <RoundOffBox control={control} rounding={totals.rounding} sx={{ mt: 1.5 }} />}
            {isEdit && (
              <Box sx={{ mt: 1.5, display: 'grid', gap: 0.75 }}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">Already paid</Typography>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>{formatCurrency(purchase.paidAmount)}</Typography>
                </Box>
                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">Pending on this purchase after saving</Typography>
                  <Typography variant="body2" sx={{ fontWeight: 600, color: total - purchase.paidAmount > 0 ? 'error.main' : 'inherit' }}>
                    {formatCurrency(Math.max(0, total - purchase.paidAmount))}
                  </Typography>
                </Box>
                {total < purchase.paidAmount && (
                  <Alert severity="warning" variant="outlined">The total cannot be less than the amount already paid. Void a payment first.</Alert>
                )}
              </Box>
            )}
          </Card>

          {!isEdit && (
            <Card sx={{ p: cardPadding }}>
              <SectionHeader title="Payment" subtitle="Leave 0 to pay later from the company page." />
              <Box sx={{ display: 'grid', gap: 1.5 }}>
                <Stack direction={{ xs: 'column', sm: 'row', lg: 'column', xl: 'row' }} spacing={1.5}>
                  <TextField
                    label="Amount paid"
                    type="number"
                    fullWidth
                    {...register('paidAmount')}
                    error={Boolean(errors.paidAmount)}
                    helperText={errors.paidAmount?.message}
                    slotProps={{ input: { startAdornment: <InputAdornment position="start">₹</InputAdornment> }, htmlInput: { step: 0.01, min: 0, inputMode: 'decimal' } }}
                  />
                  <Controller
                    name="mode"
                    control={control}
                    render={({ field }) => (
                      <TextField select label="Mode" fullWidth {...field}>
                        {PAYMENT_MODES.map((m) => <MenuItem key={m} value={m}>{PAYMENT_MODE_LABELS[m]}</MenuItem>)}
                      </TextField>
                    )}
                  />
                </Stack>
                {paid > 0 && mode !== 'cash' && (
                  <TextField label="Reference (cheque / UTR no.)" {...register('reference')} error={Boolean(errors.reference)} helperText={errors.reference?.message} />
                )}
                <Box sx={{ display: 'grid', gap: 0.75, bgcolor: 'surface.muted', borderRadius: radius.md, p: 1.5 }}>
                  <SummaryLine label="Paid now" value={formatCurrency(Math.min(paid, total))} />
                  <SummaryLine label="Pending on this purchase" value={formatCurrency(Math.max(0, total - paid))} strong tone={total - paid > 0 ? 'error.main' : 'success.main'} />
                </Box>
              </Box>
            </Card>
          )}

          <Alert severity="info" icon={<Info size={20} />} variant="outlined" sx={{ bgcolor: 'background.paper' }}>
            Saving adds the quantities to stock and updates each product&apos;s latest purchase cost. Selling prices are not changed.
          </Alert>
        </Box>
      </Box>

      <FormActionBar
        message={<>Total <Box component="strong" sx={{ color: 'text.primary', fontVariantNumeric: 'tabular-nums' }}>{formatCurrency(total)}</Box></>}
        saveLabel={isEdit ? 'Save changes' : 'Save purchase'}
        saving={isSubmitting}
        cancelTo={back}
      />
      <UnsavedChangesDialog when={isDirty && !savedId} />
    </Box>

    {/* Outside the purchase form, so their submit and Enter key stay in the dialog. */}
    <CompanyFormDialog
      open={companyDialog}
      company={null}
      gstinRequired={gstEnabled}
      note={gstEnabled ? GSTIN_NOTE : undefined}
      onClose={() => setCompanyDialog(false)}
      onSaved={(c) => c?._id && setValue('company', { _id: c._id, name: c.name }, { shouldDirty: true, shouldValidate: true })}
    />
    <CompanyFormDialog
      open={Boolean(gstinFor)}
      company={gstinFor}
      gstinRequired
      note={GSTIN_NOTE}
      onClose={() => setGstinFor(null)}
      onSaved={onGstinSaved}
    />
    </>
  );
}

export default function PurchaseEditorPage() {
  const { id } = useParams();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: queryKeys.purchases.detail(id),
    queryFn: () => purchaseApi.get(id).then((r) => r.data),
    enabled: Boolean(id),
    // Always edit the latest version, so the conflict check rarely fires.
    staleTime: 0,
  });

  if (!id) return <Editor />;
  if (isLoading) return <EditorPageSkeleton />;
  if (error) {
    return <PageError title="Edit purchase" breadcrumbs={[{ label: 'Purchases', to: ROUTES.PURCHASES }]} error={error} onRetry={refetch} backTo={ROUTES.PURCHASES} backLabel="Back to purchases" />;
  }
  return <Editor purchase={data} />;
}
