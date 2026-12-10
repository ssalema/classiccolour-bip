import { useEffect, useMemo, useRef, useState } from 'react';
import { Link as RouterLink, useNavigate, useParams, useSearchParams } from 'react-router';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, Autocomplete, Box, Button, Card, Chip, CircularProgress, Divider, FormControlLabel, InputAdornment, MenuItem, Stack, Switch,
  TextField, Typography,
} from '@mui/material';
import { Wallet } from 'lucide-react';
import { billApi, customerApi } from '../../api/services';
import { queryKeys } from '../../api/queryKeys';
import { useApiMutation } from '../../hooks/useApiMutation';
import { useDebounce } from '../../hooks/useDebounce';
import { appTime, atCurrentTime, now } from '../../utils/appTime';
import { formatCurrency, roundMoney } from '../../utils/format';
import { applyServerErrors } from '../../utils/errors';
import { newRequestId } from '../../utils/requestId';
import { PAYMENT_MODES, PAYMENT_MODE_LABELS, ROUTES } from '../../config/constants';
import { cardPadding, radius } from '../../theme/theme';
import { PageHeader } from '../../components/common/PageHeader';
import { EditorPageSkeleton } from '../../components/common/Skeletons';
import { PageError } from '../../components/common/PageError';
import { SectionHeader } from '../../components/common/SectionHeader';
import { LocalizedDatePicker } from '../../components/common/LocalizedDatePicker';
import { CONTACT_PATTERN, PhoneField } from '../../components/common/PhoneField';
import { UnsavedChangesDialog } from '../../components/common/UnsavedChangesDialog';
import { CustomerSuggestField } from '../../components/common/CustomerSuggestField';
import { GstRateSelect } from '../../components/common/GstRateSelect';
import { RoundOffBox, formatRoundOff, roundOffModeOf } from '../../components/common/RoundOffBox';
import { FormActionBar, editorFormKeyDown, noNumberWheelRef } from '../../components/common/FormActionBar';
import { CustomerFormDialog } from '../customers/CustomerFormDialog';
import { BillItemsEditor, DEFAULT_ITEM_ROWS, emptyItem, isBlankItem } from './BillItemsEditor';
import { computeTotals, paymentBreakdown } from './billMath';

// ---------------------------------------------------------------- schema

const numberText = (label, { min = 0, max, required = false } = {}) =>
  z
    .union([z.string(), z.number()])
    .transform((v) => (v === '' || v === null || v === undefined ? (required ? Number.NaN : 0) : Number(v)))
    .refine((v) => Number.isFinite(v), required ? `Enter ${label.toLowerCase()}` : `${label} must be a number`)
    .refine((v) => v >= min, `${label} cannot be negative`)
    .refine((v) => max === undefined || v <= max, `${label} cannot be more than ${max}`);

const itemSchema = z
  .object({
    _id: z.string().optional(),
    product: z.string().nullable().optional(),
    productInfo: z.any().optional(),
    description: z.string().trim().min(1, 'Enter a description').max(200, 'Keep it under 200 characters'),
    shadeNo: z.string().trim().max(40, 'Keep it under 40 characters').optional(),
    qty: numberText('Qty', { required: true }),
    rate: numberText('Rate', { required: true }),
    discountPercent: numberText('Discount', { max: 100 }),
    origProduct: z.any().optional(),
    origQty: z.any().optional(),
  })
  .superRefine((item, ctx) => {
    if (Number.isFinite(item.qty) && item.qty <= 0) ctx.addIssue({ code: 'custom', path: ['qty'], message: 'Qty must be more than 0' });
    else if (Number.isFinite(item.qty) && !Number.isInteger(item.qty)) ctx.addIssue({ code: 'custom', path: ['qty'], message: 'Whole numbers only' });
  });

const MAX_ITEMS = 100;
const SITE_ADDRESS_MAX = 300;

/** Pad the item rows up to the default count, so new rows are ready to type into. */
const padItems = (items) => [...items, ...Array.from({ length: Math.max(0, DEFAULT_ITEM_ROWS - items.length) }, emptyItem)];

/** Form row index of each item that is sent (blank rows are dropped), so server errors land on the right row. */
const sentItemIndexes = (items = []) => items.flatMap((item, index) => (isBlankItem(item) ? [] : [index]));
const remapItemField = (field, indexes) =>
  field.replace(/^items\.(\d+)(?=\.|$)/, (match, n) => (indexes[Number(n)] === undefined ? match : `items.${indexes[Number(n)]}`));

