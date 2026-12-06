import { useRef } from 'react';
import { useSnackbar } from 'notistack';
import { Avatar, Box, IconButton, Tooltip, Typography } from '@mui/material';
import { Camera, Trash2 } from 'lucide-react';
import { initials } from '../../utils/format';
import { radius } from '../../theme/theme';

export const AVATAR_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
export const AVATAR_MAX_SIZE = 2 * 1024 * 1024;

export const revokeAvatarPreview = (p) => p?.preview && URL.revokeObjectURL(p.preview);

/**
 * Profile photo picker. Changes are staged (`pending`: null | { file, preview } | 'remove')
 * and saved by the parent form.
 */
export function AvatarField({ photo, username, pending, busy, progress, onPick, onRemove, size = 96, sx }) {
  const { enqueueSnackbar } = useSnackbar();
  const inputRef = useRef(null);
  const shown = pending === 'remove' ? null : pending?.preview || photo;

  const handleFile = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!AVATAR_TYPES.includes(file.type)) {
      enqueueSnackbar('Use a PNG, JPG or WEBP image', { variant: 'warning' });
      return;
    }
    if (file.size > AVATAR_MAX_SIZE) {
      enqueueSnackbar('File must be 2 MB or smaller', { variant: 'warning' });
      return;
    }
    onPick(file);
  };

  const openPicker = () => !busy && inputRef.current?.click();

  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 2.5, ...sx }}>
      <input ref={inputRef} type="file" hidden accept={AVATAR_TYPES.join(',')} onChange={handleFile} />
      <Tooltip title={shown ? 'Change photo' : 'Upload photo'} placement="top">
        <Box
          role="button"
          tabIndex={0}
          aria-label={shown ? 'Change profile photo' : 'Upload profile photo'}
          onClick={openPicker}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), openPicker())}
          sx={{
            position: 'relative',
            width: size,
            height: size,
            flexShrink: 0,
            borderRadius: radius.round,
            cursor: busy ? 'default' : 'pointer',
            '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
            '&:hover .avatar-overlay': { opacity: busy ? 0 : 1 },
          }}
        >
          <Avatar src={shown || undefined} alt={username} sx={{ width: '100%', height: '100%', bgcolor: 'primary.main', fontSize: size / 3, fontWeight: 700 }}>
            {initials(username || '?')}
          </Avatar>
          <Box
            className="avatar-overlay"
            sx={{
              position: 'absolute',
              inset: 0,
              borderRadius: radius.round,
              display: 'grid',
              placeItems: 'center',
              color: 'common.white',
              bgcolor: 'overlay.scrim',
              opacity: busy ? 1 : 0,
              transition: 'opacity .15s',
            }}
          >
            {busy ? (
              <Typography component="span" variant="h6" aria-live="polite" sx={{ fontWeight: 700, color: 'inherit' }}>
                {/* Hold at 99% until the server responds. */}
                {progress !== null && progress !== undefined ? `${Math.min(progress, 99)}%` : '…'}
              </Typography>
            ) : (
              <Camera size={24} />
            )}
          </Box>
          {shown && !busy && (
            <IconButton
              size="small"
              color="error"
              aria-label="Remove profile photo"
              onClick={(e) => {
                e.stopPropagation();
                onRemove();
              }}
              sx={{
                position: 'absolute',
                bottom: -4,
                left: '50%',
                transform: 'translateX(-50%)',
                bgcolor: 'background.paper',
                border: '1px solid',
                borderColor: 'divider',
                '&:hover': { bgcolor: 'background.paper' },
              }}
            >
              <Trash2 size={16} />
            </IconButton>
          )}
        </Box>
      </Tooltip>
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="subtitle2">Profile photo</Typography>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
          PNG, JPG or WEBP · max 2 MB
        </Typography>
        {pending && (
          <Typography variant="caption" color="warning.main" sx={{ display: 'block', fontWeight: 600 }}>
            {pending === 'remove' ? 'Photo will be removed when you save' : 'New photo will be used when you save'}
          </Typography>
        )}
      </Box>
    </Box>
  );
}
