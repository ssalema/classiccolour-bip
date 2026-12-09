import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Autocomplete, Box, TextField, Typography } from '@mui/material';
import { companyApi } from '../../api/services';
import { queryKeys } from '../../api/queryKeys';
import { useApiMutation } from '../../hooks/useApiMutation';
import { useDebounce } from '../../hooks/useDebounce';
import { formatCurrency } from '../../utils/format';
import { PaymentDialog } from '../../components/common/PaymentDialog';

/**
 * Records money paid to a supplier without opening the company first: pick the company, then the
 * same payment form as on its page. The payment settles its unpaid purchases, oldest first.
 */
export function RecordSupplierPaymentDialog({ open, onClose }) {
  const [text, setText] = useState('');
  const [company, setCompany] = useState(null);
  const search = useDebounce(text, 250);
  const { data: options = [], isFetching } = useQuery({
    queryKey: queryKeys.companies.options(search),
    queryFn: () => companyApi.options(search).then((r) => r.data),
    enabled: open,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
  const pay = useApiMutation((body) => companyApi.pay(company._id, body));

  useEffect(() => {
    if (open) {
      setText('');
      setCompany(null);
    }
  }, [open]);

  const outstanding = company?.stats?.outstanding ?? 0;

  return (
    <PaymentDialog
      open={open}
      onClose={onClose}
      title="Record payment"
      subtitle="Money paid to a supplier"
      due={company && outstanding > 0 ? outstanding : undefined}
      dueLabel="Total pending to company"
      max={company ? outstanding : undefined}
      disabled={!company || outstanding <= 0}
      withReference
      note={company && outstanding <= 0 ? 'Nothing is pending to this company.' : 'The payment settles the company\'s unpaid purchases, oldest first.'}
      onSubmit={(body) => pay.mutateAsync(body)}
    >
      <Box>
        <Autocomplete
          options={options}
          value={company}
          loading={isFetching}
          onChange={(_, v) => setCompany(v)}
          onInputChange={(_, v, reason) => setText(reason === 'input' ? v : '')}
          filterOptions={(x) => x}
          isOptionEqualToValue={(a, b) => a._id === b._id}
          getOptionLabel={(o) => o?.name ?? ''}
          renderOption={({ key, ...props }, o) => (
            <Box component="li" key={key} {...props} sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
              <span>{o.name}</span>
              {o.stats?.outstanding > 0 && (
                <Typography component="span" variant="body2" sx={{ color: 'error.main', fontWeight: 600 }}>
                  {formatCurrency(o.stats.outstanding)}
                </Typography>
              )}
            </Box>
          )}
          noOptionsText="No companies found"
          renderInput={(params) => (
            <TextField
              {...params}
              label="Company"
              autoFocus
              helperText={company ? `Pending ${formatCurrency(outstanding)}` : 'Search by name and pick a company'}
            />
          )}
        />
      </Box>
    </PaymentDialog>
  );
}
