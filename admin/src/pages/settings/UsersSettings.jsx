import { useEffect, useMemo, useRef, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSnackbar } from 'notistack';
import {
  Avatar, Box, Button, Card, Chip, Dialog, DialogContent, DialogTitle, FormControlLabel, IconButton, InputAdornment,
  Switch, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Tooltip, Typography,
} from '@mui/material';
import { Circle, CircleCheck, CircleX, Eye, EyeOff, KeyRound, Pencil, Trash2, UserPlus, Users } from 'lucide-react';
import { userApi } from '../../api/services';
import { queryKeys } from '../../api/queryKeys';
import { useAuth } from '../../context/AuthContext';
import { applyServerErrors, getErrorMessage } from '../../utils/errors';
import { formatDate, formatDateTime, formatRelativeTime, initials } from '../../utils/format';
import { avatarSize, cardPadding } from '../../theme/theme';
import { thumbnailUrl } from '../../utils/cloudinary';
import { weaknessOf } from '../../utils/weakPassword';
import { SectionHeader } from '../../components/common/SectionHeader';
import { ActionIconButton, RowActions } from '../../components/common/ActionIconButton';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { DialogCloseButton } from '../../components/common/DialogCloseButton';
import { DialogFooter } from '../../components/common/DialogFooter';
import { AvatarField, revokeAvatarPreview } from '../../components/common/AvatarField';
import { EmptyState, ErrorState, TableMessageRow, TableSkeletonRows } from '../../components/common/TableStates';

const email = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, 'Email is required')
  .max(254, 'Email is too long')
  .pipe(z.email('Enter a valid email address'));
const fullName = z.string().trim().min(1, 'User name is required').max(80, 'Name is too long');
// Mirrors the server rule (server/src/modules/auth/auth.validation.js).
const password = z
  .string()
  .min(8, 'At least 8 characters')
  .max(72, 'At most 72 characters')
  .regex(/[a-z]/, 'Must contain a lowercase letter')
  .regex(/[A-Z]/, 'Must contain an uppercase letter')
  .regex(/\d/, 'Must contain a number')
  .superRefine((v, ctx) => {
    const weak = weaknessOf(v);
    if (weak) ctx.addIssue({ code: 'custom', message: weak.message });
  });

/** Adds the "contains the name or email" check, which needs the account's own details. */
const notPersonal = (accountOf) => (d, ctx) => {
  const weak = weaknessOf(d.password, accountOf(d));
  if (weak) ctx.addIssue({ code: 'custom', path: ['password'], message: weak.message });
};

const createSchema = z
  .object({ email, fullName, password, confirmPassword: z.string().min(1, 'Please confirm the password') })
  .refine((d) => d.password === d.confirmPassword, { path: ['confirmPassword'], message: 'Passwords do not match' })
  .superRefine(notPersonal((d) => ({ email: d.email, name: d.fullName })));
const editSchema = z.object({ email, fullName, isActive: z.boolean() });

/** What a person signs in with; older accounts without an email still use their username. */
const loginIdOf = (u) => u?.email || u?.username || '';
/** The account is whoever's password is being reset, so its name and email are ruled out too. */
const resetSchemaFor = (user) =>
  z
    .object({
      currentPassword: z.string().min(1, 'Enter your current password'),
      password,
      confirmPassword: z.string().min(1, 'Please confirm the password'),
    })
    .refine((d) => d.password === d.confirmPassword, { path: ['confirmPassword'], message: 'Passwords do not match' })
    .superRefine(notPersonal(() => ({ email: user?.email, name: user?.fullName })));

const PASSWORD_RULES = [
  { label: 'At least 8 characters', test: (v) => v.length >= 8 },
  { label: 'At least one lowercase letter', test: (v) => /[a-z]/.test(v) },
  { label: 'At least one uppercase letter', test: (v) => /[A-Z]/.test(v) },
  { label: 'At least one number', test: (v) => /\d/.test(v) },
];

function RuleItem({ ok, failed, children }) {
  return (
    <Box
      component="li"
      sx={{ display: 'flex', alignItems: 'center', gap: 1, typography: 'body2', color: ok ? 'success.main' : failed ? 'error.main' : 'text.secondary' }}
    >
      {ok ? <CircleCheck size={16} /> : failed ? <CircleX size={16} /> : <Circle size={16} />}
      {children}
    </Box>
  );
}

/**
 * Live checklist of the password rules; each turns green once the typed value meets it. The last row
 * turns red with the reason when the password is guessable, and green only once it is long enough to judge.
 * `account` is the email and name the password must not contain.
 */
