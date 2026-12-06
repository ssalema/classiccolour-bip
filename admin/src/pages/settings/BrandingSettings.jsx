import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useSnackbar } from 'notistack';
import { Box, Card, Typography } from '@mui/material';
import { ImageOff } from 'lucide-react';
import { settingsApi } from '../../api/services';
import { queryKeys } from '../../api/queryKeys';
import { getErrorMessage } from '../../utils/errors';
import { cardPadding } from '../../theme/theme';
import { SectionHeader } from '../../components/common/SectionHeader';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { ImagePickerBox } from '../../components/common/ImagePickerBox';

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

  const pickFile = (file) => {
    setProgress(0);
    upload.mutate(file);
  };

  return (
    <Card sx={{ p: cardPadding, display: 'flex', flexDirection: 'column' }}>
      <SectionHeader title={copy.title} subtitle={copy.description} />
      <ImagePickerBox
        src={currentUrl || copy.fallback}
        label={copy.title.toLowerCase()}
        accept={ACCEPT[asset]}
        formats={copy.formats}
        maxSize={MAX_SIZE}
        progress={upload.isPending ? Math.min(progress ?? 0, 99) : null}
        disabled={remove.isPending}
        badge={!currentUrl && (
          <>
            <ImageOff size={14} />
            <Typography variant="caption">Default (built-in)</Typography>
          </>
        )}
        onPick={pickFile}
        onRemove={currentUrl ? () => setConfirmRemove(true) : undefined}
        sx={{ height: asset === 'logo' ? 160 : 140, mb: 1 }}
      />
      <Typography variant="caption" color="text.secondary">
        {copy.hint} · {copy.formats} · max 2 MB · click the box to {currentUrl ? 'replace' : 'upload'}
      </Typography>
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

/** Favicon and logo. Each upload or removal is saved immediately. */
export function BrandingSettings({ settings }) {
  return (
    <Box sx={{ display: 'grid', gap: { xs: 2, sm: 2.5 }, gridTemplateColumns: { xs: '1fr', md: '2fr 3fr' }, alignItems: 'stretch' }}>
      <AssetCard asset="favicon" currentUrl={settings.favicon?.url} />
      <AssetCard asset="logo" currentUrl={settings.logo?.url} />
    </Box>
  );
}
