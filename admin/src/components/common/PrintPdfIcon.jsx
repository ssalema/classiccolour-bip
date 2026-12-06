/**
 * Printer with a sheet carrying a download arrow: one icon for the combined Download PDF / Print menu.
 * Same drawing as the challan app's icon; takes `size` like a lucide icon and uses the current colour.
 */
export function PrintPdfIcon({ size = 24, ...rest }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" {...rest}>
      <g fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M7 8V4a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v4" />
        <path d="M7 16H4.5A1.5 1.5 0 0 1 3 14.5v-5A1.5 1.5 0 0 1 4.5 8h15A1.5 1.5 0 0 1 21 9.5v5a1.5 1.5 0 0 1-1.5 1.5H17" />
        <rect x="7" y="11" width="10" height="10" rx="1" />
        <path d="M12 13.5v4.5M10 16l2 2 2-2" />
      </g>
      <circle cx="18.6" cy="11" r="0.9" fill="currentColor" />
    </svg>
  );
}
