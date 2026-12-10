import { memo, useEffect, useRef } from 'react';
import { Controller, useFieldArray, useWatch } from 'react-hook-form';
import { Box, Button, IconButton, InputAdornment, TextField, Tooltip, Typography } from '@mui/material';
import { AlertTriangle, Plus, Trash2 } from 'lucide-react';
import { ProductPicker } from '../../components/common/ProductPicker';
import { formatCurrency, formatNumber } from '../../utils/format';
import { radius } from '../../theme/theme';
import { lineAmount } from './billMath';
import { itemRowKeyDown } from '../../components/common/FormActionBar';

export const emptyItem = () => ({
  _id: undefined,
  product: null,
  productInfo: null,
  description: '',
  shadeNo: '',
  qty: '',
  rate: '',
  discountPercent: '',
  origProduct: null,
  origQty: 0,
});

/** Rows a new bill starts with. Rows left empty are skipped on save. */
export const DEFAULT_ITEM_ROWS = 5;
const MAX_ROWS = 100;

/** A row nobody has typed into (or picked a product for). */
export const isBlankItem = (item) =>
  !item?.product && ['description', 'shadeNo', 'qty', 'rate', 'discountPercent'].every((k) => String(item?.[k] ?? '').trim() === '');

// Sr. No. | Description | Shade no. | Qty | Rate | Disc % | Amount | remove
const GRID = { md: '40px minmax(200px, 1fr) 104px 88px 108px 76px 100px 36px' };

/**
 * Desktop rows hide the field labels (the header row names the columns), so drop the gap the
 * hidden label leaves in the outline's top border. Phones keep their labels and the gap.
 */
const NO_NOTCH = {
  '& .MuiInputLabel-root': { display: { md: 'none' } },
  '& .MuiOutlinedInput-notchedOutline legend': { maxWidth: { md: '0.01px' } },
};

function HeaderRow() {
  const cells = ['Sr. No.', 'Description', 'Shade no.', 'Qty', 'Rate', 'Disc %', 'Amount', ''];
  return (
    <Box
      sx={{
        display: { xs: 'none', md: 'grid' },
        gridTemplateColumns: GRID.md,
        gap: 1.25,
        px: 1.5,
        py: 1,
        bgcolor: 'surface.muted',
        borderRadius: radius.md,
      }}
    >
      {cells.map((c, i) => (
        <Typography key={c || i} variant="caption" color="text.secondary" sx={{ fontWeight: 600, whiteSpace: 'nowrap', textAlign: i >= 3 && i <= 6 ? 'right' : 'left' }}>
          {c}
        </Typography>
      ))}
    </Box>
  );
}

