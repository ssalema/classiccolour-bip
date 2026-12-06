import { useLayoutEffect, useRef, useState } from 'react';
import {
  Box, Card, Skeleton, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, ToggleButton, ToggleButtonGroup, Tooltip,
  Typography, useTheme,
} from '@mui/material';
import { ChartColumn, ChartPie, TableProperties } from 'lucide-react';
import { cardPadding, control, radius } from '../../theme/theme';
import { SectionHeader } from '../common/SectionHeader';
import { formatCompactCurrency, formatCurrency, formatNumber } from '../../utils/format';

// Plain SVG charts with flat colours (no gradients); a chart library would add ~80 KB gzipped.
const MARGIN = { top: 10, right: 8, bottom: 26, left: 64 };
const BAR_RADIUS = 4;
const MIN_LABEL_BAND = 30;

/** Axis top and step for ~4 gridlines at round values (1, 2, 5 × 10ⁿ). */
function niceScale(max) {
  if (!(max > 0)) return { top: 1000, step: 250 };
  const rough = max / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const r = rough / magnitude;
  const step = (r > 5 ? 10 : r > 2 ? 5 : r > 1 ? 2 : 1) * magnitude;
  return { top: Math.ceil(max / step) * step, step };
}

function barPath(x, y, w, h) {
  const r = Math.min(BAR_RADIUS, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

function useWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

/** Resolves a series colour: a palette path like 'primary.main' / 'chart.bar2' or a raw colour. */
const colorOf = (palette, color) => color.split('.').reduce((o, k) => o?.[k], palette) ?? color;

/**
 * Grouped bar chart.
 * points = [{ label, [series.key]: number, ... }], series = [{ key, label, color }]
 */
export function BarChart({ title, points, series, height = 280, format = formatCurrency }) {
  const { palette, typography } = useTheme();
  const [ref, width] = useWidth();
  const [active, setActive] = useState(null);

  const plotW = Math.max(0, width - MARGIN.left - MARGIN.right);
  const plotH = height - MARGIN.top - MARGIN.bottom;
  const { top, step } = niceScale(Math.max(0, ...points.flatMap((p) => series.map((s) => p[s.key] ?? 0))));
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const yOf = (v) => MARGIN.top + plotH - (v / top) * plotH;
  const band = points.length ? plotW / points.length : 0;
  const groupW = band * (points.length <= 3 ? 0.4 : 0.7);
  const barW = groupW / series.length;
  const labelEvery = band < MIN_LABEL_BAND ? 2 : 1;
  const text = { fontSize: typography.caption.fontSize, fill: palette.text.secondary, fontFamily: typography.fontFamily };
  const describe = (p) => `${p.label}: ${series.map((s) => `${s.label} ${format(p[s.key] ?? 0)}`).join(' · ')}`;

  return (
    <Box ref={ref} sx={{ flexGrow: 1, minHeight: height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={`${title} bar chart`} style={{ display: 'block' }}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={MARGIN.left} x2={MARGIN.left + plotW} y1={yOf(t)} y2={yOf(t)} stroke={t === 0 ? palette.divider : palette.chart.grid} strokeDasharray={t === 0 ? undefined : '4 4'} />
              <text x={MARGIN.left - 8} y={yOf(t)} textAnchor="end" dominantBaseline="middle" style={text}>
                {format === formatCurrency ? formatCompactCurrency(t) : formatNumber(t)}
              </text>
            </g>
          ))}
          {points.map((p, i) => {
            const x = MARGIN.left + i * band;
            return (
              <g key={p.label}>
                {series.map((s, si) => {
                  const v = p[s.key] ?? 0;
                  const h = Math.max(0, MARGIN.top + plotH - yOf(v));
                  return h > 0 ? (
                    <path
                      key={s.key}
                      d={barPath(x + (band - groupW) / 2 + si * barW + 1, yOf(v), Math.max(1, barW - 2), h)}
                      fill={colorOf(palette, s.color)}
                      opacity={active === null || active === i ? 1 : 0.5}
                      style={{ transition: 'opacity .15s' }}
                    />
                  ) : null;
                })}
                {i % labelEvery === 0 && (
                  <text x={x + band / 2} y={MARGIN.top + plotH + 18} textAnchor="middle" style={text}>
                    {p.label}
                  </text>
                )}
                <Tooltip title={describe(p)} placement="top" enterTouchDelay={0} leaveTouchDelay={3000}>
                  <rect x={x} y={MARGIN.top} width={band} height={plotH} fill="transparent" aria-label={describe(p)} onMouseEnter={() => setActive(i)} onMouseLeave={() => setActive(null)} />
                </Tooltip>
              </g>
            );
          })}
        </svg>
      )}
    </Box>
  );
}

