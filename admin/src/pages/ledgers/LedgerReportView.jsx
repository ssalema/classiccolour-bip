import { useState } from 'react';
import { Link as RouterLink } from 'react-router';
import {
  Alert, Box, Button, Card, Chip, Link, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography,
} from '@mui/material';
import { ArrowDownLeft, ArrowUpRight, BadgeCheck, History, Scale, TriangleAlert } from 'lucide-react';
import { StatCard, StatGrid } from '../../components/common/StatCard';
import { ClickableRow } from '../../components/common/ClickableRow';
import { EmptyState } from '../../components/common/TableStates';
import { ROUTES } from '../../config/constants';
import { cardPadding } from '../../theme/theme';
import { formatCurrency, formatRelativeTime } from '../../utils/format';
import { formatQty } from '../products/format';
import {
  AGING_COLUMNS, cellText, formatBalance, formatMonth, formatRowDate, formatValue, hasOpening, isMultiSection, visibleColumns,
} from './ledgerFormat';

const numeric = { fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };
const ROWS_STEP = 300;
const SECTIONS_STEP = 15;

const docLink = (kind, id) => {
  if (!id) return null;
  switch (kind) {
    case 'Bill': return ROUTES.billDetail(id);
    case 'Purchase': return ROUTES.purchaseDetail(id);
    case 'Customer': return ROUTES.customerDetail(id);
    case 'Company': return ROUTES.companyDetail(id);
    case 'Product': return ROUTES.productDetail(id);
    default: return null;
  }
};

function DocRef({ kind, id, children }) {
  const to = docLink(kind, id);
  if (!to || !children) return children || '';
  return (
    <Link component={RouterLink} to={to} underline="hover" sx={{ fontWeight: 600 }} onClick={(e) => e.stopPropagation()}>
      {children}
    </Link>
  );
}

/** Totals at a glance; named after the ledger's own columns (e.g. Received / Paid for a cash book). */
export function LedgerTotals({ report, loading }) {
  const names = report?.columns ?? {};
  const unit = report?.unit;
  const t = report?.totals ?? {};
  const outstanding = report?.type === 'outstanding';
  const accounts = report?.sections?.length ?? 0;
  const entries = report?.sections?.reduce((s, x) => s + (x.count ?? 0), 0) ?? 0;
  return (
    <StatGrid>
      <StatCard loading={loading} icon={History} tone="info" label={outstanding ? 'Opening dues' : 'Opening balance'} value={formatBalance(t.opening, unit)} helper={report?.period?.from ? `as on ${formatRowDate(report.period.from)}` : 'from the first entry'} />
      <StatCard loading={loading} icon={ArrowUpRight} tone="primary" label={`Total ${(names.debit ?? 'debit').toLowerCase()}`} value={formatValue(t.debit, unit)} helper={`${entries} ${entries === 1 ? 'entry' : 'entries'}`} />
      <StatCard loading={loading} icon={ArrowDownLeft} tone="secondary" label={`Total ${(names.credit ?? 'credit').toLowerCase()}`} value={formatValue(t.credit, unit)} helper={isMultiSection(report) ? `${accounts} ${accounts === 1 ? 'account' : 'accounts'}` : ' '} />
      <StatCard loading={loading} icon={Scale} tone="warning" label={outstanding ? 'Total pending' : 'Closing balance'} value={formatBalance(t.closing, unit)} helper={report?.period?.to ? `as on ${formatRowDate(report.period.to)}` : 'as of today'} />
    </StatGrid>
  );
}