const buildSchema = (isEdit) =>
  z
    .object({
      date: z.any().refine((d) => isEdit || (d && d.isValid?.()), 'Enter the bill date'),
      phone: isEdit ? z.string().optional() : z.string().trim().regex(CONTACT_PATTERN, 'Enter a valid 10-digit contact number'),
      name: z.string().trim().min(1, 'Enter the customer name').max(120),
      siteAddress: z.string().trim().max(SITE_ADDRESS_MAX),
      deliveryName: z.string().trim().max(80),
      deliveryPhone: z.string().trim().refine((v) => v === '' || CONTACT_PATTERN.test(v), 'Enter a valid 10-digit contact number'),
      // Untouched rows are skipped, not errors: the editor starts with a few empty rows.
      items: z
        .array(z.any())
        .superRefine((items, ctx) => {
          let filled = 0;
          items.forEach((item, index) => {
            if (isBlankItem(item)) return;
            filled += 1;
            const result = itemSchema.safeParse(item);
            if (!result.success) {
              result.error.issues.forEach((issue) => ctx.addIssue({ code: 'custom', path: [index, ...issue.path], message: issue.message }));
            }
          });
          if (!filled) ctx.addIssue({ code: 'custom', message: 'Add at least one item' });
          else if (filled > MAX_ITEMS) ctx.addIssue({ code: 'custom', message: `A bill can have at most ${MAX_ITEMS} items` });
        })
        .transform((items) => items.filter((item) => !isBlankItem(item)).map((item) => itemSchema.parse(item))),
      extraDiscount: numberText('Extra discount'),
      gstEnabled: z.boolean(),
      gstPercent: numberText('GST %', { max: 100 }),
      roundOff: z.enum(['none', 'down', 'up']),
      notes: z.string().trim().max(300),
      payAmount: numberText('Amount received'),
      payMode: z.string(),
      useAdvance: z.boolean(),
    })
    .superRefine((v, ctx) => {
      if (v.gstEnabled && !(v.gstPercent > 0)) ctx.addIssue({ code: 'custom', path: ['gstPercent'], message: 'Choose the GST %' });
      if (v.payAmount > 0 && !PAYMENT_MODES.includes(v.payMode)) {
        ctx.addIssue({ code: 'custom', path: ['payMode'], message: 'Choose a payment method' });
      }
    });

const blankForm = (phone = '') => ({
  date: now(),
  phone,
  name: '',
  siteAddress: '',
  deliveryName: '',
  deliveryPhone: '',
  items: padItems([]),
  extraDiscount: '',
  gstEnabled: false,
  gstPercent: '',
  roundOff: 'none',
  notes: '',
  payAmount: '',
  payMode: 'cash',
  useAdvance: true,
});

const productId = (p) => (p && typeof p === 'object' ? p._id : p) || null;

function formFromBill(bill) {
  return {
    date: appTime(bill.date),
    phone: bill.customerPhone ?? '',
    name: bill.customerName ?? '',
    siteAddress: bill.siteAddress ?? '',
    deliveryName: bill.deliveryPerson?.name ?? '',
    deliveryPhone: bill.deliveryPerson?.phone ?? '',
    items: padItems((bill.items ?? []).map((i) => {
      const pid = productId(i.product);
      return {
        _id: i._id,
        product: pid,
        // Enough for the picker to show the row; stock is known once a product is picked again.
        productInfo: pid ? { _id: pid, name: i.description } : null,
        description: i.description ?? '',
        shadeNo: i.shadeNo ?? '',
        qty: i.qty ?? '',
        rate: i.rate ?? '',
        discountPercent: i.discountPercent || '',
        origProduct: pid,
        origQty: Number(i.qty) || 0,
      };
    })),
    extraDiscount: bill.extraDiscount || '',
    gstEnabled: Boolean(bill.gst?.enabled),
    gstPercent: bill.gst?.enabled ? bill.gst.percent : '',
    roundOff: roundOffModeOf(bill.roundOff),
    notes: bill.notes ?? '',
    payAmount: '',
    payMode: 'cash',
    // Editing never uses the advance unless asked: saving a correction shouldn't spend the customer's credit.
    useAdvance: false,
  };
}

/** Chosen day + the current time in the app timezone, so the bill files under the right day everywhere. */
const toBillDate = atCurrentTime;

const toItemBody = (items, withIds) =>
  items.map((i) => ({
    ...(withIds && i._id ? { _id: i._id } : {}),
    ...(i.product ? { product: i.product } : {}),
    description: i.description.trim(),
    shadeNo: (i.shadeNo ?? '').trim(),
    qty: i.qty,
    rate: i.rate,
    discountPercent: i.discountPercent || 0,
  }));

