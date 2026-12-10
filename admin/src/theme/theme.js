import { createTheme, alpha } from '@mui/material/styles';

/** Classic Colour palette: navy for structure, teal for action and highlights. Flat colours only (no gradients). */
export const brand = {
  main: '#1E3A5F', // navy: primary actions, headings, active states
  dark: '#0F2A47', // deep navy: sidebar, login panel, printed bill bands
  light: '#3D5A80',
  // teal: credit/advance amounts, highlights. Dark enough to pass WCAG AA as text.
  teal: '#0D7C79',
  tealDark: '#0A6B69',
  tealLight: '#3FA9A6',
  ink: '#16212E',
  charcoal: '#16212E',
};

/** Radius scale. Use these strings in `sx`; bare numbers are multiplied by shape.borderRadius. */
export const radius = {
  xs: '3px', // tiny swatches (chart legend keys)
  sm: '6px', // chips, small badges
  md: '8px', // buttons, inputs, icon buttons, inner boxes
  lg: '10px', // nav items, icon badges, segmented controls
  xl: '14px', // cards, paper
  xxl: '16px', // dialogs
  pill: '999px',
  round: '50%',
};

/** Control heights: `md` lines up with small text fields and buttons, `sm` is for tables and footers. */
export const control = { sm: 34, md: 40 };

/** Avatar sizes. `sm` is the initials/photo avatar in table rows and the top bar. Spread into `sx`, then set bgcolor. */
export const avatarSize = {
  sm: { width: control.sm, height: control.sm, fontSize: 14, fontWeight: 700 },
};

/** Icon stroke widths: `badge` for 22–26px icons in tinted shapes, `hero` for 28px+ icons. */
export const iconStroke = { badge: 1.75, hero: 1.5 };

/** Card inner padding (content cards, toolbars above tables). */
export const cardPadding = { xs: 1.75, sm: 2 };

/** Foregrounds and fills on the dark brand surfaces (sidebar, login panel). */
export const onBrand = {
  text: '#FFFFFF',
  textStrong: alpha('#FFFFFF', 0.9),
  textMuted: alpha('#FFFFFF', 0.72),
  textSubtle: alpha('#FFFFFF', 0.55),
  hover: alpha('#FFFFFF', 0.08),
  divider: alpha('#FFFFFF', 0.1),
  placeholder: alpha('#FFFFFF', 0.12),
  selected: alpha('#FFFFFF', 0.14),
  selectedHover: alpha('#FFFFFF', 0.18),
};

/** Mobile 100vh includes the collapsing address bar; dvh tracks the visible area instead. */
export const fullViewportHeight = {
  minHeight: '100vh',
  '@supports (min-height: 100dvh)': { minHeight: '100dvh' },
};

/** Shadows used outside MUI's elevation scale. */
export const shadow = {
  floating: '0 8px 24px rgba(15, 42, 71, 0.14)',
  page: '0 1px 3px rgba(15, 42, 71, 0.08), 0 8px 24px rgba(15, 42, 71, 0.08)',
};

const fontFamily = '"Inter Variable", "Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

