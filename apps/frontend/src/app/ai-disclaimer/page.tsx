import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalPageLayout, LegalSection, type LegalSectionItem } from '@/components/legal/LegalPageLayout';
import { LEGAL_ENTITY } from '@/lib/legal-config';

export const metadata: Metadata = {
  title: 'AI & Review Disclaimer',
  description:
    'AI & Review Disclaimer for Review Pilot (ReviewAI) by Project Alpha IT Solutions. Explains editable AI drafts, manual Google posting, template fallback, and no-guarantee terms.',
  alternates: {
    canonical: `${LEGAL_ENTITY.websiteUrl}/ai-disclaimer`,
  },
  openGraph: {
    title: 'AI & Review Disclaimer | Review Pilot (ReviewAI)',
    description:
      'Important disclosures regarding AI-generated review drafts, customer verification, template fallback, and Google non-affiliation.',
    url: `${LEGAL_ENTITY.websiteUrl}/ai-disclaimer`,
  },
};

const SECTIONS: LegalSectionItem[] = [
  { id: 'draft-suggestions', title: 'AI Drafts Are Editable Suggestions, Not Verified Facts' },
  { id: 'customer-control', title: 'Customer Verification & Manual Google Submission' },
  { id: 'no-guarantees', title: 'No Guarantee of Ratings, Reviews or Google Rankings' },
  { id: 'google-independence', title: 'Google Independence & Policy Compliance' },
  { id: 'ai-availability-fallback', title: 'Third-Party AI Availability & Template Fallback' },
  { id: 'sensitive-healthcare', title: 'Sensitive Information & Healthcare Feedback Notice' },
  { id: 'liability-scope', title: 'Limitation of Liability' },
];

export default function AiDisclaimerPage() {
  return (
    <LegalPageLayout
      title="AI & Review Disclaimer"
      subtitle="Important disclosures explaining how AI-assisted review drafts and template fallbacks work on Review Pilot (ReviewAI), and why customers and businesses remain responsible for authentic content."
      currentPath="/ai-disclaimer"
      sections={SECTIONS}
    >
      <LegalSection id="draft-suggestions" number={1} title="AI Drafts Are Editable Suggestions, Not Verified Facts">
        <p>
          Review drafts generated on Review Pilot are <strong>automated suggestions</strong> created from the
          customer&apos;s selected rating, experience highlights, language choice, and optional notes. AI outputs may
          occasionally contain inaccuracies, generic phrasing, or wording that does not perfectly match a specific visit.
        </p>
        <p>
          <strong>Customer Verification Required:</strong> Customers must carefully read, verify, and edit any suggested
          draft before copying or publishing it, ensuring the final text accurately and honestly reflects their genuine
          personal experience.
        </p>
      </LegalSection>

      <LegalSection id="customer-control" number={2} title="Customer Verification & Manual Google Submission">
        <ul className="list-disc pl-5 space-y-2">
          <li>Review Pilot <strong>does not automatically post or publish reviews</strong> to Google on any customer&apos;s or business&apos;s behalf.</li>
          <li>The End Customer retains full, independent control over whether to edit, copy, discard, or manually paste and submit a review on Google.</li>
          <li>Businesses must never force, coerce, or restrict customers from expressing honest opinions or accessing Google Reviews.</li>
        </ul>
      </LegalSection>

      <LegalSection id="no-guarantees" number={3} title="No Guarantee of Ratings, Reviews or Google Rankings">
        <p>
          {LEGAL_ENTITY.legalProviderName} makes <strong>no guarantee, warranty, or representation</strong> that using
          Review Pilot will result in:
        </p>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>Positive reviews or five-star ratings</li>
          <li>A specific number of published Google reviews</li>
          <li>Higher Google Maps or search rankings</li>
          <li>Increased customer traffic, leads, sales, or revenue</li>
        </ul>
      </LegalSection>

      <LegalSection id="google-independence" number={4} title="Google Independence & Policy Compliance">
        <p>
          Review Pilot (ReviewAI) and {LEGAL_ENTITY.legalProviderName} are independent and are{' '}
          <strong>not affiliated with, sponsored by, or endorsed by Google LLC</strong>. Google Maps and Google Business
          Profile are trademarks and services of Google LLC.
        </p>
        <p>
          Google independently moderates, filters, delays, or removes reviews according to Google&apos;s own automated
          systems and policies, and Google policy or platform changes may affect how external review links function. We
          have no control over Google&apos;s moderation decisions.
        </p>
      </LegalSection>

      <LegalSection id="ai-availability-fallback" number={5} title="Third-Party AI Availability & Template Fallback">
        <p>
          AI draft generation relies on third-party infrastructure (Google Gemini API) and may be affected by network
          latency, regional restrictions, provider quotas, rate limits, or third-party service outages.
        </p>
        <p>
          When AI generation is unavailable or throttled, Review Pilot may use a deterministic{' '}
          <strong>template fallback</strong> to generate an editable draft locally. Template-generated drafts are
          clearly distinguished in system attribution and must not be falsely represented as live AI-generated output.
        </p>
      </LegalSection>

      <LegalSection id="sensitive-healthcare" number={6} title="Sensitive Information & Healthcare Feedback Notice">
        <p>
          Customers should avoid entering sensitive personal, financial, identification, or confidential medical details
          into feedback notes or review drafts. For clinics, hospitals, pharmacies, or healthcare businesses, feedback
          and review drafts must never fabricate medical outcomes, clinical claims, diagnoses, or treatment results.
        </p>
      </LegalSection>

      <LegalSection id="liability-scope" number={7} title="Limitation of Liability">
        <p>
          To the maximum extent permitted by applicable Indian law, {LEGAL_ENTITY.legalProviderName} disclaims liability
          for user-edited or customer-published review content and for third-party platform moderation actions, subject
          always to mandatory statutory rights and our{' '}
          <Link href="/terms" className="text-blue-400 hover:underline">Terms &amp; Conditions</Link>.
        </p>
      </LegalSection>
    </LegalPageLayout>
  );
}
