import fs from 'node:fs';
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

const siteUrl = (process.env.SITE_URL || 'https://real-data-portal.pages.dev').replace(/\/+$/, '');
const dataset = JSON.parse(fs.readFileSync(new URL('./data/generated/cities_100.json', import.meta.url), 'utf8'));
const datasetLastmodDate = dataset?.meta?.generated_at ? new Date(dataset.meta.generated_at) : undefined;
const validDatasetLastmod = datasetLastmodDate && !Number.isNaN(datasetLastmodDate.getTime()) ? datasetLastmodDate : undefined;

let validMarketLastmod;
try {
  const market = JSON.parse(fs.readFileSync(new URL('./data/market_indicators/latest.json', import.meta.url), 'utf8'));
  const d = market?.updated_at ? new Date(market.updated_at) : undefined;
  if (d && !Number.isNaN(d.getTime())) validMarketLastmod = d;
} catch {
  validMarketLastmod = undefined;
}

const MAIN_TOOLS = new Set([
  '/tools/life-plan/',
  '/tools/takehome-tax/',
  '/tools/nisa-ideco-exit/',
  '/tools/mortgage-compare/',
  '/tools/retirement-drawdown/',
]);

function pickNewestIso(a, b) {
  if (a && b) return (a.getTime() >= b.getTime() ? a : b).toISOString();
  return (a || b)?.toISOString();
}

export default defineConfig({
  site: siteUrl,
  output: 'static',
  trailingSlash: 'always',
  integrations: [
    sitemap({
      filter: (page) => !page.endsWith('/404/'),
      serialize(item) {
        const pathname = new URL(item.url).pathname;
        let priority = 0.7;
        let changefreq = 'monthly';
        let lastmod = validDatasetLastmod?.toISOString();

        if (pathname === '/') {
          priority = 1.0;
          changefreq = 'weekly';
        } else if (MAIN_TOOLS.has(pathname)) {
          priority = 0.9;
          changefreq = 'weekly';
          if (pathname === '/tools/nisa-ideco-exit/') {
            lastmod = pickNewestIso(validDatasetLastmod, validMarketLastmod);
          }
        } else if (
          pathname === '/tools/' ||
          pathname === '/cities/' ||
          pathname.startsWith('/tools/takehome-tax/income-') ||
          pathname.startsWith('/tools/mortgage-compare/loan-')
        ) {
          priority = 0.8;
          changefreq = 'monthly';
        }

        return {
          ...item,
          changefreq,
          priority,
          ...(lastmod ? { lastmod } : {}),
        };
      },
    }),
  ],
  build: {
    format: 'directory',
  },
});