const gstBody = (v) => ({ enabled: v.gstEnabled, percent: v.gstEnabled ? v.gstPercent : 0 });

// Server field paths -> form fields.
const FIELD_MAP = {
  'gst.percent': 'gstPercent',
  'customer.phone': 'phone',
  'customer.name': 'name',
  customerName: 'name',
  siteAddress: 'siteAddress',
  'deliveryPerson.name': 'deliveryName',
  'deliveryPerson.phone': 'deliveryPhone',
  'payment.amount': 'payAmount',
  'payment.mode': 'payMode',
  'payment.useAdvance': 'useAdvance',
};
// `gstin` is not a bill field: the server sends it when a GST bill's customer has no GSTIN, and the customer form opens instead.
const mappedSetError = (setError) => (field, error) => field !== 'gstin' && setError(FIELD_MAP[field] ?? field, error);
const needsGstinError = (error) => (error?.response?.data?.errors ?? []).some((e) => e?.field === 'gstin');
const GSTIN_NOTE = "A GST bill needs the customer's GSTIN. Add it to continue.";

// ---------------------------------------------------------------- pieces

function Row({ label, value, strong, tone, sx }) {
  return (
    <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, ...sx }}>
      <Typography variant="body2" color={strong ? 'text.primary' : 'text.secondary'} sx={{ fontWeight: strong ? 700 : 400 }}>{label}</Typography>
      <Typography variant="body2" color={tone} sx={{ fontWeight: strong ? 700 : 600, fontVariantNumeric: 'tabular-nums' }}>{value}</Typography>
    </Box>
  );
}

function DeliveryPersonFields({ control, register, setValue, errors }) {
  const name = useWatch({ control, name: 'deliveryName' });
  const search = useDebounce(name ?? '', 250);
  const { data } = useQuery({
    queryKey: queryKeys.bills.deliveryPersons(search),
    queryFn: () => billApi.deliveryPersons(search).then((r) => r.data),
    staleTime: 60_000,
    placeholderData: (prev) => prev,
  });
  const options = data ?? [];

  return (
    <>
      <Controller
        name="deliveryName"
        control={control}
        render={({ field }) => (
          <Autocomplete
            freeSolo
            options={options}
            filterOptions={(x) => x}
            getOptionLabel={(o) => (typeof o === 'string' ? o : o?.name ?? '')}
            inputValue={field.value ?? ''}
            onInputChange={(_, v, reason) => reason !== 'reset' && field.onChange(v)}
            onChange={(_, v) => {
              if (v && typeof v === 'object') {
                field.onChange(v.name);
                if (v.phone) setValue('deliveryPhone', v.phone, { shouldDirty: true, shouldValidate: true });
              }
            }}
            renderOption={({ key, ...props }, o) => (
              <Box component="li" key={o.name} {...props} sx={{ display: 'flex', justifyContent: 'space-between', gap: 1 }}>
                <span>{o.name}</span>
                <Typography variant="caption" color="text.secondary">{o.phone}</Typography>
              </Box>
            )}
            renderInput={(params) => (
              <TextField {...params} label="Delivery person" size="small" onBlur={field.onBlur} error={Boolean(errors.deliveryName)} helperText={errors.deliveryName?.message} />
            )}
          />
        )}
      />
      <PhoneField label="Delivery person contact number" size="small" registration={register('deliveryPhone')} error={errors.deliveryPhone} />
    </>
  );
}

/** Live total for the save bar. */
function SaveBarTotal({ control }) {
  const [items, extraDiscount, gstEnabled, gstPercent, roundOff] = useWatch({ control, name: ['items', 'extraDiscount', 'gstEnabled', 'gstPercent', 'roundOff'] });
  const { total } = computeTotals(items, extraDiscount, { gstEnabled, gstPercent, roundOff });
  return <>Total <Box component="strong" sx={{ color: 'text.primary', fontVariantNumeric: 'tabular-nums' }}>{formatCurrency(total)}</Box></>;
}

