const year = 2026;
export const config = {
  brand: `My ${year} Awards`,
  year,
  lang: 'en-US',
  basePath: '/',
  price: 499,
  currency: 'USD',
  sku: 'gold-wall-2026',
  free: 12,
  gold: 30,
  themes: ['Midnight', 'Ivory', 'Berry'],
  hour: 20,
};
export type SiteSettings = {
  AWARDS_STAGE?: string;
  AWARDS_ORIGIN?: string;
  AWARDS_CONTACT?: string;
  AWARDS_OPERATOR?: string;
  AWARDS_EVENTS?: string;
};
export function settings(env: SiteSettings, request: URL) {
  const official = env.AWARDS_ORIGIN?.trim().replace(/\/$/, '');
  const published =
    env.AWARDS_STAGE === 'production' &&
    !!official &&
    URL.canParse(official) &&
    new URL(official).origin === official &&
    official.startsWith('https://');
  return {
    ...config,
    origin: published ? official : request.origin,
    published,
    contact: env.AWARDS_CONTACT?.trim() || '',
    operator: env.AWARDS_OPERATOR?.trim() || '',
    events: env.AWARDS_EVENTS === '1',
  };
}
