import { useEffect, useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation } from '@tanstack/react-query';
import { useSnackbar } from 'notistack';
import {
  Avatar, Box, Button, Card, CircularProgress, IconButton, InputAdornment, TextField, Tooltip, Typography,
} from '@mui/material';
import { Camera, Circle, CircleCheck, Eye, EyeOff, Trash2 } from 'lucide-react';
import { authApi } from '../../api/services';
import { useAuth } from '../../context/AuthContext';
import { applyServerErrors, getErrorMessage } from '../../utils/errors';
import { initials } from '../../utils/format';
import { cardPadding, radius } from '../../theme/theme';
import { SectionHeader } from '../../components/common/SectionHeader';
import { UnsavedChangesDialog } from '../../components/common/UnsavedChangesDialog';

const AVATAR_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const AVATAR_MAX_SIZE = 2 * 1024 * 1024;

const profileSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, 'Email is required')
    .max(254, 'Email is too long')
    .pipe(z.email('Enter a valid email address')),
  fullName: z.string().trim().min(1, 'User name is required').max(80, 'Name is too long'),
});

const passwordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: z
      .string()
      .min(8, 'At least 8 characters')
      .max(72, 'At most 72 characters')
      .regex(/[A-Za-z]/, 'Must contain a letter')
      .regex(/\d/, 'Must contain a number'),
    confirmPassword: z.string().min(1, 'Please confirm the new password'),
  })
  .refine((d) => d.newPassword === d.confirmPassword, { path: ['confirmPassword'], message: 'Passwords do not match' })
  .refine((d) => d.newPassword !== d.currentPassword, { path: ['newPassword'], message: 'Must differ from current password' });

const RULES = [
  { label: 'At least 8 characters', test: (v) => v.length >= 8 },
  { label: 'Contains a letter', test: (v) => /[A-Za-z]/.test(v) },
  { label: 'Contains a number', test: (v) => /\d/.test(v) },
];

const revokePreview = (p) => p?.preview && URL.revokeObjectURL(p.preview);

function PasswordField({ label, error, registration, autoComplete }) {
  const [visible, setVisible] = useState(false);
  return (
    <TextField
      label={label}
      type={visible ? 'text' : 'password'}
      autoComplete={autoComplete}
      error={Boolean(error)}
      helperText={error?.message}
      {...registration}
      slotProps={{
        input: {
          endAdornment: (
            <InputAdornment position="end">
              <IconButton onClick={() => setVisible((v) => !v)} edge="end" aria-label={visible ? 'Hide password' : 'Show password'}>
                {visible ? <EyeOff size={18} /> : <Eye size={18} />}
              </IconButton>
            </InputAdornment>
          ),
        },
      }}
    />
  );
}

/** Card footer for page forms: Discard (only once something changed) and the save action. */
function FormActions({ dirty, saving, onDiscard, saveLabel }) {
  return (
    <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1.5, mt: 'auto', pt: 2.5 }}>
      {dirty && (
        <Button color="inherit" onClick={onDiscard} disabled={saving}>
          Discard changes
        </Button>
      )}
      <Button
        type="submit"
        variant="contained"
        disabled={!dirty || saving}
        startIcon={saving ? <CircularProgress size={16} color="inherit" /> : null}
      >
        {saveLabel}
      </Button>
    </Box>
  );
}

/** Profile photo picker. Changes are staged (`pending`: null | { file, preview } | 'remove') and saved with the card. */
function AvatarField({ photo, username, pending, busy, progress, onPick, onRemove }) {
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
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 2.5, mb: 3 }}>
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
            width: 96,
            height: 96,
            flexShrink: 0,
            borderRadius: radius.round,
            cursor: busy ? 'default' : 'pointer',
            '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
            '&:hover .avatar-overlay': { opacity: busy ? 0 : 1 },
          }}
        >
          <Avatar src={shown || undefined} alt={username} sx={{ width: '100%', height: '100%', bgcolor: 'primary.main', fontSize: 32, fontWeight: 700 }}>
            {initials(username)}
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
                {progress !== null ? `${Math.min(progress, 99)}%` : '…'}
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

