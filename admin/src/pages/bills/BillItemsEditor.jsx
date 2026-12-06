import { memo } from 'react';
import { Controller, useFieldArray, useWatch } from 'react-hook-form';
import { Box, Button, IconButton, InputAdornment, TextField, Tooltip, Typography } from '@mui/material';
import { AlertTriangle, Plus, Trash2 } from 'lucide-react';
import { ProductPicker } from '../../components/common/ProductPicker';
import { formatCurrency, formatNumber } from '../../utils/format';
import { radius } from '../../theme/theme';
import { isFractionalUnit, lineAmount } from './billMath';

export const emptyItem = () => ({
  _id: undefined,
  product: null,
  productInfo: null,
  description: '',
  unit: '',
  qty: '',
  rate: '',
  discountPercent: '',
  origProduct: null,
  origQty: 0,
});

// Sr. No. | Description | Qty | Disc % | Rate | Amount | remove
const GRID = { md: '56px minmax(220px, 1fr) 130px 84px 110px 110px 40px' };

function HeaderRow() {
  const cells = ['Sr. No.', 'Description', 'Qty', 'Disc %', 'Rate', 'Amount', ''];
  return (
    <Box
      sx={{
        display: { xs: 'none', md: 'grid' },
        gridTemplateColumns: GRID.md,
        gap: 1.5,
        px: 1.5,
        py: 1,
        bgcolor: 'surface.muted',
        borderRadius: radius.md,
      }}
    >
      {cells.map((c, i) => (
        <Typography key={c || i} variant="caption" color="text.secondary" sx={{ fontWeight: 600, whiteSpace: 'nowrap', textAlign: i >= 2 && i <= 5 ? 'right' : 'left' }}>
          {c}
        </Typography>
      ))}
    </Box>
  );
}

