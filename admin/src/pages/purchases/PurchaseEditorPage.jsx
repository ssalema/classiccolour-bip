import { useEffect, useMemo, useRef, useState } from 'react';
import { Link as RouterLink, useNavigate, useParams, useSearchParams } from 'react-router';
import { Controller, useFieldArray, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Alert, Autocomplete, Box, Button, Card, CircularProgress, Divider, IconButton, InputAdornment, MenuItem, TextField, Tooltip, Typography,
} from '@mui/material';
import { ArrowLeft, Building2, Info, Plus, Save, Trash2 } from 'lucide-react';
import { companyApi, purchaseApi } from '../../api/services';
import { queryKeys } from '../../api/queryKeys';
import { PageHeader } from '../../components/common/PageHeader';
import { SectionHeader } from '../../components/common/SectionHeader';
import { LocalizedDatePicker } from '../../components/common/LocalizedDatePicker';
import { ProductPicker } from '../../components/common/ProductPicker';
import { UnsavedChangesDialog } from '../../components/common/UnsavedChangesDialog';
import { EditorPageSkeleton } from '../../components/common/Skeletons';
import { ErrorState } from '../../components/common/TableStates';
import { useApiMutation } from '../../hooks/useApiMutation';
import { useDebounce } from '../../hooks/useDebounce';
import { PAYMENT_MODES, PAYMENT_MODE_LABELS, ROUTES } from '../../config/constants';
import { cardPadding, radius } from '../../theme/theme';
import { appTime, now } from '../../utils/appTime';
import { formatCurrency, formatNumber, roundMoney } from '../../utils/format';
import { applyServerErrors, getErrorMessage } from '../../utils/errors';
import { newRequestId } from '../../utils/requestId';
import { CompanyFormDialog } from '../companies/CompanyFormDialog';

const MAX_QTY = 100000;
const round3 = (v) => Math.round((Number(v) || 0) * 1000) / 1000;
const emptyRow = () => ({ _id: undefined, product: null, qty: '', rate: '' });

const itemSchema = z
  .object({
    _id: z.string().optional(),
    product: z.object({ _id: z.string(), name: z.string(), unit: z.string() }, { error: 'Choose a product' }).nullable(),
    qty: z.coerce.number({ error: 'Enter qty' }).gt(0, 'Qty must be more than 0').max(MAX_QTY, 'Too large'),
    rate: z.coerce.number({ error: 'Enter rate' }).min(0, 'Rate cannot be negative'),
  })
  .superRefine((row, ctx) => {
    if (!row.product) ctx.addIssue({ code: 'custom', path: ['product'], message: 'Choose a product' });
    else if (row.product.unit === 'PCS' && !Number.isInteger(round3(row.qty))) ctx.addIssue({ code: 'custom', path: ['qty'], message: 'Whole pieces only' });
  });

const schema = z
  .object({
    company: z.object({ _id: z.string(), name: z.string() }, { error: 'Choose a company' }).nullable(),
    invoiceNo: z.string().trim().max(60, 'Too long'),
    date: z.any().refine((d) => d && d.isValid?.(), 'Enter a valid date').refine((d) => !d?.isAfter?.(now(), 'day'), 'Date cannot be in the future'),
    items: z.array(itemSchema).min(1, 'Add at least one product'),
    notes: z.string().trim().max(300, 'Too long'),
    paidAmount: z.coerce.number().min(0, 'Cannot be negative'),
    mode: z.enum(PAYMENT_MODES),
    reference: z.string().trim().max(80, 'Too long'),
  })
  .superRefine((v, ctx) => {
    if (!v.company) ctx.addIssue({ code: 'custom', path: ['company'], message: 'Choose a company' });
    const total = roundMoney(v.items.reduce((t, i) => t + roundMoney((Number(i.qty) || 0) * (Number(i.rate) || 0)), 0));
    if (v.paidAmount > total + 0.004) ctx.addIssue({ code: 'custom', path: ['paidAmount'], message: `Cannot be more than ${formatCurrency(total)}` });
  });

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

