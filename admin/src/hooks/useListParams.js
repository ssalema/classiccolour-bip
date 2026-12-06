import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { PERIODS, ROWS_PER_PAGE_OPTIONS } from '../config/constants';

/** `status` default; any other value is passed through and checked by the page and the API. */
const STATUS_FILTER_ALL = 'all';
import { now } from '../utils/appTime';

const FILTER_KEYS = ['search', 'status', 'period', 'month', 'year', 'from', 'to'];

const positiveInt = (value, fallback) => {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

/** List state (search, pagination, period) kept in the URL so it survives refresh and can be shared. */
export function useListParams({ withPeriod = false, defaultPeriod = PERIODS.MONTHLY } = {}) {
  const [searchParams, setSearchParams] = useSearchParams();

  const state = useMemo(() => {
    const limit = positiveInt(searchParams.get('limit'), ROWS_PER_PAGE_OPTIONS[0]);
    const base = {
      search: searchParams.get('q') ?? '',
      page: positiveInt(searchParams.get('page'), 1),
      limit: ROWS_PER_PAGE_OPTIONS.includes(limit) ? limit : ROWS_PER_PAGE_OPTIONS[0],
    };
    if (!withPeriod) return { ...base, isFiltered: Boolean(base.search) };

    const currentMonth = now().format('YYYY-MM');
    const currentYear = String(now().year());
    const period = Object.values(PERIODS).includes(searchParams.get('period')) ? searchParams.get('period') : defaultPeriod;
    const month = /^\d{4}-\d{2}$/.test(searchParams.get('month') ?? '') ? searchParams.get('month') : currentMonth;
    const year = /^\d{4}$/.test(searchParams.get('year') ?? '') ? searchParams.get('year') : currentYear;
    const status = /^[a-z_]{1,20}$/.test(searchParams.get('status') ?? '') ? searchParams.get('status') : STATUS_FILTER_ALL;
    const from = searchParams.get('from') ?? '';
    const to = searchParams.get('to') ?? '';
    const isFiltered =
      Boolean(base.search || from || to) ||
      status !== STATUS_FILTER_ALL ||
      period !== defaultPeriod ||
      month !== currentMonth ||
      year !== currentYear;
    return { ...base, period, month, year, status, from, to, isFiltered };
  }, [searchParams, withPeriod, defaultPeriod]);

  const update = useCallback(
    (changes, { resetPage = true } = {}) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          const keyMap = { search: 'q' };
          for (const [key, value] of Object.entries(changes)) {
            const param = keyMap[key] ?? key;
            // Defaults stay out of the URL (e.g. status=all).
            if (value === '' || value === undefined || value === null || (param === 'status' && value === STATUS_FILTER_ALL)) next.delete(param);
            else next.set(param, String(value));
          }
          if (resetPage && !('page' in changes)) next.delete('page');
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const setters = useMemo(
    () => ({
      setSearch: (search) => update({ search }),
      setPage: (page) => update({ page }, { resetPage: false }),
      setLimit: (limit) => update({ limit }),
      setFilter: (changes) => update(changes),
      // Back to defaults; rows per page is a preference, so it is kept.
      resetFilters: () => update(Object.fromEntries(FILTER_KEYS.map((key) => [key, '']))),
    }),
    [update],
  );

  return { ...state, ...setters };
}
