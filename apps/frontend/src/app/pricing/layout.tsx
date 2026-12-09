import type { Metadata } from 'next';
import Link from 'next/link';
import { Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';

export const metadata: Metadata = {
  title: {
    absolute: 'Transparent Plans & Pricing — ReviewAI',
  },
  description:
    'Explore Review Pilot (ReviewAI) subscription plans including Free Trial, Base, Pro, and Unlimited options in INR with QR scan and AI review quotas.',
  alternates: {
    canonical: 'https://www.review-pilot.store/pricing',
  },
  openGraph: {
    type: 'website',
    locale: 'en_US',
    siteName: 'ReviewAI',
    title: 'Transparent Plans & Pricing — ReviewAI',
    description:
      'Explore Review Pilot (ReviewAI) subscription plans including Free Trial, Base, Pro, and Unlimited options in INR with QR scan and AI review quotas.',
    url: 'https://www.review-pilot.store/pricing',
    images: [
      {
        url: 'https://www.review-pilot.store/og-image.png',
        width: 1200,
        height: 630,
        alt: 'ReviewAI Pricing Plans & Subscription Options',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Transparent Plans & Pricing — ReviewAI',
    description:
      'Explore Review Pilot (ReviewAI) subscription plans including Free Trial, Base, Pro, and Unlimited options in INR with QR scan and AI review quotas.',
    images: ['https://www.review-pilot.store/og-image.png'],
  },
};

export default function PricingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: [
      {
        '@type': 'Question',
        name: 'Can I change plans later?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Yes. Once your current subscription period ends or its quota is exhausted, you can choose a new plan or duration from your Billing dashboard while existing active subscriptions retain their purchased entitlements.',
        },
      },
      {
        '@type': 'Question',
        name: 'What happens when I hit my plan limits?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'When you reach your monthly QR scan or AI generation limit, that service pauses until your next monthly reset or plan upgrade.',
        },
      },
      {
        '@type': 'Question',
        name: 'Is there a free trial?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Eligible new businesses can evaluate Review Pilot using the configurable Free Trial shown on the Pricing page before purchasing a paid plan.',
        },
      },
      {
        '@type': 'Question',
        name: 'What payment methods do you accept?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'We accept UPI, debit cards, credit cards, net banking, and supported wallets in INR via secure Razorpay checkout.',
        },
      },
      {
        '@type': 'Question',
        name: 'Are subscriptions automatically renewed?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Paid plans are activated on a one-time fixed-duration or lifetime basis with manual renewal unless a recurring mandate is separately authorized.',
        },
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }}
      />
      {/* Top Header Navigation */}
      <header className="border-b border-secondary-200 dark:border-secondary-800 bg-background/80 backdrop-blur sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2 group" aria-label="ReviewAI Home">
            <Sparkles className="h-5 w-5 text-primary-600" />
            <span className="font-bold text-lg text-secondary-900 dark:text-white group-hover:text-primary-600 transition-colors">
              ReviewAI
            </span>
          </Link>
          <nav className="flex items-center gap-4 text-sm">
            <Link href="/" className="text-secondary-600 dark:text-secondary-400 hover:text-secondary-900 dark:hover:text-white transition-colors font-medium">
              Home
            </Link>
            <Link href="/login" className="text-secondary-600 dark:text-secondary-400 hover:text-secondary-900 dark:hover:text-white transition-colors">
              Sign In
            </Link>
            <Link href="/register">
              <Button size="sm">Get Started</Button>
            </Link>
          </nav>
        </div>
      </header>
      {children}
    </>
  );
}
