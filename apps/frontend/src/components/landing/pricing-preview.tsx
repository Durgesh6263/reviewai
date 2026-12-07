'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { Check, ArrowRight, Zap } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api-client';

interface PreviewDuration {
  key?: string;
  label?: string;
  duration_months: number;
  is_lifetime?: boolean;
  is_enabled?: boolean;
  price_inr: number;
  monthly_qr_quota?: number;
  monthly_ai_quota?: number;
  max_qr_codes?: number;
}

interface PreviewPlan {
  name: string;
  slug: string;
  description: string;
  badge: string;
  popular: boolean;
  isTrial?: boolean;
  durations?: Record<string, PreviewDuration>;
  staticPrice?: number;
  features: string[];
  cta: string;
}

const FALLBACK_PLANS: PreviewPlan[] = [
  {
    name: 'Free Trial',
    slug: 'free_trial',
    description: 'Ideal for testing ReviewAI with your first customer reviews.',
    badge: 'Free Plan',
    popular: false,
    isTrial: true,
    staticPrice: 0,
    features: [
      '100 QR Scans (Trial)',
      '50 AI Review Generations',
      '1 High-Resolution QR Code',
      'Google Review Links',
    ],
    cta: 'Start Using ReviewAI',
  },
  {
    name: 'Base',
    slug: 'base',
    description: 'Essential review automation for local retail and service businesses.',
    badge: 'Starter',
    popular: false,
    staticPrice: 499,
    features: [
      '200 QR Scans / month',
      '100 AI Generations / month',
      '1 QR Code',
      'Google Reviews & AI Generation',
    ],
    cta: 'Start Using ReviewAI',
  },
  {
    name: 'Pro',
    slug: 'pro',
    description: 'High-volume review capture for multi-counter or fast-growing businesses.',
    badge: 'Most Popular',
    popular: true,
    staticPrice: 1499,
    features: [
      '1,000 QR Scans / month',
      '500 AI Generations / month',
      '5 QR Codes',
      'Advanced Analytics & Priority Support',
    ],
    cta: 'Start Using ReviewAI',
  },
  {
    name: 'Unlimited',
    slug: 'unlimited',
    description: 'Maximum scale for high-footfall venues, chains, and enterprise fleets.',
    badge: 'Enterprise',
    popular: false,
    staticPrice: 2999,
    features: [
      'Unlimited QR Scans / month',
      'Unlimited AI Generations / month',
      '999 QR Codes',
      'White Label & API Access',
    ],
    cta: 'Start Using ReviewAI',
  },
];

function formatDurationLabel(key: string, off?: Partial<PreviewDuration>): string {
  if (off?.label && off.label.trim()) return off.label.trim();
  if (off?.is_lifetime || key === 'lifetime' || off?.duration_months === 0) return 'Lifetime Access';
  const m = Number(off?.duration_months || 1);
  return `${m} ${m === 1 ? 'Month' : 'Months'}`;
}

