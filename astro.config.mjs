import fs from 'node:fs';
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

const siteUrl = (process.env.SITE_URL || 'https://real-data-portal.pages.dev').replace(/\/+$/, '');
const dataset = JSON.parse(fs.readFileSync(new URL('./data/generated/cities_100.json', import.meta.url), 'utf8'));
const lastmodDate = dataset?.meta?.generated_at ? new Date(dataset.meta.generated_at) : undefined;

export default defineConfig({
  site: siteUrl,
  output: 'static',
  trailingSlash: 'always',
  integrations: [
    sitemap({
      changefreq: 'monthly',
      priority: 0.7,
      ...(lastmodDate && !Number.isNaN(lastmodDate.getTime()) ? { lastmod: lastmodDate } : {}),
    }),
  ],
  build: {
    format: 'directory',
  },
});
