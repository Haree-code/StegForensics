import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate } from 'react-router-dom';
import { authApi } from '@/api/auth.api';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { registerSchema, type RegisterValues } from '@/schemas/auth';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { applyApiErrorToForm } from '@/lib/formErrors';

const REGISTER_FIELDS = ['name', 'email', 'password', 'confirmPassword'] as const;

export function RegisterPage() {
  const { register: registerField, handleSubmit, formState, setError, setRootError } = useRegisterForm();
  const { login } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const onSubmit = handleSubmit(async (values: RegisterValues) => {
    try {
      const user = await authApi.register({
        name: values.name,
        email: values.email,
        password: values.password,
      });
      login(user);
      toast('success', 'Account created', `Welcome to StegoForensics, ${user.name}.`);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      applyApiErrorToForm(err, setError, setRootError, REGISTER_FIELDS, 'email');
    }
  });

  return (
    <AuthLayout title="Create your account" subtitle="Start analyzing images for hidden data.">
      <form onSubmit={onSubmit} noValidate className="space-y-5">
        {formState.errors.root && (
          <div role="alert" className="rounded-lg bg-error-dim px-4 py-3 text-sm text-error ring-1 ring-error/30">
            {formState.errors.root.message}
          </div>
        )}
        <Input
          id="register-name"
          label="Full name"
          autoComplete="name"
          placeholder="Jane Doe"
          error={formState.errors.name?.message}
          {...registerField('name')}
        />
        <Input
          id="register-email"
          label="Email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          error={formState.errors.email?.message}
          {...registerField('email')}
        />
        <Input
          id="register-password"
          label="Password"
          type="password"
          autoComplete="new-password"
          placeholder="At least 12 characters"
          hint="12+ characters with upper and lower case letters, a number and a symbol."
          error={formState.errors.password?.message}
          {...registerField('password')}
        />
        <Input
          id="register-confirm"
          label="Confirm password"
          type="password"
          autoComplete="new-password"
          placeholder="Repeat your password"
          error={formState.errors.confirmPassword?.message}
          {...registerField('confirmPassword')}
        />
        <Button type="submit" loading={formState.isSubmitting} className="w-full">
          Create account
        </Button>
        <p className="text-center text-sm text-ink-muted">
          Already registered?{' '}
          <Link to="/login" className="font-medium text-lilac-300 transition-colors hover:text-lilac-200">
            Sign in
          </Link>
        </p>
      </form>
    </AuthLayout>
  );
}

function useRegisterForm() {
  const form = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { name: '', email: '', password: '', confirmPassword: '' },
  });
  const setRootError = (message: string) => form.setError('root', { message });
  return { ...form, setRootError };
}
