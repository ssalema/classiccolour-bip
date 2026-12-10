import { useCallback, useMemo } from 'react';
import { Link as RouterLink, useSearchParams } from 'react-router';
import { Box, Button, Card, Divider, Skeleton, Typography, useMediaQuery, useTheme } from '@mui/material';
import { ChevronRight } from 'lucide-react';
import { Swiper, SwiperSlide } from 'swiper/react';
import { FreeMode } from 'swiper/modules';
import 'swiper/css';
import 'swiper/css/free-mode';
import { PERIODS } from '../../config/constants';
import { now } from '../../utils/appTime';
import { StatCard, StatGrid } from '../../components/common/StatCard';
import { SectionHeader } from '../../components/common/SectionHeader';
import { PeriodStepper } from '../../components/common/PeriodStepper';
import { cardPadding, iconStroke, radius } from '../../theme/theme';

export const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Dashboard period (monthly / yearly / all / custom) kept in the URL, so a refresh or shared link keeps it. */
export function usePeriodParams(defaultPeriod = PERIODS.MONTHLY) {
  const [searchParams, setSearchParams] = useSearchParams();
  const value = useMemo(() => {
    const p = searchParams.get('period');
    const month = searchParams.get('month');
    const year = searchParams.get('year');
    return {
      period: Object.values(PERIODS).includes(p) ? p : defaultPeriod,
      month: /^\d{4}-\d{2}$/.test(month ?? '') ? month : now().format('YYYY-MM'),
      year: /^\d{4}$/.test(year ?? '') ? year : String(now().year()),
      from: searchParams.get('from') ?? '',
      to: searchParams.get('to') ?? '',
    };
  }, [searchParams, defaultPeriod]);

  const onChange = useCallback(
    (changes) =>
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(changes)) {
            if (v === '' || v === undefined || v === null || (k === 'period' && v === defaultPeriod)) next.delete(k);
            else next.set(k, String(v));
          }
          return next;
        },
        { replace: true },
      ),
    [setSearchParams, defaultPeriod],
  );

  return [value, onChange];
}

/** KPI cards: a swipeable strip on phones, the usual 4-column grid from sm up. */
export function KpiRow({ items, loading }) {
  const theme = useTheme();
  const isPhone = useMediaQuery(theme.breakpoints.down('sm'));
  if (isPhone) {
    return (
      // Swiper's wrapper is content-box and CssBaseline makes children inherit box-sizing, so the
      // card's height:100% would leave out its padding and border and get clipped. Restore border-box.
      <Box sx={{ mb: 2, mx: -2, '& .swiper': { px: 2 }, '& .swiper-slide': { boxSizing: 'border-box' } }}>
        <Swiper modules={[FreeMode]} freeMode slidesPerView={1.25} spaceBetween={12}>
          {items.map((item) => (
            <SwiperSlide key={item.label} style={{ height: 'auto' }}>
              <StatCard {...item} loading={loading} />
            </SwiperSlide>
          ))}
        </Swiper>
      </Box>
    );
  }
  return (
    <StatGrid>
      {items.map((item) => (
        <StatCard key={item.label} {...item} loading={loading} />
      ))}
    </StatGrid>
  );
}

/** "‹ 2026 ›" year stepper for the monthly chart. */
export function YearStepper({ year, onChange }) {
  return (
    <PeriodStepper
      label={String(year)}
      prevLabel="Previous year"
      nextLabel="Next year"
      onPrev={() => onChange(year - 1)}
      onNext={() => onChange(year + 1)}
      nextDisabled={year >= now().year()}
    />
  );
}

/**
 * Compact list card for dashboards. rows = [{ key, to?, primary, secondary?, end?, endSub? }].
 * `viewAll` = { to, label } adds a footer link.
 */
export function ListCard({ title, subtitle, rows, loading, empty = 'Nothing to show yet', viewAll, icon: Icon }) {
  return (
    <Card sx={{ p: cardPadding, height: '100%', display: 'flex', flexDirection: 'column' }}>
      <SectionHeader
        title={title}
        subtitle={subtitle}
        action={viewAll && (
          <Button component={RouterLink} to={viewAll.to} size="small" endIcon={<ChevronRight size={16} />}>
            {viewAll.label ?? 'View all'}
          </Button>
        )}
      />
      <Box sx={{ flexGrow: 1 }}>
        {loading &&
          Array.from({ length: 5 }, (_, i) => (
            <Box key={i} sx={{ display: 'flex', justifyContent: 'space-between', py: 1.25 }}>
              <Box><Skeleton width={150} /><Skeleton width={90} height={18} /></Box>
              <Skeleton width={70} />
            </Box>
          ))}
        {!loading && !rows.length && (
          <Box sx={{ py: 4, textAlign: 'center', color: 'text.secondary' }}>
            {Icon && <Icon size={28} strokeWidth={iconStroke.hero} />}
            <Typography variant="body2" sx={{ mt: 1 }}>{empty}</Typography>
          </Box>
        )}
        {!loading &&
          rows.map((row, i) => (
            <Box key={row.key}>
              {i > 0 && <Divider />}
              <Box
                component={row.to ? RouterLink : 'div'}
                to={row.to}
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 1.5,
                  py: 1.25,
                  px: 1,
                  mx: -1,
                  borderRadius: radius.md,
                  color: 'inherit',
                  textDecoration: 'none',
                  ...(row.to && { '&:hover': { bgcolor: 'action.hover' } }),
                }}
              >
                <Box sx={{ minWidth: 0 }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>{row.primary}</Typography>
                  {row.secondary && <Typography variant="caption" color="text.secondary" component="div" noWrap>{row.secondary}</Typography>}
                </Box>
                <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
                  {typeof row.end === 'string' ? (
                    <Typography variant="body2" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{row.end}</Typography>
                  ) : (
                    row.end
                  )}
                  {row.endSub && <Box sx={{ mt: 0.25 }}>{row.endSub}</Box>}
                </Box>
              </Box>
            </Box>
          ))}
      </Box>
    </Card>
  );
}

/** Two-column (lg) responsive grid used for chart and list rows. */
export function DashGrid({ children, columns = { xs: 'minmax(0,1fr)', lg: 'minmax(0,1.6fr) minmax(0,1fr)' } }) {
  return <Box sx={{ display: 'grid', gap: { xs: 1.5, sm: 2 }, gridTemplateColumns: columns, mb: { xs: 2, sm: 2.5 } }}>{children}</Box>;
}