export function LandingPricingPreview() {
  const [plans, setPlans] = useState<PreviewPlan[]>(FALLBACK_PLANS);
  const [durationOptions, setDurationOptions] = useState<Array<{ key: string; label: string; order: number }>>([]);
  const [selectedDuration, setSelectedDuration] = useState<string>('1_month');

  useEffect(() => {
    api.get<any>(`/subscription/plans?_t=${Date.now()}`)
      .then((res: any) => {
        const rawList = res?.data?.plans || res?.plans || [];
        const trialConf = res?.data?.trial || res?.trial;
        if (!Array.isArray(rawList) || rawList.length === 0) return;

        const durMap = new Map<string, { key: string; label: string; order: number }>();
        const mappedPaid: PreviewPlan[] = rawList
          .sort((a: any, b: any) => (a.display_order ?? 99) - (b.display_order ?? 99))
          .map((p: any) => {
            const durations = p.durations || {};
            for (const [k, off] of Object.entries<PreviewDuration>(durations)) {
              if (!off || off.is_enabled === false) continue;
              if (!durMap.has(k)) {
                const isLife = Boolean(off.is_lifetime || k === 'lifetime' || off.duration_months === 0);
                durMap.set(k, {
                  key: k,
                  label: formatDurationLabel(k, off),
                  order: isLife ? Number.MAX_SAFE_INTEGER : Number(off.duration_months || 1),
                });
              }
            }
            const enabledFeats = Object.entries(p.features || {})
              .filter(([, enabled]) => Boolean(enabled))
              .map(([k]) => k.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()));

            return {
              name: p.name,
              slug: p.id,
              description: p.description || '',
              badge: p.id === 'pro' ? 'Most Popular' : (p.id === 'unlimited' ? 'Scale' : 'Plan'),
              popular: p.id === 'pro',
              durations,
              features: enabledFeats,
              cta: 'Start Using ReviewAI',
            };
          });

        const sortedDurs = Array.from(durMap.values()).sort((a, b) => a.order - b.order);
        setDurationOptions(sortedDurs);
        if (sortedDurs.length > 0) {
          const pref = sortedDurs.find(d => d.key === '1_month') || sortedDurs[0];
          setSelectedDuration(pref.key);
        }

        const nextPlans: PreviewPlan[] = [];
        if (trialConf && trialConf.enabled !== false) {
          nextPlans.push({
            name: 'Free Trial',
            slug: 'free_trial',
            description: `${trialConf.duration_days || 14}-day trial to test ReviewAI with your business.`,
            badge: 'Free Plan',
            popular: false,
            isTrial: true,
            staticPrice: 0,
            features: [
              `${trialConf.total_qr_quota === -1 ? 'Unlimited' : trialConf.total_qr_quota} QR Scans (Trial)`,
              `${trialConf.total_ai_quota === -1 ? 'Unlimited' : trialConf.total_ai_quota} AI Generations (Trial)`,
              `${trialConf.max_qr_codes === -1 ? 'Unlimited' : trialConf.max_qr_codes} QR Code(s)`,
            ],
            cta: 'Start Using ReviewAI',
          });
        }
        nextPlans.push(...mappedPaid);
        setPlans(nextPlans);
      })
      .catch(() => {
        // Keep fallback preview silently
      });
  }, []);

  return (
    <section id="pricing" className="py-20 md:py-32 bg-slate-900/40 relative border-t border-slate-900">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        
        {/* Header */}
        <div className="text-center max-w-3xl mx-auto mb-12">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/10 border border-blue-500/20 text-xs font-semibold text-blue-400 mb-4 uppercase tracking-wider">
            <Zap className="w-3.5 h-3.5" />
            PRICING
          </div>
          <h2 className="text-3xl sm:text-4xl md:text-5xl font-extrabold text-white tracking-tight">
            Simple plans for growing businesses.
          </h2>
          <p className="mt-4 text-base sm:text-lg text-slate-300">
            Choose the plan that fits your business and customer activity.
          </p>

          {/* Dynamic Duration Switch */}
          {durationOptions.length > 0 && (
            <div className="mt-8 inline-flex flex-wrap items-center justify-center gap-1 p-1 rounded-xl bg-slate-900 border border-slate-800">
              {durationOptions.map((dur) => (
                <button
                  key={dur.key}
                  type="button"
                  onClick={() => setSelectedDuration(dur.key)}
                  className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    selectedDuration === dur.key
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {dur.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Pricing Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {plans.map((plan) => {
            const isPopular = plan.popular;
            const activeEntry = plan.durations
              ? (plan.durations[selectedDuration]
                  ? [selectedDuration, plan.durations[selectedDuration]] as const
                  : Object.entries(plan.durations)[0])
              : undefined;
            const activeOff = activeEntry?.[1];
            const currentPrice = plan.isTrial ? 0 : (activeOff?.price_inr ?? plan.staticPrice ?? 0);
            const periodText = plan.isTrial
              ? 'Free'
              : activeOff
                ? (activeOff.is_lifetime || activeEntry?.[0] === 'lifetime' || activeOff.duration_months === 0
                    ? '/ Lifetime'
                    : `/ ${formatDurationLabel(activeEntry![0], activeOff)}`)
                : '/ month';

            const quotaLines = activeOff
              ? [
                  `${activeOff.monthly_qr_quota === -1 ? 'Unlimited' : (activeOff.monthly_qr_quota ?? 0).toLocaleString()} QR Scans / month`,
                  `${activeOff.monthly_ai_quota === -1 ? 'Unlimited' : (activeOff.monthly_ai_quota ?? 0).toLocaleString()} AI Generations / month`,
                  `${activeOff.max_qr_codes === -1 ? 'Unlimited' : (activeOff.max_qr_codes ?? 1)} QR Code(s)`,
                ]
              : [];
            const displayFeatures = [...quotaLines, ...plan.features];

            return (
              <div
                key={plan.slug}
                className={`relative rounded-2xl p-6 flex flex-col justify-between hover:-translate-y-1 transition-all duration-300 ${
                  isPopular
                    ? 'bg-gradient-to-b from-blue-950/60 to-slate-900 border-2 border-blue-500 shadow-2xl shadow-blue-950/50 scale-[1.02]'
                    : 'bg-slate-950/80 border border-slate-800 hover:border-slate-700'
                }`}
              >
                {/* Popular Pill */}
                {isPopular && (
                  <div className="absolute -top-3 left-1/2 -translate-x-1/2 px-3 py-0.5 rounded-full bg-blue-500 text-white text-[11px] font-bold tracking-wide uppercase shadow-lg shadow-blue-500/40">
                    Most Popular
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="text-xl font-bold text-white">{plan.name}</h3>
                    <span className="text-[10px] font-semibold text-slate-400 bg-slate-800 px-2 py-0.5 rounded-full">
                      {plan.badge}
                    </span>
                  </div>

                  <p className="text-xs text-slate-400 mb-5 min-h-[32px]">{plan.description}</p>

                  {/* Price */}
                  <div className="mb-6 pb-6 border-b border-slate-800">
                    <div className="flex items-baseline gap-1">
                      <span className="text-4xl font-extrabold text-white">
                        {plan.isTrial ? 'Free' : `₹${currentPrice.toLocaleString('en-IN')}`}
                      </span>
                      {!plan.isTrial && <span className="text-xs text-slate-400">{periodText}</span>}
                    </div>
                  </div>

                  {/* Features List */}
                  <div className="space-y-2.5 mb-8">
                    {displayFeatures.map((feat) => (
                      <div key={feat} className="flex items-start gap-2.5 text-xs text-slate-300">
                        <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                        <span>{feat}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <Link href="/register" className="w-full">
                  <Button
                    variant={isPopular ? 'default' : 'outline'}
                    className={`w-full h-11 text-xs font-semibold rounded-xl ${
                      isPopular
                        ? 'bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-600/30'
                        : 'border-slate-800 bg-slate-900/60 hover:bg-slate-800 text-slate-200'
                    }`}
                  >
                    {plan.cta}
                    <ArrowRight className="w-3.5 h-3.5 ml-1.5" />
                  </Button>
                </Link>
              </div>
            );
          })}
        </div>

        {/* Full Plan Comparison Link */}
        <div className="mt-12 text-center">
          <Link
            href="/pricing"
            className="inline-flex items-center gap-2 text-sm font-medium text-blue-400 hover:text-blue-300 transition-colors"
          >
            <span>Compare all plan quotas and details on the full pricing page</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

      </div>
    </section>
  );
}
