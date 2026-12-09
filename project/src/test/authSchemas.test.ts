import { describe, it, expect } from 'vitest';
import { loginSchema, registerSchema, changePasswordSchema, resetPasswordSchema } from '@/schemas/auth';

describe('loginSchema', () => {
  it('accepts valid credentials', () => {
    expect(loginSchema.safeParse({ email: 'a@b.com', password: 'whatever' }).success).toBe(true);
  });
  it('rejects a malformed email', () => {
    expect(loginSchema.safeParse({ email: 'not-an-email', password: 'x' }).success).toBe(false);
  });
  it('rejects an empty password', () => {
    expect(loginSchema.safeParse({ email: 'a@b.com', password: '' }).success).toBe(false);
  });
});

describe('registerSchema password policy', () => {
  const base = { name: 'Jane Doe', email: 'jane@example.com' };

  it('accepts a 12+ char password with all character classes', () => {
    expect(registerSchema.safeParse({ ...base, password: 'Str0ng!Passw0rd', confirmPassword: 'Str0ng!Passw0rd' }).success).toBe(true);
  });
  it('rejects fewer than 12 characters', () => {
    const result = registerSchema.safeParse({ ...base, password: 'Sh0rt!pw', confirmPassword: 'Sh0rt!pw' });
    expect(result.success).toBe(false);
    if (!result.success) {
      const field = result.error.flatten().fieldErrors;
      expect(field.password?.[0]).toMatch(/12 characters/i);
    }
  });
  it('rejects missing uppercase', () => {
    expect(registerSchema.safeParse({ ...base, password: 'longlower!pass1', confirmPassword: 'longlower!pass1' }).success).toBe(false);
  });
  it('rejects missing digit', () => {
    expect(registerSchema.safeParse({ ...base, password: 'LongLower!pass', confirmPassword: 'LongLower!pass' }).success).toBe(false);
  });
  it('rejects missing symbol', () => {
    expect(registerSchema.safeParse({ ...base, password: 'LongLower1pass', confirmPassword: 'LongLower1pass' }).success).toBe(false);
  });
  it('rejects mismatched confirmation and points at confirmPassword', () => {
    const result = registerSchema.safeParse({ ...base, password: 'Str0ng!Passw0rd', confirmPassword: 'Different1!pass' });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.flatten().fieldErrors.confirmPassword).toBeDefined();
    }
  });
});

describe('changePasswordSchema', () => {
  it('requires the confirmation to match', () => {
    const result = changePasswordSchema.safeParse({
      currentPassword: 'x',
      newPassword: 'Str0ng!Passw0rd',
      confirmPassword: 'nope',
    });
    expect(result.success).toBe(false);
  });
});

describe('resetPasswordSchema', () => {
  it('requires a token', () => {
    expect(resetPasswordSchema.safeParse({ token: '', password: 'Str0ng!Passw0rd', confirmPassword: 'Str0ng!Passw0rd' }).success).toBe(false);
  });
});
