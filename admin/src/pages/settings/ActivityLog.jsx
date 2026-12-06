import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Box, Card, Chip, MenuItem, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import { History } from 'lucide-react';
import { auditApi } from '../../api/services';
import { queryKeys } from '../../api/queryKeys';
import { PERIODS, ROWS_PER_PAGE_OPTIONS } from '../../config/constants';
import { now } from '../../utils/appTime';
import { resolveDateRange } from '../../utils/dateRange';
import { getErrorMessage } from '../../utils/errors';
import { formatDateTime } from '../../utils/format';
import { cardPadding } from '../../theme/theme';
import { SectionHeader } from '../../components/common/SectionHeader';
import { SearchField } from '../../components/common/SearchField';
import { DateFilterBar } from '../../components/common/DateFilterBar';
import { PaginationBar } from '../../components/common/PaginationBar';
import { EmptyState, ErrorState, TableMessageRow, TableSkeletonRows } from '../../components/common/TableStates';

const ENTITIES = [
  { value: 'all', label: 'All records' },
  { value: 'Bill', label: 'Bills' },
  { value: 'Customer', label: 'Customers' },
  { value: 'Purchase', label: 'Purchases' },
  { value: 'Company', label: 'Companies' },
  { value: 'Product', label: 'Products & stock' },
  { value: 'Setting', label: 'Settings' },
  { value: 'User', label: 'Users' },
];

/** Colour by what happened: money/stock movements stand out from routine edits. */
function actionTone(action = '') {
  if (/cancel|delete|void|refund/.test(action)) return 'error';
  if (/create|payment|apply_advance/.test(action)) return 'success';
  if (/stock|adjust/.test(action)) return 'warning';
  return 'default';
}

const actionLabel = (action = '') =>
  action
    .split('.')
    .map((part) => part.replace(/_/g, ' '))
    .join(' · ');

/** Who changed money, stock, settings or users, and when. */
export function ActivityLog() {
  const [search, setSearch] = useState('');
  const [entity, setEntity] = useState('all');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(ROWS_PER_PAGE_OPTIONS[1]);
  const [period, setPeriod] = useState({
    period: PERIODS.ALL,
    month: now().format('YYYY-MM'),
    year: String(now().year()),
    from: '',
    to: '',
  });

  const range = useMemo(() => resolveDateRange(period), [period]);
  const params = { page, limit, search, entity, from: range.from, to: range.to };

  const { data, isLoading, isFetching, isError, error, refetch } = useQuery({
    queryKey: queryKeys.audit(params),
    queryFn: () => auditApi.list(params),
    placeholderData: (prev) => prev,
  });
  const rows = data?.data ?? [];
  const total = data?.meta?.total ?? 0;
  const columns = 5;

  const changeFilter = (fn) => (value) => {
    fn(value);
    setPage(1);
  };

  return (
    <Card>
      <Box sx={{ p: cardPadding }}>
        <SectionHeader title="Activity log" subtitle="Every bill, payment, purchase, stock and settings change, with who made it." />
        <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
          <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', flex: '1 1 420px' }}>
            <SearchField value={search} onSearch={changeFilter(setSearch)} placeholder="Search number, name, user…" sx={{ flex: '1 1 220px', maxWidth: { sm: 320 } }} />
            <TextField select value={entity} onChange={(e) => changeFilter(setEntity)(e.target.value)} sx={{ width: { xs: '100%', sm: 190 } }} aria-label="Record type">
              {ENTITIES.map((e) => (
                <MenuItem key={e.value} value={e.value}>{e.label}</MenuItem>
              ))}
            </TextField>
          </Box>
          <DateFilterBar value={period} onChange={(changes) => { setPeriod((p) => ({ ...p, ...changes })); setPage(1); }} />
        </Box>
      </Box>
      <TableContainer sx={{ opacity: isFetching && !isLoading ? 0.6 : 1, transition: 'opacity .15s' }}>
        <Table sx={{ minWidth: 820 }}>
          <TableHead>
            <TableRow>
              <TableCell>When</TableCell>
              <TableCell>User</TableCell>
              <TableCell>Action</TableCell>
              <TableCell>Record</TableCell>
              <TableCell>Details</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {isLoading ? (
              <TableSkeletonRows rows={8} columns={columns} />
            ) : isError ? (
              <TableMessageRow columns={columns}>
                <ErrorState message={getErrorMessage(error)} onRetry={refetch} />
              </TableMessageRow>
            ) : rows.length === 0 ? (
              <TableMessageRow columns={columns}>
                <EmptyState icon={History} title="No activity found" description="Try a different search, record type or date range." />
              </TableMessageRow>
            ) : (
              rows.map((row) => (
                <TableRow key={row._id} hover>
                  <TableCell sx={{ whiteSpace: 'nowrap', color: 'text.secondary' }}>{formatDateTime(row.createdAt)}</TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap', fontWeight: 500 }}>{row.byName || 'System'}</TableCell>
                  <TableCell>
                    <Chip size="small" variant="outlined" color={actionTone(row.action)} label={actionLabel(row.action)} sx={{ textTransform: 'capitalize' }} />
                  </TableCell>
                  <TableCell>
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>{row.label || '—'}</Typography>
                    <Typography variant="caption" color="text.secondary">{row.entity}</Typography>
                  </TableCell>
                  <TableCell sx={{ maxWidth: 420 }}>
                    <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>{row.summary || '—'}</Typography>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </TableContainer>
      <PaginationBar
        page={page}
        limit={limit}
        total={total}
        disabled={isLoading}
        onPageChange={setPage}
        onLimitChange={(l) => { setLimit(l); setPage(1); }}
      />
    </Card>
  );
}
