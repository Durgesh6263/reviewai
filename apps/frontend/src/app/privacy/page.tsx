import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalPageLayout, LegalSection, type LegalSectionItem } from '@/components/legal/LegalPageLayout';
import { LEGAL_ENTITY } from '@/lib/legal-config';

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description:
    'Privacy Policy for Review Pilot (ReviewAI) by Project Alpha IT Solutions. Details data collection, AI processing, third-party providers, storage, and user rights.',
  alternates: {
    canonical: `${LEGAL_ENTITY.websiteUrl}/privacy`,
  },
  openGraph: {
    title: 'Privacy Policy | Review Pilot (ReviewAI)',
    description:
      'Transparent disclosure of business and customer data collection, Google Gemini API processing, security practices, and privacy rights.',
    url: `${LEGAL_ENTITY.websiteUrl}/privacy`,
  },
};

const SECTIONS: LegalSectionItem[] = [
  { id: 'overview', title: 'Entity Identity & Scope' },
  { id: 'information-collected', title: 'Information We Collect' },
  { id: 'purposes-processing', title: 'Purposes of Processing' },
  { id: 'ai-gemini-disclosure', title: 'AI Processing & Google Gemini Disclosures' },
  { id: 'third-party-providers', title: 'Third-Party Service Providers' },
  { id: 'cookies-storage', title: 'Cookies & Browser Storage' },
  { id: 'data-security', title: 'Data Security Measures' },
  { id: 'retention-deletion', title: 'Data Retention & Deletion' },
  { id: 'privacy-rights', title: 'Your Privacy Rights & Choices' },
  { id: 'childrens-data', title: 'Children’s Privacy' },
  { id: 'cross-border-updates', title: 'Cross-Border Processing & Policy Updates' },
  { id: 'privacy-contact', title: 'Privacy Contact & Grievance Redressal' },
];

