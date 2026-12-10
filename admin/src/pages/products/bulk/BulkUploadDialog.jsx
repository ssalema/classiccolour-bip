import { useEffect, useMemo, useRef, useState } from 'react';
import { useSnackbar } from 'notistack';
import {
  Alert, AlertTitle, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
  LinearProgress, Table, TableBody, TableCell, TableHead, TableRow, Typography,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import { CircleCheck, Download, FileSpreadsheet, PackagePlus, RotateCcw, TriangleAlert } from 'lucide-react';
import { productApi } from '../../../api/services';
import { useApiMutation } from '../../../hooks/useApiMutation';
import { DialogCloseButton } from '../../../components/common/DialogCloseButton';
import { PaginationBar } from '../../../components/common/PaginationBar';
import { Money } from '../../../components/common/DataTable';
import { formatNumber } from '../../../utils/format';
import { buildXlsx } from '../../../utils/xlsxWriter';
import { readSheet, SheetError, SHEET_TYPES } from '../../../utils/spreadsheet';
import { iconStroke, radius } from '../../../theme/theme';
import { formatQty } from '../format';
import {
  COLUMN_NAME, COLUMN_QTY, COLUMN_RATE, MAX_SHEET_ROWS, SHEET_RULES, applyChecks, buildSheetRows, findColumns, toPayload,
} from './productSheet';

const SAMPLE_ROWS = [
  ['Royal Interior Emulsion – White 20L', 12, 6450],
  ['Wall Putty 40kg', 30, 850],
  ['Paint Brush 4"', '', 120],
];

const tableBox = { border: 1, borderColor: 'divider', borderRadius: radius.md, overflow: 'hidden' };
const plural = (n, word) => `${formatNumber(n)} ${word}${n === 1 ? '' : 's'}`;

function downloadTemplate() {
  const blob = buildXlsx(
    [{
      name: 'Products',
      rows: [[COLUMN_NAME, COLUMN_QTY, COLUMN_RATE].map((v) => ({ v, s: 'header' })), ...SAMPLE_ROWS],
      widths: [44, 12, 14],
      freezeRow: 1,
    }],
    { title: 'Product bulk upload' },
  );
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'product-bulk-upload.xlsx';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Adds many products at once from an .xlsx or .csv sheet: Product Name, Qty (opening stock), Rate (selling price). */
export function BulkUploadDialog({ open, onClose }) {
  const { enqueueSnackbar } = useSnackbar();
  // 'idle' → 'reading' → 'review' → 'done'
  const [stage, setStage] = useState('idle');
  const [progress, setProgress] = useState(0);
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState(null);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);

  const reset = () => {
    setStage('idle');
    setProgress(0);
    setFileName('');
    setRows([]);
    setSummary(null);
    setPage(1);
  };

  useEffect(() => {
    if (open) reset();
  }, [open]);

  const ready = useMemo(() => rows.filter((r) => r.ready), [rows]);
  const flagged = useMemo(() => rows.filter((r) => !r.ready), [rows]);
  const visible = ready.slice((page - 1) * limit, page * limit);

  const save = useApiMutation((items) => productApi.bulkCreate(items), {
    onSuccess: (res) => {
      setSummary({ ...res.data, flagged });
      setRows([]);
      setStage('done');
    },
  });
  const saving = save.isPending;

  const handleFile = async (file) => {
    if (!file) return;
    setStage('reading');
    setProgress(0);
    setFileName(file.name);
    try {
      // Reading is 0–80% of the bar; the name check is the rest.
      const { headers, rows: records } = await readSheet(file, (v) => setProgress(Math.round(v * 0.8)));
      const columns = findColumns(headers);
      if (!columns.name) throw new SheetError(`This sheet has no "${COLUMN_NAME}" column. Fix the header row and try again.`);
      if (!records.length) throw new SheetError('That sheet has a header row but no products under it.');
      if (records.length > MAX_SHEET_ROWS) {
        throw new SheetError(`That sheet has ${formatNumber(records.length)} rows. Up to ${formatNumber(MAX_SHEET_ROWS)} products can be added at once; split it into parts.`);
      }

      const sheetRows = buildSheetRows(records, columns);
      const names = sheetRows.filter((r) => !r.issue).map((r) => r.name);
      setProgress(90);
      const checks = names.length ? (await productApi.bulkPreview(names)).data : [];
      setProgress(100);
      setRows(applyChecks(sheetRows, checks));
      setPage(1);
      setStage('review');
    } catch (error) {
      enqueueSnackbar(error instanceof SheetError ? error.message : error?.message || 'Could not read that file', { variant: 'error' });
      reset();
    }
  };

  const close = saving ? undefined : onClose;

  return (
    <Dialog open={open} onClose={close} maxWidth="md" fullWidth>
      <DialogTitle sx={{ pr: 7 }}>
        Bulk upload products
        <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 400 }}>
          Add many products at once from an Excel or CSV sheet
        </Typography>
      </DialogTitle>
      <DialogCloseButton onClose={onClose} disabled={saving} />

      <DialogContent sx={{ pt: '8px !important' }}>
        {stage === 'idle' && <PickStage onFile={handleFile} />}

        {stage === 'reading' && (
          <Box sx={{ py: 6, px: 3, textAlign: 'center' }}>
            <CircularProgress size={30} />
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>Reading {fileName}… {progress}%</Typography>
            <LinearProgress variant="determinate" value={progress} sx={{ mt: 1.5, mx: 'auto', maxWidth: 420, height: 6, borderRadius: radius.pill }} />
          </Box>
        )}

        {stage === 'review' && (
          <Box sx={{ display: 'grid', gap: 2 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
              <FileSpreadsheet size={18} />
              <Typography variant="subtitle2" noWrap sx={{ flex: 1, minWidth: 0 }}>{fileName}</Typography>
              <Chip size="small" variant="outlined" color="secondary" label={`${formatNumber(ready.length)} ready`} />
              {flagged.length > 0 && <Chip size="small" variant="outlined" color="warning" label={`${formatNumber(flagged.length)} skipped`} />}
              <Button size="small" startIcon={<RotateCcw size={16} />} onClick={reset} disabled={saving}>Choose another file</Button>
            </Box>

            <Alert severity="info" variant="outlined">
              Nothing has been saved yet. Check the rows below, then press <strong>Add products</strong>. Qty is saved as opening stock and Rate as the selling price.
            </Alert>

            {flagged.length > 0 && <IssueList title={`${plural(flagged.length, 'row')} will be skipped`} items={flagged} />}

            {ready.length > 0 && (
              <Box sx={tableBox}>
                <Box sx={{ overflowX: 'auto' }}>
                  <Table size="small" sx={{ minWidth: 520 }}>
                    <TableHead>
                      <TableRow>
                        <TableCell sx={{ width: 70 }}>Row</TableCell>
                        <TableCell>Product name</TableCell>
                        <TableCell align="right">Qty</TableCell>
                        <TableCell align="right">Rate</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {visible.map((r) => (
                        <TableRow key={r.key}>
                          <TableCell sx={{ color: 'text.secondary' }}>{r.line}</TableCell>
                          <TableCell sx={{ fontWeight: 600 }}>{r.name}</TableCell>
                          <TableCell align="right">{formatQty(r.qty)}</TableCell>
                          <TableCell align="right">{r.rate ? <Money value={r.rate} /> : <Box component="span" sx={{ color: 'text.disabled' }}>Not set</Box>}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </Box>
                {ready.length > 10 && (
                  <PaginationBar
                    page={page}
                    limit={limit}
                    total={ready.length}
                    onPageChange={setPage}
                    onLimitChange={(n) => {
                      setLimit(n);
                      setPage(1);
                    }}
                  />
                )}
              </Box>
            )}
          </Box>
        )}

        {stage === 'done' && summary && <DoneStage summary={summary} />}
      </DialogContent>

      {stage === 'review' && (
        <DialogActions sx={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 1.5 }}>
          <Typography variant="body2" color="text.secondary">
            {ready.length ? `${plural(ready.length, 'product')} will be added` : 'No row in this sheet can be added. Fix the rows above and upload it again.'}
          </Typography>
          <Button
            variant="contained"
            sx={{ width: { xs: '100%', sm: 'auto' } }}
            disabled={saving || !ready.length}
            startIcon={saving ? <CircularProgress size={16} color="inherit" /> : <PackagePlus size={18} />}
            onClick={() => save.mutate(toPayload(ready))}
          >
            {saving ? 'Adding…' : `Add products (${formatNumber(ready.length)})`}
          </Button>
        </DialogActions>
      )}
      {stage === 'done' && (
        <DialogActions sx={{ gap: 1 }}>
          <Button variant="outlined" startIcon={<RotateCcw size={18} />} onClick={reset}>Upload another sheet</Button>
          <Button variant="contained" onClick={onClose}>Done</Button>
        </DialogActions>
      )}
    </Dialog>
  );
}

function PickStage({ onFile }) {
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const pick = () => inputRef.current?.click();

  return (
    <Box sx={{ display: 'grid', gap: 2 }}>
      <Alert severity="info" variant="outlined" sx={{ alignItems: 'flex-start' }}>
        <AlertTitle sx={{ fontWeight: 700 }}>Before you upload</AlertTitle>
        <Box component="ol" sx={{ m: 0, pl: 2.25 }}>
          {SHEET_RULES.map((rule) => (
            <Typography component="li" variant="body2" key={rule} sx={{ mb: 0.25 }}>{rule}</Typography>
          ))}
        </Box>
      </Alert>

      <Box>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, mb: 0.75, flexWrap: 'wrap' }}>
          <Typography variant="caption" color="text.secondary">Sample: this is how your sheet should look</Typography>
          <Button size="small" startIcon={<Download size={16} />} onClick={downloadTemplate}>Download template</Button>
        </Box>
        <Box sx={tableBox}>
          <Box sx={{ overflowX: 'auto' }}>
            <Table size="small" sx={{ minWidth: 420 }}>
              <TableHead>
                <TableRow>
                  <TableCell>{COLUMN_NAME}</TableCell>
                  <TableCell align="right">{COLUMN_QTY}</TableCell>
                  <TableCell align="right">{COLUMN_RATE}</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {SAMPLE_ROWS.map(([name, qty, rate]) => (
                  <TableRow key={name}>
                    <TableCell>{name}</TableCell>
                    <TableCell align="right">{qty}</TableCell>
                    <TableCell align="right">{rate}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Box>
        </Box>
      </Box>

      <Box
        role="button"
        tabIndex={0}
        aria-label="Choose a product sheet"
        onClick={pick}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            pick();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          onFile(e.dataTransfer.files?.[0]);
        }}
        sx={(t) => ({
          py: 4,
          px: 3,
          textAlign: 'center',
          cursor: 'pointer',
          outline: 'none',
          borderRadius: radius.md,
          border: '1.5px dashed',
          borderColor: dragging ? 'primary.main' : 'divider',
          bgcolor: dragging ? alpha(t.palette.primary.main, 0.04) : 'surface.subtle',
          transition: 'border-color .15s, background-color .15s',
          '&:hover, &:focus-visible': { borderColor: 'primary.main' },
        })}
      >
        <input
          ref={inputRef}
          type="file"
          hidden
          accept={SHEET_TYPES}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            onFile(file);
          }}
        />
        <Box sx={{ color: 'primary.main', mb: 1 }}><FileSpreadsheet size={32} strokeWidth={iconStroke.hero} /></Box>
        <Typography variant="subtitle2">Drag &amp; drop your product sheet here</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>or click to browse · .xlsx or .csv up to 5 MB</Typography>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75 }}>
          The file is read in your browser; only the rows are sent when you add them
        </Typography>
      </Box>
    </Box>
  );
}

