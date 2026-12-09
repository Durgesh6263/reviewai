import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalPageLayout, LegalSection, type LegalSectionItem } from '@/components/legal/LegalPageLayout';
import { LEGAL_ENTITY } from '@/lib/legal-config';

export const metadata: Metadata = {
  title: 'Subscription Agreement',
  description:
    'Subscription Agreement for Review Pilot (ReviewAI) covering plans, validity, quotas, free trials, renewals, pricing changes, and purchased entitlement protection.',
  alternates: {
    canonical: `${LEGAL_ENTITY.websiteUrl}/subscription-agreement`,
  },
  openGraph: {
    title: 'Subscription Agreement | Review Pilot (ReviewAI)',
    description:
      'Subscription terms, dynamic plan offerings, monthly QR & AI quotas, payment verification, and protection of existing purchased entitlements.',
    url: `${LEGAL_ENTITY.websiteUrl}/subscription-agreement`,
  },
};

const SECTIONS: LegalSectionItem[] = [
  { id: 'contract-formation', title: 'Subscription Contract & Plan Eligibility' },
  { id: 'plans-validity', title: 'Subscription Plans & Validity Periods' },
  { id: 'payment-activation', title: 'Payment Verification, Taxes & Activation' },
  { id: 'quotas-fair-use', title: 'QR Scan Limits, AI Limits & Fair Usage' },
  { id: 'quota-reset-expiry', title: 'Monthly Quota Reset & Unused Quota Expiry' },
  { id: 'free-trial', title: 'Free Trial Conditions & Abuse Prevention' },
  { id: 'expiry-renewal', title: 'Subscription Expiry & Renewal' },
  { id: 'entitlement-protection', title: 'Protection of Existing Purchased Entitlements' },
  { id: 'pricing-changes', title: 'Future Pricing Changes & Promotional Offers' },
  { id: 'misuse-cancellation', title: 'Misuse Restrictions, Cancellation & Refunds' },
];