export default function PrivacyPage() {
  return (
    <LegalPageLayout
      title="Privacy Policy"
      subtitle="This Privacy Policy explains how Project Alpha IT Solutions collects, uses, stores, and protects personal and business information on Review Pilot (ReviewAI)."
      currentPath="/privacy"
      sections={SECTIONS}
    >
      <LegalSection id="overview" number={1} title="Entity Identity & Scope">
        <p>
          <strong>{LEGAL_ENTITY.displayProductName}</strong> is operated by{' '}
          <strong>{LEGAL_ENTITY.legalProviderName}</strong>, a {LEGAL_ENTITY.legalStructure} of{' '}
          {LEGAL_ENTITY.proprietorName}, based in {LEGAL_ENTITY.country}.
        </p>
        <p>
          This Policy applies to: (a) Business Customers, account owners, and authorized staff who register and manage
          accounts on {LEGAL_ENTITY.websiteUrl}; and (b) End Customers who scan a business&apos;s QR code to submit ratings,
          experience tags, optional notes, or private feedback.
        </p>
      </LegalSection>

      <LegalSection id="information-collected" number={2} title="Information We Collect">
        <p>We collect only the information reasonably necessary to operate the Service:</p>
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong>Business Account &amp; Profile Data:</strong> Full name, email address, securely hashed password,
            business name, business category, logo URL, address/city/phone details you choose to provide, Google review
            URL / Place ID, experience tags, and staff membership records.
          </li>
          <li>
            <strong>Customer QR Feedback &amp; Review Session Data:</strong> Selected language, star rating (1–5),
            selected experience tags, optional short customer notes, private feedback text (for lower-rating feedback
            forms), generated review drafts, and customer-edited review text. No customer login or registration is
            required to scan a QR code.
          </li>
          <li>
            <strong>Business-Entered Customer Records:</strong> If a Business Customer uses the dashboard customer
            management feature, they may store customer contact or billing details (such as name, phone, email, company
            name, or tax ID) on their own initiative and responsibility.
          </li>
          <li>
            <strong>Technical &amp; Usage Logs:</strong> IP address, user-agent/browser/device metadata, referrer, and
            timestamps logged during QR code scans, authentication sessions, and security audit events.
          </li>
          <li>
            <strong>Subscription &amp; Payment References:</strong> Plan selection, subscription status, quota usage,
            Razorpay order IDs, Razorpay payment IDs, currency, and amount paid. We do <strong>not</strong> store your
            card numbers, CVV, or UPI PINs; those are handled directly by Razorpay.
          </li>
          <li>
            <strong>Support &amp; Grievance Communications:</strong> Emails and attachments sent to{' '}
            <a href={`mailto:${LEGAL_ENTITY.officialEmail}`} className="text-blue-400 hover:underline">{LEGAL_ENTITY.officialEmail}</a>.
          </li>
        </ul>
      </LegalSection>

      <LegalSection id="purposes-processing" number={3} title="Purposes of Processing">
        <p>We process collected data for the following purposes:</p>
        <ul className="list-disc pl-5 space-y-2">
          <li>To create and authenticate business accounts, manage workspaces, and enforce role-based access control.</li>
          <li>To operate QR code review flows, generate editable review suggestions, and deliver private feedback to the relevant Business Customer.</li>
          <li>To meter subscription quotas, process payments via Razorpay, prevent duplicate charges, and maintain billing records.</li>
          <li>To detect, prevent, and investigate fraud, abuse, trial circumvention, unauthorized access, and security incidents.</li>
          <li>To generate operational analytics for Business Customers and monitor system health/errors.</li>
          <li>To comply with applicable Indian legal, tax, accounting, and regulatory obligations.</li>
        </ul>
      </LegalSection>

      <LegalSection id="ai-gemini-disclosure" number={4} title="AI Processing & Google Gemini Disclosures">
        <p>
          When an End Customer uses the AI-assisted review draft feature, the business name/category, selected rating,
          selected language, selected experience tags, and optional customer notes are transmitted to the{' '}
          <strong>Google Gemini API</strong> to generate an editable draft suggestion.
        </p>
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong>Do Not Submit Sensitive Personal Information:</strong> End Customers and Business Customers must not
            enter sensitive personal data (such as Aadhaar, PAN, financial/card details, passwords, or private medical
            records) into review notes or prompts.
          </li>
          <li>
            <strong>Third-Party AI Terms:</strong> Data sent to Google Gemini API is subject to Google&apos;s applicable
            Gemini API terms and privacy policies. Depending on the active API tier/configuration, Google&apos;s API terms
            determine whether submitted prompts may be logged, reviewed, or used by Google for abuse monitoring or
            product improvement; therefore, we do not guarantee that external AI providers never retain submitted text.
          </li>
          <li>
            <strong>Template Fallback:</strong> When Gemini API is unavailable, restricted, or rate-limited, Review Pilot
            generates a draft locally using built-in template logic without sending data to an external AI model.
          </li>
        </ul>
      </LegalSection>

      <LegalSection id="third-party-providers" number={5} title="Third-Party Service Providers">
        <p>We rely on the following actual service providers to host and deliver Review Pilot:</p>
        <ul className="list-disc pl-5 space-y-2">
          <li><strong>Supabase:</strong> Managed PostgreSQL database and data storage infrastructure.</li>
          <li><strong>Vercel:</strong> Frontend web hosting and edge delivery.</li>
          <li><strong>Render:</strong> Backend API hosting and runtime infrastructure.</li>
          <li><strong>Google Gemini API:</strong> AI-assisted review draft generation.</li>
          <li><strong>Razorpay:</strong> Indian payment gateway processing for subscription orders and payment verification.</li>
          <li><strong>Sentry:</strong> Application error and reliability monitoring (configured to strip request cookies).</li>
          <li><strong>Resend:</strong> Configured in our backend infrastructure for transactional emails once email workflows are enabled.</li>
        </ul>
      </LegalSection>

      <LegalSection id="cookies-storage" number={6} title="Cookies & Browser Storage">
        <p>
          Review Pilot does <strong>not</strong> use third-party advertising cookies or behavioral ad-tracking pixels.
        </p>
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong>Browser localStorage:</strong> Used on business dashboards to maintain authentication session tokens,
            user profile state, and active business workspace selection.
          </li>
          <li>
            <strong>Browser sessionStorage:</strong> Used temporarily during a customer QR visit to preserve business
            lookup details, scan reference, and session continuity across steps (with an in-memory fallback for
            restricted mobile browsers).
          </li>
          <li>
            <strong>Third-Party Cookies:</strong> Razorpay checkout modals may set strictly necessary session/security
            cookies when you initiate a payment.
          </li>
        </ul>
      </LegalSection>

      <LegalSection id="data-security" number={7} title="Data Security Measures">
        <p>
          We implement reasonable technical and organizational safeguards, including HTTPS/TLS encryption in transit,
          bcrypt password hashing, JWT access/refresh token rotation, server-side input validation, rate limiting, and
          PostgreSQL Row-Level Security (RLS) controls. However, no internet transmission or storage system is 100%
          secure, and we cannot guarantee absolute security against all threats.
        </p>
      </LegalSection>

      <LegalSection id="retention-deletion" number={8} title="Data Retention & Deletion">
        <p>
          We retain data only as long as reasonably necessary for service delivery, account administration, security
          monitoring, fraud prevention, and statutory legal/tax compliance. Please review our{' '}
          <Link href="/data-deletion" className="text-blue-400 hover:underline">Data Retention &amp; Deletion Policy</Link>{' '}
          for full details on retention categories, deletion requests, legal holds, and backup limitations.
        </p>
      </LegalSection>

      <LegalSection id="privacy-rights" number={9} title="Your Privacy Rights & Choices">
        <p>Subject to identity verification and applicable Indian law, you may request to:</p>
        <ul className="list-disc pl-5 space-y-2">
          <li>Access or export account and business data associated with your account.</li>
          <li>Correct or update inaccurate account or business profile details.</li>
          <li>Request deletion of your business account or eligible personal data, subject to mandatory legal and financial record retention.</li>
          <li>Withdraw optional consent or raise a privacy concern or grievance.</li>
        </ul>
        <p>
          End Customers whose data was entered into a Business Customer&apos;s CRM list should contact that Business
          Customer directly, or write to us if assistance is needed.
        </p>
      </LegalSection>

      <LegalSection id="childrens-data" number={10} title="Children’s Privacy">
        <p>
          Review Pilot is a B2B SaaS platform intended for adults and authorized business representatives aged 18 and
          above. We do not knowingly collect personal data from children under 18. If you believe a minor has provided
          personal data, please contact us so we can review and remove it appropriately.
        </p>
      </LegalSection>

      <LegalSection id="cross-border-updates" number={11} title="Cross-Border Processing & Policy Updates">
        <p>
          Our third-party cloud, database, AI, and hosting providers may process or store data on servers located in
          India or other jurisdictions in accordance with applicable law. We may update this Privacy Policy from time
          to time; updates will be posted on this page with an updated Effective Date and Last Updated date.
        </p>
      </LegalSection>

      <LegalSection id="privacy-contact" number={12} title="Privacy Contact & Grievance Redressal">
        <p>
          For privacy questions, data access/deletion requests, or grievances, contact our designated Grievance Officer{' '}
          <strong>{LEGAL_ENTITY.grievanceOfficerName}</strong> ({LEGAL_ENTITY.grievanceOfficerDesignation}) at{' '}
          <strong>{LEGAL_ENTITY.legalProviderName}</strong>, {LEGAL_ENTITY.businessAddress}:
        </p>
        <ul className="list-disc pl-5 space-y-1">
          <li>
            <strong>Email:</strong>{' '}
            <a href={`mailto:${LEGAL_ENTITY.officialEmail}`} className="text-blue-400 hover:underline">
              {LEGAL_ENTITY.officialEmail}
            </a>
          </li>
          <li>
            <strong>Phone:</strong>{' '}
            <a href={`tel:${LEGAL_ENTITY.officialPhone.replace(/\s+/g, '')}`} className="text-blue-400 hover:underline">
              {LEGAL_ENTITY.officialPhone}
            </a>
          </li>
        </ul>
        <p>
          We aim to acknowledge privacy complaints and grievances within 48 hours and resolve verified matters
          within one (1) month of receipt, in alignment with applicable Indian law. See our{' '}
          <Link href="/contact" className="text-blue-400 hover:underline">Contact &amp; Grievance Information</Link> page
          for full escalation instructions.
        </p>
      </LegalSection>
    </LegalPageLayout>
  );
}
