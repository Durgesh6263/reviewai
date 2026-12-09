'use client';

import { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { Check, X, Sparkles, Shield, Zap, Globe, Lock, Users, Crown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { api } from '@/lib/api-client';
import { cn, formatNumber, formatCurrency } from '@/lib/utils';

const formatLimit = (limit: number) => {
  if (limit === -1) return 'Unlimited';
  return limit.toLocaleString();
};

interface DurationOffering {
  key?: string;
  label?: string;
  duration_months: number;
  is_lifetime?: boolean;
  is_enabled?: boolean;
  price_inr: number;
  monthly_qr_quota: number;
  monthly_ai_quota: number;
  monthly_qr_limit?: number;
  monthly_ai_limit?: number;
  allocated_qr_quota?: number;
  allocated_ai_quota?: number;
  max_qr_codes: number;
}

interface Plan {
  id?: string;
  name: string;
  slug: string;
  description?: string;
  display_order?: number;
  is_trial?: boolean;
  monthly_qr_scans: number;
  monthly_ai_generations: number;
  max_qr_codes?: number;
  features: Record<string, boolean>;
  durations?: Record<string, DurationOffering>;
}

const PLAN_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  free: Sparkles,
  free_trial: Sparkles,
  starter: Zap,
  base: Zap,
  pro: Shield,
  unlimited: Crown,
  enterprise: Crown,
};

const PLAN_COLORS: Record<string, string> = {
  free: 'border-secondary-200 dark:border-secondary-700',
  free_trial: 'border-secondary-200 dark:border-secondary-700',
  starter: 'border-blue-200 dark:border-blue-800',
  base: 'border-blue-200 dark:border-blue-800',
  pro: 'border-purple-200 dark:border-purple-800',
  unlimited: 'border-amber-200 dark:border-amber-800',
  enterprise: 'border-amber-200 dark:border-amber-800',
};

const PLAN_HIGHLIGHT: Record<string, string> = {
  free: 'bg-secondary-50 dark:bg-secondary-900/50',
  free_trial: 'bg-secondary-50 dark:bg-secondary-900/50',
  starter: 'bg-blue-50 dark:bg-blue-900/20',
  base: 'bg-blue-50 dark:bg-blue-900/20',
  pro: 'bg-purple-50 dark:bg-purple-900/20',
  unlimited: 'bg-amber-50 dark:bg-amber-900/20',
  enterprise: 'bg-amber-50 dark:bg-amber-900/20',
};

const STANDARD_FEATURES = [
  { key: 'google_reviews', label: 'Google Review Links', icon: Globe },
  { key: 'ai_generation', label: 'AI Review Generation', icon: Sparkles },
  { key: 'qr_customization', label: 'QR Customization', icon: Zap },
  { key: 'advanced_analytics', label: 'Advanced Analytics', icon: Zap },
  { key: 'api_access', label: 'API Access', icon: Shield },
  { key: 'white_label', label: 'White Label', icon: Crown },
  { key: 'priority_support', label: 'Priority Support', icon: Users },
] as const;

function getDurationLabel(key: string, off?: Partial<DurationOffering>): string {
  if (off?.label && off.label.trim()) return off.label.trim();
  if (off?.is_lifetime || key === 'lifetime' || off?.duration_months === 0) return 'Lifetime Access';
  const m = Number(off?.duration_months || 1);
  return `${m} ${m === 1 ? 'Month' : 'Months'}`;
}

export default function PricingPage() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [durationOptions, setDurationOptions] = useState<Array<{ key: string; label: string; order: number }>>([]);
  const [selectedDuration, setSelectedDuration] = useState<string>('1_month');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchPlans = async () => {
      try {
        setIsLoading(true);
        const response: any = await api.get(`/subscription/plans?_t=${Date.now()}`);
        const rawList = Array.isArray(response?.data)
          ? response.data
          : (Array.isArray(response?.data?.plans)
            ? response.data.plans
            : (Array.isArray(response?.plans) ? response.plans : []));
        const trialConf = response?.data?.trial || response?.trial;

        const mappedPaid: Plan[] = rawList
          .map((p: any) => {
            const firstDur = Object.values(p.durations || {})[0] as DurationOffering | undefined;
            return {
              id: p.id || p.slug,
              name: p.name,
              slug: p.id || p.slug,
              description: p.description,
              display_order: p.display_order ?? 99,
              is_trial: false,
              monthly_qr_scans: firstDur?.monthly_qr_quota ?? firstDur?.monthly_qr_limit ?? p.monthly_qr_scans ?? -1,
              monthly_ai_generations: firstDur?.monthly_ai_quota ?? firstDur?.monthly_ai_limit ?? p.monthly_ai_generations ?? -1,
              max_qr_codes: firstDur?.max_qr_codes ?? 1,
              features: {
                ...(p.features || {}),
                ai_generation: Boolean(p.features?.ai_generation ?? p.features?.ai_reviews),
              },
              durations: p.durations || {},
            };
          })
          .sort((a: Plan, b: Plan) => (a.display_order ?? 99) - (b.display_order ?? 99));

        const durMap = new Map<string, { key: string; label: string; order: number }>();
        for (const p of mappedPaid) {
          for (const [k, off] of Object.entries(p.durations || {})) {
            if (!off || off.is_enabled === false) continue;
            if (!durMap.has(k)) {
              const isLife = Boolean(off.is_lifetime || k === 'lifetime' || off.duration_months === 0);
              durMap.set(k, {
                key: k,
                label: getDurationLabel(k, off),
                order: isLife ? Number.MAX_SAFE_INTEGER : Number(off.duration_months || 1),
              });
            }
          }
        }
        const sortedDurs = Array.from(durMap.values()).sort((a, b) => a.order - b.order);
        setDurationOptions(sortedDurs);
        if (sortedDurs.length > 0) {
          const preferred = sortedDurs.find(d => d.key === '1_month') || sortedDurs[0];
          setSelectedDuration(preferred.key);
        }

        const finalPlans: Plan[] = [];
        if (trialConf && trialConf.enabled !== false) {
          finalPlans.push({
            id: 'free_trial',
            name: 'Free Trial',
            slug: 'free',
            description: `${trialConf.duration_days || 14}-day free trial to test ReviewAI.`,
            display_order: 0,
            is_trial: true,
            monthly_qr_scans: trialConf.total_qr_quota ?? 100,
            monthly_ai_generations: trialConf.total_ai_quota ?? 50,
            max_qr_codes: trialConf.max_qr_codes ?? 1,
            features: trialConf.features || {},
          });
        }
        finalPlans.push(...mappedPaid);
        setPlans(finalPlans);
      } catch (err: any) {
        console.error('Failed to fetch plans:', err);
        setError(err.response?.data?.message || 'Failed to load pricing plans');
      } finally {
        setIsLoading(false);
      }
    };

    fetchPlans();
  }, []);

  const allFeatureItems = (() => {
    const knownKeys = new Set<string>(STANDARD_FEATURES.map(f => f.key));
    const items: Array<{ key: string; label: string; icon: React.ComponentType<{ className?: string }> }> = [...STANDARD_FEATURES];
    for (const p of plans) {
      for (const k of Object.keys(p.features || {})) {
        if (k === 'ai_reviews' || knownKeys.has(k)) continue;
        knownKeys.add(k);
        items.push({
          key: k,
          label: k.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()),
          icon: Sparkles,
        });
      }
    }
    return items;
  })();

  const getSelectedOffering = (plan: Plan): { key: string; offering: DurationOffering } | null => {
    if (plan.is_trial || !plan.durations) return null;
    if (plan.durations[selectedDuration] && plan.durations[selectedDuration].is_enabled !== false) {
      return { key: selectedDuration, offering: plan.durations[selectedDuration] };
    }
    const firstEnabled = Object.entries(plan.durations).find(([, off]) => off && off.is_enabled !== false);
    return firstEnabled ? { key: firstEnabled[0], offering: firstEnabled[1] } : null;
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background py-20 px-4">
        <div className="max-w-7xl mx-auto">
          <div className="text-center mb-12 animate-pulse">
            <div className="h-8 bg-secondary-200 dark:bg-secondary-700 rounded w-1/3 mx-auto mb-4" />
            <div className="h-4 bg-secondary-200 dark:bg-secondary-700 rounded w-1/2 mx-auto" />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
            {[1, 2, 3, 4].map((i) => (
              <Card key={i} className="animate-pulse">
                <CardContent className="p-6 space-y-4">
                  <div className="h-8 bg-secondary-200 dark:bg-secondary-700 rounded w-1/4" />
                  <div className="h-12 bg-secondary-200 dark:bg-secondary-700 rounded w-1/3" />
                  <div className="h-4 bg-secondary-200 dark:bg-secondary-700 rounded w-full" />
                  <div className="h-4 bg-secondary-200 dark:bg-secondary-700 rounded w-3/4" />
                  <div className="space-y-3 pt-4">
                    {[1, 2, 3, 4, 5, 6].map((j) => (
                      <div key={j} className="h-5 bg-secondary-200 dark:bg-secondary-700 rounded" />
                    ))}
                  </div>
                  <div className="h-10 bg-secondary-200 dark:bg-secondary-700 rounded mt-6" />
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-background py-20 px-4 flex items-center justify-center">
        <div className="text-center">
          <p className="text-error-500 mb-4">{error}</p>
          <Button onClick={() => window.location.reload()}>Retry</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Hero Section */}
      <section className="py-20 px-4 bg-gradient-to-b from-primary-50 dark:from-primary-900/20 to-background">
        <div className="max-w-7xl mx-auto text-center">
          <h1 className="text-4xl md:text-5xl font-bold text-secondary-900 dark:text-white mb-6">
            Simple, Transparent Pricing
          </h1>
          <p className="text-xl text-secondary-600 dark:text-secondary-400 max-w-3xl mx-auto mb-10">
            Choose the plan that fits your business. All plans include AI-powered review generation.
            No hidden fees. Cancel anytime.
          </p>

          {/* Dynamic Duration Selector */}
          {durationOptions.length > 0 && (
            <div className="inline-flex flex-wrap items-center justify-center gap-1.5 p-1.5 bg-secondary-100 dark:bg-secondary-800 rounded-xl">
              {durationOptions.map((dur) => (
                <button
                  key={dur.key}
                  type="button"
                  onClick={() => setSelectedDuration(dur.key)}
                  className={cn(
                    'px-4 py-1.5 rounded-lg text-sm font-medium transition-all',
                    selectedDuration === dur.key
                      ? 'bg-primary-600 text-white shadow-sm'
                      : 'text-secondary-600 dark:text-secondary-300 hover:text-secondary-900 dark:hover:text-white'
                  )}
                >
                  {dur.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Plan Cards */}
      <section className="py-20 px-4">
        <div className="max-w-7xl mx-auto">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            {plans.map((plan) => (
              <PlanCard
                key={plan.slug}
                plan={plan}
                selectedOffering={getSelectedOffering(plan)}
                selectedDuration={selectedDuration}
                featureItems={allFeatureItems}
                isPopular={plan.slug === 'pro'}
              />
            ))}
          </div>

          {/* Feature Comparison Table */}
          <div className="mt-20 overflow-x-auto">
            <h2 className="text-2xl font-bold text-secondary-900 dark:text-white text-center mb-10">
              Feature Comparison
            </h2>
            <table className="w-full min-w-[600px]">
              <thead>
                <tr className="border-b border-secondary-200 dark:border-secondary-700">
                  <th className="text-left p-4 font-medium text-secondary-600 dark:text-secondary-400">Feature</th>
                  {plans.map((plan) => (
                    <th key={plan.slug} className="text-center p-4 font-medium text-secondary-900 dark:text-white">
                      {plan.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-secondary-200 dark:divide-secondary-700">
                {/* QR Scans */}
                <tr>
                  <td className="p-4 font-medium text-secondary-700 dark:text-secondary-300">Monthly QR Scans</td>
                  {plans.map((plan) => {
                    const sel = getSelectedOffering(plan);
                    const limit = sel ? (sel.offering.monthly_qr_quota ?? sel.offering.monthly_qr_limit ?? -1) : plan.monthly_qr_scans;
                    return (
                      <td key={plan.slug} className="text-center p-4 text-secondary-900 dark:text-white font-mono">
                        {formatLimit(limit)}
                      </td>
                    );
                  })}
                </tr>
                {/* AI Generations */}
                <tr>
                  <td className="p-4 font-medium text-secondary-700 dark:text-secondary-300">Monthly AI Generations</td>
                  {plans.map((plan) => {
                    const sel = getSelectedOffering(plan);
                    const limit = sel ? (sel.offering.monthly_ai_quota ?? sel.offering.monthly_ai_limit ?? -1) : plan.monthly_ai_generations;
                    return (
                      <td key={plan.slug} className="text-center p-4 text-secondary-900 dark:text-white font-mono">
                        {formatLimit(limit)}
                      </td>
                    );
                  })}
                </tr>
                {/* Max QR Codes */}
                <tr>
                  <td className="p-4 font-medium text-secondary-700 dark:text-secondary-300">Max QR Codes</td>
                  {plans.map((plan) => {
                    const sel = getSelectedOffering(plan);
                    const maxCodes = sel ? sel.offering.max_qr_codes : (plan.max_qr_codes ?? 1);
                    return (
                      <td key={plan.slug} className="text-center p-4 text-secondary-900 dark:text-white font-mono">
                        {formatLimit(maxCodes)}
                      </td>
                    );
                  })}
                </tr>
                {/* Features */}
                {allFeatureItems.map((feature) => (
                  <tr key={feature.key}>
                    <td className="p-4 flex items-center gap-2 text-secondary-700 dark:text-secondary-300">
                      <feature.icon className="h-4 w-4 text-secondary-400" />
                      {feature.label}
                    </td>
                    {plans.map((plan) => (
                      <td key={plan.slug} className="text-center p-4">
                        {plan.features?.[feature.key] ? (
                          <Check className="h-5 w-5 text-green-500 mx-auto" />
                        ) : (
                          <X className="h-5 w-5 text-secondary-300 dark:text-secondary-600 mx-auto" />
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* CTA for logged in users */}
          <div className="mt-16 text-center">
            <p className="text-secondary-600 dark:text-secondary-400 mb-4">
              Already have an account?
            </p>
            <Link href="/dashboard/settings?tab=subscription">
              <Button size="lg">
                Manage Your Plan
              </Button>
            </Link>
          </div>
        </div>
      </section>

      {/* FAQ Section */}
      <section className="py-20 px-4 bg-secondary-50 dark:bg-secondary-900/50">
        <div className="max-w-3xl mx-auto">
          <h2 className="text-3xl font-bold text-secondary-900 dark:text-white text-center mb-12">
            Frequently Asked Questions
          </h2>
          <div className="space-y-6">
            {FAQS.map((faq, index) => (
              <details key={index} className="group bg-background rounded-xl border border-secondary-200 dark:border-secondary-700 p-6">
                <summary className="flex items-center justify-between cursor-pointer list-none font-medium text-secondary-900 dark:text-white">
                  {faq.q}
                  <span className="text-primary-600 dark:text-primary-400">+</span>
                </summary>
                <p className="mt-4 text-secondary-600 dark:text-secondary-400">{faq.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}

function PlanCard({
  plan,
  selectedOffering,
  selectedDuration,
  featureItems,
  isPopular,
}: {
  plan: Plan;
  selectedOffering: { key: string; offering: DurationOffering } | null;
  selectedDuration: string;
  featureItems: Array<{ key: string; label: string; icon: React.ComponentType<{ className?: string }> }>;
  isPopular: boolean;
}) {
  const isFree = Boolean(plan.is_trial || plan.slug === 'free');
  const off = selectedOffering?.offering;
  const currentPrice = off?.price_inr ?? 0;
  const isLifetime = Boolean(off?.is_lifetime || selectedOffering?.key === 'lifetime' || off?.duration_months === 0);
  const periodLabel = off
    ? (isLifetime ? '/ Lifetime' : `/ ${getDurationLabel(selectedOffering!.key, off)}`)
    : '/ month';
  const qrLimit = off ? (off.monthly_qr_quota ?? off.monthly_qr_limit ?? -1) : plan.monthly_qr_scans;
  const aiLimit = off ? (off.monthly_ai_quota ?? off.monthly_ai_limit ?? -1) : plan.monthly_ai_generations;
  const maxQrCodes = off ? off.max_qr_codes : (plan.max_qr_codes ?? 1);
  const isFallbackDuration = Boolean(selectedOffering && selectedOffering.key !== selectedDuration);

  return (
    <Card
      className={cn(
        'relative flex flex-col h-full transition-all duration-200',
        PLAN_COLORS[plan.slug],
        isPopular && 'ring-2 ring-primary-500 dark:ring-primary-400 shadow-lg',
        PLAN_HIGHLIGHT[plan.slug]
      )}
    >
      {isPopular && (
        <div className="absolute -top-3 left-1/2 -translate-x-1/2">
          <Badge className="bg-primary-600 text-white px-3 py-1 text-xs">Most Popular</Badge>
        </div>
      )}

      <CardHeader className="pb-4 border-b border-secondary-200 dark:border-secondary-700">
        <div className="flex items-center justify-center gap-2 mb-3">
          {(() => {
            const Icon = PLAN_ICONS[plan.slug] || Crown;
            return <Icon className={cn('h-6 w-6', isPopular ? 'text-primary-600' : 'text-secondary-600')} />;
          })()}
          <CardTitle className="text-xl capitalize">{plan.name}</CardTitle>
        </div>
        {plan.description && (
          <p className="text-xs text-center text-secondary-500 dark:text-secondary-400 mb-2 min-h-[32px]">
            {plan.description}
          </p>
        )}
        <div className="flex items-baseline justify-center gap-1">
          <span className="text-4xl font-bold text-secondary-900 dark:text-white">
            {isFree ? 'Free' : formatCurrency(currentPrice)}
          </span>
          {!isFree && (
            <span className="text-secondary-500 dark:text-secondary-400 text-sm">{periodLabel}</span>
          )}
        </div>
        {!isFree && isLifetime && (
          <p className="text-center text-xs text-amber-600 dark:text-amber-400 mt-1 font-medium">
            No fixed expiry • Monthly limits reset automatically
          </p>
        )}
        {!isFree && isFallbackDuration && off && (
          <p className="text-center text-xs text-primary-600 dark:text-primary-400 mt-1">
            Available as {getDurationLabel(selectedOffering!.key, off)}
          </p>
        )}
      </CardHeader>

      <CardContent className="flex-1 flex flex-col space-y-4 pt-4">
        {/* Limits */}
        <div className="space-y-2.5 p-4 bg-secondary-50 dark:bg-secondary-800/50 rounded-lg">
          <div className="flex items-center justify-between text-sm">
            <span className="text-secondary-600 dark:text-secondary-300">QR Scans/month</span>
            <span className="font-medium text-secondary-900 dark:text-white font-mono">
              {formatLimit(qrLimit)}
            </span>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-secondary-600 dark:text-secondary-300">AI Generations/month</span>
            <span className="font-medium text-secondary-900 dark:text-white font-mono">
              {formatLimit(aiLimit)}
            </span>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-secondary-600 dark:text-secondary-300">Max QR Codes</span>
            <span className="font-medium text-secondary-900 dark:text-white font-mono">
              {formatLimit(maxQrCodes)}
            </span>
          </div>
        </div>

        {/* Features */}
        <ul className="space-y-3 flex-1">
          {featureItems.map((feature) => (
            <li key={feature.key} className="flex items-center gap-3 text-sm">
              {plan.features?.[feature.key] ? (
                <Check className="h-5 w-5 text-green-500 flex-shrink-0" />
              ) : (
                <X className="h-5 w-5 text-secondary-400 dark:text-secondary-500 flex-shrink-0" />
              )}
              <span className={cn(
                'flex-1 text-left',
                plan.features?.[feature.key]
                  ? 'text-secondary-700 dark:text-secondary-300'
                  : 'text-secondary-600 dark:text-secondary-400'
              )}>
                {feature.label}
              </span>
            </li>
          ))}
        </ul>

        {/* CTA Button */}
        <Link
          href={isFree ? '/register' : `/dashboard/billing?plan=${plan.slug}&duration=${selectedOffering?.key || selectedDuration}`}
          className="mt-auto pt-2"
        >
          <Button
            className={cn('w-full', isPopular ? 'bg-primary-600 hover:bg-primary-700' : 'bg-primary-600 hover:bg-primary-700', isFree && 'bg-secondary-100 dark:bg-secondary-800 text-secondary-900 dark:text-white hover:bg-secondary-200 dark:hover:bg-secondary-700')}
          >
            {isFree ? 'Get Started Free' : 'Upgrade Now'}
          </Button>
        </Link>
      </CardContent>
    </Card>
  );
}

const FAQS = [
  {
    q: 'Can I change plans later?',
    a: 'Yes. Once your current subscription period ends or its quota is exhausted, you can choose a different plan or duration from your Billing dashboard. Existing active paid subscriptions retain their purchased entitlements through the end of their active term.',
  },
  {
    q: 'What happens when I hit my plan limits?',
    a: 'When you reach your monthly QR scan or AI generation limit, that service pauses until your next monthly cycle reset or until you upgrade. You will see a clear notice in your dashboard with available plan options.',
  },
  {
    q: 'Is there a free trial?',
    a: 'When enabled by the platform, eligible new businesses can start with a configurable Free Trial (including trial QR scan and AI generation quotas) to evaluate Review Pilot before choosing a paid plan.',
  },
  {
    q: 'What payment methods do you accept?',
    a: 'We accept UPI, debit cards, credit cards, net banking, and supported wallets in INR via secure Razorpay checkout, as well as admin-reviewed activation/invoicing requests where offered.',
  },
  {
    q: 'Are subscriptions automatically renewed?',
    a: 'No. Paid plans are activated as one-time fixed-duration or lifetime purchases with manual renewal unless an explicit recurring mandate is separately authorized.',
  },
  {
    q: 'Where can I review subscription and refund terms?',
    a: 'Please review our Subscription Agreement (/subscription-agreement) and Refund & Cancellation Policy (/refund-policy) before completing checkout.',
  },
];