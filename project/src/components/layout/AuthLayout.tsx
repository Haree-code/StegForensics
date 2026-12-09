import { Link } from 'react-router-dom';
import { Fingerprint } from 'lucide-react';
import type { ReactNode } from 'react';

export function AuthLayout({ children, title, subtitle }: { children: ReactNode; title: string; subtitle?: string }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-forest-950 px-4 py-10">
      <Link to="/" className="mb-8 flex items-center gap-2.5" aria-label="StegoForensics home">
        <Fingerprint className="h-8 w-8 text-lilac-300" aria-hidden />
        <span className="text-xl font-semibold tracking-tight text-ink">
          Stego<span className="text-lilac-300">Forensics</span>
        </span>
      </Link>
      <div className="w-full max-w-md rounded-xl bg-forest-900 p-8 ring-1 ring-forest-700/60 animate-fade-in">
        <h1 className="text-2xl font-semibold text-ink">{title}</h1>
        {subtitle && <p className="mt-2 text-sm text-ink-muted">{subtitle}</p>}
        <div className="mt-8">{children}</div>
      </div>
    </div>
  );
}
