import { Link } from 'react-router-dom';
import { Fingerprint, ShieldCheck, ScanSearch, FileSearch } from 'lucide-react';

const FEATURES = [
  {
    icon: ScanSearch,
    title: 'Detect hidden data',
    description: 'Scan images for steganographic payloads, appended archives and anomalous LSB patterns across common formats.',
  },
  {
    icon: FileSearch,
    title: 'Full metadata forensics',
    description: 'Surface EXIF traces, editing software fingerprints and stripped or manipulated metadata in one pass.',
  },
  {
    icon: ShieldCheck,
    title: 'Integrity verification',
    description: 'Perceptual and cryptographic hashing to confirm whether two images are byte-identical or visually altered.',
  },
];

export function LandingPage() {
  return (
    <div className="min-h-screen bg-forest-950">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <div className="flex items-center gap-2.5">
          <Fingerprint className="h-7 w-7 text-lilac-300" aria-hidden />
          <span className="text-lg font-semibold tracking-tight text-ink">
            Stego<span className="text-lilac-300">Forensics</span>
          </span>
        </div>
        <nav aria-label="Account" className="flex items-center gap-3">
          <Link to="/login" className="rounded-lg px-4 py-2 text-sm font-medium text-ink-muted transition-colors hover:text-ink">
            Sign in
          </Link>
          <Link
            to="/register"
            className="rounded-lg bg-lilac-300 px-4 py-2 text-sm font-medium text-forest-950 transition-colors hover:bg-lilac-200"
          >
            Get started
          </Link>
        </nav>
      </header>

      <main id="main-content">
        <section className="mx-auto max-w-6xl px-6 pb-20 pt-14 text-center sm:pt-20">
          <p className="text-sm font-medium uppercase tracking-widest text-butter-200">Digital image forensics</p>
          <h1 className="mx-auto mt-4 max-w-3xl text-4xl font-semibold tracking-tight text-ink sm:text-5xl">
            Uncover what is hiding inside an image.
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-ink-muted">
            StegoForensics runs a battery of steganalysis and integrity checks against your uploads and reports every
            finding — from metadata anomalies to embedded archives.
          </p>
          <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link
              to="/register"
              className="w-full rounded-lg bg-lilac-300 px-6 py-3 text-sm font-medium text-forest-950 transition-colors hover:bg-lilac-200 sm:w-auto"
            >
              Create free account
            </Link>
            <Link
              to="/login"
              className="w-full rounded-lg px-6 py-3 text-sm font-medium text-ink ring-1 ring-forest-600 transition-colors hover:bg-forest-900 sm:w-auto"
            >
              Sign in
            </Link>
          </div>
        </section>

        <section aria-label="Capabilities" className="mx-auto grid max-w-6xl gap-5 px-6 pb-24 sm:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, description }) => (
            <div key={title} className="rounded-xl bg-forest-900 p-6 ring-1 ring-forest-700/60">
              <div className="inline-flex rounded-lg bg-forest-800 p-2.5 ring-1 ring-forest-700">
                <Icon className="h-5 w-5 text-lilac-300" aria-hidden />
              </div>
              <h2 className="mt-4 text-base font-semibold text-ink">{title}</h2>
              <p className="mt-2 text-sm leading-[1.6] text-ink-muted">{description}</p>
            </div>
          ))}
        </section>
      </main>

      <footer className="border-t border-forest-800 py-8 text-center text-xs text-ink-faint">
        StegoForensics — forensic analysis platform. Use only on imagery you are authorized to examine.
      </footer>
    </div>
  );
}
