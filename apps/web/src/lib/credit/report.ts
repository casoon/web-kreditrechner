import type { Document, Element } from '@casoon/lightweight-pdf';
import { buildScheduleTableRows } from './display.ts';
import { formatDateDe, formatEur, formatPercent } from './format.ts';
import type { ScenarioEvaluation } from './scenario.ts';
import {
  EVENT_TYPE_LABELS,
  type FinancingProject,
  LOAN_TYPE_LABELS,
  type LoanStatus,
  type ProjectScheduleResult,
  type StichtagSnapshot,
} from './types.ts';

/**
 * PDF-Bericht eines Finanzierungsprojekts. `reportDocument` baut nur die JSON-Beschreibung
 * (rein, testbar in Node); `renderReport` lädt den WASM-Renderer erst im Browser.
 * Es verlassen keine Daten den Browser.
 */
export interface CreditReportInput {
  project: FinancingProject;
  schedule: ProjectScheduleResult;
  snapshot: StichtagSnapshot;
  stichtag: string;
  scenarios: ScenarioEvaluation[];
  /** Erstellungszeitpunkt, bereits formatiert (z. B. „02.12.2026, 11:20“) */
  created: string;
}

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;

/** Dieselben Farben wie in der App (CHART_TOKENS / app.css). */
const colors = {
  tilgung: rgb('#087e70'),
  zinsen: rgb('#b66b29'),
  szenario: rgb('#496e91'),
  nav: rgb('#183d3b'),
  ink: [28, 43, 39] as Rgb,
  muted: [82, 103, 95] as Rgb,
  rule: [221, 228, 225] as Rgb,
  surface: [244, 247, 246] as Rgb,
};

const STATUS_LABELS: Record<LoanStatus, string> = {
  active: 'Aktiv',
  planned: 'Geplant',
  paid_off: 'Getilgt',
  consolidated: 'Zusammengeführt',
};

const EVENT_STATUS_LABELS = {
  confirmed: 'Bestätigt',
  planned: 'Geplant',
  simulated: 'Simuliert',
} as const;

const eur0 = (n: number) => formatEur(n, 0);
const signedEur0 = (n: number) => `${Math.round(n) > 0 ? '+' : ''}${formatEur(n, 0)}`;

const text = (content: string, size = 10, bold = false, color?: Rgb): Element => ({
  type: 'text',
  content,
  style: { size, font: bold ? 'sans-bold' : 'sans-regular', line_height: 1.3, color },
});
const para = (content: string, size = 9.5): Element => ({
  type: 'text',
  content,
  style: { size, font: 'sans-regular', line_height: 1.5, color: colors.ink },
});
const gap = (size = 10): Element => ({ type: 'spacer', size });
const heading = (content: string, size = 15): Element =>
  ({ ...text(content, size, true, colors.ink), common: { keep_with_next: true } }) as Element;

/** Erste Spalte und alle Spalten in `textColumns` linksbündig, Zahlen rechtsbündig. */
const table = (
  headers: string[],
  rows: string[][],
  firstFlex = 1.6,
  textColumns: number[] = []
): Element => ({
  type: 'table',
  cell_padding: 4.5,
  columns: headers.map((_, i) => ({
    width: { flex: i === 0 ? firstFlex : 1 },
    align: i === 0 || textColumns.includes(i) ? 'start' : 'end',
  })),
  header: headers.map((v) => ({ element: text(v, 8.5, true), background: colors.rule })),
  rows: rows.map((row) => row.map((v) => ({ element: text(v, 8.5) }))),
  striped: colors.surface,
});

const tile = (title: string, value: string, note: string, color: Rgb): Element => ({
  type: 'column',
  gap: 3,
  common: { flex: 1, padding: 9, background: colors.surface, corner_radius: 4 },
  children: [
    text(title, 8, true, colors.muted),
    text(value, 15, true, color),
    text(note, 7.5, false, colors.muted),
  ],
});

const legend = (items: [string, Rgb][]): Element => ({
  type: 'row',
  gap: 12,
  children: items.map(([content, color]) => ({
    type: 'row',
    gap: 4,
    children: [
      {
        type: 'column',
        children: [gap(2), { type: 'rect', common: { width: 7, height: 7, background: color } }],
      },
      text(content, 8, false, colors.muted),
    ],
  })),
});

interface YearRow {
  year: string;
  balance: number;
  interest: number;
  repayment: number;
  special: number;
  payments: number;
  simulated: boolean;
}

