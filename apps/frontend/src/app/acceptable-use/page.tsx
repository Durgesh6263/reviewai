import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalPageLayout, LegalSection, type LegalSectionItem } from '@/components/legal/LegalPageLayout';
import { LEGAL_ENTITY } from '@/lib/legal-config';

export const metadata: Metadata = {
  title: 'Acceptable Use Policy',
  description:
    'Acceptable Use Policy for Review Pilot (ReviewAI) by Project Alpha IT Solutions. Prohibits fake reviews, review gating, spam, account abuse, and software misuse.',
  alternates: {
    canonical: `${LEGAL_ENTITY.websiteUrl}/acceptable-use`,
  },
  openGraph: {
    title: 'Acceptable Use Policy | Review Pilot (ReviewAI)',
    description:
      'Rules against fake reviews, review gating, unauthorized resale, security attacks, and subscription limit circumvention.',
    url: `${LEGAL_ENTITY.websiteUrl}/acceptable-use`,
  },
};

const SECTIONS: LegalSectionItem[] = [
  { id: 'purpose', title: 'Purpose & Applicability' },
  { id: 'review-integrity', title: 'Prohibited Review Manipulation & Gating' },
  { id: 'content-conduct', title: 'Prohibited Content, Spam & Customer Data Misuse' },
  { id: 'account-subscription', title: 'Account Sharing & Limit Circumvention' },
  { id: 'software-security', title: 'Software Copying, Resale & Security Attacks' },
  { id: 'enforcement', title: 'Investigation & Enforcement Rights' },
  { id: 'reporting', title: 'Reporting Violations' },
];

export default function AcceptableUsePage() {
  return (
    <LegalPageLayout
      title="Acceptable Use Policy"
      subtitle="This Acceptable Use Policy (AUP) defines prohibited conduct on Review Pilot (ReviewAI) to protect genuine customer authorship, third-party platform integrity, system security, and Project Alpha IT Solutions."
      currentPath="/acceptable-use"
      sections={SECTIONS}
    >
      <LegalSection id="purpose" number={1} title="Purpose & Applicability">
        <p>
          This Acceptable Use Policy applies to all Business Customers, staff members, administrators, and End Customers
          interacting with {LEGAL_ENTITY.displayProductName}. Compliance with this AUP is a mandatory condition of your{' '}
          <Link href="/terms" className="text-blue-400 hover:underline">Terms &amp; Conditions</Link>.
        </p>
      </LegalSection>

      <LegalSection id="review-integrity" number={2} title="Prohibited Review Manipulation & Gating">
        <p>You must use Review Pilot solely to facilitate genuine, voluntary feedback from real customers. You must not:</p>
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong>Fake Reviews &amp; Fabricated Experiences:</strong> Generate, solicit, incentivize, or submit
            reviews for visits, purchases, or services that did not genuinely occur, or post reviews written by staff,
            owners, agencies, or paid reviewers pretending to be customers.
          </li>
          <li>
            <strong>Review Gating &amp; Suppression:</strong> Block, hide, or prevent dissatisfied customers from
            accessing Google Reviews based on their star rating, or instruct staff to suppress honest negative feedback.
          </li>
          <li>
            <strong>Review Manipulation &amp; Unlawful Incentives:</strong> Offer cash, discounts, gifts, or conditional
            rewards in exchange for positive or five-star Google reviews contrary to Google policies or consumer laws.
          </li>
          <li>
            <strong>Unauthorized Auto-Posting:</strong> Attempt to automate, bot-submit, or post reviews to Google
            without the customer&apos;s own manual review and submission.
          </li>
          <li>
            <strong>Misrepresentation of Affiliation:</strong> Falsely represent that your business, feedback campaign, or
            Review Pilot is endorsed by, certified by, or affiliated with Google.
          </li>
        </ul>
      </LegalSection>

      <LegalSection id="content-conduct" number={3} title="Prohibited Content, Spam & Customer Data Misuse">
        <ul className="list-disc pl-5 space-y-2">
          <li>Do not submit, generate, or transmit illegal, defamatory, harassing, abusive, hateful, discriminatory, sexually explicit, or fraudulent content.</li>
          <li>Do not use the Platform for automated spam, mass deceptive review generation, phishing, or unsolicited marketing blasts.</li>
          <li>Do not misuse customer feedback, contact details, or CRM entries collected through the Platform in violation of applicable privacy laws or without lawful basis.</li>
          <li>Do not impersonate any individual, business, or Review Pilot / {LEGAL_ENTITY.legalProviderName} personnel.</li>
        </ul>
      </LegalSection>

      <LegalSection id="account-subscription" number={4} title="Account Sharing & Limit Circumvention">
        <ul className="list-disc pl-5 space-y-2">
          <li>Do not share login credentials across unrelated businesses or unauthorized third parties.</li>
          <li>Do not create multiple accounts, rotate business profiles, or exploit technical workflows to bypass Free Trial limits, monthly QR scan quotas, or AI generation limits.</li>
          <li>Do not configure third-party or unauthorized business Google review links that you are not authorized to represent.</li>
        </ul>
      </LegalSection>

      <LegalSection id="software-security" number={5} title="Software Copying, Resale & Security Attacks">
        <ul className="list-disc pl-5 space-y-2">
          <li>Do not copy, scrape, clone, mirror, redistribute, sublicense, or resell Review Pilot software, UI, templates, or APIs without written authorization from {LEGAL_ENTITY.legalProviderName}.</li>
          <li>Do not reverse engineer, decompile, or attempt to extract source code or proprietary prompts, except where expressly permitted by mandatory law.</li>
          <li>Do not probe, scan, test vulnerabilities, perform denial-of-service attacks, inject malware/XSS/SQL payloads, bypass authentication/RLS, or abuse API endpoints.</li>
        </ul>
      </LegalSection>

      <LegalSection id="enforcement" number={6} title="Investigation & Enforcement Rights">
        <p>
          {LEGAL_ENTITY.legalProviderName} reserves the right to investigate suspected violations and take proportionate
          enforcement action, including:
        </p>
        <ul className="list-disc pl-5 space-y-2">
          <li>Issuing warnings or requesting immediate corrective action.</li>
          <li>Removing or disabling offending QR links, tags, or prohibited content.</li>
          <li>Temporarily restricting features, rate-limiting traffic, or suspending account access.</li>
          <li>Permanently terminating accounts for serious, repeated, or fraudulent violations.</li>
          <li>Preserving relevant audit logs and transaction records and cooperating with lawful government, regulatory, or court requests.</li>
        </ul>
        <p>
          Where practicable and safe, we will provide notice of enforcement actions and an opportunity to respond via{' '}
          <a href={`mailto:${LEGAL_ENTITY.officialEmail}`} className="text-blue-400 hover:underline">{LEGAL_ENTITY.officialEmail}</a>,
          except where immediate action is necessary for security, fraud prevention, or legal compliance.
        </p>
      </LegalSection>

      <LegalSection id="reporting" number={7} title="Reporting Violations">
        <p>
          If you become aware of fake review abuse, security vulnerabilities, or misuse of Review Pilot, please report it
          immediately to{' '}
          <a href={`mailto:${LEGAL_ENTITY.officialEmail}`} className="text-blue-400 hover:underline">
            {LEGAL_ENTITY.officialEmail}
          </a>.
        </p>
      </LegalSection>
    </LegalPageLayout>
  );
}
