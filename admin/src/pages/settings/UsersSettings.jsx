import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSnackbar } from 'notistack';
import {
  Avatar, Box, Button, Card, Chip, Dialog, DialogContent, DialogTitle, FormControlLabel, IconButton, InputAdornment,
  Switch, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Tooltip, Typography,
} from '@mui/material';
import { Eye, EyeOff, KeyRound, Pencil, Trash2, UserPlus, Users } from 'lucide-react';
import { userApi } from '../../api/services';
import { queryKeys } from '../../api/queryKeys';
import { useAuth } from '../../context/AuthContext';
import { applyServerErrors, getErrorMessage } from '../../utils/errors';
import { formatDate, formatDateTime, formatRelativeTime, initials } from '../../utils/format';
import { cardPadding } from '../../theme/theme';
import { SectionHeader } from '../../components/common/SectionHeader';
import { ActionIconButton, RowActions } from '../../components/common/ActionIconButton';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { DialogCloseButton } from '../../components/common/DialogCloseButton';
import { DialogFooter } from '../../components/common/DialogFooter';
import { EmptyState, ErrorState, TableMessageRow, TableSkeletonRows } from '../../components/common/TableStates';

const email = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, 'Email is required')
  .max(254, 'Email is too long')
  .pipe(z.email('Enter a valid email address'));
const fullName = z.string().trim().min(1, 'User name is required').max(80, 'Name is too long');
const password = z
  .string()
  .min(8, 'At least 8 characters')
  .max(72, 'At most 72 characters')
  .regex(/[A-Za-z]/, 'Must contain a letter')
  .regex(/\d/, 'Must contain a number');

const createSchema = z
  .object({ email, fullName, password, confirmPassword: z.string().min(1, 'Please confirm the password') })
  .refine((d) => d.password === d.confirmPassword, { path: ['confirmPassword'], message: 'Passwords do not match' });
const editSchema = z.object({ email, fullName, isActive: z.boolean() });

/** What a person signs in with; older accounts without an email still use their username. */
const loginIdOf = (u) => u?.email || u?.username || '';
const resetSchema = z
  .object({ password, confirmPassword: z.string().min(1, 'Please confirm the password') })
  .refine((d) => d.password === d.confirmPassword, { path: ['confirmPassword'], message: 'Passwords do not match' });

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
      queryClient.invalidateQueries({ queryKey: ['audit'] });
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
  const { register, control, handleSubmit, reset, setError, formState: { errors } } = useForm({
    resolver: zodResolver(editing ? editSchema : createSchema),
  });

  useEffect(() => {
    if (!open) return;
    reset(
      editing
        ? { email: user.email ?? '', fullName: user.fullName ?? '', isActive: user.isActive }
        : { email: '', fullName: '', password: '', confirmPassword: '' },
    );
  }, [open, user, editing, reset]);

  const mutation = useUserMutation(
    (values) => {
      if (editing) return userApi.update(user._id, values);
      const { confirmPassword: _c, ...body } = values;
      return userApi.create(body);
    },
    { onDone: onClose, setError },
  );

  return (
    <Dialog open={open} onClose={mutation.isPending ? undefined : onClose} maxWidth="sm" fullWidth component="form" noValidate onSubmit={handleSubmit((v) => mutation.mutate(v))}>
      <DialogTitle sx={{ pr: 7 }}>{editing ? `Edit ${user.fullName || loginIdOf(user)}` : 'Add user'}</DialogTitle>
      <DialogCloseButton onClose={onClose} disabled={mutation.isPending} />
      <DialogContent sx={{ display: 'grid', gap: 2, pt: '8px !important', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>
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
            <Typography variant="caption" color="text.secondary" sx={{ gridColumn: '1 / -1' }}>
              At least 8 characters with a letter and a number. Share it privately; the user can change it from Profile.
            </Typography>
          </>
        )}
      </DialogContent>
      <DialogFooter submit confirmLabel={editing ? 'Save changes' : 'Add user'} loading={mutation.isPending} />
    </Dialog>
  );
}

function ResetPasswordDialog({ user, onClose }) {
  const { register, handleSubmit, reset, setError, formState: { errors } } = useForm({
    resolver: zodResolver(resetSchema),
    defaultValues: { password: '', confirmPassword: '' },
  });
  useEffect(() => {
    if (user) reset({ password: '', confirmPassword: '' });
  }, [user, reset]);
  const mutation = useUserMutation((values) => userApi.resetPassword(user._id, values), { onDone: onClose, setError });

  return (
    <Dialog open={Boolean(user)} onClose={mutation.isPending ? undefined : onClose} maxWidth="xs" fullWidth component="form" noValidate onSubmit={handleSubmit((v) => mutation.mutate(v))}>
      <DialogTitle sx={{ pr: 7 }}>Reset password</DialogTitle>
      <DialogCloseButton onClose={onClose} disabled={mutation.isPending} />
      <DialogContent sx={{ display: 'grid', gap: 2, pt: '8px !important' }}>
        <Typography variant="body2" color="text.secondary">
          Sets a new password for <b>{loginIdOf(user)}</b> and signs them out on every device.
        </Typography>
        <PasswordInput label="New password" registration={register('password')} error={errors.password} />
        <PasswordInput label="Confirm password" registration={register('confirmPassword')} error={errors.confirmPassword} />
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
      <Box sx={{ p: cardPadding, pb: 0 }}>
        <SectionHeader
          title="Users"
          subtitle="Everyone who can sign in. Every active user has full access."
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
              <TableCell>Status</TableCell>
              <TableCell>Registered</TableCell>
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
                        <Avatar src={u.avatar?.url || undefined} sx={{ width: 34, height: 34, bgcolor: 'primary.main', fontSize: 13, fontWeight: 700 }}>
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
                    <TableCell>
                      <Chip size="small" label={u.isActive ? 'Active' : 'Inactive'} color={u.isActive ? 'success' : 'default'} variant={u.isActive ? 'filled' : 'outlined'} />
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
      <ResetPasswordDialog user={resetting} onClose={() => setResetting(null)} />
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
