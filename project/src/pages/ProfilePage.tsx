import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { authApi } from '@/api/auth.api';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { updateProfileSchema, changePasswordSchema, type UpdateProfileValues, type ChangePasswordValues } from '@/schemas/auth';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader, CardBody } from '@/components/ui/Card';
import { applyApiErrorToForm } from '@/lib/formErrors';
import { Badge } from '@/components/ui/Badge';
import { formatDateTime } from '@/lib/format';
import { ApiError } from '@/api/errors';

const PROFILE_FIELDS = ['name', 'email'] as const;
const PASSWORD_FIELDS = ['currentPassword', 'newPassword', 'confirmPassword'] as const;

export function ProfilePage() {
  const { user, refreshUser } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();

  const profileForm = useForm<UpdateProfileValues>({
    resolver: zodResolver(updateProfileSchema),
    defaultValues: { name: user?.name ?? '', email: user?.email ?? '' },
  });
  const passwordForm = useForm<ChangePasswordValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
  });

  const saveProfile = profileForm.handleSubmit(async (values) => {
    try {
      await authApi.updateProfile(values);
      await refreshUser();
      queryClient.invalidateQueries();
      toast('success', 'Profile updated', 'Your details have been saved.');
    } catch (err) {
      applyApiErrorToForm(err, profileForm.setError, (m) => profileForm.setError('root', { message: m }), PROFILE_FIELDS, 'email');
    }
  });

  const changePassword = passwordForm.handleSubmit(async (values) => {
    try {
      await authApi.changePassword(values.currentPassword, values.newPassword);
      passwordForm.reset({ currentPassword: '', newPassword: '', confirmPassword: '' });
      toast('success', 'Password changed', 'Use your new password next time you sign in.');
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        passwordForm.setError('currentPassword', { message: 'Current password is incorrect' });
        return;
      }
      applyApiErrorToForm(err, passwordForm.setError, (m) => passwordForm.setError('root', { message: m }), PASSWORD_FIELDS, 'currentPassword');
    }
  });

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold text-ink">Profile</h1>
        <p className="mt-1 text-sm text-ink-muted">Your account details and sign-in credentials.</p>
      </header>

      <Card>
        <CardHeader title="Account" />
        <CardBody>
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-ink-faint">Role</dt>
              <dd className="mt-1"><Badge tone={user?.role === 'ADMIN' ? 'accent' : 'neutral'}>{user?.role ?? '—'}</Badge></dd>
            </div>
            <div>
              <dt className="text-ink-faint">Member since</dt>
              <dd className="mt-1 text-ink">{formatDateTime(user?.createdAt)}</dd>
            </div>
          </dl>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Your details" />
        <CardBody>
          <form onSubmit={saveProfile} noValidate className="space-y-5">
            {profileForm.formState.errors.root && (
              <div role="alert" className="rounded-lg bg-error-dim px-4 py-3 text-sm text-error ring-1 ring-error/30">
                {profileForm.formState.errors.root.message}
              </div>
            )}
            <Input id="profile-name" label="Full name" autoComplete="name" error={profileForm.formState.errors.name?.message} {...profileForm.register('name')} />
            <Input id="profile-email" label="Email" type="email" autoComplete="email" error={profileForm.formState.errors.email?.message} {...profileForm.register('email')} />
            <div className="flex justify-end">
              <Button type="submit" loading={profileForm.formState.isSubmitting}>Save changes</Button>
            </div>
          </form>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Change password" subtitle="At least 12 characters with mixed case, a number and a symbol." />
        <CardBody>
          <form onSubmit={changePassword} noValidate className="space-y-5">
            {passwordForm.formState.errors.root && (
              <div role="alert" className="rounded-lg bg-error-dim px-4 py-3 text-sm text-error ring-1 ring-error/30">
                {passwordForm.formState.errors.root.message}
              </div>
            )}
            <Input id="pw-current" label="Current password" type="password" autoComplete="current-password" error={passwordForm.formState.errors.currentPassword?.message} {...passwordForm.register('currentPassword')} />
            <Input id="pw-new" label="New password" type="password" autoComplete="new-password" error={passwordForm.formState.errors.newPassword?.message} {...passwordForm.register('newPassword')} />
            <Input id="pw-confirm" label="Confirm new password" type="password" autoComplete="new-password" error={passwordForm.formState.errors.confirmPassword?.message} {...passwordForm.register('confirmPassword')} />
            <div className="flex justify-end">
              <Button type="submit" loading={passwordForm.formState.isSubmitting}>Update password</Button>
            </div>
          </form>
        </CardBody>
      </Card>
    </div>
  );
}
