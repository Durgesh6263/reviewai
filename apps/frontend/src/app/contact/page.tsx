import type { Metadata } from 'next';
import Link from 'next/link';
import { Mail, Phone, MapPin, Building2, ShieldAlert, CreditCard, LifeBuoy, Lock } from 'lucide-react';
import { LegalPageLayout, LegalSection, type LegalSectionItem } from '@/components/legal/LegalPageLayout';
import { LEGAL_ENTITY } from '@/lib/legal-config';

export const metadata: Metadata = {
  title: 'Contact & Grievance Information',
  description:
    'Official contact and grievance redressal details for Review Pilot (ReviewAI), operated by Project Alpha IT Solutions, India.',
  alternates: {
    canonical: `${LEGAL_ENTITY.websiteUrl}/contact`,
  },
  openGraph: {
    title: 'Contact & Grievance Information | Review Pilot (ReviewAI)',
    description:
      'Contact Project Alpha IT Solutions for technical support, billing, refunds, privacy inquiries, data deletion, and grievances.',
    url: `${LEGAL_ENTITY.websiteUrl}/contact`,
  },
};

const SECTIONS: LegalSectionItem[] = [
  { id: 'business-identity', title: 'Business & Service Provider Identity' },
  { id: 'official-channels', title: 'Support, Billing, Privacy & Grievance Channels' },
  { id: 'complaint-procedure', title: 'How to Submit a Complaint or Request' },
  { id: 'security-reporting', title: 'Security & Abuse Reporting' },
];

