/**
 * Generates the Open Graph image (public/og/home.png) from a real calculation: the demo
 * "Hauskauf ab 2027", computed with the same engine and defaults as the app.
 * Satori renders the layout to SVG, resvg the SVG to PNG. Runs in Node with native type
 * stripping: node scripts/generate-og.ts
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { Resvg } from '@resvg/resvg-js';
import satori from 'satori';
import { createDemoProjects } from '../src/lib/credit/demo.ts';
import { yearlyPoints } from '../src/lib/credit/display.ts';
import { calculateProjectSchedule } from '../src/lib/credit/schedule.ts';

interface OgNode {
  type: string;
  props: Record<string, unknown>;
}

const require = createRequire(import.meta.url);
const font = (weight: number) =>
  readFileSync(require.resolve(`@fontsource/inter/files/inter-latin-${weight}-normal.woff`));

// Light theme tokens from src/styles/app.css.
const ink = '#162a28';
const muted = '#526764';
const surface = '#f5f7f6';
const line = '#d9e2df';
const tilgung = '#087e70';
const zinsen = '#b66b29';
const szenario = '#496e91';
const nav = '#183d3b';

const h = (
  type: string,
  style: Record<string, unknown>,
  ...children: (OgNode | string)[]
): OgNode => ({
  type,
  props: { style: { display: 'flex', boxSizing: 'border-box', ...style }, children },
});

const project = createDemoProjects().find((p) => p.id === 'demo-hauskauf-2027');
if (!project) throw new Error('Demo "demo-hauskauf-2027" not found');
const schedule = calculateProjectSchedule(project);
const fixedRateEnd = project.loans[0]?.fixedRateEndDate?.slice(0, 4) ?? '';
const points = yearlyPoints(schedule.timeline);
const format = (value: number) => Math.round(value).toLocaleString('de-DE');

const stats = [
  [`${format(schedule.totalOriginalPrincipal)} €`, 'Darlehen'],
  [`${format(schedule.totalInterest)} €`, 'Zinsen gesamt'],
  [schedule.payoffDate?.slice(0, 4) ?? '–', 'schuldenfrei'],
];

const chartHeight = 250;
const top = Math.max(...points.map((p) => p.totalBalance));
// Content width of the chart card (540 minus padding) shared by the bars and their 4px gaps.
const barWidth = (484 - 4 * (points.length - 1)) / points.length;

// Favicon: rising line on dark petrol.
const mark = {
  type: 'svg',
  props: {
    width: 40,
    height: 40,
    viewBox: '0 0 32 32',
    children: [
      { type: 'rect', props: { width: 32, height: 32, rx: 7, fill: nav } },
      {
        type: 'path',
        props: {
          d: 'M7 22 L13 15 L18 18 L25 10',
          fill: 'none',
          stroke: tilgung,
          strokeWidth: 3,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        },
      },
      { type: 'circle', props: { cx: 25, cy: 10, r: 2.5, fill: zinsen } },
    ],
  },
};

const chart = h(
  'div',
  {
    flexDirection: 'column',
    width: 540,
    padding: '24px 28px',
    background: '#fff',
    border: `1px solid ${line}`,
    borderRadius: 12,
  },
  h('div', { fontSize: 20, fontWeight: 700 }, 'Restschuld im Zeitverlauf'),
  h(
    'div',
    { fontSize: 16, color: muted, marginTop: 4 },
    'Hauskauf ab 2027 · Bankdarlehen und KfW 124'
  ),
  h(
    'div',
    { alignItems: 'flex-end', gap: 4, height: chartHeight, marginTop: 22 },
    ...points.map((p) =>
      h('div', {
        width: barWidth,
        height: Math.max(2, (p.totalBalance / top) * chartHeight),
        background: p.date.slice(0, 4) <= fixedRateEnd ? tilgung : szenario,
        borderRadius: '2px 2px 0 0',
      })
    )
  ),
  h(
    'div',
    { width: '100%', justifyContent: 'space-between', marginTop: 8, fontSize: 14, color: muted },
    // Separate elements: Satori merges adjacent text children into one text node.
    h('div', {}, points[0]?.date.slice(0, 4) ?? ''),
    h('div', {}, points.at(-1)?.date.slice(0, 4) ?? '')
  ),
  h(
    'div',
    { gap: 20, marginTop: 16, fontSize: 15, color: muted },
    ...[
      [tilgung, `Zinsbindung bis ${fixedRateEnd}`],
      [szenario, 'Anschluss mit 4,50 %'],
    ].map(([color, label]) =>
      h(
        'div',
        { alignItems: 'center', gap: 8 },
        h('div', { width: 12, height: 12, borderRadius: 3, background: color }),
        label
      )
    )
  )
);

const tree = h(
  'div',
  {
    width: '100%',
    height: '100%',
    padding: '56px 64px',
    justifyContent: 'space-between',
    background: surface,
    color: ink,
    fontFamily: 'Inter',
    borderTop: `10px solid ${tilgung}`,
  },
  h(
    'div',
    { flexDirection: 'column', justifyContent: 'space-between', width: 480 },
    h(
      'div',
      { alignItems: 'center', gap: 14, fontSize: 26, fontWeight: 700 },
      mark,
      'Kreditrechner',
      h('span', { fontSize: 18, fontWeight: 400, color: muted }, 'von CASOON')
    ),
    h(
      'div',
      { flexDirection: 'column', gap: 18 },
      h(
        'div',
        { fontSize: 56, fontWeight: 700, lineHeight: 1.08, letterSpacing: '-0.03em' },
        'Wann ist der Kredit abbezahlt?'
      ),
      h(
        'div',
        { fontSize: 22, lineHeight: 1.4, color: muted },
        'Restschuld, Zinsbindung, Sondertilgungen und Anschlussfinanzierung über die ganze Laufzeit, lokal im Browser gerechnet.'
      )
    ),
    h(
      'div',
      { gap: 32 },
      ...stats.map(([value, label]) =>
        h(
          'div',
          { flexDirection: 'column', gap: 2 },
          h('div', { fontSize: 30, fontWeight: 700, letterSpacing: '-0.02em' }, value ?? ''),
          h('div', { fontSize: 15, color: muted }, label ?? '')
        )
      )
    )
  ),
  h(
    'div',
    { flexDirection: 'column', justifyContent: 'center', alignItems: 'flex-end', gap: 14 },
    chart,
    h('div', { fontSize: 16, color: muted }, 'kreditrechner.casoon.de')
  )
);

const svg = await satori(tree as Parameters<typeof satori>[0], {
  width: 1200,
  height: 630,
  fonts: [400, 700].map((weight) => ({
    name: 'Inter',
    data: font(weight),
    weight: weight as 400 | 700,
    style: 'normal' as const,
  })),
});
const png = new Resvg(svg, { fitTo: { mode: 'width', value: 1200 } }).render().asPng();
const outDir = new URL('../public/og/', import.meta.url);
mkdirSync(outDir, { recursive: true });
writeFileSync(new URL('home.png', outDir), png);
console.log('  ✓ og/home.png');