// Weights in use: 400 regular, 500 medium, 600 semibold, 700 bold.
export const theme = createTheme({
  palette: {
    mode: 'light',
    primary: { main: brand.main, dark: brand.dark, light: brand.light, contrastText: '#FFFFFF' },
    secondary: { main: brand.teal, dark: brand.tealDark, light: brand.tealLight, contrastText: '#FFFFFF' },
    // Status colours pass WCAG AA both as text and as chips with white text.
    success: { main: '#1B7E50' },
    warning: { main: '#9D620B' },
    error: { main: '#C8372D' },
    info: { main: '#2F6690', contrastText: '#FFFFFF' },
    background: { default: '#F4F7FA', paper: '#FFFFFF' },
    text: { primary: brand.ink, secondary: '#5A6878' },
    divider: '#E2E8EF',
    /** Neutral fills: subtle (table heads), muted (read-only fields), strong (selected hover). */
    surface: { subtle: '#F7F9FC', muted: '#EEF2F7', strong: '#E3E9F1' },
    /** Chart colours: navy primary series, teal secondary series. */
    chart: { bar: brand.main, bar2: brand.teal, grid: '#E6ECF2' },
    overlay: { scrim: alpha(brand.ink, 0.5), toolbar: alpha(brand.ink, 0.85) },
  },
  shape: { borderRadius: 10 },
  typography: {
    fontFamily,
    h3: { fontWeight: 700, letterSpacing: '-0.03em', lineHeight: 1.15 },
    h4: {
      fontWeight: 700,
      letterSpacing: '-0.02em',
      fontSize: '1.625rem',
      '@media (min-width:600px)': { fontSize: '1.875rem' },
    },
    h5: {
      fontWeight: 700,
      letterSpacing: '-0.01em',
      fontSize: '1.375rem',
      '@media (min-width:600px)': { fontSize: '1.625rem' },
    },
    h6: { fontWeight: 600 },
    subtitle1: { fontWeight: 600 },
    subtitle2: { fontWeight: 600 },
    button: { textTransform: 'none', fontWeight: 600 },
    overline: { fontSize: '0.75rem', fontWeight: 600, letterSpacing: '0.06em', lineHeight: 1.5 },
    /** KPI headline figure; shrinks at lg. */
    kpi: {
      fontSize: '1.375rem',
      fontWeight: 700,
      letterSpacing: '-0.02em',
      lineHeight: 1.25,
      fontVariantNumeric: 'tabular-nums',
      '@media (min-width:600px)': { fontSize: '1.5rem' },
      '@media (min-width:1200px)': { fontSize: '1.3125rem' },
      '@media (min-width:1536px)': { fontSize: '1.5625rem' },
    },
    /** Oversized status numerals (e.g. 404). */
    display: { fontSize: '4.5rem', fontWeight: 700, lineHeight: 1 },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        ':root': {
          '--safe-top': 'env(safe-area-inset-top, 0px)',
          '--safe-bottom': 'env(safe-area-inset-bottom, 0px)',
          '--safe-left': 'env(safe-area-inset-left, 0px)',
          '--safe-right': 'env(safe-area-inset-right, 0px)',
        },
        html: {
          // Stops iOS/Android inflating text in landscape or in an off-screen render host.
          WebkitTextSizeAdjust: '100%',
          textSizeAdjust: '100%',
        },
        body: {
          WebkitFontSmoothing: 'antialiased',
          // Grey flash on every tap on Android Chrome; MUI draws its own ripple.
          WebkitTapHighlightColor: 'transparent',
        },
        // Wide tables scroll sideways on phones; keep momentum scrolling on older iOS.
        '.MuiTableContainer-root': { WebkitOverflowScrolling: 'touch' },
        '::selection': { backgroundColor: alpha(brand.main, 0.18) },
        // No up/down spinner arrows on number fields anywhere: amounts and quantities are typed.
        'input[type=number]': { MozAppearance: 'textfield', appearance: 'textfield' },
        'input[type=number]::-webkit-outer-spin-button, input[type=number]::-webkit-inner-spin-button': {
          WebkitAppearance: 'none',
          margin: 0,
        },
      },
    },
    MuiTypography: {
      defaultProps: { variantMapping: { kpi: 'p', display: 'p' } },
    },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: { borderRadius: radius.md, paddingInline: 16 },
        sizeMedium: { minHeight: control.md },
        sizeSmall: { paddingInline: 12 },
      },
    },
    MuiIconButton: {
      styleOverrides: { root: { borderRadius: radius.md } },
    },
    MuiPaper: {
      styleOverrides: { rounded: { borderRadius: radius.xl } },
    },
    MuiCard: {
      defaultProps: { elevation: 0 },
      styleOverrides: {
        root: ({ theme: t }) => ({ border: `1px solid ${t.palette.divider}`, borderRadius: radius.xl }),
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: ({ theme: t }) => ({
          borderRadius: radius.md,
          backgroundColor: t.palette.background.paper,
          '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: alpha(brand.main, 0.5) },
        }),
        notchedOutline: ({ theme: t }) => ({ borderColor: t.palette.divider }),
        // Fixed-height text boxes (notes, address, reason) still scroll, but without a scrollbar.
        inputMultiline: {
          scrollbarWidth: 'none',
          '&::-webkit-scrollbar': { display: 'none' },
        },
      },
    },
    MuiTextField: { defaultProps: { size: 'small', fullWidth: true } },
    MuiSelect: { defaultProps: { size: 'small' } },
    MuiTableCell: {
      styleOverrides: {
        root: ({ theme: t }) => ({
          borderBottom: `1px solid ${t.palette.divider}`,
          paddingBlock: 12,
          // Phones keep the full table (it scrolls sideways); tighter cells fit more columns on screen.
          [t.breakpoints.down('sm')]: { paddingInline: 12, paddingBlock: 10, fontSize: '0.8125rem' },
        }),
        sizeSmall: ({ theme: t }) => ({ [t.breakpoints.down('sm')]: { paddingBlock: 8 } }),
        head: ({ theme: t }) => ({
          ...t.typography.overline,
          textTransform: 'uppercase',
          color: t.palette.text.secondary,
          backgroundColor: t.palette.surface.subtle,
          whiteSpace: 'nowrap',
        }),
      },
    },
    MuiTableRow: {
      styleOverrides: {
        root: {
          '&:last-child td': { borderBottom: 0 },
          '&.MuiTableRow-hover:hover': { backgroundColor: alpha(brand.main, 0.035) },
        },
      },
    },
    MuiDrawer: {
      styleOverrides: {
        paper: {
          paddingTop: 'var(--safe-top)',
          paddingBottom: 'var(--safe-bottom)',
          paddingLeft: 'var(--safe-left)',
        },
      },
    },
    MuiDialog: {
      styleOverrides: {
        // Phones: 16px gutters instead of 32px, so form dialogs get ~32px more width on a 360px screen.
        paper: ({ theme: t }) => ({
          borderRadius: radius.xxl,
          [t.breakpoints.down('sm')]: { margin: 16 },
        }),
        paperScrollPaper: ({ theme: t }) => ({ [t.breakpoints.down('sm')]: { maxHeight: 'calc(100% - 32px)' } }),
        paperFullWidth: ({ theme: t }) => ({ [t.breakpoints.down('sm')]: { width: 'calc(100% - 32px)' } }),
        // Keeps full-screen dialog content clear of the phone's status bar and home indicator.
        paperFullScreen: {
          paddingTop: 'var(--safe-top)',
          paddingBottom: 'var(--safe-bottom)',
          paddingLeft: 'var(--safe-left)',
          paddingRight: 'var(--safe-right)',
          borderRadius: 0,
        },
      },
    },
    MuiDialogTitle: {
      // Compact dialogs: no dead space under the title, after the last field or below the footer.
      styleOverrides: { root: { fontWeight: 700, fontSize: 18, paddingTop: 16, paddingBottom: 8 } },
    },
    MuiDialogContent: {
      styleOverrides: { root: { paddingBottom: 8 } },
    },
    MuiDialogActions: {
      styleOverrides: { root: { paddingInline: 24, paddingTop: 8, paddingBottom: 16 } },
    },
    MuiChip: {
      styleOverrides: { root: { fontWeight: 600, borderRadius: radius.sm } },
    },
    MuiTooltip: {
      defaultProps: { arrow: true },
      styleOverrides: { tooltip: { fontSize: 12, backgroundColor: brand.ink }, arrow: { color: brand.ink } },
    },
    MuiListItemButton: {
      styleOverrides: { root: { borderRadius: radius.lg } },
    },
    MuiSkeleton: {
      defaultProps: { animation: 'wave' },
    },
  },
});