/** Projekt-Zeitachse je Kalenderjahr (Restschuld zum Jahresende, Summen im Jahr). */
export function yearlyProjectRows(schedule: ProjectScheduleResult): YearRow[] {
  const byYear = new Map<string, YearRow>();
  for (const pt of schedule.timeline) {
    const year = pt.date.slice(0, 4);
    const row = byYear.get(year) ?? {
      year,
      balance: 0,
      interest: 0,
      repayment: 0,
      special: 0,
      payments: 0,
      simulated: false,
    };
    row.balance = pt.totalBalance;
    row.interest += pt.monthlyInterest;
    row.repayment += pt.monthlyRepayment;
    row.special += pt.specialRepayment;
    row.payments += pt.totalMonthlyPayment;
    row.simulated = row.simulated || pt.isSimulated;
    byYear.set(year, row);
  }
  return [...byYear.values()];
}

function balanceChart(rows: YearRow[], stichtagYear: string): Element[] {
  const max = Math.max(1, ...rows.map((r) => r.balance));
  const height = 130;
  const every = rows.length > 30 ? 5 : rows.length > 15 ? 3 : 1;
  const bars: Element[] = rows.map((r) => {
    const h = Math.max(0, (r.balance / max) * height);
    return {
      type: 'column',
      common: { flex: 1 },
      children: [
        ...(height - h > 0.05 ? [gap(height - h)] : []),
        ...(h > 0.05
          ? [
              {
                type: 'rect',
                common: {
                  height: h,
                  background: r.year <= stichtagYear ? colors.tilgung : colors.szenario,
                },
              } as Element,
            ]
          : []),
      ],
    };
  });
  const labels: Element[] = rows.map((r, i) => ({
    type: 'column',
    common: { flex: 1 },
    children:
      i % every === 0
        ? [
            {
              type: 'text',
              content: `'${r.year.slice(2)}`,
              style: { size: 6.5, align: 'center', color: colors.muted },
            },
          ]
        : [],
  }));
  return [
    text(`Höchster Wert: ${eur0(max)}`, 8, false, colors.muted),
    gap(4),
    { type: 'row', gap: 1.5, children: bars },
    { type: 'line', thickness: 0.5, color: colors.rule },
    gap(2),
    { type: 'row', gap: 1.5, children: labels },
    gap(6),
    legend([
      [`Restschuld bis ${stichtagYear}`, colors.tilgung],
      ['Restschuld danach (Modell)', colors.szenario],
    ]),
  ];
}

