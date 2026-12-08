import { useQuery } from '@tanstack/react-query';
import {
  Autocomplete, Box, ButtonBase, Checkbox, Divider, ListItemText, ListSubheader, MenuItem, TextField, Typography,
} from '@mui/material';
import { ledgerApi } from '../../api/services';
import { queryKeys } from '../../api/queryKeys';
import { LocalizedDatePicker } from '../../components/common/LocalizedDatePicker';
import { control, radius } from '../../theme/theme';
import { appWall, now } from '../../utils/appTime';
import { formatPhone } from '../../utils/format';
import { formatQty } from '../products/format';
import { PERIOD_PRESETS, fyOptions } from './ledgerFormat';

/** Segmented control, styled like the period toggle of the list pages. */
export function Segmented({ value, options, onChange, ariaLabel }) {
  return (
    <Box
      role="group"
      aria-label={ariaLabel}
      sx={{ display: 'inline-flex', border: 1, borderColor: 'divider', borderRadius: radius.lg, overflow: 'hidden', bgcolor: 'background.paper', maxWidth: '100%' }}
    >
      {options.map((opt, idx) => {
        const selected = opt.value === value;
        return (
          <ButtonBase
            key={opt.value}
            aria-pressed={selected}
            onClick={() => onChange(opt.value)}
            sx={{
              px: { xs: 1.5, sm: 2 },
              height: control.md,
              flex: { xs: 1, sm: 'none' },
              typography: 'body2',
              whiteSpace: 'nowrap',
              fontWeight: selected ? 700 : 500,
              color: selected ? 'text.primary' : 'text.secondary',
              bgcolor: selected ? 'surface.muted' : 'transparent',
              borderLeft: idx === 0 ? 0 : 1,
              borderColor: 'divider',
              transition: 'background-color .15s',
              '&:hover': { bgcolor: selected ? 'surface.strong' : 'action.hover' },
              '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 },
            }}
          >
            {opt.label}
          </ButtonBase>
        );
      })}
    </Box>
  );
}

const PARTY_SOURCES = {
  customer: {
    all: 'All customers',
    label: 'Customer',
    detail: (o) => (o.phone ? formatPhone(o.phone) : ''),
  },
  company: {
    all: 'All suppliers',
    label: 'Supplier',
    detail: () => '',
  },
  product: {
    all: 'All products',
    label: 'Product',
    detail: (o) => [o.isActive === false ? 'Inactive' : '', o.stock !== undefined ? `Stock ${formatQty(o.stock)}` : ''].filter(Boolean).join(' · '),
  },
};

const ALL = '__all';
// Enough for any search to find its account; keeps the open list quick on big books.
const MAX_SHOWN = 300;

/**
 * Picks one customer, supplier or product, or all of them (the first option, and an empty value).
 * The whole list loads once and is searched by name or phone as you type.
 * `known` is a { id, name } to label the value before the list loads.
 */
export function PartyPicker({ kind, value, known, onChange, sx }) {
  const source = PARTY_SOURCES[kind];
  const { data, isLoading } = useQuery({
    queryKey: queryKeys.ledgers.parties(kind),
    queryFn: () => ledgerApi.parties(kind).then((r) => r.data),
    staleTime: 60_000,
  });

  const allOption = { _id: ALL, name: source.all };
  const list = data ?? [];
  const options = [allOption, ...list];
  const selected = !value
    ? allOption
    : list.find((o) => o._id === value) ?? { _id: value, name: known?.id === value ? known.name : '' };

  return (
    <Autocomplete
      size="small"
      sx={sx}
      options={options}
      loading={isLoading}
      value={selected}
      openOnFocus
      autoHighlight
      disableClearable={!value}
      selectOnFocus
      handleHomeEndKeys
      isOptionEqualToValue={(a, b) => a?._id === b?._id}
      getOptionLabel={(o) => o?.name ?? ''}
      filterOptions={(opts, { inputValue }) => {
        const q = inputValue.trim().toLowerCase();
        // The box shows the chosen name; treat that as "no search" so the full list opens.
        if (!q || q === selected.name.toLowerCase()) return opts.slice(0, MAX_SHOWN + 1);
        const digits = q.replace(/\D/g, '');
        return opts
          .filter((o) => o._id !== ALL && (
            o.name?.toLowerCase().includes(q) || (digits.length >= 3 && String(o.phone ?? '').includes(digits))
          ))
          .slice(0, MAX_SHOWN);
      }}
      onChange={(_, v) => onChange(!v || v._id === ALL ? '' : v._id)}
      renderOption={({ key, ...props }, o) => (
        <Box
          component="li"
          key={o._id}
          {...props}
          sx={{
            display: 'flex',
            justifyContent: 'space-between',
            gap: 1.5,
            ...(o._id === ALL && { fontWeight: 600, borderBottom: 1, borderColor: 'divider' }),
          }}
        >
          <Typography variant="body2" noWrap sx={{ minWidth: 0, fontWeight: 'inherit' }}>{o.name}</Typography>
          {o._id === ALL ? (
            data && <Typography variant="caption" color="text.secondary" sx={{ flexShrink: 0 }}>{data.length}</Typography>
          ) : (
            <Typography variant="caption" color="text.secondary" sx={{ flexShrink: 0 }}>{source.detail(o)}</Typography>
          )}
        </Box>
      )}
      renderInput={(params) => (
        <TextField
          {...params}
          size="small"
          label={source.label}
          placeholder={`Search ${source.label.toLowerCase()}s`}
          // Merge, never replace: the Autocomplete wires its value, focus and popup through these.
          slotProps={{ ...params.slotProps, inputLabel: { ...params.slotProps?.inputLabel, shrink: true } }}
        />
      )}
      loadingText="Loading list…"
      noOptionsText="No matches"
      slotProps={{ listbox: { sx: { maxHeight: 360 } } }}
    />
  );
}

