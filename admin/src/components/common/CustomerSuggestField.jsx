import { useQuery } from '@tanstack/react-query';
import { Autocomplete, Box, InputAdornment, TextField, Typography } from '@mui/material';
import { customerApi } from '../../api/services';
import { queryKeys } from '../../api/queryKeys';
import { useDebounce } from '../../hooks/useDebounce';
import { formatCurrency, toLocalContact } from '../../utils/format';

const phoneAdornment = (
  <InputAdornment
    position="start"
    sx={{ alignSelf: 'stretch', height: 'auto', maxHeight: 'none', m: 0, mr: 1.5, pr: 1.5, borderRight: 1, borderColor: 'divider' }}
  >
    +91
  </InputAdornment>
);

/**
 * Free-typing customer name or contact number that suggests saved customers matching the text
 * (name words or number prefix). Picking one calls onPick(customer).
 * `kind` is 'name' or 'phone'; 'phone' keeps the +91 prefix and digits-only input of PhoneField.
 */
export function CustomerSuggestField({ kind = 'name', label, value, onChange, onBlur, onPick, inputRef, error, helperText, endAdornment, autoFocus, size = 'small' }) {
  const isPhone = kind === 'phone';
  const search = useDebounce((value ?? '').trim(), 250);
  const { data, isFetching } = useQuery({
    queryKey: queryKeys.customers.options(search),
    queryFn: () => customerApi.options(search).then((r) => r.data),
    enabled: Boolean(search),
    staleTime: 30_000,
    placeholderData: (prev) => prev,
  });
  const options = search ? data ?? [] : [];

  return (
    <Autocomplete
      freeSolo
      size={size}
      options={options}
      loading={isFetching}
      filterOptions={(x) => x}
      getOptionLabel={(o) => (typeof o === 'string' ? o : (isPhone ? o?.phone : o?.name) ?? '')}
      inputValue={value ?? ''}
      onInputChange={(_, v, reason) => {
        if (reason === 'reset') return;
        onChange(isPhone ? toLocalContact(v).slice(0, 10) : v);
      }}
      onChange={(_, v) => v && typeof v === 'object' && onPick(v)}
      renderOption={({ key, ...props }, o) => (
        <Box component="li" key={o._id} {...props} sx={{ display: 'flex', justifyContent: 'space-between', gap: 1.5 }}>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>{o.name}</Typography>
            <Typography variant="caption" color="text.secondary" noWrap component="div">
              +91 {o.phone}{o.address ? ` · ${o.address}` : ''}
            </Typography>
          </Box>
          {(o.stats?.outstanding ?? 0) > 0 ? (
            <Typography variant="caption" color="error.main" sx={{ flexShrink: 0, fontWeight: 600 }}>Total pending {formatCurrency(o.stats.outstanding)}</Typography>
          ) : (o.advanceBalance ?? 0) > 0 ? (
            <Typography variant="caption" color="secondary.main" sx={{ flexShrink: 0, fontWeight: 600 }}>Advance {formatCurrency(o.advanceBalance)}</Typography>
          ) : null}
        </Box>
      )}
      renderInput={(params) => (
        <TextField
          {...params}
          label={label}
          autoFocus={autoFocus}
          inputRef={inputRef}
          onBlur={onBlur}
          type={isPhone ? 'tel' : 'text'}
          placeholder={isPhone ? '9876543210' : 'Search or type a new name'}
          error={Boolean(error)}
          helperText={error?.message ?? helperText}
          slotProps={{
            ...params.slotProps,
            input: {
              ...params.slotProps.input,
              startAdornment: isPhone ? phoneAdornment : params.slotProps.input.startAdornment,
              endAdornment: endAdornment ? <InputAdornment position="end">{endAdornment}</InputAdornment> : params.slotProps.input.endAdornment,
            },
            htmlInput: { ...params.slotProps.htmlInput, ...(isPhone ? { inputMode: 'numeric' } : {}) },
          }}
        />
      )}
    />
  );
}
