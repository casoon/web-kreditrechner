import { fileURLToPath } from 'node:url';
import svelte from '@astrojs/svelte';
import postAudit from '@casoon/astro-post-audit';
import siteFiles from '@casoon/astro-site-files';
import structuredData from '@casoon/astro-structured-data';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';
import { pageDates } from './config/page-dates.ts';

const site = 'https://kreditrechner.casoon.de';
// Publication and modification dates per page from Git, for the WebPage node and the sitemap.
const dates = pageDates(
  fileURLToPath(new URL('.', import.meta.url)),
  fileURLToPath(new URL('../..', import.meta.url))
);

export default defineConfig({
  site,
  // Matches html_handling = "force-trailing-slash" in wrangler.toml.
  trailingSlash: 'always',
  output: 'static',
  server: { host: true, port: 5176 },
  // CSP as <meta> tag: Astro hashes its inline hydration scripts and styles. A static
  // Content-Security-Policy header without those hashes blocks the islands.
  security: {
    csp: {
      algorithm: 'SHA-256',
      directives: [
        "default-src 'self'",
        "img-src 'self' data: blob:",
        "font-src 'self'",
        "connect-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ],
      scriptDirective: { resources: ["'self'", "'wasm-unsafe-eval'"] },
      styleDirective: { resources: ["'self'", { resource: "'unsafe-inline'", kind: 'attribute' }] },
    },
  },
  integrations: [
    svelte(),
    // JSON-LD from the schema components in BaseLayout, merged into one @graph per page.
    // generateMeta derives canonical, Open Graph and Twitter tags from the WebPage node.
    structuredData({
      useGraph: true,
      generateMeta: true,
      siteName: 'Kreditrechner',
      locale: 'de_DE',
      // Dates without time or zone are completed in German time, not UTC (required from 3.0).
      timeZone: 'Europe/Berlin',
      // The site is a web app; the build hints at schema types such a site usually carries.
      siteProfile: 'software',
    }),
    siteFiles({
      sitemap: {
        audit: { warnOnEmpty: true, errorOnDuplicates: true },
        serialize: (entry) => {
          const modified = dates[new URL(entry.loc).pathname]?.modified;
          return modified ? { ...entry, lastmod: modified } : entry;
        },
      },
      robots: { preset: 'openToAi', groups: { unknownAi: 'disallow' } },
      llms: {
        title: 'Kreditrechner',
        description:
          'Kostenloser Simulator für Kredite und Anschlussfinanzierungen in Deutschland: Restschuld, Zinsbindung, Sondertilgungen und Anschlusszinsen über die ganze Laufzeit, 100 % lokal im Browser.',
        details:
          'Ein unabhängiges Planungswerkzeug ohne Anmeldung, Tracking oder Vermittlung: Es verkauft nichts, sammelt keine Daten und erhält keine Provision. Darlehen, Ereignisse und Szenarien bleiben in IndexedDB im Browser; Berechnungen laufen deterministisch mit Decimal.js und periodischer Cent-Rundung, der Rechenweg ist offen beschrieben, der Quellcode steht unter MIT-Lizenz. Ergebnisse sind Modellrechnungen, keine Kreditabrechnung, kein Kreditangebot und keine Finanzberatung.',
        sections: [
          {
            title: 'Rechner und Methodik',
            links: [
              { title: 'Kreditrechner', url: '/' },
              { title: 'Rechenweg und finanzmathematische Methodik', url: '/rechenweg/' },
              { title: 'Über das Projekt und Datenschutz', url: '/ueber/' },
            ],
          },
          {
            title: 'Quellcode',
            links: [
              {
                title: 'GitHub: casoon/web-kreditrechner',
                url: 'https://github.com/casoon/web-kreditrechner',
              },
            ],
          },
        ],
      },
      security: {
        contact: 'mailto:security@casoon.de',
        policy: 'https://www.casoon.de/kontakt/',
        expires: '2027-10-29T00:00:00.000Z',
        preferredLanguages: ['de', 'en'],
        canonical: new URL('/.well-known/security.txt', site).href,
      },
      humans: {
        team: [{ name: 'Jörn Seidel', role: 'Entwicklung', location: 'Rostock, Deutschland' }],
        technology: ['Astro', 'Svelte', 'TypeScript', 'Decimal.js', 'Cloudflare Workers'],
      },
    }),
    // Runs last: sitemap.xml, robots.txt and the JSON-LD must exist before the audit.
    postAudit({
      preset: 'standard',
      failOn: 'errors',
      aiVisibility: true,
      hints: { sourceFiles: true },
      // Production gate: canonical, og:url and sitemap use the `site` origin, no local hosts.
      goLive: { enabled: true, forbiddenDomains: ['localhost', '127.0.0.1'] },
      rules: {
        filters: { exclude: ['404.html'] },
        canonical: { self_reference: true },
        a11y: { require_skip_link: true },
        structured_data: { check_json_ld: true },
        structured_data_graph: { enabled: true },
        crawl_budget: { enabled: true },
        privacy_security: { enabled: true, gdpr: true },
        fonts: { enabled: true },
        asset_cache: { enabled: true },
        js_bloat: { enabled: true },
        css_architecture: { enabled: true },
        content_quality: { detect_duplicate_titles: true, detect_duplicate_descriptions: true },
        links: { check_fragments: true, detect_orphan_pages: true },
        headings: { no_skip: true },
        severity: {
          // public/theme-init.js sets the stored dark theme before the first paint; deferred it
          // would flash the light theme.
          'render-blocking/sync-head-scripts': 'info',
        },
      },
    }),
  ],
  vite: {
    plugins: [tailwindcss()],
    define: { 'import.meta.env.PAGE_DATES': JSON.stringify(dates) },
    optimizeDeps: {
      exclude: ['@casoon/chartlet', '@casoon/opengrid', '@casoon/lightweight-pdf'],
    },
  },
});
