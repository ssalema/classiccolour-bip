import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useSnackbar } from 'notistack';
import { Box, Button, Card, CircularProgress, LinearProgress, Typography } from '@mui/material';
import { ImageOff, ImageUp, Trash2 } from 'lucide-react';
import { settingsApi } from '../../api/services';
import { queryKeys } from '../../api/queryKeys';
import { getErrorMessage } from '../../utils/errors';
import { cardPadding, radius } from '../../theme/theme';
import { SectionHeader } from '../../components/common/SectionHeader';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';

const MAX_SIZE = 2 * 1024 * 1024;
const ACCEPT = {
  logo: ['image/png', 'image/jpeg', 'image/webp'],
  favicon: ['image/png', 'image/x-icon', 'image/vnd.microsoft.icon', 'image/webp'],
};

const COPY = {
  logo: {
    title: 'Logo',
    description: 'Printed at the top of bills and shown in the sidebar and login page.',
    hint: 'Transparent PNG, around 600×200px',
    formats: 'PNG, JPG or WEBP',
    fallback: '/logo.png',
  },
  favicon: {
    title: 'Favicon',
    description: 'Browser tab and home-screen icon.',
    hint: 'Square PNG, 64×64px or larger',
    formats: 'PNG, ICO or WEBP',
    fallback: '/favicon.png',
  },
};

function AssetCard({ asset, currentUrl }) {
  const copy = COPY[asset];
  const inputRef = useRef(null);
  const queryClient = useQueryClient();
  const { enqueueSnackbar } = useSnackbar();
  const [progress, setProgress] = useState(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.privateSettings });
    queryClient.invalidateQueries({ queryKey: queryKeys.settings });
  };

  const upload = useMutation({
    mutationFn: (file) => settingsApi.uploadAsset(asset, file, setProgress),
    onSuccess: (res) => {
      refresh();
      enqueueSnackbar(res.message || `${copy.title} updated`, { variant: 'success' });
    },
    onError: (error) => enqueueSnackbar(getErrorMessage(error, `Could not upload the ${copy.title.toLowerCase()}`), { variant: 'error' }),
    onSettled: () => setProgress(null),
  });

  const remove = useMutation({
    mutationFn: () => settingsApi.removeAsset(asset),
    onSuccess: (res) => {
      refresh();
      setConfirmRemove(false);
      enqueueSnackbar(res.message || `${copy.title} removed`, { variant: 'success' });
    },
    onError: (error) => enqueueSnackbar(getErrorMessage(error, `Could not remove the ${copy.title.toLowerCase()}`), { variant: 'error' }),
  });

  const handleFile = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!ACCEPT[asset].includes(file.type)) {
      enqueueSnackbar(`Use a ${copy.formats} image`, { variant: 'warning' });
      return;
    }
    if (file.size > MAX_SIZE) {
      enqueueSnackbar('File must be 2 MB or smaller', { variant: 'warning' });
      return;
    }
    setProgress(0);
    upload.mutate(file);
  };

  const busy = upload.isPending || remove.isPending;

  return (
    <Card sx={{ p: cardPadding, display: 'flex', flexDirection: 'column' }}>
      <SectionHeader title={copy.title} subtitle={copy.description} />
      <input ref={inputRef} type="file" hidden accept={ACCEPT[asset].join(',')} onChange={handleFile} />
      <Box
        sx={{
          position: 'relative',
          height: asset === 'logo' ? 140 : 120,
          borderRadius: radius.md,
          border: '1px dashed',
          borderColor: 'divider',
          bgcolor: 'surface.subtle',
          display: 'grid',
          placeItems: 'center',
          overflow: 'hidden',
          mb: 1,
        }}
      >
        <Box
          component="img"
          src={currentUrl || copy.fallback}
          alt={`${copy.title} preview`}
          sx={{ maxWidth: 'calc(100% - 32px)', maxHeight: 'calc(100% - 32px)', objectFit: 'contain', opacity: busy ? 0.4 : 1 }}
        />
        {!currentUrl && (
          <Box sx={{ position: 'absolute', top: 8, left: 8, display: 'flex', alignItems: 'center', gap: 0.5, color: 'text.secondary' }}>
            <ImageOff size={14} />
            <Typography variant="caption">Default (built-in)</Typography>
          </Box>
        )}
        {upload.isPending && (
          <Box sx={{ position: 'absolute', left: 16, right: 16, bottom: 12 }}>
            {/* Held at 99% until the server has stored the image. */}
            <LinearProgress variant="determinate" value={Math.min(progress ?? 0, 99)} color="secondary" />
          </Box>
        )}
      </Box>
      <Typography variant="caption" color="text.secondary" sx={{ mb: 2 }}>
        {copy.hint} · {copy.formats} · max 2 MB
      </Typography>
      <Box sx={{ display: 'flex', gap: 1.5, mt: 'auto', flexWrap: 'wrap' }}>
        <Button
          variant="outlined"
          startIcon={upload.isPending ? <CircularProgress size={16} color="inherit" /> : <ImageUp size={18} />}
          onClick={() => inputRef.current?.click()}
          disabled={busy}
        >
          {upload.isPending ? `Uploading… ${Math.min(progress ?? 0, 99)}%` : currentUrl ? 'Replace' : 'Upload'}
        </Button>
        {currentUrl && (
          <Button color="error" startIcon={<Trash2 size={18} />} onClick={() => setConfirmRemove(true)} disabled={busy}>
            Remove
          </Button>
        )}
      </Box>
      <ConfirmDialog
        open={confirmRemove}
        title={`Remove the ${copy.title.toLowerCase()}?`}
        message="The built-in Classic Colour image will be used instead."
        confirmLabel="Remove"
        loading={remove.isPending}
        onConfirm={() => remove.mutate()}
        onClose={() => setConfirmRemove(false)}
      />
    </Card>
  );
}

/** Logo and favicon. Each upload or removal is saved immediately. */
export function BrandingSettings({ settings }) {
  return (
    <Box sx={{ display: 'grid', gap: { xs: 2, sm: 2.5 }, gridTemplateColumns: { xs: '1fr', md: '3fr 2fr' }, alignItems: 'stretch' }}>
      <AssetCard asset="logo" currentUrl={settings.logo?.url} />
      <AssetCard asset="favicon" currentUrl={settings.favicon?.url} />
    </Box>
  );
}