/** Verification and size notes above the tables. */
export function LedgerNotices({ report }) {
  const v = report.verification;
  return (
    <Stack spacing={1.5} sx={{ mb: 2 }}>
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
        {v && v.mismatched === 0 && (
          <Chip
            size="small"
            color="success"
            variant="outlined"
            icon={<BadgeCheck size={16} />}
            label={`Closing ${v.checked === 1 ? 'balance matches the account' : `balances match all ${v.checked} accounts`}`}
          />
        )}
        <Typography variant="caption" color="text.secondary">
          Built from the latest transactions · {formatRelativeTime(report.generatedAt)}
        </Typography>
      </Box>
      {v && v.mismatched > 0 && (
        <Alert severity="warning" icon={<TriangleAlert size={20} />}>
          {v.mismatched} of {v.checked} account balances differ from the totals saved on the account. The ledger shows what the
          transactions add up to. Running the balance rebuild on the server brings the saved totals back in line.
        </Alert>
      )}
      {report.truncated && (
        <Alert severity="info">
          This report is very large, so some entries are not listed. Totals and balances still include every entry. Pick one account or a
          shorter period to see all of them.
        </Alert>
      )}
    </Stack>
  );
}

function sectionChips(section, unit) {
  const e = section.extra;
  if (!e) return [];
  const chips = [];
  if (e.outstanding !== undefined) chips.push({ label: `Pending ${formatCurrency(e.outstanding)}`, color: e.outstanding > 0 ? 'error' : 'default' });
  if (e.advance !== undefined) chips.push({ label: `Advance ${formatCurrency(e.advance)}`, color: e.advance > 0 ? 'secondary' : 'default' });
  if (e.stock !== undefined) chips.push({ label: `In stock ${unit === 'qty' ? formatQty(e.stock) : e.stock}`, color: 'default' });
  return chips;
}

