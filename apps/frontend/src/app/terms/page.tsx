import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalPageLayout, LegalSection, type LegalSectionItem } from '@/components/legal/LegalPageLayout';
import { LEGAL_ENTITY } from '@/lib/legal-config';

export const metadata: Metadata = {
  title: 'Terms & Conditions',
  description:
    'Terms & Conditions governing access to and use of Review Pilot (ReviewAI), operated by Project Alpha IT Solutions, India.',
  alternates: {
    canonical: `${LEGAL_ENTITY.websiteUrl}/terms`,
  },
  openGraph: {
    title: 'Terms & Conditions | Review Pilot (ReviewAI)',
    description:
      'Platform usage rules, software license, intellectual property protection, limitation of liability, and Indian governing law.',
    url: `${LEGAL_ENTITY.websiteUrl}/terms`,
  },
};

const SECTIONS: LegalSectionItem[] = [
  { id: 'definitions', title: 'Definitions & Scope' },
  { id: 'agreement-eligibility', title: 'Agreement Formation & Eligibility' },
  { id: 'account-registration', title: 'Account Registration & Security' },
  { id: 'software-license', title: 'Limited Software License' },
  { id: 'intellectual-property', title: 'Intellectual Property & Source Code Protection' },
  { id: 'prohibited-conduct', title: 'Copying, Resale & Misuse Restrictions' },
  { id: 'subscriptions-payments', title: 'Subscriptions, Fees & Taxes' },
  { id: 'third-party-services', title: 'Third-Party Dependencies & Google Policies' },
  { id: 'availability-ai', title: 'Service Availability, AI Drafts & No Guarantees' },
  { id: 'suspension-termination', title: 'Account Suspension & Termination' },
  { id: 'warranties-liability', title: 'Warranty Disclaimers & Limitation of Liability' },
  { id: 'indemnification', title: 'Indemnification' },
  { id: 'modifications', title: 'Policy Modifications & Notices' },
  { id: 'governing-law', title: 'Governing Law, Jurisdiction & General Terms' },
];

