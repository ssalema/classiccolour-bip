import { useState } from 'react';
import { ListItemIcon, Menu, MenuItem } from '@mui/material';
import { EllipsisVertical } from 'lucide-react';
import { ActionIconButton } from './ActionIconButton';

/**
 * A ⋮ button that opens a menu of secondary actions (Edit, Delete…). It is the same height as a page-header Button.
 * `items`: [{ label, icon, onClick?, to?, component?, color? }]. Falsy entries are skipped, so permission checks can be inline.
 * Renders nothing when no items are left.
 */
export function MoreActionsMenu({ items, title = 'More actions', ariaLabel }) {
  const [anchor, setAnchor] = useState(null);
  const visible = items.filter(Boolean);
  if (visible.length === 0) return null;
  const close = () => setAnchor(null);

  return (
    <>
      <ActionIconButton
        title={title}
        ariaLabel={ariaLabel ?? title}
        size="md"
        aria-haspopup="menu"
        aria-expanded={anchor ? 'true' : undefined}
        onClick={(e) => setAnchor(e.currentTarget)}
      >
        <EllipsisVertical size={20} />
      </ActionIconButton>
      <Menu
        anchorEl={anchor}
        open={Boolean(anchor)}
        onClose={close}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        {visible.map(({ label, icon, onClick, color = 'primary', ...rest }) => (
          <MenuItem
            key={label}
            {...rest}
            onClick={() => {
              close();
              onClick?.();
            }}
            sx={color === 'error' ? { color: 'error.main' } : undefined}
          >
            <ListItemIcon sx={{ color: `${color}.main` }}>{icon}</ListItemIcon>
            {label}
          </MenuItem>
        ))}
      </Menu>
    </>
  );
}