function SectionHeading({ section, report, showName }) {
  const chips = sectionChips(section, report.unit);
  return (
    <Box sx={{ p: cardPadding, pb: 1.5, display: 'flex', gap: 1.5, flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between' }}>
      <Box sx={{ minWidth: 0 }}>
        {showName && (
          <Typography variant="subtitle1" component="h2" sx={{ overflowWrap: 'anywhere' }}>
            <DocRef kind={section.refKind} id={section.refId}>{section.name}</DocRef>
          </Typography>
        )}
        {section.subtitle && <Typography variant="body2" color="text.secondary">{section.subtitle}</Typography>}
        {chips.length > 0 && (
          <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap', mt: 0.75 }}>
            {chips.map((c) => <Chip key={c.label} size="small" variant="outlined" color={c.color} label={c.label} />)}
          </Box>
        )}
      </Box>
      <Box sx={{ textAlign: 'right' }}>
        <Typography variant="caption" color="text.secondary">{report.type === 'outstanding' ? 'Pending' : 'Closing balance'}</Typography>
        <Typography variant="subtitle1" sx={numeric}>{formatBalance(section.closing, report.unit)}</Typography>
      </Box>
    </Box>
  );
}

function DetailedSection({ section, report, columns, showName }) {
  const [shown, setShown] = useState(ROWS_STEP);
  const cols = visibleColumns(report.type, columns, report);
  const rows = section.rows ?? [];
  const unit = report.unit;
  const at = (key) => cols.findIndex((c) => c.key === key);
  const particularsAt = at('particulars');
  const span = (from, to) => Math.max(1, to - from);
  const opening = hasOpening(report);

  // A line with text under particulars and amounts under their own columns.
  const balanceLine = (label, value, { date, debit, credit } = {}) => (
    <TableRow sx={{ bgcolor: 'surface.muted', '& td': { fontWeight: 700 } }}>
      {cols.map((c) => {
        let content = '';
        if (c.key === 'date') content = date ? formatRowDate(date) : '';
        else if (c.key === 'particulars') content = label;
        else if (c.key === 'balance' && value !== undefined) content = formatBalance(value, unit);
        else if (c.key === 'debit' && debit !== undefined) content = formatValue(debit, unit);
        else if (c.key === 'credit' && credit !== undefined) content = formatValue(credit, unit);
        return <TableCell key={c.key} align={c.amount ? 'right' : 'left'} sx={c.amount ? numeric : undefined}>{content}</TableCell>;
      })}
    </TableRow>
  );

  return (
    <Card sx={{ mb: 2 }}>
      <SectionHeading section={section} report={report} showName={showName} />
      <TableContainer sx={{ borderTop: 1, borderColor: 'divider' }}>
        <Table size="small" sx={{ minWidth: Math.max(640, cols.length * 110) }} aria-label={`${report.title} – ${section.name}`}>
          <TableHead>
            <TableRow>
              {cols.map((c) => (
                <TableCell key={c.key} align={c.amount || c.key === 'age' ? 'right' : 'left'} sx={{ whiteSpace: 'nowrap' }}>{c.label}</TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {opening && balanceLine(report.type === 'outstanding' ? 'Opening dues' : 'Opening balance', section.opening, { date: report.period?.from })}
            {rows.slice(0, shown).map((r) => {
              const memo = r.memo !== null && r.memo !== undefined;
              return (
                <TableRow key={r.id} hover sx={memo ? { '& td': { color: 'text.secondary', fontStyle: 'italic' } } : undefined}>
                  {cols.map((c) => {
                    let content;
                    if (c.key === 'debit' || c.key === 'credit') content = formatValue(r[c.key], unit, { blankZero: true });
                    else if (c.key === 'balance') content = formatBalance(r.balance, unit);
                    else if (c.key === 'ref') content = <DocRef kind={r.refKind} id={r.refId}>{r.ref}</DocRef>;
                    else if (c.key === 'particulars') {
                      content = (
                        <>
                          {r.particulars}
                          {memo && <Typography component="span" variant="caption" sx={{ display: 'block' }}>No change to the balance</Typography>}
                        </>
                      );
                    } else content = cellText(r, c, report);
                    return (
                      <TableCell
                        key={c.key}
                        align={c.amount || c.key === 'age' ? 'right' : 'left'}
                        sx={c.amount ? numeric : c.key === 'date' ? { whiteSpace: 'nowrap' } : c.key === 'particulars' ? { minWidth: 220 } : undefined}
                      >
                        {content}
                      </TableCell>
                    );
                  })}
                </TableRow>
              );
            })}
            {rows.length > shown && (
              <TableRow>
                <TableCell colSpan={cols.length} align="center">
                  <Button size="small" onClick={() => setShown((n) => n + ROWS_STEP * 3)}>
                    Show {Math.min(ROWS_STEP * 3, rows.length - shown)} more of {rows.length - shown} remaining
                  </Button>
                </TableCell>
              </TableRow>
            )}
            {!rows.length && (
              <TableRow>
                <TableCell colSpan={cols.length}>
                  <Typography variant="body2" color="text.secondary" sx={{ py: 1 }}>No entries in this period.</Typography>
                </TableCell>
              </TableRow>
            )}
            {section.rowsOmitted > 0 && (
              <TableRow>
                <TableCell colSpan={cols.length}>
                  <Typography variant="body2" color="text.secondary">{section.rowsOmitted} more entries are not listed (report too large).</Typography>
                </TableCell>
              </TableRow>
            )}

            <TableRow sx={{ '& td': { fontWeight: 700, color: 'text.primary', borderTop: 2, borderColor: 'divider' } }}>
              <TableCell colSpan={span(0, particularsAt + 1)}>Total</TableCell>
              {cols.slice(particularsAt + 1).map((c) => (
                <TableCell key={c.key} align={c.amount ? 'right' : 'left'} sx={numeric}>
                  {c.key === 'debit' ? formatValue(section.debit, unit) : c.key === 'credit' ? formatValue(section.credit, unit) : ''}
                </TableCell>
              ))}
            </TableRow>
            {balanceLine(report.type === 'outstanding' ? 'Total pending' : 'Closing balance', section.closing, { date: report.period?.to })}
          </TableBody>
        </Table>
      </TableContainer>
    </Card>
  );
}

/** Summary of several accounts (one row each, click to open its detailed ledger) or of one account by month. */
function SummaryTable({ report, onOpenAccount }) {
  const multi = isMultiSection(report);
  const unit = report.unit;
  const names = report.columns ?? {};
  const outstanding = report.type === 'outstanding';
  const lines = multi
    ? report.sections
    : (report.sections[0]?.periods ?? []).map((p) => ({ ...p, key: p.month, name: formatMonth(p.month) }));
  const t = report.totals;
  const head = [
    { key: 'name', label: multi ? (report.partyKind === 'product' ? 'Product' : 'Account') : 'Month' },
    { key: 'opening', label: outstanding ? 'Opening dues' : 'Opening', amount: true },
    { key: 'debit', label: names.debit ?? 'Debit', amount: true },
    { key: 'credit', label: names.credit ?? 'Credit', amount: true },
    { key: 'closing', label: outstanding ? 'Pending' : 'Closing', amount: true },
    ...(outstanding ? AGING_COLUMNS.map((a) => ({ ...a, amount: true, aging: true })) : []),
    { key: 'count', label: 'Entries', amount: true },
  ];
  const value = (line, c) => {
    if (c.key === 'name') {
      return (
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>{line.name}</Typography>
          {line.subtitle && <Typography variant="caption" color="text.secondary">{line.subtitle}</Typography>}
        </Box>
      );
    }
    if (c.key === 'count') return line.count ?? '';
    if (c.aging) return formatValue(line.aging?.[c.key] ?? 0, unit, { blankZero: true }) || '–';
    if (c.key === 'opening' || c.key === 'closing') return formatBalance(line[c.key], unit);
    return formatValue(line[c.key], unit);
  };
  const totals = {
    name: 'Total',
    opening: multi ? t.opening : lines[0]?.opening ?? t.opening,
    debit: t.debit,
    credit: t.credit,
    closing: t.closing,
    count: lines.reduce((s, l) => s + (l.count ?? 0), 0),
    aging: report.aging,
  };

  if (!lines.length) {
    return (
      <Card>
        <EmptyState title="No entries in this period" description="Try a longer period or remove some filters." />
      </Card>
    );
  }

  return (
    <Card>
      <TableContainer>
        <Table size="small" sx={{ minWidth: outstanding ? 1000 : 720 }} aria-label={`${report.title} summary`}>
          <TableHead>
            <TableRow>
              {head.map((c) => <TableCell key={c.key} align={c.amount ? 'right' : 'left'} sx={{ whiteSpace: 'nowrap' }}>{c.label}</TableCell>)}
            </TableRow>
          </TableHead>
          <TableBody>
            {lines.map((line) => {
              const cells = head.map((c) => (
                <TableCell key={c.key} align={c.amount ? 'right' : 'left'} sx={c.amount ? numeric : undefined}>{value(line, c)}</TableCell>
              ));
              return multi && onOpenAccount ? (
                <ClickableRow key={line.key} onOpen={() => onOpenAccount(line.key)} label={`Open the detailed ledger of ${line.name}`}>{cells}</ClickableRow>
              ) : (
                <TableRow key={line.key}>{cells}</TableRow>
              );
            })}

            <TableRow sx={{ bgcolor: 'surface.muted', '& td': { fontWeight: 700, color: 'text.primary' } }}>
              {head.map((c) => (
                <TableCell key={c.key} align={c.amount ? 'right' : 'left'} sx={c.amount ? numeric : undefined}>
                  {c.key === 'name' ? 'Total' : value(totals, c)}
                </TableCell>
              ))}
            </TableRow>
          </TableBody>
        </Table>
      </TableContainer>
    </Card>
  );
}

export function LedgerReportView({ report, columns, onOpenAccount }) {
  const [sectionLimit, setSectionLimit] = useState(SECTIONS_STEP);
  if (report.view === 'summary') return <SummaryTable report={report} onOpenAccount={onOpenAccount} />;

  if (!report.sections.length) {
    return (
      <Card>
        <EmptyState title="No entries for this selection" description="Nothing matches the period and filters. Try a longer period or clear some filters." />
      </Card>
    );
  }
  const showName = isMultiSection(report) || Boolean(report.party);
  return (
    <>
      {report.sections.slice(0, sectionLimit).map((section) => (
        <DetailedSection key={section.key} section={section} report={report} columns={columns} showName={showName} />
      ))}
      {report.sections.length > sectionLimit && (
        <Box sx={{ textAlign: 'center' }}>
          <Button variant="outlined" onClick={() => setSectionLimit((n) => n + SECTIONS_STEP)}>
            Show more accounts ({report.sections.length - sectionLimit} left)
          </Button>
        </Box>
      )}
    </>
  );
}