function TotalsPanel({ control, register, errors, isEdit, bill, customer, gstin, gstinMissing, onGstOn, onAddGstin }) {
  const [items, extraDiscount, gstEnabled, gstPercent, roundOff, payAmount, useAdvance] = useWatch({
    control,
    name: ['items', 'extraDiscount', 'gstEnabled', 'gstPercent', 'roundOff', 'payAmount', 'useAdvance'],
  });
  const totals = computeTotals(items, extraDiscount, { gstEnabled, gstPercent, roundOff });
  const advanceBalance = customer?.advanceBalance ?? 0;
  // Editing: money already on the bill stays; anything over the new total moves to the customer's advance.
  const settled = isEdit ? (bill?.paidAmount ?? 0) + (bill?.advanceApplied ?? 0) : 0;
  const editDue = Math.max(0, totals.total - settled);
  const editExcess = Math.max(0, settled - totals.total);

  // New bill: settle the whole total. Edit: settle only what is still pending after the change.
  const dueNow = isEdit ? editDue : totals.total;
  const canUseAdvance = advanceBalance > 0 && dueNow > 0;
  const pay = paymentBreakdown({ total: dueNow, received: payAmount, advanceBalance, useAdvance: useAdvance && canUseAdvance });
  // The customer's pending on their other bills (and opening balance): today's total less what this bill already owes.
  // Saving moves the customer's total by exactly this bill's change, so "after save" is that plus this bill's pending.
  const customerPending = customer?.stats?.outstanding ?? 0;
  const otherPending = Math.max(0, roundMoney(customerPending - (isEdit && !bill?.deletedAt ? (bill?.balanceDue ?? 0) : 0)));
  const pendingAfterSave = roundMoney(otherPending + pay.balanceDue);

  return (
    <Card sx={{ p: cardPadding, position: { lg: 'sticky' }, top: { lg: 88 }, display: 'grid', gap: 1.25 }}>
      <SectionHeader title="Totals" sx={{ mb: 0 }} />
      <Row label="Subtotal" value={formatCurrency(totals.subtotal)} />
      {totals.itemDiscount > 0 && <Row label="Item discount" value={`− ${formatCurrency(totals.itemDiscount)}`} />}
      <TextField
        label="Extra discount"
        size="small"
        type="number"
        {...register('extraDiscount')}
        error={Boolean(errors.extraDiscount)}
        helperText={errors.extraDiscount?.message}
        slotProps={{ input: { startAdornment: <InputAdornment position="start">₹</InputAdornment> }, htmlInput: { step: 0.01, min: 0, inputMode: 'decimal' } }}
      />
      <Divider />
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
                checked={Boolean(field.value)}
                onChange={(e) => {
                  field.onChange(e.target.checked);
                  if (e.target.checked) onGstOn();
                }}
              />
            )}
          />
        )}
      />
      {gstEnabled && (
        <>
          {gstinMissing ? (
            <Alert
              severity="warning"
              variant="outlined"
              sx={{ py: 0, alignItems: 'center' }}
              action={<Button color="inherit" size="small" onClick={onAddGstin}>Add GSTIN</Button>}
            >
              GST bills need the customer&apos;s GSTIN.
            </Alert>
          ) : gstin ? (
            <Row label="Customer GSTIN" value={gstin} />
          ) : null}
          <GstRateSelect control={control} size="small" />
          <Row label={`CGST (${totals.gstHalf}%)`} value={formatCurrency(totals.cgst)} />
          <Row label={`SGST (${totals.gstHalf}%)`} value={formatCurrency(totals.sgst)} />
        </>
      )}
      {totals.roundOff !== 0 && <Row label="Round off" value={formatRoundOff(totals.roundOff)} />}
      <Divider />
      <Row label="Total" value={formatCurrency(totals.total)} strong sx={{ '& p': { fontSize: '1.05rem' } }} />
      {totals.rounding.hasPaise && <RoundOffBox control={control} rounding={totals.rounding} />}

      {isEdit && (
        <>
          <Divider />
          <Row label="Already paid" value={formatCurrency(settled)} />
          {editExcess > 0 && (
            <Alert severity="info" variant="outlined" sx={{ py: 0 }}>
              {formatCurrency(editExcess)} paid over the new total will be added to the customer&apos;s advance.
            </Alert>
          )}
        </>
      )}

      <Divider />
      <SectionHeader title="Payment" sx={{ mb: 0 }} />
      {canUseAdvance && (
        <Controller
          name="useAdvance"
          control={control}
          render={({ field }) => (
            <FormControlLabel
              sx={{ mr: 0 }}
              control={<Switch checked={Boolean(field.value)} onChange={(e) => field.onChange(e.target.checked)} />}
              label={<Typography variant="body2">Use advance balance ({formatCurrency(advanceBalance)} available)</Typography>}
            />
          )}
        />
      )}
      <Stack direction={{ xs: 'column', sm: 'row', lg: 'column', xl: 'row' }} spacing={1.5}>
        <TextField
          label="Amount received"
          size="small"
          type="number"
          fullWidth
          {...register('payAmount')}
          error={Boolean(errors.payAmount)}
          helperText={errors.payAmount?.message}
          slotProps={{ input: { startAdornment: <InputAdornment position="start">₹</InputAdornment> }, htmlInput: { step: 0.01, min: 0, inputMode: 'decimal' } }}
        />
        <Controller
          name="payMode"
          control={control}
          render={({ field }) => (
            <TextField select label="Mode" size="small" fullWidth {...field} error={Boolean(errors.payMode)} helperText={errors.payMode?.message}>
              {PAYMENT_MODES.map((m) => <MenuItem key={m} value={m}>{PAYMENT_MODE_LABELS[m]}</MenuItem>)}
            </TextField>
          )}
        />
      </Stack>
      <Box sx={{ display: 'grid', gap: 0.75, bgcolor: 'surface.muted', borderRadius: radius.md, p: 1.5 }}>
        {pay.advanceApplied > 0 && <Row label="Advance applied" value={formatCurrency(pay.advanceApplied)} />}
        <Row label="Paid now" value={formatCurrency(pay.cashApplied)} />
        <Row label="Pending on this bill" value={formatCurrency(pay.balanceDue)} strong tone={pay.balanceDue > 0 ? 'error.main' : 'success.main'} />
        {customer && otherPending > 0 && (
          <>
            <Divider sx={{ my: 0.25 }} />
            <Row label="Pending on other bills" value={formatCurrency(otherPending)} />
            <Row label="Customer total pending after save" value={formatCurrency(pendingAfterSave)} strong tone="error.main" />
          </>
        )}
      </Box>
      {pay.toAdvance > 0 && (
        <Alert severity="info" variant="outlined" icon={<Wallet size={18} />} sx={{ py: 0 }}>
          {formatCurrency(pay.toAdvance)} will be added to the customer&apos;s advance.
        </Alert>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- page

export default function BillEditorPage() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  // "New bill" from a customer's page opens with their contact number, which looks the customer up.
  const [searchParams] = useSearchParams();
  const presetPhone = isEdit ? '' : (searchParams.get('phone') ?? '').replace(/\D/g, '').slice(-10);
  const requestId = useRef(newRequestId()); // stable for this form, so a retried save bills (or edits) once
  const [conflict, setConflict] = useState(false);
  const loadedVersion = useRef(null);

  const schema = useMemo(() => buildSchema(isEdit), [isEdit]);
  const {
    control, register, handleSubmit, reset, setValue, setError, getValues,
    formState: { errors, isDirty },
  } = useForm({ resolver: zodResolver(schema), defaultValues: blankForm(presetPhone), mode: 'onSubmit', reValidateMode: 'onChange' });
  const siteAddressField = register('siteAddress');

  // ---- edit: load the bill
  const billQuery = useQuery({
    queryKey: queryKeys.bills.detail(id),
    queryFn: () => billApi.get(id).then((r) => r.data),
    enabled: isEdit,
  });
  const bill = billQuery.data;

  const loadBill = (latest) => {
    loadedVersion.current = latest.updatedAt;
    // A new version of the bill is a new edit.
    requestId.current = newRequestId();
    reset(formFromBill(latest));
    setConflict(false);
  };

  useEffect(() => {
    if (!bill || loadedVersion.current === bill.updatedAt) return;
    // A newer version arrived in the background (e.g. on reconnect) while there are unsaved edits:
    // keep them and warn, instead of wiping them silently.
    if (loadedVersion.current && isDirty) {
      setConflict(true);
      return;
    }
    loadBill(bill);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bill]);

  // ---- create: bill number for the chosen date
  const date = useWatch({ control, name: 'date' });
  const dateKey = date?.isValid?.() ? date.format('YYYY-MM-DD') : null;
  const numberQuery = useQuery({
    queryKey: queryKeys.bills.nextNumber(dateKey),
    queryFn: () => billApi.nextNumber(dateKey).then((r) => r.data),
    enabled: !isEdit && Boolean(dateKey),
    staleTime: 0,
  });

  // ---- create: returning customer lookup by contact number
  const phone = useWatch({ control, name: 'phone' });
  const validPhone = !isEdit && CONTACT_PATTERN.test(phone ?? '');
  const lookup = useQuery({
    queryKey: queryKeys.customers.lookup(phone),
    queryFn: () => customerApi.lookup(phone).then((r) => r.data ?? null),
    enabled: validPhone,
    staleTime: 30_000,
  });
  const customer = isEdit ? bill?.customerAccount : validPhone ? lookup.data : null;
  const filledFor = useRef(null);

  useEffect(() => {
    if (isEdit || !validPhone || !lookup.isSuccess || filledFor.current === phone) return;
    filledFor.current = phone;
    const found = lookup.data;
    if (!found) return;
    const { name } = getValues();
    if (!name.trim() || name !== found.name) setValue('name', found.name ?? '', { shouldDirty: true, shouldValidate: Boolean(errors.name) });
    setValue('useAdvance', (found.advanceBalance ?? 0) > 0, { shouldDirty: false });
  }, [isEdit, validPhone, lookup.isSuccess, lookup.data, phone, getValues, setValue, errors.name]);

  // Picking a suggested customer (by name or number) fills their number and name. The site address is per bill.
  const pickCustomer = (c) => {
    const opts = { shouldDirty: true, shouldValidate: true };
    setValue('phone', c.phone ?? '', opts);
    setValue('name', c.name ?? '', opts);
  };

  // ---- GST bills need the customer's GSTIN: missing, the customer form opens to add it.
  const queryClient = useQueryClient();
  const [gstinFor, setGstinFor] = useState(null); // the customer in the form; null = closed
  const saveAfterGstin = useRef(false);
  const customerKnown = isEdit || (validPhone && lookup.isSuccess);
  const gstin = customer?.gstin ?? '';
  const gstinMissing = !gstin && (isEdit || !validPhone || lookup.isSuccess);

  // Latest account (a save may have just added the GSTIN), or a new customer from what is typed.
  const customerForForm = () => {
    if (isEdit) {
      return queryClient.getQueryData(queryKeys.bills.detail(id))?.customerAccount ?? { name: getValues('name'), phone: bill?.customerPhone ?? '' };
    }
    return lookup.data ?? { name: getValues('name').trim(), phone: getValues('phone') };
  };
  const openGstinForm = (thenSave = false) => {
    saveAfterGstin.current = thenSave;
    setGstinFor(customerForForm());
  };

  const onGstinSaved = (saved) => {
    if (!saved?._id) return;
    if (isEdit) {
      queryClient.setQueryData(queryKeys.bills.detail(id), (old) => old && { ...old, customerAccount: { ...old.customerAccount, ...saved } });
    } else {
      pickCustomer(saved);
      queryClient.setQueryData(queryKeys.customers.lookup(getValues('phone')), (old) => ({ ...old, ...saved }));
    }
    if (saveAfterGstin.current) {
      saveAfterGstin.current = false;
      submit();
    }
  };

  /** Customer has a GSTIN, or we could not check (the server checks again). */
  const hasGstinForSave = async (values) => {
    const account = isEdit
      ? queryClient.getQueryData(queryKeys.bills.detail(id))?.customerAccount
      : await queryClient
        .fetchQuery({
          queryKey: queryKeys.customers.lookup(values.phone),
          queryFn: () => customerApi.lookup(values.phone).then((r) => r.data ?? null),
          staleTime: 30_000,
        })
        .catch(() => undefined);
    return account === undefined || Boolean(account?.gstin);
  };

  // Money taken while editing: sent only when there is something to settle or a cash amount.
  const editPayment = (values) => {
    const useAdv = Boolean(values.useAdvance) && (customer?.advanceBalance ?? 0) > 0;
    if (!(values.payAmount > 0) && !useAdv) return {};
    return { payment: { amount: values.payAmount || 0, ...(values.payAmount > 0 ? { mode: values.payMode } : {}), useAdvance: useAdv } };
  };

  const mutation = useApiMutation(
    (values) => {
      if (isEdit) {
        return billApi.update(id, {
          customerName: values.name,
          siteAddress: values.siteAddress,
          deliveryPerson: { name: values.deliveryName, phone: values.deliveryPhone },
          items: toItemBody(values.items, true),
          extraDiscount: values.extraDiscount,
          gst: gstBody(values),
          roundOff: values.roundOff,
          notes: values.notes,
          ...editPayment(values),
          updatedAt: bill.updatedAt,
          requestId: requestId.current,
        });
      }
      const totals = computeTotals(values.items, values.extraDiscount);
      return billApi.create({
        date: toBillDate(values.date),
        customer: { phone: values.phone, name: values.name },
        siteAddress: values.siteAddress,
        deliveryPerson: { name: values.deliveryName, phone: values.deliveryPhone },
        items: toItemBody(values.items, false),
        extraDiscount: Math.min(values.extraDiscount, totals.net),
        gst: gstBody(values),
        roundOff: values.roundOff,
        notes: values.notes,
        payment: {
          amount: values.payAmount,
          ...(values.payAmount > 0 ? { mode: values.payMode } : {}),
          useAdvance: Boolean(values.useAdvance) && (customer?.advanceBalance ?? 0) > 0,
        },
        requestId: requestId.current,
      });
    },
    {
      onSuccess: (response) => {
        const saved = response?.data;
        if (isEdit) {
          reset(getValues()); // clean, so leaving doesn't warn
          navigate(ROUTES.billDetail(id), { replace: true });
        } else if (saved?._id) {
          navigate(`${ROUTES.billDetail(saved._id)}?print=1`, { replace: true });
        }
      },
    },
  );

  const submit = handleSubmit(async (values) => {
    if (values.gstEnabled && !(await hasGstinForSave(values))) {
      openGstinForm(true);
      return;
    }
    const itemIndexes = sentItemIndexes(getValues('items'));
    await mutation.mutateAsync(values).catch((error) => {
      if (error?.response?.status === 409) setConflict(true);
      if (needsGstinError(error)) openGstinForm(true);
      const setMapped = mappedSetError(setError);
      applyServerErrors(error, (field, err) => setMapped(remapItemField(field, itemIndexes), err));
    });
  });

  const crumbs = [
    { label: 'Bills', to: ROUTES.BILLS },
    ...(isEdit ? [{ label: bill?.billNo ?? 'Bill', to: ROUTES.billDetail(id) }, { label: 'Edit' }] : [{ label: 'New bill' }]),
  ];

  if (isEdit && billQuery.error) {
    return <PageError title="Edit bill" breadcrumbs={crumbs} error={billQuery.error} onRetry={billQuery.refetch} backTo={ROUTES.BILLS} backLabel="Back to bills" />;
  }
  if (isEdit && !bill) return <EditorPageSkeleton />;
  if (isEdit && (bill.deletedAt || bill.retainedAt)) {
    return (
      <>
        <PageHeader title={`Edit ${bill.billNo}`} breadcrumbs={crumbs} />
        <Alert severity="warning" action={<Button component={RouterLink} to={ROUTES.billDetail(id)} color="inherit">Open bill</Button>}>
          {bill.deletedAt || bill.inBin
            ? 'This bill is in the recycle bin. Restore it before making changes.'
            : 'This bill was retained as a completed sale and is no longer in the recycle bin, so it can no longer be changed.'}
        </Alert>
      </>
    );
  }

  const outstanding = customer?.stats?.outstanding ?? 0;
  const advance = customer?.advanceBalance ?? 0;

  return (
    <>
    <Box component="form" noValidate onSubmit={submit} onKeyDown={editorFormKeyDown} ref={noNumberWheelRef}>
      <PageHeader
        title={isEdit ? `Edit ${bill.billNo}` : 'New bill'}
        subtitle={isEdit ? 'Number, date and contact number are fixed. Stock and the customer account update when you save.' : 'Pick products or type any description. Stock updates when you save.'}
        breadcrumbs={crumbs}
      />

      {conflict && (
        <Alert
          severity="warning"
          sx={{ mb: 2 }}
          action={(
            <Button color="inherit" size="small" onClick={() => billQuery.refetch().then(({ data }) => data && loadBill(data))}>
              Reload bill
            </Button>
          )}
        >
          Someone else changed this bill after you opened it. Reload to get the latest version; your unsaved changes will be lost.
        </Alert>
      )}

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) 360px' }, gap: 2.5, alignItems: 'start' }}>
        <Stack spacing={2.5} sx={{ minWidth: 0 }}>
          <Card sx={{ p: cardPadding }}>
            <SectionHeader title="Bill & customer" />
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 2 }}>
              <TextField
                label="Bill no."
                size="small"
                value={isEdit ? bill.billNo : numberQuery.data?.billNo ?? ''}
                placeholder={numberQuery.isFetching ? 'Loading…' : ''}
                helperText={isEdit ? undefined : 'Assigned when the bill is saved'}
                slotProps={{ input: { readOnly: true }, inputLabel: { shrink: true } }}
              />
              {isEdit ? (
                <TextField label="Date" size="small" value={appTime(bill.date).format('DD/MM/YYYY')} slotProps={{ input: { readOnly: true } }} />
              ) : (
                <Controller
                  name="date"
                  control={control}
                  render={({ field, fieldState }) => (
                    <LocalizedDatePicker
                      label="Date"
                      value={field.value}
                      onChange={field.onChange}
                      maxDate={now()}
                      slotProps={{ textField: { fullWidth: true, size: 'small', error: Boolean(fieldState.error), helperText: fieldState.error?.message ?? ' ', onBlur: field.onBlur } }}
                    />
                  )}
                />
              )}

              {isEdit ? (
                <>
                  <TextField label="Customer name" size="small" {...register('name')} error={Boolean(errors.name)} helperText={errors.name?.message} />
                  <TextField label="Customer contact number" size="small" value={bill.customerPhone ?? ''} slotProps={{ input: { readOnly: true } }} />
                </>
              ) : (
                <>
                  <Controller
                    name="name"
                    control={control}
                    render={({ field }) => (
                      <CustomerSuggestField
                        kind="name"
                        label="Customer name"
                        value={field.value}
                        onChange={field.onChange}
                        onBlur={field.onBlur}
                        inputRef={field.ref}
                        onPick={pickCustomer}
                        error={errors.name}
                      />
                    )}
                  />
                  <Controller
                    name="phone"
                    control={control}
                    render={({ field }) => (
                      <CustomerSuggestField
                        kind="phone"
                        label="Customer contact number"
                        autoFocus
                        value={field.value}
                        onChange={field.onChange}
                        onBlur={field.onBlur}
                        inputRef={field.ref}
                        onPick={pickCustomer}
                        error={errors.phone}
                        helperText={validPhone && lookup.isSuccess ? (lookup.data ? 'Returning customer' : 'New customer: they will be added when you save') : undefined}
                        endAdornment={validPhone && lookup.isFetching ? <CircularProgress size={16} /> : null}
                      />
                    )}
                  />
                </>
              )}
              <DeliveryPersonFields control={control} register={register} setValue={setValue} errors={errors} />
              <TextField
                label="Site address"
                placeholder="Where the goods will be used"
                size="small"
                multiline
                rows={2}
                {...siteAddressField}
                onKeyDown={(e) => {
                  // Two lines at most: a second line break is ignored.
                  if (e.key === 'Enter' && e.currentTarget.value.includes('\n')) e.preventDefault();
                }}
                onChange={(e) => {
                  // Pasted text keeps its first line break only.
                  const [first, ...rest] = e.target.value.split('\n');
                  if (rest.length > 1) e.target.value = `${first}\n${rest.join(' ')}`.slice(0, SITE_ADDRESS_MAX);
                  return siteAddressField.onChange(e);
                }}
                slotProps={{ htmlInput: { maxLength: SITE_ADDRESS_MAX } }}
                error={Boolean(errors.siteAddress)}
                helperText={errors.siteAddress?.message}
                sx={{ gridColumn: { sm: '1 / -1' } }}
              />
              {customer && (advance > 0 || outstanding > 0) && (
                <Stack direction="row" spacing={1} sx={{ gridColumn: { sm: '1 / -1' }, flexWrap: 'wrap', rowGap: 1 }}>
                  {advance > 0 && <Chip color="secondary" variant="outlined" label={`Advance ${formatCurrency(advance)}`} />}
                  {outstanding > 0 && <Chip color="error" variant="outlined" label={`Customer total pending ${formatCurrency(outstanding)}`} />}
                </Stack>
              )}
            </Box>
          </Card>

          <Card sx={{ p: cardPadding }}>
            <SectionHeader title="Items" subtitle="Amount = Qty × Rate less the row discount." />
            <BillItemsEditor control={control} setValue={setValue} errors={errors} />
          </Card>

          <Card sx={{ p: cardPadding }}>
            <SectionHeader title="Notes" />
            <TextField
              fullWidth
              multiline
              rows={3}
              placeholder="Printed on the bill (optional)"
              {...register('notes')}
              error={Boolean(errors.notes)}
              helperText={errors.notes?.message}
            />
          </Card>
        </Stack>

        <TotalsPanel
          control={control}
          register={register}
          errors={errors}
          isEdit={isEdit}
          bill={bill}
          customer={customer}
          gstin={gstin}
          gstinMissing={gstinMissing}
          onGstOn={() => customerKnown && !gstin && openGstinForm()}
          onAddGstin={() => openGstinForm()}
        />
      </Box>

      <FormActionBar
        message={<SaveBarTotal control={control} />}
        saveLabel={isEdit ? 'Save changes' : 'Save bill'}
        saving={mutation.isPending}
        cancelTo={isEdit ? ROUTES.billDetail(id) : ROUTES.BILLS}
      />

      <UnsavedChangesDialog when={isDirty && !mutation.isPending} />
    </Box>

    {/* Outside the bill form, so its submit and Enter key stay in the dialog. */}
    <CustomerFormDialog
      open={Boolean(gstinFor)}
      customer={gstinFor}
      gstinRequired
      note={GSTIN_NOTE}
      onClose={() => setGstinFor(null)}
      onSaved={onGstinSaved}
    />
    </>
  );
}
