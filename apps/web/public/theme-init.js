// Applies the stored dark theme before the first paint. A file instead of an inline script:
// Astro inserts the CSP <meta> after head scripts, so an inline one would run unprotected.
try {
  const stored = localStorage.getItem('fs-theme');
  if (
    stored === 'dark' ||
    (stored === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  ) {
    document.documentElement.setAttribute('data-theme', 'dark');
  }
} catch {}
