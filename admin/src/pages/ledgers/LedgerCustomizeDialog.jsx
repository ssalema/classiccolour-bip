import {
  Box, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, MenuItem, Switch, TextField, Typography,
} from '@mui/material';
import { DialogCloseButton } from '../../components/common/DialogCloseButton';
import { columnsFor, defaultColumns } from './ledgerFormat';

export const DEFAULT_OPTIONS = Object.freeze({
  showCancelled: true,
  showAdjustments: true,
  hideEmpty: true,
  orientation: 'auto',
  showBusiness: true,
  newPagePerAccount: false,
});

export const defaultPrefs = (type) => ({ columns: defaultColumns(type), ...DEFAULT_OPTIONS });

function Group({ title, hint, children }) {
  return (
    <Box>
      <Typography variant="subtitle2">{title}</Typography>
      {hint && <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>{hint}</Typography>}
      {children}
    </Box>
  );
}

/** What the ledger shows: columns, which entries, and how the PDF is laid out. Applies at once. */
export function LedgerCustomizeDialog({ open, onClose, type, ledger, prefs, onChange }) {
  const columns = columnsFor(type);
  const names = ledger?.columns ?? {};
  const multiParty = Boolean(ledger?.party) && type !== 'sales' && type !== 'purchase';
  const set = (patch) => onChange({ ...prefs, ...patch });
  const toggleColumn = (key) =>
    set({ columns: prefs.columns.includes(key) ? prefs.columns.filter((k) => k !== key) : [...prefs.columns, key] });

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ pr: 7 }}>Customize {ledger?.label ?? 'ledger'}</DialogTitle>
      <DialogCloseButton onClose={onClose} />
      <DialogContent sx={{ display: 'grid', gap: 2.5, pt: '4px !important' }}>
        <Group title="Columns" hint="Shown on screen, in the PDF and in the Excel file (detailed view).">
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', sm: 'repeat(3, 1fr)' } }}>
            {columns.map((c) => (
              <FormControlLabel
                key={c.key}
                control={(
                  <Checkbox
                    size="small"
                    checked={c.required || prefs.columns.includes(c.key)}
                    disabled={c.required}
                    onChange={() => toggleColumn(c.key)}
                  />
                )}
                label={<Typography variant="body2">{names[c.key] ?? c.label}</Typography>}
              />
            ))}
          </Box>
        </Group>

        <Group title="Entries">
          <Box sx={{ display: 'grid' }}>
            {ledger?.cancellable && (
              <FormControlLabel
                control={<Switch checked={prefs.showCancelled} onChange={(e) => set({ showCancelled: e.target.checked })} />}
                label={<Typography variant="body2">Show cancelled bills and voided payments</Typography>}
              />
            )}
            {ledger?.adjustments && (
              <FormControlLabel
                control={<Switch checked={prefs.showAdjustments} onChange={(e) => set({ showAdjustments: e.target.checked })} />}
                label={<Typography variant="body2">Show advance adjustments (they don't change the balance)</Typography>}
              />
            )}
            {multiParty && (
              <FormControlLabel
                control={<Switch checked={prefs.hideEmpty} onChange={(e) => set({ hideEmpty: e.target.checked })} />}
                label={<Typography variant="body2">Hide accounts with no entries and no balance</Typography>}
              />
            )}
          </Box>
        </Group>

        <Group title="PDF and print">
          <Box sx={{ display: 'grid', gap: 1 }}>
            <TextField
              select
              size="small"
              label="Page orientation"
              value={prefs.orientation}
              onChange={(e) => set({ orientation: e.target.value })}
              sx={{ maxWidth: 260 }}
            >
              <MenuItem value="auto">Automatic (fits the columns)</MenuItem>
              <MenuItem value="portrait">Portrait</MenuItem>
              <MenuItem value="landscape">Landscape</MenuItem>
            </TextField>
            <FormControlLabel
              control={<Switch checked={prefs.showBusiness} onChange={(e) => set({ showBusiness: e.target.checked })} />}
              label={<Typography variant="body2">Business name, logo and contact details on top</Typography>}
            />
            {multiParty && (
              <FormControlLabel
                control={<Switch checked={prefs.newPagePerAccount} onChange={(e) => set({ newPagePerAccount: e.target.checked })} />}
                label={<Typography variant="body2">Start each account on a new page</Typography>}
              />
            )}
          </Box>
        </Group>
      </DialogContent>
      <DialogActions sx={{ justifyContent: 'space-between' }}>
        <Button color="inherit" onClick={() => onChange(defaultPrefs(type))}>Reset to default</Button>
        <Button variant="contained" onClick={onClose}>Done</Button>
      </DialogActions>
    </Dialog>
  );
}
