import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalPageLayout, LegalSection, type LegalSectionItem } from '@/components/legal/LegalPageLayout';
import { LEGAL_ENTITY } from '@/lib/legal-config';

export const metadata: Metadata = {
  title: 'Data Retention & Deletion Policy',
  description:
    'Data Retention & Deletion Policy for Review Pilot (ReviewAI) by Project Alpha IT Solutions. Explains retention purposes, deletion requests, legal/financial records, and backup limits.',
  alternates: {
    canonical: `${LEGAL_ENTITY.websiteUrl}/data-deletion`,
  },
  openGraph: {
    title: 'Data Retention & Deletion Policy | Review Pilot (ReviewAI)',
    description:
      'How business, customer, payment, security, and backup data is retained and how verified deletion requests are processed.',
    url: `${LEGAL_ENTITY.websiteUrl}/data-deletion`,
  },
};

const SECTIONS: LegalSectionItem[] = [
  { id: 'retention-principles', title: 'Data Retention Principles' },
  { id: 'data-categories', title: 'Categories of Data Retained' },
  { id: 'deletion-requests', title: 'Account & Data Deletion Request Process' },
  { id: 'legal-financial-exceptions', title: 'Retention of Legal, Financial & Security Records' },
  { id: 'backup-limitations', title: 'Backup & Third-Party Infrastructure Limitations' },
  { id: 'deletion-contact', title: 'Contact for Deletion Requests' },
];

export default function DataDeletionPage() {
  return (
    <LegalPageLayout
      title="Data Retention & Deletion Policy"
      subtitle="This Policy explains how Project Alpha IT Solutions retains and deletes business, customer, payment, and security records on Review Pilot (ReviewAI)."
      currentPath="/data-deletion"
      sections={SECTIONS}
    >
      <LegalSection id="retention-principles" number={1} title="Data Retention Principles">
        <p>
          {LEGAL_ENTITY.legalProviderName} retains business and customer data only for as long as reasonably necessary to
          deliver Review Pilot services, maintain active workspaces and analytics, enforce subscription entitlements,
          prevent fraud and abuse, resolve disputes, and comply with Indian legal, tax, and accounting obligations.
        </p>
      </LegalSection>

      <LegalSection id="data-categories" number={2} title="Categories of Data Retained">
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong>Business Account &amp; Profile Data:</strong> Retained while your account remains active and until
            deletion or closure is verified and processed.
          </li>
          <li>
            <strong>Customer Feedback, Ratings, Tags &amp; Drafts:</strong> Retained as part of the Business
            Customer&apos;s workspace analytics and feedback history while the business remains active, unless deleted
            or anonymized upon valid request.
          </li>
          <li>
            <strong>QR Scan Logs &amp; Usage Metering:</strong> Retained for analytics, quota enforcement, and abuse
            detection.
          </li>
          <li>
            <strong>Subscription History, Invoices &amp; Payment Records:</strong> Retained to preserve purchased
            subscription histories, Razorpay transaction reconciliation, chargeback evidence, and statutory accounting
            compliance.
          </li>
          <li>
            <strong>Security, Authentication &amp; Audit Logs:</strong> Retained to protect platform integrity, detect
            unauthorized activity, and maintain tamper-evident legal and compliance records.
          </li>
        </ul>
      </LegalSection>

      <LegalSection id="deletion-requests" number={3} title="Account & Data Deletion Request Process">
        <p>
          Account owners may initiate account deletion through authorized account settings or submit a formal data
          deletion request by emailing{' '}
          <a href={`mailto:${LEGAL_ENTITY.officialEmail}`} className="text-blue-400 hover:underline">
            {LEGAL_ENTITY.officialEmail}
          </a>.
        </p>
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong>Identity &amp; Ownership Verification:</strong> To prevent unauthorized or fraudulent deletion of
            business accounts or customer data, we require verification from the registered owner&apos;s email address
            and confirmation of the specific user account or business profile to be deleted.
          </li>
          <li>
            <strong>Deactivation &amp; Anonymization:</strong> Upon approval of a verified deletion request, active
            login access and public QR links for the deleted account/business are disabled, personal profile identifiers
            are removed or anonymized, and active API keys or staff memberships are revoked.
          </li>
          <li>
            <strong>End-Customer Requests:</strong> An End Customer seeking deletion of private feedback or details
            stored by a specific Business Customer may contact that business directly or email us with the business name
            and approximate submission details so we can coordinate appropriately.
          </li>
        </ul>
      </LegalSection>

      <LegalSection id="legal-financial-exceptions" number={4} title="Retention of Legal, Financial & Security Records">
        <p>
          Deleting an account or business profile does <strong>not</strong> delete records that we are legally required or
          reasonably permitted to retain, including:
        </p>
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong>Financial &amp; Tax Records:</strong> Razorpay order/payment IDs, subscription purchase records,
            refund records, and invoice history required under Indian tax, accounting, and financial regulations.
          </li>
          <li>
            <strong>Security &amp; Fraud Prevention Logs:</strong> Anonymized audit logs, chargeback evidence, trial-abuse
            prevention signals, and records subject to an active legal hold, dispute, or regulatory inquiry.
          </li>
        </ul>
      </LegalSection>

      <LegalSection id="backup-limitations" number={5} title="Backup & Third-Party Infrastructure Limitations">
        <p>
          Automated infrastructure backups maintained by our database and hosting providers are immutable for operational
          disaster recovery and expire naturally according to provider backup rotation cycles. Accordingly,{' '}
          <strong>we cannot promise immediate permanent erasure from every historical backup snapshot</strong> or from
          third-party logs beyond our direct control. However, deleted data is excluded from active systems and will
          not be restored into active use except where required for disaster recovery, in which case deletion will be
          re-applied.
        </p>
      </LegalSection>

      <LegalSection id="deletion-contact" number={6} title="Contact for Deletion Requests">
        <p>
          Submit account or data deletion requests to{' '}
          <a href={`mailto:${LEGAL_ENTITY.officialEmail}`} className="text-blue-400 hover:underline font-medium">
            {LEGAL_ENTITY.officialEmail}
          </a>{' '}
          with the subject <strong>[Privacy/Deletion]</strong>. For additional privacy disclosures, see our{' '}
          <Link href="/privacy" className="text-blue-400 hover:underline">Privacy Policy</Link> and{' '}
          <Link href="/contact" className="text-blue-400 hover:underline">Contact &amp; Grievance Information</Link>.
        </p>
      </LegalSection>
    </LegalPageLayout>
  );
}