/** Donut chart. slices = [{ label, value, color }]; `center` shows a figure in the hole. */
export function DonutChart({ slices, size = 180, thickness = 26, center, format = formatCurrency }) {
  const { palette } = useTheme();
  const total = slices.reduce((t, s) => t + (s.value > 0 ? s.value : 0), 0);
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  let offset = 0;

  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 3, flexWrap: 'wrap', justifyContent: 'center' }}>
      <Box sx={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
        <svg width={size} height={size} role="img" aria-label="Donut chart" style={{ transform: 'rotate(-90deg)' }}>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={palette.surface.muted} strokeWidth={thickness} />
          {total > 0 &&
            slices.map((s) => {
              if (!(s.value > 0)) return null;
              const len = (s.value / total) * c;
              const el = (
                <Tooltip key={s.label} title={`${s.label}: ${format(s.value)} (${Math.round((s.value / total) * 100)}%)`} enterTouchDelay={0}>
                  <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={colorOf(palette, s.color)} strokeWidth={thickness} strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset} />
                </Tooltip>
              );
              offset += len;
              return el;
            })}
        </svg>
        {center && (
          <Box sx={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', textAlign: 'center', px: 3 }}>
            <Box>{center}</Box>
          </Box>
        )}
      </Box>
      <Box sx={{ display: 'grid', gap: 1, minWidth: 160, flex: '1 1 160px' }}>
        {slices.map((s) => (
          <Box key={s.label} sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
            <Box sx={{ width: 10, height: 10, borderRadius: '3px', bgcolor: colorOf(palette, s.color), flexShrink: 0 }} />
            <Typography variant="body2" color="text.secondary" sx={{ flex: 1 }} noWrap>{s.label}</Typography>
            <Typography variant="body2" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{format(s.value)}</Typography>
          </Box>
        ))}
      </Box>
    </Box>
  );
}

/**
 * Card holding a chart with a Chart / Table toggle (the table shows the same rows).
 * columns = [{ key, label, format?, align? }] for the table; `chart` renders the chart view.
 */
export function ChartCard({ title, subtitle, loading, action, chart, rows = [], columns = [], height = 280, chartIcon = 'bar' }) {
  const [view, setView] = useState('chart');
  const ChartIcon = chartIcon === 'pie' ? ChartPie : ChartColumn;

  return (
    <Card sx={{ p: cardPadding, height: '100%', display: 'flex', flexDirection: 'column' }}>
      <SectionHeader
        title={title}
        subtitle={subtitle && (loading ? <Skeleton width={180} /> : subtitle)}
        action={
          <>
            {action}
            {columns.length > 0 && (
              <ToggleButtonGroup size="small" exclusive value={view} onChange={(_, v) => v && setView(v)} aria-label={`${title} view`} sx={{ '& .MuiToggleButton-root': { px: 1, height: control.md } }}>
                <ToggleButton value="chart" aria-label="Chart view"><ChartIcon size={18} /></ToggleButton>
                <ToggleButton value="table" aria-label="Table view"><TableProperties size={18} /></ToggleButton>
              </ToggleButtonGroup>
            )}
          </>
        }
      />
      {loading ? (
        <Skeleton variant="rounded" height={height} />
      ) : view === 'chart' || !columns.length ? (
        chart
      ) : (
        <TableContainer sx={{ maxHeight: height + 40, border: 1, borderColor: 'divider', borderRadius: radius.md }}>
          <Table size="small" stickyHeader aria-label={`${title} data`}>
            <TableHead>
              <TableRow>
                {columns.map((c) => (
                  <TableCell key={c.key} align={c.align ?? (c.format ? 'right' : 'left')}>{c.label}</TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((row, i) => (
                <TableRow key={row.label ?? i}>
                  {columns.map((c) => (
                    <TableCell key={c.key} align={c.align ?? (c.format ? 'right' : 'left')} sx={{ fontVariantNumeric: 'tabular-nums' }}>
                      {c.format ? c.format(row[c.key]) : row[c.key]}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Card>
  );
}