export function reportDocument(input: CreditReportInput): Document {
  const { project, schedule, snapshot, stichtag, scenarios } = input;
  const stichtagYear = stichtag.slice(0, 4);

  const header = (title: string, first = false): Element[] => [
    ...(first ? [] : [{ type: 'page_break' } as Element]),
    {
      type: 'row',
      children: [
        { ...text('FINANZ / STUDIO', 8, true, colors.muted), common: { flex: 1 } } as Element,
        text(`${project.name} · Stichtag ${formatDateDe(stichtag)}`, 8, true, colors.muted),
      ],
    },
    gap(4),
    { type: 'line', thickness: 0.5, color: colors.rule },
    gap(12),
    heading(title, first ? 20 : 15),
    gap(8),
  ];

  // --- Seite 1: Stand zum Stichtag ---
  const fixedEnd = snapshot.nextFixedRateEnd;
  const overview: Element[] = [
    ...header('Finanzierungsbericht', true),
    text(project.name, 12, true, colors.nav),
    ...(project.description ? [gap(3), para(project.description, 9)] : []),
    gap(3),
    text(
      `Stichtag ${formatDateDe(stichtag)} · erstellt ${input.created}`,
      8.5,
      false,
      colors.muted
    ),
    gap(14),
    {
      type: 'row',
      gap: 8,
      children: [
        tile(
          'Restschuld',
          eur0(snapshot.remainingBalance),
          `von ${eur0(snapshot.totalOriginalPrincipal)} ursprünglich`,
          colors.ink
        ),
        tile(
          'Monatsrate',
          formatEur(snapshot.monthlyPayment, 2),
          `Zinsen ${formatEur(snapshot.monthlyInterest, 2)} · Tilgung ${formatEur(snapshot.monthlyRepayment, 2)}`,
          colors.tilgung
        ),
        tile(
          'Ø Sollzins',
          formatPercent(snapshot.weightedNominalRate),
          'gewichtet nach Restschuld',
          colors.zinsen
        ),
        tile(
          'Schuldenfrei',
          snapshot.payoffDate ? formatDateDe(snapshot.payoffDate) : 'offen',
          snapshot.payoffDate ? 'laut Modell' : 'nicht im Berechnungshorizont',
          colors.szenario
        ),
      ],
    },
    gap(8),
    {
      type: 'row',
      gap: 8,
      children: [
        tile(
          'Bereits getilgt',
          eur0(snapshot.repaidCapital),
          'Kapital seit Beginn',
          colors.tilgung
        ),
        tile(
          'Gezahlte Zinsen',
          eur0(snapshot.paidInterestToDate),
          'bis zum Stichtag',
          colors.zinsen
        ),
        tile(
          'Künftige Zinsen',
          eur0(snapshot.futureInterest),
          'laut Modell inkl. Szenario-Ereignissen',
          colors.zinsen
        ),
        tile(
          'Nächste Zinsbindung',
          fixedEnd ? formatDateDe(fixedEnd.date) : '—',
          fixedEnd
            ? `${fixedEnd.loanName}: ${eur0(fixedEnd.balanceAtDate)} Restschuld`
            : 'keine weitere hinterlegt',
          colors.ink
        ),
      ],
    },
    gap(18),
    heading('Darlehen zum Stichtag', 12),
    gap(6),
    table(
      ['Darlehen', 'Restschuld', 'Sollzins', 'Rate', 'Zinsbindung', 'Status'],
      snapshot.activeLoans.map((l) => {
        const loan = project.loans.find((x) => x.id === l.loanId);
        const type = loan ? LOAN_TYPE_LABELS[loan.type] : '';
        return [
          type ? `${l.name} (${type})` : l.name,
          eur0(l.balance),
          formatPercent(l.nominalRate),
          formatEur(l.monthlyPayment, 2),
          formatDateDe(l.fixedRateEndDate),
          `${STATUS_LABELS[l.status]}${l.isSimulated ? ', simuliert' : ''}`,
        ];
      }),
      2.4
    ),
    gap(10),
    para(
      'Modellrechnung auf Basis der erfassten Vertragsdaten. Bestätigte Bank-Restschulden haben ab ihrem Stichtag Vorrang. Simulierte Anschlusszinsen sind Annahmen, keine Angebote.',
      8.5
    ),
  ];

  // --- Seite 2: Verlauf ---
  const years = yearlyProjectRows(schedule);
  const course: Element[] = [
    ...header('Restschuld im Zeitverlauf'),
    ...balanceChart(years, stichtagYear),
    gap(16),
    heading('Jahreswerte', 12),
    gap(6),
    table(
      ['Jahr', 'Restschuld Ende', 'Zinsen', 'Tilgung', 'Sondertilgung', 'Zahlungen'],
      years.map((r) => [
        `${r.year}${r.simulated ? ' *' : ''}`,
        eur0(r.balance),
        eur0(r.interest),
        eur0(r.repayment),
        eur0(r.special),
        eur0(r.payments),
      ]),
      1
    ),
    gap(6),
    text(
      '* Jahr enthält simulierte Werte (Anschlusszins, geplante Ereignisse).',
      7.5,
      false,
      colors.muted
    ),
  ];

  // --- Seite 3: Ereignisse und Szenarien ---
  const events = schedule.allEvents;
  const eventDetail = (ev: (typeof events)[number]) => {
    const parts: string[] = [];
    if (ev.newNominalRate !== undefined) parts.push(`Zins ${formatPercent(ev.newNominalRate)}`);
    if (ev.newMonthlyPayment !== undefined)
      parts.push(`Rate ${formatEur(ev.newMonthlyPayment, 2)}`);
    if (ev.amount) parts.push(eur0(ev.amount));
    if (ev.newFixedRateEndDate) parts.push(`bis ${formatDateDe(ev.newFixedRateEndDate)}`);
    return parts.join(', ') || '—';
  };
  const baseline = scenarios.find((s) => s.scenario.isBaseline) ?? scenarios[0];
  const plan: Element[] = [
    ...header('Ereignisse und Szenarien'),
    heading('Ereignisse', 12),
    gap(6),
    events.length > 0
      ? table(
          ['Datum', 'Darlehen', 'Ereignis', 'Status', 'Details'],
          events.map((ev) => [
            formatDateDe(ev.date),
            ev.loanName,
            ev.label || EVENT_TYPE_LABELS[ev.type],
            EVENT_STATUS_LABELS[ev.status],
            eventDetail(ev),
          ]),
          0.9,
          [1, 2, 3, 4]
        )
      : para('Keine Ereignisse hinterlegt.', 9),
    gap(16),
    heading('Szenarien', 12),
    gap(6),
    scenarios.length > 0
      ? table(
          ['Szenario', 'Zinsen gesamt', 'Abweichung', 'Rate am Stichtag', 'Schuldenfrei'],
          scenarios.map((s) => [
            s.scenario.name,
            eur0(s.schedule.totalInterest),
            s === baseline ? 'Referenz' : signedEur0(s.diffToBaseline.totalInterestDiff),
            formatEur(s.snapshotAtStichtag.monthlyPayment, 2),
            s.schedule.payoffDate ? formatDateDe(s.schedule.payoffDate) : 'offen',
          ]),
          2
        )
      : para('Keine Szenarien angelegt.', 9),
  ];

  // --- Seite 4 ff.: Tilgungspläne je Darlehen (jährlich) ---
  const plans: Element[] = [...header('Tilgungspläne (jährlich)')];
  project.loans.forEach((loan, idx) => {
    const res = schedule.loanResults[loan.id];
    if (idx > 0) plans.push(gap(16));
    plans.push(heading(loan.name, 12));
    plans.push(
      text(
        `${LOAN_TYPE_LABELS[loan.type]} · ${loan.lender || 'ohne Kreditgeber'} · ${eur0(loan.principal)} · ${STATUS_LABELS[loan.status]}`,
        8.5,
        false,
        colors.muted
      )
    );
    plans.push(gap(6));
    if (!res || res.periods.length === 0) {
      plans.push(para('Kein Tilgungsplan hinterlegt (getilgt, nur Zusammenfassung).', 9));
      return;
    }
    const rows = buildScheduleTableRows(res.periods, true);
    plans.push(
      table(
        ['Jahr', 'Sollzins', 'Zinsen', 'Tilgung', 'Sondertilgung', 'Restschuld Ende'],
        rows.map((r) => [
          `${r.Jahr}${r.Status === 'Simuliert' ? ' *' : ''}`,
          formatPercent(Number(r['Sollzins %']) / 100),
          eur0(Number(r['Zinsen/Jahr'])),
          eur0(Number(r['Tilgung/Jahr'])),
          eur0(Number(r.Sondertilgung)),
          eur0(Number(r.Endschuld)),
        ]),
        1
      )
    );
    plans.push(
      gap(4),
      text(
        `Summe: Zinsen ${eur0(res.totalInterest)}, Tilgung ${eur0(res.totalRepayment)}, Gebühren ${eur0(res.totalFees)}${res.payoffDate ? ` · getilgt ${formatDateDe(res.payoffDate)}` : ''}`,
        8,
        false,
        colors.muted
      )
    );
  });

  // --- Letzte Seite: Annahmen ---
  const assumptions: Element[] = [
    ...header('Annahmen und Rechenweg'),
    para(
      'Zinsen je Periode: Anfangsrestschuld × Sollzins / 12, auf Cent gerundet. Der Effektivzins dient nur zur Information. Raten, Sondertilgungen, Zinsänderungen und Anschlussfinanzierungen werden in zeitlicher Reihenfolge angewendet.'
    ),
    gap(8),
    para(
      'Eine von der Bank bestätigte Restschuld ersetzt ab ihrem Stichtag den modellierten Wert; die Abweichung wird dokumentiert. Bereits getilgte Darlehen ohne historischen Plan erhalten keine erfundenen Zinszahlungen.'
    ),
    gap(8),
    para(
      'Werte nach dem Stichtag, simulierte Ereignisse und Szenarien sind Annahmen. Der Bericht ist keine Anlage-, Steuer- oder Finanzierungsberatung.'
    ),
    gap(8),
    para('Erstellt lokal im Browser. Es wurden keine Daten übertragen.'),
  ];

  return {
    page_format: 'A4',
    lang: 'de-DE',
    margin: { top: 32, bottom: 32, left: 36, right: 36 },
    metadata: {
      title: `Finanzierungsbericht – ${project.name}`,
      author: 'Finanzierungsstudio',
      creator: 'Lightweight PDF 0.3.1',
      subject: `Stichtag ${formatDateDe(stichtag)}`,
    },
    children: [...overview, ...course, ...plan, ...plans, ...assumptions],
  } as Document;
}

/** Lädt den WASM-Renderer aus `public/vendor` (nur im Browser) und erzeugt das PDF. */
export async function renderReport(input: CreditReportInput): Promise<Uint8Array> {
  const url = `${window.location.origin}/vendor/lightweight-pdf/lightweight_pdf.js`;
  const api = (await import(
    /* @vite-ignore */ url
  )) as typeof import('@casoon/lightweight-pdf/pkg/lightweight_pdf.js');
  await api.default();
  const renderer = api.LightweightPdf.withDefaultFonts();
  try {
    return renderer.render(JSON.stringify({ schema_version: 1, document: reportDocument(input) }));
  } finally {
    renderer.free();
  }
}
