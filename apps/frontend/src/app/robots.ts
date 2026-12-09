import type { MetadataRoute } from 'next';
import { getCanonicalSiteUrl } from '@/lib/public-url';
import { PUBLIC_LEGAL_PATHS } from '@/lib/legal-config';

export default function robots(): MetadataRoute.Robots {
  const baseUrl = getCanonicalSiteUrl();

  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/pricing', '/login', '/register', '/verify-email', ...PUBLIC_LEGAL_PATHS],
        disallow: [
          '/r/',
          '/dashboard/',
          '/admin/',
          '/api/',
          '/checkout/',
          '/onboarding/',
          '/reset-password/',
        ],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