function PasswordRules({ value = '', account }) {
  const weak = weaknessOf(value, account);
  return (
    <Box
      component="ul"
      aria-label="Password requirements"
      aria-live="polite"
      sx={{ gridColumn: '1 / -1', listStyle: 'none', p: 0, m: 0, display: 'flex', flexWrap: 'wrap', columnGap: 2.5, rowGap: 0.5 }}
    >
      {PASSWORD_RULES.map((rule) => (
        <RuleItem key={rule.label} ok={rule.test(value)}>
          {rule.label}
        </RuleItem>
      ))}
      <RuleItem ok={!weak && value.length >= 8} failed={Boolean(weak)}>
        {weak ? weak.short : 'Not easy to guess'}
      </RuleItem>
    </Box>
  );
}

function PasswordInput({ label, registration, error, autoComplete = 'new-password' }) {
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

function useUserMutation(fn, { onDone, setError } = {}) {
  const queryClient = useQueryClient();
  const { enqueueSnackbar } = useSnackbar();
  return useMutation({
    mutationFn: fn,
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.users });
      enqueueSnackbar(res?.message || 'Saved', { variant: 'success' });
      onDone?.(res);
    },
    onError: (error) => {
      if (!(setError && applyServerErrors(error, setError))) enqueueSnackbar(getErrorMessage(error), { variant: 'error' });
    },
  });
}

