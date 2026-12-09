import type { MetadataRoute } from 'next';
import { getCanonicalSiteUrl } from '@/lib/public-url';
import { PUBLIC_LEGAL_PATHS } from '@/lib/legal-config';

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = getCanonicalSiteUrl();
  const now = new Date();

  const legalEntries: MetadataRoute.Sitemap = PUBLIC_LEGAL_PATHS.map((path) => ({
    url: `${baseUrl}${path}`,
    lastModified: now,
    changeFrequency: 'monthly',
    priority: 0.5,
  }));

  return [
    {
      url: baseUrl,
      lastModified: now,
      changeFrequency: 'weekly',
      priority: 1.0,
    },
    {
      url: `${baseUrl}/pricing`,
      lastModified: now,
      changeFrequency: 'weekly',
      priority: 0.8,
    },
    ...legalEntries,
  ];
}
