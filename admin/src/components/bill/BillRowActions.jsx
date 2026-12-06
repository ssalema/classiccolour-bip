import { useState } from 'react';
import { Link as RouterLink } from 'react-router';
import { Button, CircularProgress, ListItemIcon, Menu, MenuItem } from '@mui/material';
import { ChevronDown, Download, Pencil, Printer, Trash2 } from 'lucide-react';
import { ActionIconButton, RowActions } from '../common/ActionIconButton';
import { PrintPdfIcon } from '../common/PrintPdfIcon';
import { ROUTES } from '../../config/constants';
import { P } from '../../config/permissions';
import { usePermission } from '../../hooks/usePermission';

// The menu is portalled, but React still bubbles its events to the row; stop them so a pick doesn't open the bill.
const stop = (e) => e.stopPropagation();

/**
 * One button that opens a Download PDF / Print menu. `actions` comes from useBillActions().
 * `variant="icon"` for table rows, `variant="button"` (labelled, outlined) for page headers.
 */
export function BillExportMenu({ bill, actions, variant = 'icon' }) {
  const [anchor, setAnchor] = useState(null);
  const close = () => setAnchor(null);
  const choose = (run) => () => {
    close();
    run(bill);
  };
  const warm = () => actions.prefetch(bill);
  const busy = actions.isBusy(bill, 'pdf') || actions.isBusy(bill, 'print');
  const trigger = {
    'aria-haspopup': 'menu',
    'aria-expanded': anchor ? 'true' : undefined,
    onClick: (e) => setAnchor(e.currentTarget),
    onPointerEnter: warm,
    onFocus: warm,
  };

  return (
    <>
      {variant === 'button' ? (
        <Button
          variant="outlined"
          {...trigger}
          disabled={busy}
          startIcon={busy ? <CircularProgress size={16} /> : <PrintPdfIcon size={20} />}
          endIcon={<ChevronDown size={16} />}
        >
          Print / PDF
        </Button>
      ) : (
        <ActionIconButton
          title="Download PDF or print"
          ariaLabel={`Download PDF or print ${bill.billNo}`}
          color="primary"
          loading={busy}
          {...trigger}
        >
          <PrintPdfIcon size={22} />
        </ActionIconButton>
      )}
      <Menu
        anchorEl={anchor}
        open={Boolean(anchor)}
        onClose={close}
        onClick={stop}
        onKeyDown={stop}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        <MenuItem onClick={choose(actions.downloadPdf)}>
          <ListItemIcon sx={{ color: 'primary.main' }}><Download size={18} /></ListItemIcon>Download PDF
        </MenuItem>
        <MenuItem onClick={choose(actions.print)}>
          <ListItemIcon sx={{ color: 'primary.main' }}><Printer size={18} /></ListItemIcon>Print
        </MenuItem>
      </Menu>
    </>
  );
}

/** Edit / PDF-or-Print / Delete for one bill row. */
export function BillRowActions({ bill, actions, onDelete }) {
  const { can } = usePermission();
  return (
    <RowActions>
      {can(P.BILLS_EDIT) && (
        <ActionIconButton
          title="Edit"
          ariaLabel={`Edit ${bill.billNo}`}
          component={RouterLink}
          to={ROUTES.billEdit(bill._id)}
          color="primary"
        >
          <Pencil size={16} />
        </ActionIconButton>
      )}
      <BillExportMenu bill={bill} actions={actions} />
      {can(P.BILLS_DELETE) && (
        <ActionIconButton title="Delete" ariaLabel={`Delete ${bill.billNo}`} color="error" onClick={() => onDelete(bill)}>
          <Trash2 size={16} />
        </ActionIconButton>
      )}
    </RowActions>
  );
}
