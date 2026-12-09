import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useState } from 'react';
import { authApi } from '@/api/auth.api';
import { useToast } from '@/context/ToastContext';
import { resetPasswordSchema, type ResetPasswordValues } from '@/schemas/auth';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { applyApiErrorToForm } from '@/lib/formErrors';

const RESET_FIELDS = ['token', 'password', 'confirmPassword'] as const;

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') ?? '';
  const { register: registerField, handleSubmit, formState, setError, setRootError } = useResetForm(token);
  const toast = useToast();
  const navigate = useNavigate();
  const [done, setDone] = useState(false);

  const onSubmit = handleSubmit(async (values: ResetPasswordValues) => {
    try {
      await authApi.resetPassword(values.token, values.password);
      setDone(true);
      toast('success', 'Password updated', 'Sign in with your new password.');
      navigate('/login', { replace: true });
    } catch (err) {
      applyApiErrorToForm(err, setError, setRootError, RESET_FIELDS, 'password');
    }
  });

  if (!token) {
    return (
      <AuthLayout title="Invalid reset link" subtitle="This link is missing its token or has expired.">
        <Link to="/forgot-password" className="inline-block text-sm font-medium text-lilac-300 hover:text-lilac-200">
          Request a new link
        </Link>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Set a new password" subtitle="Choose something strong — at least 12 characters.">
      <form onSubmit={onSubmit} noValidate className="space-y-5">
        {formState.errors.root && (
          <div role="alert" className="rounded-lg bg-error-dim px-4 py-3 text-sm text-error ring-1 ring-error/30">
            {formState.errors.root.message}
          </div>
        )}
        <Input
          id="reset-password"
          label="New password"
          type="password"
          autoComplete="new-password"
          hint="12+ characters with upper and lower case letters, a number and a symbol."
          error={formState.errors.password?.message}
          {...registerField('password')}
        />
        <Input
          id="reset-confirm"
          label="Confirm new password"
          type="password"
          autoComplete="new-password"
          error={formState.errors.confirmPassword?.message}
          {...registerField('confirmPassword')}
        />
        <Button type="submit" loading={formState.isSubmitting} className="w-full">
          Update password
        </Button>
        {done && <p className="text-center text-sm text-success">Password updated — you can sign in now.</p>}
      </form>
    </AuthLayout>
  );
}

function useResetForm(token: string) {
  const form = useForm<ResetPasswordValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { token, password: '', confirmPassword: '' },
  });
  const setRootError = (message: string) => form.setError('root', { message });
  return { ...form, setRootError };
}
