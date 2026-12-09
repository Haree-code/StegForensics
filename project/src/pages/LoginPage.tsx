import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { authApi } from '@/api/auth.api';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { loginSchema, type LoginValues } from '@/schemas/auth';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { applyApiErrorToForm } from '@/lib/formErrors';

const LOGIN_FIELDS = ['email', 'password'] as const;

export function LoginPage() {
  const { register: registerField, handleSubmit, formState, setError, setRootError } = useLoginForm();
  const { login } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? '/dashboard';

  const onSubmit = handleSubmit(async (values: LoginValues) => {
    try {
      const user = await authApi.login(values);
      login(user);
      toast('success', 'Signed in', `Welcome back, ${user.name}.`);
      navigate(from, { replace: true });
    } catch (err) {
      applyApiErrorToForm(err, setError, setRootError, LOGIN_FIELDS, 'password');
    }
  });

  return (
    <AuthLayout title="Sign in" subtitle="Access your forensic analysis workspace.">
      <form onSubmit={onSubmit} noValidate className="space-y-5">
        {formState.errors.root && (
          <div role="alert" className="rounded-lg bg-error-dim px-4 py-3 text-sm text-error ring-1 ring-error/30">
            {formState.errors.root.message}
          </div>
        )}
        <Input
          id="login-email"
          label="Email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          error={formState.errors.email?.message}
          {...registerField('email')}
        />
        <Input
          id="login-password"
          label="Password"
          type="password"
          autoComplete="current-password"
          placeholder="••••••••••••"
          error={formState.errors.password?.message}
          {...registerField('password')}
        />
        <div className="flex justify-end">
          <Link to="/forgot-password" className="text-sm text-lilac-300 transition-colors hover:text-lilac-200">
            Forgot your password?
          </Link>
        </div>
        <Button type="submit" loading={formState.isSubmitting} className="w-full">
          Sign in
        </Button>
        <p className="text-center text-sm text-ink-muted">
          No account yet?{' '}
          <Link to="/register" className="font-medium text-lilac-300 transition-colors hover:text-lilac-200">
            Create one
          </Link>
        </p>
      </form>
    </AuthLayout>
  );
}

function useLoginForm() {
  const form = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });
  const setRootError = (message: string) => form.setError('root', { message });
  return { ...form, setRootError };
}