export default function ContactPage() {
  return (
    <LegalPageLayout
      title="Contact & Grievance Information"
      subtitle="Official contact channels for technical support, billing and refund inquiries, privacy or data deletion requests, and formal grievances for Review Pilot (ReviewAI)."
      currentPath="/contact"
      sections={SECTIONS}
    >
      <LegalSection id="business-identity" number={1} title="Business & Service Provider Identity">
        <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-5 space-y-3 text-sm print:bg-white print:border-slate-300">
          <div className="flex items-start gap-2.5">
            <Building2 className="w-4 h-4 text-blue-400 shrink-0 mt-1 print:text-black" />
            <div className="space-y-1">
              <p><strong className="text-white print:text-black">Business Name:</strong> {LEGAL_ENTITY.legalProviderName}</p>
              <p><strong className="text-white print:text-black">Product:</strong> {LEGAL_ENTITY.displayProductName}</p>
              <p><strong className="text-white print:text-black">Legal Structure:</strong> {LEGAL_ENTITY.legalStructure}</p>
              <p><strong className="text-white print:text-black">Proprietor:</strong> {LEGAL_ENTITY.proprietorName}</p>
              <p><strong className="text-white print:text-black">Grievance Officer:</strong> {LEGAL_ENTITY.grievanceOfficerName} ({LEGAL_ENTITY.grievanceOfficerDesignation})</p>
              <p><strong className="text-white print:text-black">Registration Status:</strong> {LEGAL_ENTITY.udyamStatus} (MSME-DFO Jurisdiction: {LEGAL_ENTITY.msmeDfoJurisdiction})</p>
              <p><strong className="text-white print:text-black">Country:</strong> {LEGAL_ENTITY.country}</p>
              <p><strong className="text-white print:text-black">Official Website:</strong> {LEGAL_ENTITY.websiteUrl}</p>
            </div>
          </div>

          <div className="flex items-start gap-2.5 pt-2 border-t border-slate-800 print:border-slate-300">
            <MapPin className="w-4 h-4 text-blue-400 shrink-0 mt-1 print:text-black" />
            <p>
              <strong className="text-white print:text-black">Official Business Address:</strong>{' '}
              {LEGAL_ENTITY.businessAddress}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-800 print:border-slate-300">
            <div className="flex items-center gap-2.5">
              <Mail className="w-4 h-4 text-blue-400 shrink-0 print:text-black" />
              <p>
                <strong className="text-white print:text-black">Official Email:</strong>{' '}
                <a href={`mailto:${LEGAL_ENTITY.officialEmail}`} className="text-blue-400 hover:underline font-medium print:text-black">
                  {LEGAL_ENTITY.officialEmail}
                </a>
              </p>
            </div>
            <div className="flex items-center gap-2.5">
              <Phone className="w-4 h-4 text-blue-400 shrink-0 print:text-black" />
              <p>
                <strong className="text-white print:text-black">Contact Number:</strong>{' '}
                <a href={`tel:${LEGAL_ENTITY.officialPhone.replace(/\s+/g, '')}`} className="text-blue-400 hover:underline font-medium print:text-black">
                  {LEGAL_ENTITY.officialPhone}
                </a>
              </p>
            </div>
          </div>
        </div>
      </LegalSection>

      <LegalSection id="official-channels" number={2} title="Support, Billing, Privacy & Grievance Channels">
        <p>
          All official communications, customer requests, and legal notices are handled through our official email{' '}
          <a href={`mailto:${LEGAL_ENTITY.officialEmail}`} className="text-blue-400 hover:underline font-medium">
            {LEGAL_ENTITY.officialEmail}
          </a>
          . Please use a clear email subject prefix so your request reaches the right workflow quickly:
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
          <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-4 space-y-1.5 text-xs sm:text-sm print:bg-white print:border-slate-300">
            <div className="flex items-center gap-2 font-semibold text-white print:text-black">
              <LifeBuoy className="w-4 h-4 text-blue-400 print:text-black" />
              Technical Support
            </div>
            <p className="text-slate-400 print:text-slate-700">
              Account access, QR code setup, dashboard issues, or bug reports.
            </p>
            <p className="font-mono text-[11px] text-blue-400 print:text-black">Subject: [Support] Your Business Name</p>
          </div>

          <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-4 space-y-1.5 text-xs sm:text-sm print:bg-white print:border-slate-300">
            <div className="flex items-center gap-2 font-semibold text-white print:text-black">
              <CreditCard className="w-4 h-4 text-blue-400 print:text-black" />
              Billing &amp; Refund Inquiries
            </div>
            <p className="text-slate-400 print:text-slate-700">
              Plan activation, duplicate payment checks, failed debits, or refund requests per our{' '}
              <Link href="/refund-policy" className="text-blue-400 hover:underline">Refund Policy</Link>.
            </p>
            <p className="font-mono text-[11px] text-blue-400 print:text-black">Subject: [Billing/Refund] Order ID</p>
          </div>

          <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-4 space-y-1.5 text-xs sm:text-sm print:bg-white print:border-slate-300">
            <div className="flex items-center gap-2 font-semibold text-white print:text-black">
              <Lock className="w-4 h-4 text-blue-400 print:text-black" />
              Privacy &amp; Data Deletion
            </div>
            <p className="text-slate-400 print:text-slate-700">
              Data access, correction, consent withdrawal, or deletion requests per our{' '}
              <Link href="/data-deletion" className="text-blue-400 hover:underline">Data Deletion Policy</Link>.
            </p>
            <p className="font-mono text-[11px] text-blue-400 print:text-black">Subject: [Privacy/Deletion] Registered Email</p>
          </div>

          <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-4 space-y-1.5 text-xs sm:text-sm print:bg-white print:border-slate-300">
            <div className="flex items-center gap-2 font-semibold text-white print:text-black">
              <ShieldAlert className="w-4 h-4 text-blue-400 print:text-black" />
              Grievances &amp; Legal Complaints
            </div>
            <p className="text-slate-400 print:text-slate-700">
              Formal complaints regarding content, acceptable use violations, or unresolved disputes.
            </p>
            <p className="font-mono text-[11px] text-blue-400 print:text-black">Subject: [Grievance] Brief Summary</p>
          </div>
        </div>
      </LegalSection>

      <LegalSection id="complaint-procedure" number={3} title="How to Submit a Complaint or Request">
        <p>To help us verify ownership and resolve your request accurately, please send your email from your registered account address (where applicable) and include:</p>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>Your full name and role (Business Owner / Authorized Representative / End Customer)</li>
          <li>Registered email address and Business Name / QR link (if applicable)</li>
          <li>Relevant Razorpay Order ID, Payment ID, or screenshot for billing issues</li>
          <li>Clear description of the issue, grievance, or requested action</li>
        </ul>
        <p>
          All valid grievances submitted to our Grievance Officer ({LEGAL_ENTITY.grievanceOfficerName},{' '}
          {LEGAL_ENTITY.grievanceOfficerDesignation}) via{' '}
          <a href={`mailto:${LEGAL_ENTITY.officialEmail}`} className="text-blue-400 hover:underline">
            {LEGAL_ENTITY.officialEmail}
          </a>{' '}
          or{' '}
          <a href={`tel:${LEGAL_ENTITY.officialPhone.replace(/\s+/g, '')}`} className="text-blue-400 hover:underline">
            {LEGAL_ENTITY.officialPhone}
          </a>{' '}
          are handled manually with a target acknowledgement within <strong>48 hours</strong> and resolution within{' '}
          <strong>one (1) month</strong> from receipt, in alignment with applicable Indian regulations (including Rule 5(9)
          of the Information Technology (Reasonable Security Practices and Procedures and Sensitive Personal Data or
          Information) Rules, 2011 and Rule 4(4)–(5) of the Consumer Protection (E-Commerce) Rules, 2020, where applicable).
          Security, duplicate payment, and verified privacy matters are prioritized.
        </p>
      </LegalSection>

      <LegalSection id="security-reporting" number={4} title="Security & Abuse Reporting">
        <p>
          To report a suspected security vulnerability, unauthorized account access, or fake-review abuse, email{' '}
          <a href={`mailto:${LEGAL_ENTITY.officialEmail}`} className="text-blue-400 hover:underline">
            {LEGAL_ENTITY.officialEmail}
          </a>{' '}
          with the subject <strong>[Security Report]</strong> and relevant details. Please act responsibly and avoid
          disrupting production systems or accessing data belonging to other users while reporting an issue.
        </p>
      </LegalSection>
    </LegalPageLayout>
  );
}
