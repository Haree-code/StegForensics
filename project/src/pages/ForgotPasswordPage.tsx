import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { authApi } from '@/api/auth.api';
import { forgotPasswordSchema, type ForgotPasswordValues } from '@/schemas/auth';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { applyApiErrorToForm } from '@/lib/formErrors';

const FORGOT_FIELDS = ['email'] as const;

export function ForgotPasswordPage() {
  const { register: registerField, handleSubmit, formState, setError, setRootError } = useForgotForm();
  const [sentTo, setSentTo] = useState<string | null>(null);

  const onSubmit = handleSubmit(async (values: ForgotPasswordValues) => {
    try {
      await authApi.forgotPassword(values.email);
      setSentTo(values.email);
    } catch (err) {
      applyApiErrorToForm(err, setError, setRootError, FORGOT_FIELDS, 'email');
    }
  });

  if (sentTo !== null) {
    return (
      <AuthLayout title="Check your inbox" subtitle={`If an account exists for ${sentTo}, a reset link is on its way.`}>
        <p className="text-sm text-ink-muted">
          The link expires after a short while. Request a new one if it does not arrive.
        </p>
        <Link to="/login" className="mt-6 inline-block text-sm font-medium text-lilac-300 hover:text-lilac-200">
          Back to sign in
        </Link>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Reset your password" subtitle="We will email you a link to set a new one.">
      <form onSubmit={onSubmit} noValidate className="space-y-5">
        {formState.errors.root && (
          <div role="alert" className="rounded-lg bg-error-dim px-4 py-3 text-sm text-error ring-1 ring-error/30">
            {formState.errors.root.message}
          </div>
        )}
        <Input
          id="forgot-email"
          label="Email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          error={formState.errors.email?.message}
          {...registerField('email')}
        />
        <Button type="submit" loading={formState.isSubmitting} className="w-full">
          Send reset link
        </Button>
        <p className="text-center text-sm text-ink-muted">
          Remembered it?{' '}
          <Link to="/login" className="font-medium text-lilac-300 hover:text-lilac-200">
            Sign in
          </Link>
        </p>
      </form>
    </AuthLayout>
  );
}

function useForgotForm() {
  const form = useForm<ForgotPasswordValues>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: '' },
  });
  const setRootError = (message: string) => form.setError('root', { message });
  return { ...form, setRootError };
}
