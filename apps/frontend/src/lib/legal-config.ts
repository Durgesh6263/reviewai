/**
 * Authoritative Legal & Business Identity Configuration for Review Pilot (ReviewAI).
 */

export const LEGAL_ENTITY = {
  productName: 'Review Pilot',
  brandName: 'ReviewAI',
  displayProductName: 'Review Pilot (ReviewAI)',
  legalProviderName: 'Project Alpha IT Solutions',
  legalStructure: 'Sole Proprietorship',
  proprietorName: 'Devanshi Nema',
  grievanceOfficerName: 'Devanshi Nema',
  grievanceOfficerDesignation: 'Proprietor & Grievance Officer',
  country: 'India',
  websiteUrl: 'https://www.review-pilot.store',
  officialEmail: 'projectalphaitsolution@gmail.com',
  officialPhone: '+91 8839660512',
  businessAddress:
    '09, Shujalpur Vale Nema Ji, Purana Bus Stand, A.B. Road, Sarangpur, District Rajgarh, Madhya Pradesh – 465697, India',
  udyamStatus: 'Udyam Registration Completed',
  msmeDfoJurisdiction: 'Indore, Madhya Pradesh',
} as const;

export const LEGAL_POLICY_META = {
  effectiveDate: 'December 9, 2026',
  lastUpdatedDate: 'December 9, 2026',
  version: '1.0',
} as const;

export interface LegalDocumentLink {
  title: string;
  shortTitle: string;
  href: string;
  description: string;
}

export const LEGAL_DOCUMENTS: LegalDocumentLink[] = [
  {
    title: 'Terms & Conditions',
    shortTitle: 'Terms & Conditions',
    href: '/terms',
    description: 'Platform usage rules, intellectual property protection, license scope, and liability limits.',
  },
  {
    title: 'Privacy Policy',
    shortTitle: 'Privacy Policy',
    href: '/privacy',
    description: 'How business and customer data is collected, processed with third-party providers, and protected.',
  },
  {
    title: 'Subscription Agreement',
    shortTitle: 'Subscription Agreement',
    href: '/subscription-agreement',
    description: 'Subscription plans, payment activation, monthly quotas, trials, renewals, and price changes.',
  },
  {
    title: 'Refund & Cancellation Policy',
    shortTitle: 'Refund Policy',
    href: '/refund-policy',
    description: 'Cancellation rules, non-refundable terms, duplicate charge resolution, and statutory protections.',
  },
  {
    title: 'Acceptable Use Policy',
    shortTitle: 'Acceptable Use',
    href: '/acceptable-use',
    description: 'Prohibited conduct including fake reviews, review gating, misuse, and enforcement rights.',
  },
  {
    title: 'AI & Review Disclaimer',
    shortTitle: 'AI & Review Disclaimer',
    href: '/ai-disclaimer',
    description: 'Editable draft nature, manual Google posting, template fallback, and no-guarantee disclosures.',
  },
  {
    title: 'Data Retention & Deletion Policy',
    shortTitle: 'Data Retention & Deletion',
    href: '/data-deletion',
    description: 'Data retention scope, deletion requests, legal/financial exceptions, and backup limitations.',
  },
  {
    title: 'Contact & Grievance Information',
    shortTitle: 'Contact & Grievance',
    href: '/contact',
    description: 'Official contact channels for technical support, billing, refunds, privacy, and complaints.',
  },
];

export const PUBLIC_LEGAL_PATHS = LEGAL_DOCUMENTS.map((doc) => doc.href);
