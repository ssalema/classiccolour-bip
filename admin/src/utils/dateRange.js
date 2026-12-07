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