export default function TermsPage() {
  return (
    <LegalPageLayout
      title="Terms & Conditions"
      subtitle="These Terms & Conditions form a legally binding agreement between you (and the business entity you represent) and Project Alpha IT Solutions governing your use of Review Pilot (ReviewAI)."
      currentPath="/terms"
      sections={SECTIONS}
    >
      <LegalSection id="definitions" number={1} title="Definitions & Scope">
        <p>
          <strong>&ldquo;Company&rdquo;</strong>, <strong>&ldquo;we&rdquo;</strong>, <strong>&ldquo;us&rdquo;</strong>, or{' '}
          <strong>&ldquo;our&rdquo;</strong> refers to <strong>{LEGAL_ENTITY.legalProviderName}</strong>, a{' '}
          {LEGAL_ENTITY.legalStructure} of {LEGAL_ENTITY.proprietorName}, operating in {LEGAL_ENTITY.country}.
        </p>
        <p>
          <strong>&ldquo;Platform&rdquo;</strong> or <strong>&ldquo;Service&rdquo;</strong> refers to{' '}
          <strong>{LEGAL_ENTITY.displayProductName}</strong>, including our web application at{' '}
          <span className="text-slate-200">{LEGAL_ENTITY.websiteUrl}</span>, business dashboards, QR code review
          collection pages, backend APIs, software code, and related documentation.
        </p>
        <p>
          <strong>&ldquo;Business Customer&rdquo;</strong> or <strong>&ldquo;you&rdquo;</strong> refers to any business,
          organization, proprietor, or authorized representative registering for or using the Platform.{' '}
          <strong>&ldquo;End Customer&rdquo;</strong> refers to an individual who scans a Business Customer&apos;s QR code
          to submit feedback or draft a review.
        </p>
        <p>
          These Terms incorporate our{' '}
          <Link href="/privacy" className="text-blue-400 hover:underline">Privacy Policy</Link>,{' '}
          <Link href="/subscription-agreement" className="text-blue-400 hover:underline">Subscription Agreement</Link>,{' '}
          <Link href="/refund-policy" className="text-blue-400 hover:underline">Refund &amp; Cancellation Policy</Link>,{' '}
          <Link href="/acceptable-use" className="text-blue-400 hover:underline">Acceptable Use Policy</Link>,{' '}
          <Link href="/ai-disclaimer" className="text-blue-400 hover:underline">AI &amp; Review Disclaimer</Link>, and{' '}
          <Link href="/data-deletion" className="text-blue-400 hover:underline">Data Retention &amp; Deletion Policy</Link>.
        </p>
      </LegalSection>

      <LegalSection id="agreement-eligibility" number={2} title="Agreement Formation & Eligibility">
        <p>
          By creating an account, clicking to accept these Terms, accessing the dashboard, or purchasing a subscription,
          you confirm that you are at least 18 years old, legally competent to enter into a binding contract under the
          Indian Contract Act, 1872, and duly authorized to bind the business on whose behalf you act.
        </p>
        <p>
          If you do not agree to these Terms, you must not register for, access, or use the Platform.
        </p>
      </LegalSection>

      <LegalSection id="account-registration" number={3} title="Account Registration & Security">
        <ul className="list-disc pl-5 space-y-2">
          <li>You must provide accurate, current, and complete registration and business profile details and keep them updated.</li>
          <li>You are responsible for safeguarding your login credentials, API keys, and authorized team access, and for all activity occurring under your account.</li>
          <li>You must notify us promptly at <a href={`mailto:${LEGAL_ENTITY.officialEmail}`} className="text-blue-400 hover:underline">{LEGAL_ENTITY.officialEmail}</a> if you suspect unauthorized access or a security compromise.</li>
          <li>Business Customers must provide accurate Google review links or Google Place IDs belonging exclusively to their own authorized business locations.</li>
        </ul>
      </LegalSection>

      <LegalSection id="software-license" number={4} title="Limited Software License">
        <p>
          Subject to your ongoing compliance with these Terms, the Acceptable Use Policy, and timely payment of applicable
          fees, {LEGAL_ENTITY.legalProviderName} grants you a limited, revocable, non-exclusive, non-transferable,
          non-sublicensable license to access and use the Platform strictly for your internal business feedback and
          customer-controlled review collection workflows during your active trial or subscription term.
        </p>
        <p>
          No ownership rights in the software or Platform are transferred to you. All rights not expressly granted are
          reserved by {LEGAL_ENTITY.legalProviderName}.
        </p>
      </LegalSection>

      <LegalSection id="intellectual-property" number={5} title="Intellectual Property & Source Code Protection">
        <p>
          All right, title, and interest in and to {LEGAL_ENTITY.displayProductName}—including source code, object code,
          database schemas, APIs, user interface designs, workflows, prompt templates, fallback templates, trademarks,
          logos, trade names, and documentation—are and remain the exclusive intellectual property of{' '}
          {LEGAL_ENTITY.legalProviderName} and its licensors, protected under the Copyright Act, 1957, Trade Marks Act,
          1999, and applicable laws.
        </p>
        <p>
          You retain ownership of your own business name, logo, customer CRM entries, and feedback data submitted into
          your account, and you grant us a limited, non-exclusive license to host, process, and display such content
          solely as needed to provide, secure, and maintain the Service.
        </p>
      </LegalSection>

      <LegalSection id="prohibited-conduct" number={6} title="Copying, Resale & Misuse Restrictions">
        <p>Except as expressly permitted by applicable non-waivable law, you agree not to:</p>
        <ul className="list-disc pl-5 space-y-2">
          <li>Copy, reproduce, modify, adapt, translate, distribute, publish, or create derivative works of any part of the Platform or its source code.</li>
          <li>Decompile, disassemble, or reverse engineer the Platform, APIs, or security mechanisms, except to the narrow extent expressly permitted by mandatory law.</li>
          <li>Rent, lease, sell, resell, sublicense, white-label without authorization, or commercially exploit access to the Platform for third parties.</li>
          <li>Share accounts across unrelated businesses, circumvent subscription or AI/QR usage limits, or automate scraping or abusive requests.</li>
          <li>Use the Platform for fake reviews, review gating, deceptive practices, or any activity prohibited by our <Link href="/acceptable-use" className="text-blue-400 hover:underline">Acceptable Use Policy</Link>.</li>
        </ul>
      </LegalSection>

      <LegalSection id="subscriptions-payments" number={7} title="Subscriptions, Fees & Taxes">
        <p>
          Paid plans, free trials, usage quotas, renewals, and payment obligations are governed by our{' '}
          <Link href="/subscription-agreement" className="text-blue-400 hover:underline">Subscription Agreement</Link> and{' '}
          <Link href="/refund-policy" className="text-blue-400 hover:underline">Refund &amp; Cancellation Policy</Link>.
          Payments are processed through authorized payment gateways (such as Razorpay) or approved invoicing where
          offered. All fees are exclusive of applicable Indian taxes unless explicitly stated otherwise.
        </p>
      </LegalSection>

      <LegalSection id="third-party-services" number={8} title="Third-Party Dependencies & Google Policies">
        <p>
          The Platform integrates with or relies on third-party infrastructure and services, including Supabase, Vercel,
          Render, Google Gemini API, Razorpay, and email infrastructure. Your use of third-party platforms (including
          Google Maps and Google Business Profile) is governed by their respective terms and policies.
        </p>
        <p>
          We are not responsible for outages, regional restrictions, policy changes, API limits, or content moderation
          decisions made by Google or any third-party provider.
        </p>
      </LegalSection>

      <LegalSection id="availability-ai" number={9} title="Service Availability, AI Drafts & No Guarantees">
        <p>
          While we strive for reliable operations and may use deterministic template fallback when AI providers are
          unavailable or rate-limited, we do not guarantee uninterrupted, error-free, or continuous availability.
          Maintenance, security updates, or third-party provider issues may cause temporary disruptions.
        </p>
        <p>
          <strong>No Commercial Guarantees:</strong> {LEGAL_ENTITY.legalProviderName} makes no guarantee or promise
          regarding Google search rankings, Google Maps visibility, customer review volume, five-star ratings, Google
          review retention, customer conversion, sales, or revenue growth. See our{' '}
          <Link href="/ai-disclaimer" className="text-blue-400 hover:underline">AI &amp; Review Disclaimer</Link>.
        </p>
      </LegalSection>

      <LegalSection id="suspension-termination" number={10} title="Account Suspension & Termination">
        <p>
          We may temporarily restrict, suspend, or terminate your account or QR access immediately (with notice where
          practicable, or without prior notice in urgent security, fraud, legal, or payment-default cases) if:
        </p>
        <ul className="list-disc pl-5 space-y-2">
          <li>You breach these Terms, the Acceptable Use Policy, or applicable law.</li>
          <li>Your payment fails, is reversed, or involves a fraudulent chargeback.</li>
          <li>Your account creates security, legal, or reputational risk for the Platform, End Customers, or third parties.</li>
        </ul>
        <p>
          Upon termination, your right to use the Service ceases immediately. Financial, tax, and audit records may be
          retained as described in our{' '}
          <Link href="/data-deletion" className="text-blue-400 hover:underline">Data Retention &amp; Deletion Policy</Link>.
        </p>
      </LegalSection>

      <LegalSection id="warranties-liability" number={11} title="Warranty Disclaimers & Limitation of Liability">
        <p>
          To the fullest extent permitted by applicable Indian law, the Platform and all AI-assisted or template-generated
          outputs are provided on an <strong>&ldquo;AS IS&rdquo;</strong> and <strong>&ldquo;AS AVAILABLE&rdquo;</strong>{' '}
          basis without warranties of any kind, whether express, implied, or statutory, including implied warranties of
          merchantability, fitness for a particular purpose, or non-infringement.
        </p>
        <p>
          To the maximum extent permitted by law, {LEGAL_ENTITY.legalProviderName} and its proprietor shall not be liable
          for any indirect, incidental, special, consequential, punitive, or exemplary damages, including loss of profits,
          revenue, goodwill, business reputation, data, or Google review removal.
        </p>
        <p>
          To the extent permitted by applicable law, our total aggregate liability arising out of or relating to the
          Platform or these Terms shall not exceed the total subscription fees actually paid by you to{' '}
          {LEGAL_ENTITY.legalProviderName} during the <strong>three (3) months</strong> immediately preceding the event
          giving rise to the claim (or <strong>INR 1,000</strong> if you are using a free trial without paid fees).
          Nothing in these Terms excludes or limits liability for fraud, willful misconduct, or any liability that cannot
          lawfully be excluded or limited under applicable Indian law.
        </p>
      </LegalSection>

      <LegalSection id="indemnification" number={12} title="Indemnification">
        <p>
          You agree to indemnify, defend, and hold harmless {LEGAL_ENTITY.legalProviderName} and its proprietor from
          and against claims, damages, losses, liabilities, and reasonable legal costs arising out of: (a) your breach
          of these Terms or the Acceptable Use Policy; (b) unlawful review manipulation, deceptive marketing, or misuse of
          customer personal data; or (c) any content, branding, or destination URLs configured by you.
        </p>
      </LegalSection>

      <LegalSection id="modifications" number={13} title="Policy Modifications & Notices">
        <p>
          We may update these Terms or related policies from time to time to reflect legal, security, or operational
          changes. Updated versions will be published on the Platform with a revised Effective Date and Last Updated
          date. Material changes affecting active users will be communicated through reasonable notice (such as dashboard
          notice or registered email where available). Continued use after the effective date constitutes acceptance of
          the updated Terms; however, material modifications will not retroactively reduce already-purchased active
          subscription entitlements during their remaining term.
        </p>
      </LegalSection>

      <LegalSection id="governing-law" number={14} title="Governing Law, Jurisdiction & General Terms">
        <p>
          These Terms are governed by and construed in accordance with the laws of <strong>India</strong>. Subject to
          applicable mandatory statutory rights, any dispute not resolved amicably through our grievance channel at{' '}
          <a href={`mailto:${LEGAL_ENTITY.officialEmail}`} className="text-blue-400 hover:underline">{LEGAL_ENTITY.officialEmail}</a>{' '}
          or by contacting our Grievance Officer ({LEGAL_ENTITY.grievanceOfficerName}, {LEGAL_ENTITY.officialPhone}) shall
          be subject to the jurisdiction of competent courts in Madhya Pradesh, India (with principal place of business in
          Sarangpur, District Rajgarh, Madhya Pradesh).
        </p>
        <p>
          Neither party is liable for delays caused by Force Majeure events beyond reasonable control (including natural
          disasters, government restrictions, telecom/internet failures, or third-party cloud outages). If any provision
          is held invalid or unenforceable, the remaining provisions continue in full force. Failure to enforce any right
          is not a waiver. These Terms and the referenced policies constitute the entire agreement between the parties.
        </p>
      </LegalSection>
    </LegalPageLayout>
  );
}
