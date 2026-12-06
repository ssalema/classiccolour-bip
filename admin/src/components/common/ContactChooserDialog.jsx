import { useEffect, useMemo, useState } from 'react';
import {
  Avatar,
  Dialog,
  DialogContent,
  DialogTitle,
  List,
  ListItemButton,
  ListItemText,
  Typography,
} from '@mui/material';
import { DialogCloseButton } from './DialogCloseButton';
import { SearchField } from './SearchField';
import { formatPhone, initials } from '../../utils/format';

// Short lists are scanned by eye; a search box only earns its space on longer ones.
const SEARCH_THRESHOLD = 6;

/** Lets the user pick exactly one `{ name, tel }` entry when the phonebook returned several. */
export function ContactChooserDialog({ open, contacts, onClose, onSelect }) {
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (open) setSearch('');
  }, [open]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return contacts;
    return contacts.filter((c) => `${c.name} ${c.tel} ${c.display ?? ''}`.toLowerCase().includes(term));
  }, [contacts, search]);

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth aria-labelledby="contact-chooser-title">
      <DialogTitle id="contact-chooser-title" sx={{ pr: 7, pb: 1 }}>Choose one contact</DialogTitle>
      <DialogCloseButton onClose={onClose} />
      <DialogContent sx={{ display: 'grid', gap: 1, pt: '0 !important', pb: 1.5 }}>
        <Typography variant="body2" color="text.secondary">
          More than one number was selected. Pick the one to use for this client.
        </Typography>
        {contacts.length > SEARCH_THRESHOLD && (
          <SearchField value={search} onSearch={setSearch} placeholder="Search contacts" sx={{ maxWidth: 'none', width: '100%' }} />
        )}
        {filtered.length === 0 ? (
          <Typography color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>
            No matching contacts.
          </Typography>
        ) : (
          <List disablePadding sx={{ maxHeight: '60vh', overflowY: 'auto', mx: -1.5 }}>
            {filtered.map((contact, index) => (
              <ListItemButton
                key={`${contact.name}-${contact.tel}-${index}`}
                onClick={() => onSelect(contact)}
                sx={{ mb: 0.5, '&:last-of-type': { mb: 0 }, py: 1.1, px: 1.5, gap: 1.5 }}
              >
                <Avatar sx={{ width: 34, height: 34, fontSize: 14, fontWeight: 700, bgcolor: 'primary.main' }}>
                  {initials(contact.name || '')}
                </Avatar>
                <ListItemText
                  sx={{ my: 0, minWidth: 0 }}
                  primary={contact.name || 'Unnamed contact'}
                  secondary={contact.display || (contact.tel ? formatPhone(contact.tel) : 'No number')}
                  slotProps={{ primary: { fontWeight: 600, noWrap: true }, secondary: { variant: 'body2' } }}
                />
              </ListItemButton>
            ))}
          </List>
        )}
      </DialogContent>
    </Dialog>
  );
}
