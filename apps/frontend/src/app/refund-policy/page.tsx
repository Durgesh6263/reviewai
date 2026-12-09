import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalPageLayout, LegalSection, type LegalSectionItem } from '@/components/legal/LegalPageLayout';
import { LEGAL_ENTITY } from '@/lib/legal-config';

export const metadata: Metadata = {
  title: 'Refund & Cancellation Policy',
  description:
    'Refund & Cancellation Policy for Review Pilot (ReviewAI) by Project Alpha IT Solutions. Covers non-refundable terms, duplicate payments, cancellation, and statutory rights.',
  alternates: {
    canonical: `${LEGAL_ENTITY.websiteUrl}/refund-policy`,
  },
  openGraph: {
    title: 'Refund & Cancellation Policy | Review Pilot (ReviewAI)',
    description:
      'Clear rules on subscription activation, cancellation, duplicate/erroneous transactions, chargebacks, and statutory protections.',
    url: `${LEGAL_ENTITY.websiteUrl}/refund-policy`,
  },
};

const SECTIONS: LegalSectionItem[] = [
  { id: 'general-rule', title: 'General Non-Refundable Policy for Activated Plans' },
  { id: 'unused-periods-credits', title: 'Unused Periods, QR Scans & AI Credits' },
  { id: 'cancellation-rules', title: 'Subscription Cancellation Rules' },
  { id: 'duplicate-failed', title: 'Duplicate, Erroneous & Failed Transactions' },
  { id: 'unauthorized-service-failure', title: 'Unauthorized Transactions & Material Service Failures' },
  { id: 'chargebacks', title: 'Chargebacks & Fraudulent Requests' },
  { id: 'how-to-request', title: 'How to Submit a Refund or Billing Inquiry' },
  { id: 'statutory-rights', title: 'Preservation of Statutory Rights' },
];

export default function RefundPolicyPage() {
  return (
    <LegalPageLayout
      title="Refund & Cancellation Policy"
      subtitle="This Refund & Cancellation Policy sets out the rules governing subscription cancellations, billing disputes, duplicate charges, and refund eligibility on Review Pilot (ReviewAI)."
      currentPath="/refund-policy"
      sections={SECTIONS}
    >
      <LegalSection id="general-rule" number={1} title="General Non-Refundable Policy for Activated Plans">
        <p>
          Review Pilot provides immediate digital SaaS provisioning, QR review infrastructure, and optional Free Trial
          evaluation before purchase. Accordingly, once a paid subscription is activated, payments are{' '}
          <strong>generally non-refundable</strong> for voluntary change of mind, business closure, lack of usage, or
          dissatisfaction with third-party Google review outcomes.
        </p>
      </LegalSection>

      <LegalSection id="unused-periods-credits" number={2} title="Unused Periods, QR Scans & AI Credits">
        <ul className="list-disc pl-5 space-y-2">
          <li>Unused portions of an active monthly, multi-month, or lifetime subscription period are <strong>not automatically prorated or refunded</strong>.</li>
          <li>Unused QR scan quotas and AI generation credits expire at the end of their monthly cycle or subscription term and have <strong>no cash, credit, or carry-forward redemption value</strong>.</li>
          <li>Promotional, discounted, or special-offer plans may carry specific non-refundable terms disclosed at the time of offer.</li>
        </ul>
      </LegalSection>

      <LegalSection id="cancellation-rules" number={3} title="Subscription Cancellation Rules">
        <p>
          You may request cancellation of your subscription or stop using the Service at any time. Where a plan is
          purchased on a one-time / fixed-period basis without auto-renewal, no future recurring charge will occur upon
          expiry. Where any recurring arrangement applies, cancellation prevents future billing cycles from taking
          effect.
        </p>
        <p>
          <strong>Cancellation alone does not automatically entitle you to a refund</strong> for fees already paid and
          activated.
        </p>
      </LegalSection>

      <LegalSection id="duplicate-failed" number={4} title="Duplicate, Erroneous & Failed Transactions">
        <p>
          We maintain strict payment idempotency controls, but if you experience a genuine billing error, we will
          investigate and resolve it fairly:
        </p>
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong>Duplicate Charges:</strong> If your bank account or card is charged more than once for the same
            subscription order due to a gateway or network error, the verified duplicate amount will be refunded after
            reconciliation with Razorpay records.
          </li>
          <li>
            <strong>Failed Transactions:</strong> If an amount was debited during a failed payment where the subscription
            was not activated, the transaction is handled in accordance with Razorpay and your issuing bank/card
            network&apos;s settlement and reversal procedures.
          </li>
          <li>
            <strong>Incorrect Billing Amount:</strong> Any verified overcharge beyond the authoritative checkout price
            displayed at purchase will be corrected or refunded.
          </li>
        </ul>
      </LegalSection>

      <LegalSection id="unauthorized-service-failure" number={5} title="Unauthorized Transactions & Material Service Failures">
        <p>
          If you suspect an unauthorized payment on your account, notify us immediately so we can investigate alongside
          payment gateway logs. Where a verified material service failure attributable solely to{' '}
          {LEGAL_ENTITY.legalProviderName} prevents core subscription delivery for an extended period and cannot be
          remedied within a reasonable timeframe, we will evaluate an appropriate contractual remedy (such as validity
          extension or partial/full refund where warranted).
        </p>
      </LegalSection>

      <LegalSection id="chargebacks" number={6} title="Chargebacks & Fraudulent Requests">
        <p>
          Please contact us at <a href={`mailto:${LEGAL_ENTITY.officialEmail}`} className="text-blue-400 hover:underline">{LEGAL_ENTITY.officialEmail}</a>{' '}
          before initiating a bank or card chargeback so we can resolve billing issues directly. Fraudulent or
          bad-faith refund/chargeback claims may be contested using server verification logs, policy acceptance records,
          and service usage audit trails, and may result in immediate account suspension.
        </p>
      </LegalSection>

      <LegalSection id="how-to-request" number={7} title="How to Submit a Refund or Billing Inquiry">
        <p>
          To request a refund investigation or billing correction, email{' '}
          <a href={`mailto:${LEGAL_ENTITY.officialEmail}`} className="text-blue-400 hover:underline">
            {LEGAL_ENTITY.officialEmail}
          </a>{' '}
          from your registered email address with:
        </p>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>Registered account email and Business Name</li>
          <li>Razorpay Order ID and/or Payment ID (plus transaction date and amount)</li>
          <li>Clear description of the duplicate charge, failed debit, or billing issue</li>
        </ul>
        <p>
          Approved refunds are normally processed back to the original payment method where supported by Razorpay and
          your bank, subject to standard banking and payment-gateway settlement timelines.
        </p>
      </LegalSection>

      <LegalSection id="statutory-rights" number={8} title="Preservation of Statutory Rights">
        <p>
          Nothing in this Refund &amp; Cancellation Policy limits or excludes any mandatory refund, consumer, or statutory
          rights that cannot lawfully be waived under applicable Indian law. See also our{' '}
          <Link href="/subscription-agreement" className="text-blue-400 hover:underline">Subscription Agreement</Link> and{' '}
          <Link href="/contact" className="text-blue-400 hover:underline">Contact &amp; Grievance Information</Link>.
        </p>
      </LegalSection>
    </LegalPageLayout>
  );
}