const ItemRow = memo(function ItemRow({ index, control, setValue, errors, canRemove, onRemove }) {
  const row = useWatch({ control, name: `items.${index}` }) ?? {};
  const unit = row.unit || row.productInfo?.unit || '';
  const fractional = isFractionalUnit(unit);
  const amount = lineAmount(row.qty, row.rate, row.discountPercent);
  const rowErrors = errors?.items?.[index] ?? {};

  // Stock available to this row: on an edited bill the qty already on it is still reserved for it.
  const stock = row.productInfo?.stock;
  const available = stock === undefined ? undefined : stock + (row.origProduct && row.origProduct === row.product ? row.origQty : 0);
  const overStock = available !== undefined && Number(row.qty) > available;

  const set = (name, value) => setValue(`items.${index}.${name}`, value, { shouldDirty: true, shouldValidate: Boolean(rowErrors[name]) });

  const pickProduct = (product) => {
    if (product) {
      set('product', product._id);
      set('productInfo', product);
      set('description', product.name);
      set('unit', product.unit ?? '');
      set('rate', product.sellingPrice ?? '');
      if (!isFractionalUnit(product.unit) && row.qty !== '' && !Number.isInteger(Number(row.qty))) set('qty', Math.round(Number(row.qty)) || 1);
    } else {
      set('product', null);
      set('productInfo', null);
      set('unit', '');
    }
  };

  const typeDescription = (text) => {
    set('description', text);
    // Typing over a picked product makes the row free text (no stock, no unit).
    if (row.productInfo && text !== row.productInfo.name) {
      set('product', null);
      set('productInfo', null);
      set('unit', '');
    }
  };

  const qtyHelper = rowErrors.qty?.message
    ?? (overStock ? `Only ${formatNumber(available)} ${unit} in stock` : available !== undefined ? `${formatNumber(available)} ${unit} in stock` : ' ');

  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: { xs: '1fr 1fr', md: GRID.md },
        gap: 1.5,
        alignItems: 'start',
        p: { xs: 1.5, md: 1.5 },
        border: { xs: 1, md: 0 },
        borderBottom: { md: 1 },
        borderColor: { xs: 'divider', md: 'divider' },
        borderRadius: { xs: radius.lg, md: 0 },
      }}
    >
      <Box sx={{ gridColumn: { xs: '1 / -1', md: 'auto' }, display: 'flex', alignItems: 'center', justifyContent: 'space-between', pt: { md: 1 } }}>
        <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 600 }}>
          <Box component="span" sx={{ display: { md: 'none' } }}>Item </Box>
          {index + 1}
        </Typography>
        <Box sx={{ display: { md: 'none' } }}>
          <IconButton size="small" color="error" onClick={onRemove} disabled={!canRemove} aria-label={`Remove item ${index + 1}`}>
            <Trash2 size={18} />
          </IconButton>
        </Box>
      </Box>

      <Box sx={{ gridColumn: { xs: '1 / -1', md: 'auto' }, minWidth: 0 }}>
        <ProductPicker
          freeSolo
          priceField="sellingPrice"
          label={undefined}
          value={row.productInfo ?? null}
          inputValue={row.description ?? ''}
          onChange={pickProduct}
          onInputChange={typeDescription}
          error={Boolean(rowErrors.description)}
          helperText={rowErrors.description?.message ?? (row.product ? '' : row.description ? 'Free text: stock is not changed' : ' ')}
          sx={{ '& .MuiInputLabel-root': { display: 'none' } }}
        />
      </Box>

      <Controller
        name={`items.${index}.qty`}
        control={control}
        render={({ field }) => (
          <TextField
            {...field}
            size="small"
            type="number"
            label="Qty"
            error={Boolean(rowErrors.qty) || overStock}
            color={overStock ? 'warning' : undefined}
            helperText={qtyHelper}
            slotProps={{
              inputLabel: { sx: { display: { md: 'none' } } },
              input: { endAdornment: unit ? <InputAdornment position="end">{unit}</InputAdornment> : null, startAdornment: overStock ? <AlertTriangle size={16} color="currentColor" /> : null },
              htmlInput: { step: fractional ? 0.001 : 1, min: 0, inputMode: fractional ? 'decimal' : 'numeric', style: { textAlign: 'right' }, 'aria-label': `Qty for item ${index + 1}` },
              formHelperText: { sx: { color: overStock && !rowErrors.qty ? 'warning.main' : undefined, mx: 0 } },
            }}
          />
        )}
      />

      <Controller
        name={`items.${index}.discountPercent`}
        control={control}
        render={({ field }) => (
          <TextField
            {...field}
            size="small"
            type="number"
            label="Disc %"
            error={Boolean(rowErrors.discountPercent)}
            helperText={rowErrors.discountPercent?.message}
            slotProps={{
              inputLabel: { sx: { display: { md: 'none' } } },
              htmlInput: { step: 0.01, min: 0, max: 100, inputMode: 'decimal', style: { textAlign: 'right' }, 'aria-label': `Discount for item ${index + 1}` },
            }}
          />
        )}
      />

      <Controller
        name={`items.${index}.rate`}
        control={control}
        render={({ field }) => (
          <TextField
            {...field}
            size="small"
            type="number"
            label="Rate"
            error={Boolean(rowErrors.rate)}
            helperText={rowErrors.rate?.message}
            slotProps={{
              inputLabel: { sx: { display: { md: 'none' } } },
              input: { startAdornment: <InputAdornment position="start">₹</InputAdornment> },
              htmlInput: { step: 0.01, min: 0, inputMode: 'decimal', style: { textAlign: 'right' }, 'aria-label': `Rate for item ${index + 1}` },
            }}
          />
        )}
      />

      <Box sx={{ textAlign: 'right', pt: { md: 1 }, display: 'flex', justifyContent: { xs: 'space-between', md: 'flex-end' }, alignItems: 'center', gridColumn: { xs: '1 / -1', md: 'auto' } }}>
        <Typography variant="body2" color="text.secondary" sx={{ display: { md: 'none' } }}>Amount</Typography>
        <Typography variant="body2" sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{formatCurrency(amount)}</Typography>
      </Box>

      <Box sx={{ display: { xs: 'none', md: 'flex' }, justifyContent: 'center', pt: 0.25 }}>
        <Tooltip title={canRemove ? 'Remove item' : 'A bill needs at least one item'}>
          <span>
            <IconButton size="small" color="error" onClick={onRemove} disabled={!canRemove} aria-label={`Remove item ${index + 1}`}>
              <Trash2 size={18} />
            </IconButton>
          </span>
        </Tooltip>
      </Box>
    </Box>
  );
});

/** Editable bill rows: a grid on desktop, stacked cards on phones. */
export function BillItemsEditor({ control, setValue, errors }) {
  const { fields, append, remove } = useFieldArray({ control, name: 'items', keyName: 'key' });
  const listError = errors?.items?.message ?? errors?.items?.root?.message;

  return (
    <Box sx={{ display: 'grid', gap: { xs: 1.5, md: 0 } }}>
      <HeaderRow />
      {fields.map((field, index) => (
        <ItemRow
          key={field.key}
          index={index}
          control={control}
          setValue={setValue}
          errors={errors}
          canRemove={fields.length > 1}
          onRemove={() => remove(index)}
        />
      ))}
      {listError && <Typography variant="caption" color="error" sx={{ mt: 1 }}>{listError}</Typography>}
      <Box sx={{ mt: 1.5 }}>
        <Button variant="outlined" startIcon={<Plus size={18} />} onClick={() => append(emptyItem())} sx={{ width: { xs: '100%', sm: 'auto' } }}>
          Add item
        </Button>
      </Box>
    </Box>
  );
}
