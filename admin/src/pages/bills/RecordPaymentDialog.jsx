import { useEffect, useState } from 'react';
import { Box, Typography } from '@mui/material';
import { customerApi } from '../../api/services';
import { useApiMutation } from '../../hooks/useApiMutation';
import { formatCurrency, formatPhone } from '../../utils/format';
import { PaymentDialog } from '../../components/common/PaymentDialog';
import { CustomerSuggestField } from '../../components/common/CustomerSuggestField';

/**
 * Records money received from a customer from the bills list: pick the customer, then the same
 * payment form as on their account. Unpaid bills are settled oldest first; the rest becomes advance.
 */
export function RecordPaymentDialog({ open, onClose }) {
  const [text, setText] = useState('');
  const [customer, setCustomer] = useState(null);
  const pay = useApiMutation((body) => customerApi.receivePayment(customer._id, body));

  useEffect(() => {
    if (open) {
      setText('');
      setCustomer(null);
    }
  }, [open]);

  const outstanding = customer?.stats?.outstanding ?? 0;
  const advance = customer?.advanceBalance ?? 0;

  return (
    <PaymentDialog
      open={open}
      onClose={onClose}
      title="Record payment"
      subtitle="Money received from a customer"
      due={customer && outstanding > 0 ? outstanding : undefined}
      dueLabel="Customer total pending"
      disabled={!customer}
      toggle={{ name: 'applyToBills', label: 'Settle unpaid bills first (oldest first)', default: true, help: 'Anything left becomes advance' }}
      note={customer && outstanding <= 0 ? 'No bills are pending, so this amount is kept as advance for the next bill.' : undefined}
      onSubmit={(body) => pay.mutateAsync(body)}
    >
      <Box>
        <CustomerSuggestField
          label="Customer"
          size="medium"
          autoFocus
          value={text}
          onChange={(v) => {
            setText(v);
            // Typing over a picked customer starts a new search.
            if (customer && v !== customer.name) setCustomer(null);
          }}
          onPick={(c) => {
            setCustomer(c);
            setText(c.name ?? '');
          }}
          helperText={customer ? undefined : 'Search by name and pick a saved customer'}
        />
        {customer && (
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75, mx: 1.75 }}>
            {formatPhone(customer.phone)}
            {advance > 0 && (
              <Box component="span" sx={{ color: 'secondary.main', fontWeight: 600 }}> · Advance {formatCurrency(advance)}</Box>
            )}
          </Typography>
        )}
      </Box>
    </PaymentDialog>
  );
}
