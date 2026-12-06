import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Autocomplete, Box, TextField, Typography } from '@mui/material';
import { productApi } from '../../api/services';
import { queryKeys } from '../../api/queryKeys';
import { useDebounce } from '../../hooks/useDebounce';
import { formatCurrency, formatNumber } from '../../utils/format';
import { StockChip } from './StatusChip';

/**
 * Searchable product picker for bill and purchase rows.
 * value: the selected product object ({ _id, name, unit, stock, sellingPrice, purchasePrice }) or null.
 * `freeSolo` lets the bill editor type any description (e.g. "Royal White 8742"): onInputChange gets the text.
 */
export function ProductPicker({ value, onChange, onInputChange, inputValue, label = 'Product', error, helperText, freeSolo = false, priceField = 'sellingPrice', size = 'small', autoFocus, sx }) {
  const [text, setText] = useState('');
  const search = useDebounce(freeSolo ? (inputValue ?? '') : text, 250);
  const { data, isFetching } = useQuery({
    queryKey: queryKeys.products.options(search),
    queryFn: () => productApi.options(search).then((r) => r.data),
    staleTime: 60_000,
    placeholderData: (prev) => prev,
  });
  const options = data ?? [];

  return (
    <Autocomplete
      size={size}
      sx={sx}
      freeSolo={freeSolo}
      options={options}
      loading={isFetching}
      value={value}
      filterOptions={(x) => x}
      isOptionEqualToValue={(a, b) => a?._id === b?._id}
      getOptionLabel={(o) => (typeof o === 'string' ? o : o?.name ?? '')}
      onChange={(_, v) => onChange(typeof v === 'string' ? null : v)}
      {...(freeSolo
        ? { inputValue: inputValue ?? '', onInputChange: (_, v, reason) => reason !== 'reset' && onInputChange?.(v) }
        : { onInputChange: (_, v) => setText(v) })}
      renderOption={({ key, ...props }, o) => (
        <Box component="li" key={o._id} {...props} sx={{ display: 'flex', justifyContent: 'space-between', gap: 1.5 }}>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>{o.name}</Typography>
            <Typography variant="caption" color="text.secondary">
              {formatNumber(o.stock)} {o.unit} in stock · {formatCurrency(o[priceField])}/{o.unit}
            </Typography>
          </Box>
          {o.stockLevel !== 'ok' && <StockChip level={o.stockLevel} />}
        </Box>
      )}
      renderInput={(params) => (
        <TextField {...params} label={label} autoFocus={autoFocus} error={error} helperText={helperText} placeholder={freeSolo ? 'Product or any description' : 'Search product'} />
      )}
      noOptionsText={search ? 'No matching product' : 'Type to search'}
    />
  );
}
