import type { ReactNode } from 'react';
import Link from 'next/link';
import { Sparkles, ShieldCheck, Calendar, FileText, ChevronRight, ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { LandingFooter } from '@/components/landing/footer';
import { LEGAL_DOCUMENTS, LEGAL_ENTITY, LEGAL_POLICY_META } from '@/lib/legal-config';

export interface LegalSectionItem {
  id: string;
  title: string;
}

export function LegalSection({
  id,
  number,
  title,
  children,
}: {
  id: string;
  number: number;
  title: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-24 space-y-3">
      <h2 className="text-lg sm:text-xl font-bold text-white tracking-tight print:text-black">
        {number}. {title}
      </h2>
      <div className="space-y-3 text-slate-300 leading-relaxed print:text-slate-800">
        {children}
      </div>
    </section>
  );
}

interface LegalPageLayoutProps {
  title: string;
  subtitle: string;
  currentPath: string;
  sections: LegalSectionItem[];
  children: ReactNode;
}

export function LegalPageLayout({
  title,
  subtitle,
  currentPath,
  sections,
  children,
}: LegalPageLayoutProps) {
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col selection:bg-blue-600 selection:text-white print:bg-white print:text-black">
      {/* Top Header */}
      <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-slate-950/90 backdrop-blur-xl print:hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5 group shrink-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-blue-600 via-indigo-600 to-violet-500 p-0.5 shadow-md shadow-blue-500/20">
              <div className="w-full h-full bg-slate-950 rounded-[9px] flex items-center justify-center">
                <Sparkles className="w-4 h-4 text-blue-400" />
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-lg font-bold tracking-tight text-white group-hover:text-blue-400 transition-colors">
                {LEGAL_ENTITY.brandName}
              </span>
              <span className="text-[10px] font-semibold tracking-wider uppercase px-1.5 py-0.5 rounded-full bg-blue-500/10 text-blue-400 border border-blue-500/20">
                Legal
              </span>
            </div>
          </Link>

          <nav className="flex items-center gap-2 sm:gap-4 text-sm">
            <Link
              href="/"
              className="text-slate-300 hover:text-white transition-colors font-medium px-2 py-1"
            >
              Home
            </Link>
            <Link
              href="/pricing"
              className="hidden sm:inline-block text-slate-300 hover:text-white transition-colors font-medium px-2 py-1"
            >
              Pricing
            </Link>
            <Link
              href="/contact"
              className="hidden sm:inline-block text-slate-300 hover:text-white transition-colors font-medium px-2 py-1"
            >
              Contact
            </Link>
            <Link
              href="/login"
              className="text-slate-300 hover:text-white transition-colors px-2 py-1"
            >
              Sign In
            </Link>
            <Link href="/register">
              <Button
                size="sm"
                className="bg-blue-600 hover:bg-blue-500 text-white text-xs sm:text-sm"
              >
                Get Started
              </Button>
            </Link>
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
        {/* Breadcrumb */}
        <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-slate-400 mb-6 print:hidden">
          <Link href="/" className="hover:text-white transition-colors inline-flex items-center gap-1">
            <ArrowLeft className="w-3.5 h-3.5" />
            Home
          </Link>
          <ChevronRight className="w-3.5 h-3.5 text-slate-600" />
          <span className="text-slate-400">Legal</span>
          <ChevronRight className="w-3.5 h-3.5 text-slate-600" />
          <span className="text-slate-200 font-medium">{title}</span>
        </nav>

        {/* Document Header Banner */}
        <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-6 sm:p-8 mb-8 print:bg-white print:border-slate-300">
          <div className="flex flex-wrap items-center gap-2 mb-4">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-500/10 border border-blue-500/20 text-xs font-semibold text-blue-400 print:text-black print:border-slate-400">
              <FileText className="w-3.5 h-3.5" />
              Policy Version {LEGAL_POLICY_META.version}
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-800 border border-slate-700 text-xs font-medium text-slate-300 print:text-black print:bg-white">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 print:text-black" />
              {LEGAL_ENTITY.legalProviderName}
            </span>
          </div>

          <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-white mb-3 print:text-black">
            {title}
          </h1>
          <p className="text-sm sm:text-base text-slate-300 max-w-3xl leading-relaxed mb-6 print:text-slate-800">
            {subtitle}
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4 border-t border-slate-800 text-xs text-slate-300 print:border-slate-300 print:text-black">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-blue-400 shrink-0 print:text-black" />
              <span>
                <strong className="text-white print:text-black">Effective Date:</strong>{' '}
                {LEGAL_POLICY_META.effectiveDate}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-blue-400 shrink-0 print:text-black" />
              <span>
                <strong className="text-white print:text-black">Last Updated:</strong>{' '}
                {LEGAL_POLICY_META.lastUpdatedDate}
              </span>
            </div>
            <div>
              <strong className="text-white print:text-black">Service Provider:</strong>{' '}
              {LEGAL_ENTITY.legalProviderName} ({LEGAL_ENTITY.legalStructure}, {LEGAL_ENTITY.country})
            </div>
          </div>
        </div>

        {/* Mobile Table of Contents */}
        {sections.length > 0 && (
          <div className="lg:hidden mb-8 rounded-xl bg-slate-900/50 border border-slate-800 p-4 print:hidden">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
              On This Page
            </h2>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
              {sections.map((sec, idx) => (
                <li key={sec.id}>
                  <a
                    href={`#${sec.id}`}
                    className="block py-1 text-slate-300 hover:text-blue-400 transition-colors"
                  >
                    {idx + 1}. {sec.title}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Two-Column Desktop Layout: Sidebar TOC + Document Body */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Sticky Desktop Sidebar */}
          <aside className="hidden lg:block lg:col-span-4 xl:col-span-3 lg:sticky lg:top-24 space-y-6 print:hidden">
            {sections.length > 0 && (
              <div className="rounded-xl bg-slate-900/50 border border-slate-800 p-5">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
                  Table of Contents
                </h2>
                <nav aria-label="Table of contents">
                  <ul className="space-y-1.5 text-xs">
                    {sections.map((sec, idx) => (
                      <li key={sec.id}>
                        <a
                          href={`#${sec.id}`}
                          className="block py-1 text-slate-300 hover:text-blue-400 transition-colors leading-snug"
                        >
                          {idx + 1}. {sec.title}
                        </a>
                      </li>
                    ))}
                  </ul>
                </nav>
              </div>
            )}

            <div className="rounded-xl bg-slate-900/50 border border-slate-800 p-5">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
                Legal Documents
              </h2>
              <ul className="space-y-1.5 text-xs">
                {LEGAL_DOCUMENTS.map((doc) => {
                  const isActive = doc.href === currentPath;
                  return (
                    <li key={doc.href}>
                      <Link
                        href={doc.href}
                        className={`block px-2.5 py-1.5 rounded-lg transition-colors ${
                          isActive
                            ? 'bg-blue-600/15 text-blue-400 font-semibold border border-blue-500/30'
                            : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
                        }`}
                      >
                        {doc.title}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          </aside>

          {/* Main Document Body */}
          <article className="lg:col-span-8 xl:col-span-9 rounded-2xl bg-slate-900/40 border border-slate-800 p-6 sm:p-10 space-y-8 text-sm sm:text-base text-slate-300 leading-relaxed print:bg-white print:text-black print:border-0 print:p-0">
            {children}

            {/* Legal Entity Footer Box inside Document */}
            <div className="pt-6 border-t border-slate-800 text-xs sm:text-sm text-slate-400 space-y-1.5 print:border-slate-300 print:text-slate-700">
              <p>
                <strong className="text-slate-200 print:text-black">Operated By:</strong>{' '}
                {LEGAL_ENTITY.legalProviderName} ({LEGAL_ENTITY.legalStructure}, Proprietor: {LEGAL_ENTITY.proprietorName}, {LEGAL_ENTITY.udyamStatus}), {LEGAL_ENTITY.country}.
              </p>
              <p>
                <strong className="text-slate-200 print:text-black">Principal Business Address:</strong>{' '}
                {LEGAL_ENTITY.businessAddress}
              </p>
              <p>
                <strong className="text-slate-200 print:text-black">Grievance Officer:</strong>{' '}
                {LEGAL_ENTITY.grievanceOfficerName} ({LEGAL_ENTITY.grievanceOfficerDesignation})
              </p>
              <p>
                <strong className="text-slate-200 print:text-black">Product:</strong>{' '}
                {LEGAL_ENTITY.displayProductName} ({LEGAL_ENTITY.websiteUrl})
              </p>
              <p>
                <strong className="text-slate-200 print:text-black">Official Contact:</strong>{' '}
                <a
                  href={`mailto:${LEGAL_ENTITY.officialEmail}`}
                  className="text-blue-400 hover:underline print:text-black"
                >
                  {LEGAL_ENTITY.officialEmail}
                </a>{' '}
                |{' '}
                <a
                  href={`tel:${LEGAL_ENTITY.officialPhone.replace(/\s+/g, '')}`}
                  className="text-blue-400 hover:underline print:text-black"
                >
                  {LEGAL_ENTITY.officialPhone}
                </a>
              </p>
            </div>
          </article>
        </div>

        {/* Mobile Legal Documents Switcher */}
        <div className="lg:hidden mt-8 rounded-xl bg-slate-900/50 border border-slate-800 p-5 print:hidden">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
            All Legal Policies
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            {LEGAL_DOCUMENTS.map((doc) => {
              const isActive = doc.href === currentPath;
              return (
                <Link
                  key={doc.href}
                  href={doc.href}
                  className={`px-3 py-2 rounded-lg border transition-colors ${
                    isActive
                      ? 'bg-blue-600/15 text-blue-400 font-semibold border-blue-500/30'
                      : 'border-slate-800 text-slate-300 hover:text-white hover:bg-slate-800/60'
                  }`}
                >
                  {doc.title}
                </Link>
              );
            })}
          </div>
        </div>
      </main>

      <div className="print:hidden">
        <LandingFooter />
      </div>
    </div>
  );
}
