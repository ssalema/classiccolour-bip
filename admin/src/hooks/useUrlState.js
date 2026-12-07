import { useCallback, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { PERIODS, ROWS_PER_PAGE_OPTIONS } from '../config/constants';
import { now } from '../utils/appTime';

/** List filters kept in the URL so they survive refresh and can be shared. */

/** One string query param restricted to `allowed` values; the default stays out of the URL. */
export function useQueryParam(name, allowed, fallback) {
  const [searchParams, setSearchParams] = useSearchParams();
  const raw = searchParams.get(name);
  const value = allowed.includes(raw) ? raw : fallback;
  const set = useCallback(
    (next) =>
      setSearchParams(
        (prev) => {
          const p = new URLSearchParams(prev);
          if (!next || next === fallback) p.delete(name);
          else p.set(name, next);
          p.delete('page');
          return p;
        },
        { replace: true },
      ),
    [name, fallback, setSearchParams],
  );
  return [value, set];
}

/** Free-form query param (ids, dates). */
export function useRawParam(name) {
  const [searchParams, setSearchParams] = useSearchParams();
  const value = searchParams.get(name) ?? '';
  const set = useCallback(
    (next) =>
      setSearchParams(
        (prev) => {
          const p = new URLSearchParams(prev);
          if (next) p.set(name, next);
          else p.delete(name);
          p.delete('page');
          return p;
        },
        { replace: true },
      ),
    [name, setSearchParams],
  );
  return [value, set];
}

/** Period filter (monthly | yearly | all | custom) kept in the URL, shaped for DateFilterBar. */
export function usePeriodParams(defaultPeriod = PERIODS.MONTHLY) {
  const [searchParams, setSearchParams] = useSearchParams();
  const value = useMemo(() => {
    const period = Object.values(PERIODS).includes(searchParams.get('period')) ? searchParams.get('period') : defaultPeriod;
    const month = /^\d{4}-\d{2}$/.test(searchParams.get('month') ?? '') ? searchParams.get('month') : now().format('YYYY-MM');
    const year = /^\d{4}$/.test(searchParams.get('year') ?? '') ? searchParams.get('year') : String(now().year());
    return { period, month, year, from: searchParams.get('from') ?? '', to: searchParams.get('to') ?? '' };
  }, [searchParams, defaultPeriod]);
  const onChange = useCallback(
    (changes) =>
      setSearchParams(
        (prev) => {
          const p = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(changes)) {
            if (v === '' || v === undefined || v === null || (k === 'period' && v === defaultPeriod)) p.delete(k);
            else p.set(k, String(v));
          }
          p.delete('page');
          return p;
        },
        { replace: true },
      ),
    [setSearchParams, defaultPeriod],
  );
  return [value, onChange];
}

const positiveInt = (v, fallback) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

/** Search, page and rows-per-page kept in the URL (q, page, limit). */
export function useListState(limits = ROWS_PER_PAGE_OPTIONS) {
  const [searchParams, setSearchParams] = useSearchParams();
  const limit = positiveInt(searchParams.get('limit'), limits[0]);
  const state = {
    search: searchParams.get('q') ?? '',
    page: positiveInt(searchParams.get('page'), 1),
    limit: limits.includes(limit) ? limit : limits[0],
  };
  const write = useCallback(
    (changes, resetPage = true) =>
      setSearchParams(
        (prev) => {
          const p = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(changes)) {
            if (v === '' || v === undefined || v === null) p.delete(k);
            else p.set(k, String(v));
          }
          if (resetPage && !('page' in changes)) p.delete('page');
          return p;
        },
        { replace: true },
      ),
    [setSearchParams],
  );
  return {
    ...state,
    setSearch: useCallback((q) => write({ q }), [write]),
    setPage: useCallback((page) => write({ page: page > 1 ? page : '' }, false), [write]),
    setLimit: useCallback((l) => write({ limit: l }), [write]),
  };
}

/** Keeps the page in range after deletes or filter changes. */
export function useClampPage(meta, page, setPage) {
  useEffect(() => {
    if (meta && meta.total > 0 && page > meta.totalPages) setPage(meta.totalPages);
  }, [meta, page, setPage]);
}