function UserFormDialog({ open, user, isSelf, onClose }) {
  const editing = Boolean(user);
  const { applySession } = useAuth();
  const { enqueueSnackbar } = useSnackbar();
  const [pendingAvatar, setPendingAvatar] = useState(null);
  const [progress, setProgress] = useState(null);
  const pendingRef = useRef(null);
  pendingRef.current = pendingAvatar;
  const { register, control, handleSubmit, reset, setError, formState: { errors } } = useForm({
    resolver: zodResolver(editing ? editSchema : createSchema),
  });

  const stageAvatar = (next) =>
    setPendingAvatar((prev) => {
      revokeAvatarPreview(prev);
      return next;
    });

  useEffect(() => {
    if (!open) return;
    reset(
      editing
        ? { email: user.email ?? '', fullName: user.fullName ?? '', isActive: user.isActive }
        : { email: '', fullName: '', password: '', confirmPassword: '' },
    );
    stageAvatar(null);
  }, [open, user, editing, reset]);

  // Free the preview's object URL if the dialog unmounts with a photo still staged.
  useEffect(() => () => revokeAvatarPreview(pendingRef.current), []);

  const fullNameValue = useWatch({ control, name: 'fullName' });
  const emailValue = useWatch({ control, name: 'email' });
  const passwordValue = useWatch({ control, name: 'password' }) ?? '';
  const photo = user?.avatar?.url;

  const mutation = useUserMutation(
    async (values) => {
      let res;
      if (editing) {
        res = await userApi.update(user._id, values);
      } else {
        const { confirmPassword: _c, ...body } = values;
        res = await userApi.create(body);
      }
      const id = editing ? user._id : res.data?._id;
      if (pendingAvatar && id) {
        // The account is already saved: a failed photo is reported but does not keep the dialog open,
        // otherwise submitting again would try to create the same user twice.
        try {
          let photoRes;
          if (pendingAvatar === 'remove') {
            photoRes = await userApi.removeAvatar(id);
          } else {
            setProgress(0);
            photoRes = await userApi.uploadAvatar(id, pendingAvatar.file, setProgress);
          }
          if (isSelf) applySession({ user: photoRes.data?.user });
        } catch (error) {
          enqueueSnackbar(getErrorMessage(error, 'Could not save the profile photo'), { variant: 'warning' });
        } finally {
          setProgress(null);
        }
      }
      if (isSelf && res.data && !pendingAvatar) applySession({ user: res.data });
      return res;
    },
    { onDone: onClose, setError },
  );
  const avatarBusy = mutation.isPending && Boolean(pendingAvatar);

  return (
    <Dialog open={open} onClose={mutation.isPending ? undefined : onClose} maxWidth="sm" fullWidth component="form" noValidate onSubmit={handleSubmit((v) => mutation.mutate(v))}>
      <DialogTitle sx={{ pr: 7 }}>{editing ? `Edit ${user.fullName || loginIdOf(user)}` : 'Add user'}</DialogTitle>
      <DialogCloseButton onClose={onClose} disabled={mutation.isPending} />
      <DialogContent sx={{ display: 'grid', gap: 2, pt: '8px !important', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>
        <AvatarField
          photo={photo}
          username={fullNameValue || user?.displayName || user?.username}
          pending={pendingAvatar}
          busy={avatarBusy}
          progress={pendingAvatar === 'remove' ? null : progress}
          onPick={(file) => stageAvatar({ file, preview: URL.createObjectURL(file) })}
          // No saved photo: removing a picked one just un-stages it.
          onRemove={() => stageAvatar(pendingAvatar && pendingAvatar !== 'remove' && !photo ? null : 'remove')}
          size={80}
          sx={{ gridColumn: '1 / -1', mb: 1 }}
        />
        <TextField label="User name" autoComplete="off" required error={Boolean(errors.fullName)} helperText={errors.fullName?.message ?? 'Shown on bills'} {...register('fullName')} />
        <TextField
          label="Email"
          type="email"
          autoComplete="off"
          autoCapitalize="none"
          required
          error={Boolean(errors.email)}
          helperText={errors.email?.message ?? (editing && !user.email ? `Add one; until then they sign in as "${user.username}"` : 'Login ID, used to sign in')}
          {...register('email')}
        />
        {editing ? (
          <Controller
            name="isActive"
            control={control}
            render={({ field }) => (
              <Box sx={{ gridColumn: '1 / -1' }}>
                <FormControlLabel
                  control={<Switch color="secondary" checked={Boolean(field.value)} disabled={isSelf} onChange={(e) => field.onChange(e.target.checked)} />}
                  label="Active"
                />
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', ml: 6 }}>
                  {isSelf ? 'You cannot deactivate yourself.' : 'An inactive user cannot sign in and is signed out everywhere.'}
                </Typography>
              </Box>
            )}
          />
        ) : (
          <>
            <PasswordInput label="Password" registration={register('password')} error={errors.password} />
            <PasswordInput label="Confirm password" registration={register('confirmPassword')} error={errors.confirmPassword} />
            <PasswordRules value={passwordValue} account={{ email: emailValue, name: fullNameValue }} />
            <Typography variant="caption" color="text.secondary" sx={{ gridColumn: '1 / -1' }}>
              Share it privately; it can be changed later with Reset password.
            </Typography>
          </>
        )}
      </DialogContent>
      <DialogFooter submit confirmLabel={editing ? 'Save changes' : 'Add user'} loading={mutation.isPending} />
    </Dialog>
  );
}

function ResetPasswordDialog({ user, isSelf, onClose }) {
  const { applySession } = useAuth();
  const resetSchema = useMemo(() => resetSchemaFor(user), [user]);
  const { register, control, handleSubmit, reset, setError, formState: { errors } } = useForm({
    resolver: zodResolver(resetSchema),
    defaultValues: { currentPassword: '', password: '', confirmPassword: '' },
  });
  const newPassword = useWatch({ control, name: 'password' }) ?? '';
  useEffect(() => {
    if (user) reset({ currentPassword: '', password: '', confirmPassword: '' });
  }, [user, reset]);
  const mutation = useUserMutation((values) => userApi.resetPassword(user._id, values), {
    // Own password: the server keeps this session and sends a fresh access token for it.
    onDone: (res) => {
      if (res?.data?.accessToken) applySession(res.data);
      onClose();
    },
    setError,
  });

  return (
    <Dialog open={Boolean(user)} onClose={mutation.isPending ? undefined : onClose} maxWidth="xs" fullWidth component="form" noValidate onSubmit={handleSubmit((v) => mutation.mutate(v))}>
      <DialogTitle sx={{ pr: 7 }}>{isSelf ? 'Change your password' : 'Reset password'}</DialogTitle>
      <DialogCloseButton onClose={onClose} disabled={mutation.isPending} />
      <DialogContent sx={{ display: 'grid', gap: 2, pt: '8px !important' }}>
        <Typography variant="body2" color="text.secondary">
          {isSelf ? (
            <>Sets a new password for your account. You stay signed in here; other devices are signed out.</>
          ) : (
            <>Sets a new password for <b>{user?.fullName || loginIdOf(user)}</b> and signs them out on every device.</>
          )}
        </Typography>
        <PasswordInput
          label={isSelf ? 'Current password' : 'Your password'}
          autoComplete="current-password"
          registration={register('currentPassword')}
          error={errors.currentPassword}
        />
        <PasswordInput label="New password" registration={register('password')} error={errors.password} />
        <PasswordInput label="Confirm password" registration={register('confirmPassword')} error={errors.confirmPassword} />
        <PasswordRules value={newPassword} account={{ email: user?.email, name: user?.fullName }} />
      </DialogContent>
      <DialogFooter submit confirmLabel="Reset password" loading={mutation.isPending} />
    </Dialog>
  );
}

export function UsersSettings() {
  const { user: me } = useAuth();
  const [form, setForm] = useState(null); // { user } | { user: null } for new
  const [resetting, setResetting] = useState(null);
  const [deleting, setDeleting] = useState(null);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: queryKeys.users,
    queryFn: () => userApi.list().then((r) => r.data),
  });
  const users = data ?? [];
  const remove = useUserMutation((u) => userApi.remove(u._id), { onDone: () => setDeleting(null) });
  const columns = 5;

  return (
    <Card>
      <Box sx={{ p: cardPadding, pb: 0.5 }}>
        <SectionHeader
          title="Users"
          subtitle="Everyone who can sign in. Every active user has full access."
          sx={{ mb: 0, alignItems: 'center' }}
          action={
            <Button variant="contained" startIcon={<UserPlus size={18} />} onClick={() => setForm({ user: null })}>
              Add user
            </Button>
          }
        />
      </Box>
      <TableContainer>
        <Table sx={{ minWidth: 760 }}>
          <TableHead>
            <TableRow>
              <TableCell>User name</TableCell>
              <TableCell>Email</TableCell>
              <TableCell>Registered</TableCell>
              <TableCell>Status</TableCell>
              <TableCell align="right">Actions</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {isLoading ? (
              <TableSkeletonRows rows={3} columns={columns} />
            ) : isError ? (
              <TableMessageRow columns={columns}>
                <ErrorState message={getErrorMessage(error)} onRetry={refetch} />
              </TableMessageRow>
            ) : users.length === 0 ? (
              <TableMessageRow columns={columns}>
                <EmptyState icon={Users} title="No users yet" />
              </TableMessageRow>
            ) : (
              users.map((u) => {
                const isSelf = u._id === me?._id || u.username === me?.username;
                return (
                  <TableRow key={u._id} hover>
                    <TableCell>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                        <Avatar src={thumbnailUrl(u.avatar?.url, avatarSize.sm.width)} sx={{ ...avatarSize.sm, bgcolor: 'primary.main' }}>
                          {initials(u.fullName || '?')}
                        </Avatar>
                        <Box sx={{ minWidth: 0 }}>
                          <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
                            {u.fullName || (
                              <Tooltip title="No name saved yet. Click Edit to add one.">
                                <Box component="span" sx={{ color: 'text.secondary', fontStyle: 'italic', fontWeight: 400 }}>Name not set</Box>
                              </Tooltip>
                            )}
                            {isSelf && <Typography component="span" variant="caption" color="text.secondary"> (you)</Typography>}
                          </Typography>
                        </Box>
                      </Box>
                    </TableCell>
                    <TableCell>
                      {u.email ? (
                        <Typography variant="body2" noWrap>{u.email}</Typography>
                      ) : (
                        <Tooltip title={`No email yet. Signs in as "${u.username}" until one is added.`}>
                          <Typography variant="body2" color="text.secondary" sx={{ fontStyle: 'italic' }} noWrap>Not set</Typography>
                        </Tooltip>
                      )}
                    </TableCell>
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>
                      <Tooltip title={`Registered ${formatDateTime(u.createdAt)}`} placement="top-start">
                        <Typography variant="body2" sx={{ fontWeight: 500 }}>{formatDate(u.createdAt)}</Typography>
                      </Tooltip>
                      {(() => {
                        const seen = u.lastSeenAt || u.lastLoginAt;
                        return (
                          <Tooltip title={seen ? formatDateTime(seen) : ''} placement="bottom-start">
                            <Typography variant="caption" color="text.secondary">
                              {seen ? `Last seen ${formatRelativeTime(seen)}` : 'Never signed in'}
                            </Typography>
                          </Tooltip>
                        );
                      })()}
                    </TableCell>
                    <TableCell>
                      <Chip size="small" label={u.isActive ? 'Active' : 'Inactive'} color={u.isActive ? 'success' : 'default'} variant={u.isActive ? 'filled' : 'outlined'} />
                    </TableCell>
                    <TableCell align="right">
                      <RowActions>
                        <ActionIconButton title="Edit" onClick={() => setForm({ user: u })}>
                          <Pencil size={16} />
                        </ActionIconButton>
                        <ActionIconButton title="Reset password" onClick={() => setResetting(u)}>
                          <KeyRound size={16} />
                        </ActionIconButton>
                        <ActionIconButton title="Delete" color="error" disabled={isSelf} disabledReason="You cannot delete yourself" onClick={() => setDeleting(u)}>
                          <Trash2 size={16} />
                        </ActionIconButton>
                      </RowActions>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </TableContainer>

      <UserFormDialog
        open={Boolean(form)}
        user={form?.user ?? null}
        isSelf={Boolean(form?.user && (form.user._id === me?._id || form.user.username === me?.username))}
        onClose={() => setForm(null)}
      />
      <ResetPasswordDialog
        user={resetting}
        isSelf={Boolean(resetting && (resetting._id === me?._id || resetting.username === me?.username))}
        onClose={() => setResetting(null)}
      />
      <ConfirmDialog
        open={Boolean(deleting)}
        title={`Delete ${deleting?.fullName || loginIdOf(deleting)}?`}
        message="They will be signed out and can no longer sign in. Bills and records they created keep their name. To keep the account for later, edit it and turn off Active instead."
        confirmLabel="Delete user"
        loading={remove.isPending}
        onConfirm={() => remove.mutate(deleting)}
        onClose={() => setDeleting(null)}
      />
    </Card>
  );
}
