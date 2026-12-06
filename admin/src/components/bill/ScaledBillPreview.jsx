import { useLayoutEffect, useRef, useState } from 'react';
import { Box } from '@mui/material';
import { shadow } from '../../theme/theme';
import { BillSheet } from './BillTemplate';
import { useBillBusiness } from './useBillBusiness';

const A5_WIDTH_PX = (148 / 25.4) * 96; // 148mm at 96 dpi

/** Renders the real A5 bill template scaled down to fit its container. */
export function ScaledBillPreview({ bill }) {
  const { business, logoUrl } = useBillBusiness();
  const containerRef = useRef(null);
  const pageRef = useRef(null);
  const [scale, setScale] = useState(0.8);
  const [height, setHeight] = useState(0);

  useLayoutEffect(() => {
    const container = containerRef.current;
    const page = pageRef.current;
    if (!container || !page) return undefined;
    const measure = () => {
      const next = Math.min(1.2, container.clientWidth / A5_WIDTH_PX);
      setScale(next);
      setHeight(page.offsetHeight * next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    observer.observe(page);
    return () => observer.disconnect();
  }, []);

  return (
    <Box ref={containerRef} sx={{ width: '100%', height, overflow: 'hidden', position: 'relative' }}>
      <Box
        ref={pageRef}
        sx={{
          width: '148mm',
          transform: `scale(${scale})`,
          transformOrigin: 'top left',
          position: 'absolute',
          top: 0,
          left: 0,
          boxShadow: shadow.page,
          display: 'grid',
          gap: '6mm',
          '& .bl-root': { display: 'grid', gap: '6mm', background: 'transparent' },
        }}
      >
        <BillSheet bill={bill} business={business} logoUrl={logoUrl} />
      </Box>
    </Box>
  );
}
