import { PERIODS } from '../config/constants';
import { appWall, now } from './appTime';

// Converts a period filter to an ISO date range in the app timezone.
// Month "YYYY-MM", year "YYYY", custom "YYYY-MM-DD".
export function resolveDateRange({ period, month, year, from, to }) {
  switch (period) {
    case PERIODS.MONTHLY: {
      const m = appWall(`${month}-01`);
      const base = m.isValid() ? m : now();
      return { from: base.startOf('month').toISOString(), to: base.endOf('month').toISOString() };
    }
    case PERIODS.YEARLY: {
      const y = Number(year) || now().year();
      const base = now().year(y);
      return { from: base.startOf('year').toISOString(), to: base.endOf('year').toISOString() };
    }
    case PERIODS.CUSTOM: {
      const f = from ? appWall(from) : null;
      const t = to ? appWall(to) : null;
      return {
        from: f?.isValid() ? f.startOf('day').toISOString() : undefined,
        to: t?.isValid() ? t.endOf('day').toISOString() : undefined,
      };
    }
    default:
      return { from: undefined, to: undefined };
  }
}

export function describePeriod({ period, month, year, from, to }) {
  switch (period) {
    case PERIODS.MONTHLY:
      return appWall(`${month}-01`).format('MMMM YYYY');
    case PERIODS.YEARLY:
      return `Year ${year}`;
    case PERIODS.CUSTOM:
      if (from && to) return `${appWall(from).format('DD MMM YYYY')} – ${appWall(to).format('DD MMM YYYY')}`;
      if (from) return `From ${appWall(from).format('DD MMM YYYY')}`;
      if (to) return `Until ${appWall(to).format('DD MMM YYYY')}`;
      return 'Custom range';
    default:
      return 'All time';
  }
}

const REPORT_DATE = 'DD MMM YYYY';

// Client report period: date range plus label for the report and file name.
// Here "Yearly" is the financial year (1 April to 31 March).
export function describeReportPeriod({ period, month, year, from, to }) {
  switch (period) {
    case PERIODS.MONTHLY: {
      const m = appWall(`${month}-01`);
      const base = m.isValid() ? m : now();
      return { from: base.startOf('month').toISOString(), to: base.endOf('month').toISOString(), label: base.format('MMMM YYYY') };
    }
    case PERIODS.YEARLY: {
      const y = Number(year) || now().year();
      const start = appWall(`${y}-04-01`).startOf('day');
      const end = appWall(`${y + 1}-03-31`).endOf('day');
      return { from: start.toISOString(), to: end.toISOString(), label: `${start.format(REPORT_DATE)} to ${end.format(REPORT_DATE)}` };
    }
    case PERIODS.CUSTOM: {
      const f = from ? appWall(from) : null;
      const t = to ? appWall(to) : null;
      const fromOk = f?.isValid();
      const toOk = t?.isValid();
      let label = 'All Time';
      if (fromOk && toOk) label = `${f.format(REPORT_DATE)} to ${t.format(REPORT_DATE)}`;
      else if (fromOk) label = `From ${f.format(REPORT_DATE)}`;
      else if (toOk) label = `Up to ${t.format(REPORT_DATE)}`;
      return {
        from: fromOk ? f.startOf('day').toISOString() : undefined,
        to: toOk ? t.endOf('day').toISOString() : undefined,
        label,
      };
    }
    default:
      return { from: undefined, to: undefined, label: 'All Time' };
  }
}