function ProfileCard({ onDirtyChange }) {
  const { user, applySession } = useAuth();
  const { enqueueSnackbar } = useSnackbar();
  const [pendingAvatar, setPendingAvatar] = useState(null);
  const [progress, setProgress] = useState(null);
  const pendingRef = useRef(null);
  pendingRef.current = pendingAvatar;

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isDirty },
  } = useForm({ resolver: zodResolver(profileSchema), defaultValues: { email: user?.email ?? '', fullName: user?.fullName ?? '' } });

  useEffect(() => {
    reset({ email: user?.email ?? '', fullName: user?.fullName ?? '' });
  }, [user?.email, user?.fullName, reset]);

  // Free the preview's object URL if the page is left with a photo still staged.
  useEffect(() => () => revokePreview(pendingRef.current), []);

  const stageAvatar = (next) =>
    setPendingAvatar((prev) => {
      revokePreview(prev);
      return next;
    });

  const hasChanges = isDirty || Boolean(pendingAvatar);

  useEffect(() => {
    onDirtyChange(hasChanges);
  }, [hasChanges, onDirtyChange]);

  // Steps run in order and each applies its result, so a later failure keeps earlier progress.
  const mutation = useMutation({
    mutationFn: async (values) => {
      if (isDirty) applySession((await authApi.updateProfile(values)).data);
      if (pendingAvatar === 'remove') {
        applySession((await authApi.removeAvatar()).data);
      } else if (pendingAvatar) {
        setProgress(0);
        applySession((await authApi.uploadAvatar(pendingAvatar.file, setProgress)).data);
      }
      stageAvatar(null);
    },
    onSuccess: () => enqueueSnackbar('Profile saved', { variant: 'success' }),
    onError: (error) => {
      if (!applyServerErrors(error, setError)) enqueueSnackbar(getErrorMessage(error, 'Could not save profile'), { variant: 'error' });
    },
    onSettled: () => setProgress(null),
  });

  const discard = () => {
    reset({ email: user?.email ?? '', fullName: user?.fullName ?? '' });
    stageAvatar(null);
  };

  const photo = user?.avatar?.url;

  return (
    <Card component="form" noValidate onSubmit={handleSubmit((v) => mutation.mutate(v))} sx={{ p: cardPadding, display: 'flex', flexDirection: 'column' }}>
      <SectionHeader
        title="Profile"
        subtitle="Your photo, the name shown on bills and the email you sign in with."
        sx={{ mb: 3 }}
      />
      <AvatarField
        photo={photo}
        username={user?.displayName || user?.username}
        pending={pendingAvatar}
        busy={mutation.isPending && Boolean(pendingAvatar)}
        progress={pendingAvatar === 'remove' ? null : progress}
        onPick={(file) => stageAvatar({ file, preview: URL.createObjectURL(file) })}
        // No saved photo: removing a picked one just un-stages it.
        onRemove={() => stageAvatar(pendingAvatar && pendingAvatar !== 'remove' && !photo ? null : 'remove')}
      />
      <Box sx={{ display: 'grid', gap: 2 }}>
        <TextField label="User name" autoComplete="name" required error={Boolean(errors.fullName)} helperText={errors.fullName?.message ?? 'Shown on bills and in the activity log'} {...register('fullName')} />
        <TextField label="Email" type="email" autoComplete="email" error={Boolean(errors.email)} helperText={errors.email?.message ?? 'Your login ID'} {...register('email')} />
      </Box>
      <FormActions dirty={hasChanges} saving={mutation.isPending} onDiscard={discard} saveLabel="Save profile" />
    </Card>
  );
}

function PasswordCard({ onDirtyChange }) {
  const { applySession } = useAuth();
  const { enqueueSnackbar } = useSnackbar();
  const {
    register,
    handleSubmit,
    reset,
    control,
    setError,
    formState: { errors, isDirty },
  } = useForm({ resolver: zodResolver(passwordSchema), defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' } });
  const newPassword = useWatch({ control, name: 'newPassword' }) ?? '';

  useEffect(() => {
    onDirtyChange(isDirty);
  }, [isDirty, onDirtyChange]);

  const mutation = useMutation({
    mutationFn: authApi.changePassword,
    onSuccess: (res) => {
      applySession(res.data);
      reset();
      enqueueSnackbar('Password changed. Other devices have been signed out.', { variant: 'success' });
    },
    onError: (error) => {
      if (!applyServerErrors(error, setError)) enqueueSnackbar(getErrorMessage(error), { variant: 'error' });
    },
  });

  return (
    <Card component="form" noValidate onSubmit={handleSubmit((v) => mutation.mutate(v))} sx={{ p: cardPadding, display: 'flex', flexDirection: 'column' }}>
      <SectionHeader title="Change password" subtitle="Changing your password signs you out on all other devices." sx={{ mb: 3 }} />

      <Box sx={{ display: 'grid', gap: 2 }}>
        <PasswordField label="Current password" autoComplete="current-password" error={errors.currentPassword} registration={register('currentPassword')} />
        <PasswordField label="New password" autoComplete="new-password" error={errors.newPassword} registration={register('newPassword')} />
        <PasswordField label="Confirm new password" autoComplete="new-password" error={errors.confirmPassword} registration={register('confirmPassword')} />
      </Box>

      <Box
        component="ul"
        sx={{ listStyle: 'none', p: 0, m: 0, mt: 1.5, display: 'flex', flexWrap: 'wrap', columnGap: 2.5, rowGap: 0.5 }}
        aria-label="Password requirements"
      >
        {RULES.map((rule) => {
          const ok = rule.test(newPassword);
          return (
            <Box component="li" key={rule.label} sx={{ display: 'flex', alignItems: 'center', gap: 1, color: ok ? 'success.main' : 'text.secondary', typography: 'body2' }}>
              {ok ? <CircleCheck size={16} /> : <Circle size={16} />}
              {rule.label}
            </Box>
          );
        })}
      </Box>

      <FormActions dirty={isDirty} saving={mutation.isPending} onDiscard={() => reset()} saveLabel="Update password" />
    </Card>
  );
}

export function ProfileSettings() {
  const [profileDirty, setProfileDirty] = useState(false);
  const [passwordDirty, setPasswordDirty] = useState(false);

  return (
    <Box sx={{ display: 'grid', gap: { xs: 2, sm: 2.5 }, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, alignItems: 'stretch' }}>
      <ProfileCard onDirtyChange={setProfileDirty} />
      <PasswordCard onDirtyChange={setPasswordDirty} />
      {/* One guard for both cards: the router allows a single navigation blocker at a time. */}
      <UnsavedChangesDialog
        when={profileDirty || passwordDirty}
        message="Your profile or password changes have not been saved. If you leave now, they will be lost."
      />
    </Box>
  );
}