function IssueList({ title, items }) {
  return (
    <Alert severity="warning" variant="outlined" icon={<TriangleAlert size={20} />} sx={{ alignItems: 'flex-start' }}>
      <AlertTitle sx={{ fontWeight: 700 }}>{title}</AlertTitle>
      <Box component="ul" sx={{ m: 0, pl: 2.25, maxHeight: 180, overflow: 'auto' }}>
        {items.map((r, i) => (
          <Typography component="li" variant="caption" color="text.secondary" key={r.key ?? i}>
            {r.line ? `Row ${r.line} · ` : ''}<strong>{r.name || '(blank)'}</strong> — {r.issue ?? r.reason}
          </Typography>
        ))}
      </Box>
    </Alert>
  );
}

function DoneStage({ summary }) {
  const notAdded = [...summary.flagged, ...(summary.skipped ?? [])];
  return (
    <Box sx={{ display: 'grid', gap: 2 }}>
      <Box sx={{ textAlign: 'center', py: 2 }}>
        <Box sx={(t) => ({ width: 64, height: 64, mx: 'auto', mb: 1.5, borderRadius: radius.round, display: 'grid', placeItems: 'center', bgcolor: alpha(t.palette.success.main, 0.1), color: 'success.main' })}>
          <CircleCheck size={30} strokeWidth={iconStroke.hero} />
        </Box>
        <Typography variant="h6">{summary.created ? `${plural(summary.created, 'product')} added` : 'No products were added'}</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
          {summary.created ? 'Opening stock is logged in each product’s stock history.' : 'Fix the rows below and upload the sheet again.'}
        </Typography>
      </Box>
      <Box sx={{ display: 'flex', justifyContent: 'center', gap: 1.5, flexWrap: 'wrap' }}>
        <SummaryTile label="Added" value={summary.created} color="success.main" />
        <SummaryTile label="Skipped" value={notAdded.length} color={notAdded.length ? 'warning.main' : 'text.secondary'} />
      </Box>
      {notAdded.length > 0 && <IssueList title={`${plural(notAdded.length, 'row')} not added`} items={notAdded} />}
    </Box>
  );
}

function SummaryTile({ label, value, color }) {
  return (
    <Box sx={{ minWidth: 130, px: 3, py: 1.5, textAlign: 'center', borderRadius: radius.md, bgcolor: 'surface.muted' }}>
      <Typography variant="h5" sx={{ color, fontWeight: 700 }}>{formatNumber(value)}</Typography>
      <Typography variant="caption" color="text.secondary">{label}</Typography>
    </Box>
  );
}