export default function SubscriptionAgreementPage() {
  return (
    <LegalPageLayout
      title="Subscription Agreement"
      subtitle="This Subscription Agreement governs all Free Trials and paid subscription plans offered on Review Pilot (ReviewAI) by Project Alpha IT Solutions."
      currentPath="/subscription-agreement"
      sections={SECTIONS}
    >
      <LegalSection id="contract-formation" number={1} title="Subscription Contract & Plan Eligibility">
        <p>
          By selecting a subscription plan, submitting an activation request, or completing payment at checkout, you
          enter into a binding Subscription Agreement with <strong>{LEGAL_ENTITY.legalProviderName}</strong> for the
          specific business profile selected in your account. Subscriptions apply per business unless expressly stated
          otherwise, and may only be purchased by authorized business representatives.
        </p>
      </LegalSection>

      <LegalSection id="plans-validity" number={2} title="Subscription Plans & Validity Periods">
        <p>
          Review Pilot offers configurable subscription tiers (such as Base, Pro, and Unlimited) and billing durations
          (including fixed multi-month durations or lifetime access where enabled). Exact active plan names, prices in
          INR, validity durations, monthly QR scan quotas, monthly AI generation quotas, maximum QR codes, and included
          features are dynamically displayed on the <Link href="/pricing" className="text-blue-400 hover:underline">Pricing</Link>{' '}
          page and in your Billing dashboard prior to checkout.
        </p>
        <p>
          Where a &ldquo;Lifetime&rdquo; option is offered, &ldquo;lifetime&rdquo; means for the operational lifetime of
          the Review Pilot platform under {LEGAL_ENTITY.legalProviderName}, subject to ongoing compliance with our Terms
          and Acceptable Use Policy and applicable monthly usage limits.
        </p>
      </LegalSection>

      <LegalSection id="payment-activation" number={3} title="Payment Verification, Taxes & Activation">
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong>Authoritative Server Pricing:</strong> Subscription prices, durations, and quotas are validated
            authoritatively on our servers at order creation. Any client-side manipulation of price, plan version, or
            quota parameters will be rejected.
          </li>
          <li>
            <strong>Razorpay Checkout:</strong> Online payments are processed via Razorpay. A subscription activates only
            after cryptographic server-side signature verification (or verified payment webhook confirmation).
          </li>
          <li>
            <strong>Manual Invoice / Activation Requests:</strong> Where manual activation or invoicing requests are
            submitted, the subscription remains pending until reviewed and approved by an authorized administrator.
          </li>
          <li>
            <strong>Taxes:</strong> Prices are listed in Indian Rupees (INR). Applicable taxes (including GST, if
            applicable under Indian law) will be disclosed where charged.
          </li>
        </ul>
      </LegalSection>

      <LegalSection id="quotas-fair-use" number={4} title="QR Scan Limits, AI Limits & Fair Usage">
        <p>
          Each plan specifies a maximum number of QR codes, monthly QR scan limit, and monthly AI review generation limit.
          When a monthly QR or AI limit is reached, the corresponding feature pauses until your next monthly reset cycle
          or until you upgrade to a higher plan.
        </p>
        <p>
          <strong>Fair Usage on Unlimited Tiers:</strong> Any plan or metric labeled &ldquo;Unlimited&rdquo; is intended
          for legitimate, human-driven customer interactions at a single authorized business. Automated bots, scripted
          requests, API abuse, or bulk spam are strictly prohibited and may be rate-limited or suspended to protect
          platform stability and third-party AI provider limits.
        </p>
      </LegalSection>

      <LegalSection id="quota-reset-expiry" number={5} title="Monthly Quota Reset & Unused Quota Expiry">
        <p>
          For active paid subscriptions, monthly QR scan and AI generation quotas reset automatically at each monthly
          usage cycle. <strong>Unused monthly quotas do not carry forward</strong> to subsequent months or plans, expire
          at the end of each cycle, and carry no cash or refund value.
        </p>
      </LegalSection>

      <LegalSection id="free-trial" number={6} title="Free Trial Conditions & Abuse Prevention">
        <p>
          When enabled by {LEGAL_ENTITY.legalProviderName}, eligible new businesses may receive a limited-time Free
          Trial (configured with specific trial duration and total non-resetting QR/AI quotas shown in your dashboard).
        </p>
        <ul className="list-disc pl-5 space-y-2">
          <li>Free Trials are limited to one trial per business/owner unless explicitly approved otherwise.</li>
          <li>Creating multiple accounts, deleting and recreating businesses, or rotating details to obtain repeated Free Trials is prohibited and may result in immediate suspension.</li>
          <li>When the Free Trial expires or its trial quota is exhausted, QR review and AI services are locked until a paid plan is activated.</li>
        </ul>
      </LegalSection>

      <LegalSection id="expiry-renewal" number={7} title="Subscription Expiry & Renewal">
        <p>
          Unless you explicitly enroll in a separate, separately authorized recurring payment mandate, paid subscriptions
          on Review Pilot are activated on a <strong>one-time / fixed-period</strong> basis with <strong>manual renewal</strong>{' '}
          (no silent automatic renewal charges). Upon expiry of a fixed-duration plan, QR review redirection and AI
          drafting services pause until you renew or purchase a new plan.
        </p>
      </LegalSection>

      <LegalSection id="entitlement-protection" number={8} title="Protection of Existing Purchased Entitlements">
        <p>
          Review Pilot uses versioned plan snapshots. Once your paid subscription is activated under a specific plan
          version, your purchased duration, price, and plan quotas for that active subscription term are preserved and
          will <strong>not</strong> be silently reduced if we later modify plan prices or limits for new purchases.
        </p>
      </LegalSection>

      <LegalSection id="pricing-changes" number={9} title="Future Pricing Changes & Promotional Offers">
        <p>
          {LEGAL_ENTITY.legalProviderName} reserves the right to introduce new plans, discontinue plans for new signups,
          or revise pricing and quotas for future purchases or renewals. Promotional offers or discounts apply only
          under their explicitly stated terms and cannot be combined or applied retroactively unless expressly approved.
        </p>
      </LegalSection>

      <LegalSection id="misuse-cancellation" number={10} title="Misuse Restrictions, Cancellation & Refunds">
        <p>
          Subscriptions are non-transferable between unrelated legal entities. Violation of usage limits, payment
          chargeback abuse, or breach of our <Link href="/acceptable-use" className="text-blue-400 hover:underline">Acceptable Use Policy</Link>{' '}
          may result in suspension or termination without refund.
        </p>
        <p>
          All cancellations, duplicate payment investigations, and refund requests are governed by our{' '}
          <Link href="/refund-policy" className="text-blue-400 hover:underline">Refund &amp; Cancellation Policy</Link>.
          Existing business and customer records remain subject to our{' '}
          <Link href="/data-deletion" className="text-blue-400 hover:underline">Data Retention &amp; Deletion Policy</Link>{' '}
          after subscription expiry.
        </p>
      </LegalSection>
    </LegalPageLayout>
  );
}