const ItemRow = memo(function ItemRow({ index, control, setValue, errors, canRemove, onRemove, onEnter }) {
  const row = useWatch({ control, name: `items.${index}` }) ?? {};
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
      set('rate', product.sellingPrice ?? '');
    } else {
      set('product', null);
      set('productInfo', null);
    }
  };

  const typeDescription = (text) => {
    set('description', text);
    // Typing over a picked product makes the row free text (no stock).
    if (row.productInfo && text !== row.productInfo.name) {
      set('product', null);
      set('productInfo', null);
    }
  };

  const qtyHelper = rowErrors.qty?.message
    ?? (overStock ? `Only ${formatNumber(available)} in stock` : available !== undefined ? `${formatNumber(available)} in stock` : undefined);

  return (
    <Box
      data-item-row={index}
      onKeyDown={(e) => itemRowKeyDown(e, index, onEnter)}
      sx={{
        display: 'grid',
        gridTemplateColumns: { xs: '1fr 1fr', md: GRID.md },
        gap: 1.25,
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
          helperText={rowErrors.description?.message ?? (!row.product && row.description ? 'Free text: stock is not changed' : undefined)}
          // No label at any size here, so no outline gap either.
          sx={{ '& .MuiInputLabel-root': { display: 'none' }, '& .MuiOutlinedInput-notchedOutline legend': { maxWidth: '0.01px' } }}
        />
      </Box>

      <Controller
        name={`items.${index}.shadeNo`}
        control={control}
        render={({ field }) => (
          <TextField
            {...field}
            size="small"
            label="Shade no."
            sx={NO_NOTCH}
            error={Boolean(rowErrors.shadeNo)}
            helperText={rowErrors.shadeNo?.message}
            slotProps={{ htmlInput: { maxLength: 40, 'aria-label': `Shade number for item ${index + 1}` } }}
          />
        )}
      />

      <Controller
        name={`items.${index}.qty`}
        control={control}
        render={({ field }) => (
          <TextField
            {...field}
            size="small"
            type="number"
            // Narrow column on desktop: trim the inner padding so the number fits.
            sx={{
              ...NO_NOTCH,
              '& .MuiOutlinedInput-root': { px: { md: 1 } },
              '& .MuiOutlinedInput-input': { px: { md: 0.5 } },
            }}
            label="Qty"
            error={Boolean(rowErrors.qty) || overStock}
            color={overStock ? 'warning' : undefined}
            helperText={qtyHelper}
            slotProps={{
              input: { startAdornment: overStock ? <AlertTriangle size={16} color="currentColor" /> : null },
              htmlInput: { step: 1, min: 0, inputMode: 'numeric', style: { textAlign: 'right' }, 'aria-label': `Qty for item ${index + 1}` },
              formHelperText: { sx: { color: overStock && !rowErrors.qty ? 'warning.main' : undefined, mx: 0 } },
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
            sx={NO_NOTCH}
            label="Rate"
            error={Boolean(rowErrors.rate)}
            helperText={rowErrors.rate?.message}
            slotProps={{
              input: { startAdornment: <InputAdornment position="start">₹</InputAdornment> },
              htmlInput: { step: 0.01, min: 0, inputMode: 'decimal', style: { textAlign: 'right' }, 'aria-label': `Rate for item ${index + 1}` },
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
            sx={NO_NOTCH}
            label="Disc %"
            error={Boolean(rowErrors.discountPercent)}
            helperText={rowErrors.discountPercent?.message}
            slotProps={{
              htmlInput: { step: 0.01, min: 0, max: 100, inputMode: 'decimal', style: { textAlign: 'right' }, 'aria-label': `Discount for item ${index + 1}` },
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
  const containerRef = useRef(null);
  const focusRow = useRef(null);

  const focusDescription = (index) => {
    const input = containerRef.current?.querySelector(`[data-item-row="${index}"] input`);
    if (!input) return false;
    input.focus();
    input.select?.();
    return true;
  };

  // A row opened by Enter or "Add item" exists in the DOM only after this render.
  useEffect(() => {
    if (focusRow.current !== null && focusDescription(focusRow.current)) focusRow.current = null;
  }, [fields.length]);

  const addRow = () => {
    if (fields.length >= MAX_ROWS) return;
    focusRow.current = fields.length;
    append(emptyItem(), { shouldFocus: false });
  };

  // Enter moves to the next row's description, opening a new row from the last one.
  const handleEnter = (index) => {
    if (index < fields.length - 1) focusDescription(index + 1);
    else addRow();
  };

  return (
    <Box ref={containerRef} sx={{ display: 'grid', gap: { xs: 1.5, md: 0 } }}>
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
          onEnter={handleEnter}
        />
      ))}
      {listError && <Typography variant="caption" color="error" sx={{ mt: 1 }}>{listError}</Typography>}
      <Box sx={{ mt: 1.25 }}>
        <Button variant="outlined" startIcon={<Plus size={18} />} onClick={addRow} disabled={fields.length >= MAX_ROWS} sx={{ width: { xs: '100%', sm: 'auto' } }}>
          Add item
        </Button>
      </Box>
    </Box>
  );
}