/** Period preset (this month, financial years, custom range, all dates) with dates for "custom". */
export function PeriodField({ period, from, to, fyStartMonth, onChange }) {
  const years = fyOptions(fyStartMonth);
  const today = now();
  const pickerField = { size: 'small', sx: { flex: '1 1 150px', minWidth: 0 } };
  return (
    <>
      <TextField
        select
        size="small"
        label="Period"
        value={period}
        onChange={(e) => onChange({ period: e.target.value })}
        sx={{ minWidth: 0 }}
      >
        <MenuItem value={PERIOD_PRESETS.THIS_MONTH}>This month</MenuItem>
        <MenuItem value={PERIOD_PRESETS.LAST_MONTH}>Last month</MenuItem>
        <MenuItem value={PERIOD_PRESETS.THIS_FY}>This financial year ({years[0].label.replace('FY ', '')})</MenuItem>
        <MenuItem value={PERIOD_PRESETS.LAST_FY}>Last financial year ({years[1].label.replace('FY ', '')})</MenuItem>
        <ListSubheader sx={{ lineHeight: 2.4 }}>Earlier financial years</ListSubheader>
        {years.slice(2).map((y) => (
          <MenuItem key={y.value} value={y.value}>{y.label}</MenuItem>
        ))}
        <Divider />
        <MenuItem value={PERIOD_PRESETS.CUSTOM}>Custom dates</MenuItem>
        <MenuItem value={PERIOD_PRESETS.ALL}>All dates</MenuItem>
      </TextField>
      {period === PERIOD_PRESETS.CUSTOM && (
        <Box sx={{ display: 'flex', gap: 1, gridColumn: { sm: 'span 2' }, minWidth: 0 }}>
          <LocalizedDatePicker
            label="From"
            value={from ? appWall(from) : null}
            maxDate={to ? appWall(to) : today}
            onChange={(d) => onChange({ from: d?.isValid() ? d.format('YYYY-MM-DD') : '' })}
            slotProps={{ textField: pickerField, field: { clearable: true } }}
          />
          <LocalizedDatePicker
            label="To"
            value={to ? appWall(to) : null}
            minDate={from ? appWall(from) : undefined}
            onChange={(d) => onChange({ to: d?.isValid() ? d.format('YYYY-MM-DD') : '' })}
            slotProps={{ textField: pickerField, field: { clearable: true } }}
          />
        </Box>
      )}
    </>
  );
}

/** Multi-select with checkboxes; nothing selected means "all". */
export function MultiSelectField({ label, allLabel, options, value, onChange, disabled }) {
  return (
    <TextField
      select
      size="small"
      label={label}
      disabled={disabled}
      value={value}
      onChange={(e) => {
        const next = typeof e.target.value === 'string' ? e.target.value.split(',') : e.target.value;
        // "All" is a real option, so picking it clears the others.
        onChange(next.includes('__all') ? [] : next);
      }}
      slotProps={{
        select: {
          multiple: true,
          displayEmpty: true,
          renderValue: (selected) => {
            if (!selected.length) return allLabel;
            if (selected.length === 1) return options.find((o) => o.value === selected[0])?.label ?? selected[0];
            return `${selected.length} selected`;
          },
          MenuProps: { slotProps: { paper: { sx: { maxHeight: 360 } } } },
        },
        inputLabel: { shrink: true },
      }}
      sx={{ minWidth: 0 }}
    >
      <MenuItem value="__all" dense>
        <Checkbox size="small" checked={!value.length} sx={{ p: 0.5, mr: 1 }} />
        <ListItemText primary={allLabel} />
      </MenuItem>
      {options.map((o) => (
        <MenuItem key={o.value} value={o.value} dense>
          <Checkbox size="small" checked={value.includes(o.value)} sx={{ p: 0.5, mr: 1 }} />
          <ListItemText primary={o.label} />
        </MenuItem>
      ))}
    </TextField>
  );
}
