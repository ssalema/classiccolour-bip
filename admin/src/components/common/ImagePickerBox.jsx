import { useRef } from 'react';
import { useSnackbar } from 'notistack';
import { Box, CircularProgress, IconButton, Tooltip, Typography } from '@mui/material';
import { ArrowLeftRight, Image as ImageIcon, Trash2 } from 'lucide-react';
import { radius } from '../../theme/theme';

const TWO_MB = 2 * 1024 * 1024;

/**
 * Click-to-choose image box with a preview. Hovering (or, on touch screens, always) shows a small
 * toolbar to replace or remove the image. The file is checked here, then handed to `onPick(file)`;
 * saving is the parent's job. `progress` (0–100, or null) dims the box while an upload runs.
 */
export function ImagePickerBox({
  src,
  alt,
  label = 'image',
  accept = ['image/png', 'image/jpeg', 'image/webp'],
  formats = 'PNG, JPG or WEBP',
  maxSize = TWO_MB,
  emptyText = 'Click to upload an image',
  badge,
  progress = null,
  disabled = false,
  onPick,
  onRemove,
  sx,
}) {
  const inputRef = useRef(null);
  const { enqueueSnackbar } = useSnackbar();
  const busy = progress !== null;
  const locked = disabled || busy;

  const openPicker = () => !locked && inputRef.current?.click();

  const handleFile = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!accept.includes(file.type)) {
      enqueueSnackbar(`Use a ${formats} image`, { variant: 'warning' });
      return;
    }
    if (file.size > maxSize) {
      enqueueSnackbar(`File must be ${Math.round(maxSize / 1024 / 1024)} MB or smaller`, { variant: 'warning' });
      return;
    }
    onPick(file);
  };

  return (
    <Box
      role="button"
      tabIndex={locked ? -1 : 0}
      aria-label={src ? `Replace ${label}` : `Upload ${label}`}
      onClick={openPicker}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          openPicker();
        }
      }}
      sx={{
        position: 'relative',
        height: 140,
        borderRadius: radius.md,
        border: '1px solid',
        borderColor: 'divider',
        bgcolor: 'surface.subtle',
        overflow: 'hidden',
        cursor: locked ? 'default' : 'pointer',
        outline: 'none',
        transition: 'border-color .15s',
        '&:hover, &:focus-visible, &:focus-within': { borderColor: locked ? 'divider' : 'primary.main' },
        '&:hover .image-actions, &:focus-within .image-actions, &:focus-visible .image-actions': { opacity: 1, transform: 'translate(-50%, 0)' },
        // Touch screens have no hover, so keep the actions visible there.
        '@media (hover: none)': { '& .image-actions': { opacity: 1, transform: 'translate(-50%, 0)' } },
        ...sx,
      }}
    >
      <input ref={inputRef} type="file" hidden accept={accept.join(',')} onChange={handleFile} />

      {src ? (
        <Box
          component="img"
          src={src}
          alt={alt ?? `${label} preview`}
          sx={{ position: 'absolute', inset: 16, width: 'calc(100% - 32px)', height: 'calc(100% - 32px)', objectFit: 'contain', opacity: busy || disabled ? 0.45 : 1 }}
        />
      ) : (
        <Box sx={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 0.75, color: 'text.secondary', pb: 3 }}>
          <ImageIcon size={26} strokeWidth={1.6} />
          <Typography variant="caption">{emptyText}</Typography>
        </Box>
      )}

      {badge && (
        <Box sx={{ position: 'absolute', top: 8, left: 8, display: 'flex', alignItems: 'center', gap: 0.5, color: 'text.secondary' }}>
          {badge}
        </Box>
      )}

      {busy && (
        <Box sx={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', bgcolor: 'overlay.scrim' }}>
          <Box sx={{ textAlign: 'center', color: 'common.white' }}>
            <CircularProgress size={28} color="inherit" variant={progress > 0 && progress < 100 ? 'determinate' : 'indeterminate'} value={progress} />
            <Typography variant="caption" sx={{ display: 'block', mt: 0.75 }}>{progress < 100 ? `Uploading ${progress}%` : 'Processing…'}</Typography>
          </Box>
        </Box>
      )}

      {!locked && (
        <Box
          className="image-actions"
          onClick={(e) => e.stopPropagation()}
          sx={{
            position: 'absolute',
            bottom: 8,
            left: '50%',
            display: 'flex',
            gap: 0.25,
            p: 0.25,
            borderRadius: radius.pill,
            bgcolor: 'overlay.toolbar',
            opacity: 0,
            transform: 'translate(-50%, 4px)',
            transition: 'opacity .15s, transform .15s',
          }}
        >
          <Tooltip title={src ? 'Replace' : 'Upload'}>
            <IconButton size="small" aria-label={`${src ? 'Replace' : 'Upload'} ${label}`} onClick={openPicker} sx={{ color: 'common.white' }}>
              <ArrowLeftRight size={16} />
            </IconButton>
          </Tooltip>
          {src && onRemove && (
            <Tooltip title="Remove">
              <IconButton size="small" aria-label={`Remove ${label}`} onClick={onRemove} sx={{ color: 'error.light' }}>
                <Trash2 size={16} />
              </IconButton>
            </Tooltip>
          )}
        </Box>
      )}
    </Box>
  );
}