function ItemRow({ index, control, register, errors, remove, canRemove, setValue }) {
  const product = useWatch({ control, name: `items.${index}.product` });
  const qty = useWatch({ control, name: `items.${index}.qty` });
  const rate = useWatch({ control, name: `items.${index}.rate` });
  const rowErrors = errors?.items?.[index];
  const amount = roundMoney((Number(qty) || 0) * (Number(rate) || 0));
  const isPcs = product?.unit === 'PCS';

  return (
    <Box
      sx={{
        display: 'grid',
        gap: 1.5,
        alignItems: 'start',
        gridTemplateColumns: { xs: '1fr 1fr', md: 'minmax(0, 3.2fr) minmax(0, 1.2fr) minmax(0, 1.3fr) minmax(0, 1.3fr) 40px' },
        p: { xs: 1.5, md: 0 },
        border: { xs: 1, md: 0 },
        borderColor: 'divider',
        borderRadius: radius.md,
      }}
    >
      <Box sx={{ gridColumn: { xs: '1 / -1', md: 'auto' }, display: 'flex', gap: 1, alignItems: 'flex-start' }}>
        <Typography variant="caption" color="text.secondary" sx={{ pt: 1.25, width: 18, flexShrink: 0, fontWeight: 600 }}>{index + 1}</Typography>
        <Controller
          name={`items.${index}.product`}
          control={control}
          render={({ field }) => (
            <ProductPicker
              sx={{ flex: 1, minWidth: 0 }}
              value={field.value}
              priceField="purchasePrice"
              error={Boolean(rowErrors?.product)}
              helperText={rowErrors?.product?.message ?? (field.value ? `In stock: ${formatNumber(field.value.stock ?? 0)} ${field.value.unit}` : undefined)}
              onChange={(p) => {
                field.onChange(p);
                // Prefill the latest cost; the rate stays editable.
                if (p && !(Number(rate) > 0)) setValue(`items.${index}.rate`, p.purchasePrice ?? 0, { shouldDirty: true });
              }}
            />
          )}
        />
      </Box>
      <TextField
        label="Qty"
        type="number"
        {...register(`items.${index}.qty`)}
        error={Boolean(rowErrors?.qty)}
        helperText={rowErrors?.qty?.message}
        slotProps={{
          input: { endAdornment: product ? <InputAdornment position="end">{product.unit}</InputAdornment> : undefined },
          htmlInput: { step: isPcs ? 1 : 0.001, min: 0, inputMode: isPcs ? 'numeric' : 'decimal' },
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
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: { xs: 'flex-start', md: 'flex-end' }, height: 40, gridColumn: { xs: '1 / 2', md: 'auto' } }}>
        <Typography sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{formatCurrency(amount)}</Typography>
      </Box>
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
  return {
    company: { _id: purchase.company, name: purchase.companyName },
    invoiceNo: purchase.invoiceNo ?? '',
    date: appTime(purchase.date),
    items: purchase.items.map((i) => ({ _id: i._id, product: { _id: i.product, name: i.productName, unit: i.unit }, qty: i.qty, rate: i.rate })),
    notes: purchase.notes ?? '',
    paidAmount: 0,
    mode: 'cash',
    reference: '',
  };
}

const NEW_DEFAULTS = () => ({ company: null, invoiceNo: '', date: now(), items: [emptyRow()], notes: '', paidAmount: 0, mode: 'cash', reference: '' });

function Editor({ purchase }) {
  const isEdit = Boolean(purchase);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const requestId = useRef(newRequestId());
  const [companyDialog, setCompanyDialog] = useState(false);
  const [savedId, setSavedId] = useState(null);

  const defaults = useMemo(() => (isEdit ? toForm(purchase) : NEW_DEFAULTS()), [isEdit, purchase]);
  const { control, register, handleSubmit, setValue, setError, formState: { errors, isDirty, isSubmitting } } = useForm({
    resolver: zodResolver(schema),
    defaultValues: defaults,
  });
  const { fields, append, remove } = useFieldArray({ control, name: 'items' });
  const items = useWatch({ control, name: 'items' });
  const total = roundMoney((items ?? []).reduce((t, i) => t + roundMoney((Number(i.qty) || 0) * (Number(i.rate) || 0)), 0));
  const paid = Number(useWatch({ control, name: 'paidAmount' })) || 0;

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

  const submit = handleSubmit((v) => {
    const rows = v.items.map((i) => ({ ...(i._id ? { _id: i._id } : {}), product: i.product._id, qty: round3(i.qty), rate: roundMoney(i.rate) }));
    const body = isEdit
      ? { invoiceNo: v.invoiceNo, date: toIsoDate(v.date), items: rows, notes: v.notes, updatedAt: purchase.updatedAt }
      : {
          company: v.company._id,
          invoiceNo: v.invoiceNo,
          date: toIsoDate(v.date),
          items: rows,
          notes: v.notes,
          payment: { amount: roundMoney(v.paidAmount), mode: v.mode, reference: v.reference },
          requestId: requestId.current,
        };
    return mutation.mutateAsync(body).catch((error) => applyServerErrors(error, setError));
  });

  const back = isEdit ? ROUTES.purchaseDetail(purchase._id) : ROUTES.PURCHASES;

  return (
    <Box component="form" noValidate onSubmit={submit}>
      <PageHeader
        breadcrumbs={[{ label: 'Purchases', to: ROUTES.PURCHASES }, ...(isEdit ? [{ label: purchase.purchaseNo, to: back }] : []), { label: isEdit ? 'Edit' : 'New purchase' }]}
        title={isEdit ? `Edit ${purchase.purchaseNo}` : 'New purchase'}
        subtitle={isEdit ? purchase.companyName : 'Record stock received from a supplier.'}
        actions={
          <>
            <Button component={RouterLink} to={back} variant="outlined" startIcon={<ArrowLeft size={18} />}>Cancel</Button>
            <Button type="submit" variant="contained" disabled={isSubmitting} startIcon={isSubmitting ? <CircularProgress size={16} color="inherit" /> : <Save size={18} />}>
              {isEdit ? 'Save changes' : 'Save purchase'}
            </Button>
          </>
        }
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
              subtitle="Every row is a product from your catalogue."
              action={<Button size="small" variant="outlined" startIcon={<Plus size={16} />} onClick={() => append(emptyRow())}>Add row</Button>}
            />
            <Box sx={{ display: { xs: 'none', md: 'grid' }, gridTemplateColumns: 'minmax(0, 3.2fr) minmax(0, 1.2fr) minmax(0, 1.3fr) minmax(0, 1.3fr) 40px', gap: 1.5, px: 0, pb: 1, mb: 1.5, borderBottom: 1, borderColor: 'divider' }}>
              {['Product', 'Qty', 'Rate', 'Amount', ''].map((h, i) => (
                <Typography key={i} variant="overline" color="text.secondary" sx={{ textAlign: i === 3 ? 'right' : 'left', pl: i === 0 ? 3.25 : 0 }}>{h}</Typography>
              ))}
            </Box>
            <Box sx={{ display: 'grid', gap: { xs: 1.5, md: 2 } }}>
              {fields.map((f, index) => (
                <ItemRow key={f.id} index={index} control={control} register={register} errors={errors} remove={remove} canRemove={fields.length > 1} setValue={setValue} />
              ))}
            </Box>
            {errors.items?.message && <Typography color="error" variant="body2" sx={{ mt: 1 }}>{errors.items.message}</Typography>}
            <Button sx={{ mt: 2 }} startIcon={<Plus size={16} />} onClick={() => append(emptyRow())}>Add another product</Button>
          </Card>

          <Card sx={{ p: cardPadding }}>
            <TextField label="Notes" multiline minRows={2} {...register('notes')} error={Boolean(errors.notes)} helperText={errors.notes?.message} />
          </Card>
        </Box>

        <Box sx={{ display: 'grid', gap: { xs: 2, sm: 2.5 }, position: { lg: 'sticky' }, top: { lg: 88 } }}>
          <Card sx={{ p: cardPadding }}>
            <SectionHeader title="Summary" />
            <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 1 }}>
              <Typography color="text.secondary">Products</Typography>
              <Typography sx={{ fontWeight: 600 }}>{fields.length}</Typography>
            </Box>
            <Divider sx={{ my: 1.5 }} />
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <Typography variant="subtitle1">Total</Typography>
              <Typography variant="kpi" color="primary.main">{formatCurrency(total)}</Typography>
            </Box>
            {isEdit && (
              <Box sx={{ mt: 1.5, display: 'grid', gap: 0.75 }}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">Already paid</Typography>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>{formatCurrency(purchase.paidAmount)}</Typography>
                </Box>
                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">Due after saving</Typography>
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
              <SectionHeader title="Payment now" subtitle="Leave 0 to pay later from the company page." />
              <Box sx={{ display: 'grid', gap: 2 }}>
                <TextField
                  label="Amount paid"
                  type="number"
                  {...register('paidAmount')}
                  error={Boolean(errors.paidAmount)}
                  helperText={errors.paidAmount?.message}
                  slotProps={{
                    input: {
                      startAdornment: <InputAdornment position="start">₹</InputAdornment>,
                      endAdornment: total > 0 && (
                        <InputAdornment position="end">
                          <Button size="small" onClick={() => setValue('paidAmount', total, { shouldDirty: true, shouldValidate: true })}>Full</Button>
                        </InputAdornment>
                      ),
                    },
                    htmlInput: { step: 0.01, min: 0, inputMode: 'decimal' },
                  }}
                />
                {paid > 0 && (
                  <>
                    <Controller
                      name="mode"
                      control={control}
                      render={({ field }) => (
                        <TextField select label="Payment method" {...field}>
                          {PAYMENT_MODES.map((m) => <MenuItem key={m} value={m}>{PAYMENT_MODE_LABELS[m]}</MenuItem>)}
                        </TextField>
                      )}
                    />
                    <TextField label="Reference (cheque / UTR no.)" {...register('reference')} />
                  </>
                )}
                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">Due to supplier</Typography>
                  <Typography variant="body2" sx={{ fontWeight: 600, color: total - paid > 0 ? 'error.main' : 'success.main' }}>
                    {formatCurrency(Math.max(0, total - paid))}
                  </Typography>
                </Box>
              </Box>
            </Card>
          )}

          <Alert severity="info" icon={<Info size={20} />} variant="outlined" sx={{ bgcolor: 'background.paper' }}>
            Saving adds the quantities to stock and updates each product&apos;s latest purchase cost. Selling prices are not changed.
          </Alert>
        </Box>
      </Box>

      <CompanyFormDialog
        open={companyDialog}
        company={null}
        onClose={() => setCompanyDialog(false)}
        onSaved={(c) => c?._id && setValue('company', { _id: c._id, name: c.name }, { shouldDirty: true, shouldValidate: true })}
      />
      <UnsavedChangesDialog when={isDirty && !savedId} />
    </Box>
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
  if (error) return <Card><ErrorState message={getErrorMessage(error)} onRetry={refetch} /></Card>;
  if (data.status === 'cancelled') {
    return (
      <Card>
        <ErrorState title="This purchase is cancelled" message="Cancelled purchases cannot be edited." />
        <Box sx={{ textAlign: 'center', pb: 4 }}>
          <Button component={RouterLink} to={ROUTES.purchaseDetail(id)} variant="outlined" startIcon={<ArrowLeft size={18} />}>Back to purchase</Button>
        </Box>
      </Card>
    );
  }
  return <Editor purchase={data} />;
}
