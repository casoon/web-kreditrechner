import { execFileSync } from 'node:child_process';
import { relative } from 'node:path';

export type PageDates = Record<string, { published: string; modified: string }>;

/** Sources whose content appears on a page without being part of its file (prefix match). */
const sharedSources: Record<string, string[]> = {
  '/': ['src/components/'],
};

/**
 * Publication and modification date per page from the Git history, for `datePublished` and
 * `dateModified` in the WebPage node and `lastmod` in the sitemap. Published is the commit that
 * created the page file, modified the latest commit of the page file or its shared sources.
 * Read once when the Astro config loads (Node), because prerendering has no file system. Files
 * not yet committed are missing; without Git the result is empty.
 *
 * @param appDir absolute path of apps/web
 * @param repoRoot absolute path of the repository root
 * @returns keyed by URL path with trailing slash (`/rechenweg/`)
 */
export function pageDates(appDir: string, repoRoot: string): PageDates {
  const prefix = `${relative(repoRoot, appDir)}/`;
  const pagePath = (file: string) => {
    const match = file.match(/^src\/pages\/(.+)\.astro$/);
    if (!match || match[1] === '404') return undefined;
    return `/${match[1]}/`.replace(/(^|\/)index\/$/, '$1');
  };
  const sharedOwners = (file: string) =>
    Object.entries(sharedSources)
      .filter(([, sources]) => sources.some((source) => file.startsWith(source)))
      .map(([url]) => url);

  let log: string;
  try {
    log = execFileSync(
      'git',
      [
        'log',
        '--format=@%aI',
        '--name-status',
        '--no-renames',
        '--',
        `${prefix}src/pages`,
        ...[...new Set(Object.values(sharedSources).flat())].map((source) => prefix + source),
      ],
      { cwd: repoRoot, encoding: 'utf-8', maxBuffer: 64 * 1024 * 1024 }
    );
  } catch {
    return {};
  }

  const dates: PageDates = {};
  const record = (date: string, status: string, file: string) => {
    const own = pagePath(file);
    for (const url of own ? [own] : sharedOwners(file)) {
      dates[url] ??= { published: date, modified: date };
      // Only the page file itself dates the publication; shared sources never lower it.
      if (own && status === 'A') dates[url].published = date;
      if (Date.parse(date) > Date.parse(dates[url].modified)) dates[url].modified = date;
    }
  };
  // Newest commits first: the first hit per file is its last change, the last "A" its creation.
  let date = '';
  for (const line of log.split('\n')) {
    // Full author date with offset (2026-12-02T14:03:11+01:00): JSON-LD and lastmod need no
    // invented midnight.
    if (line.startsWith('@')) date = line.slice(1);
    const [status, path] = line.split('\t');
    if (path?.startsWith(prefix)) record(date, status, path.slice(prefix.length));
  }
  return dates;
}
