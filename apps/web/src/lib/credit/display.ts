import type { ScenarioEvaluation } from './scenario.ts';
import type { ProjectScheduleResult, SchedulePeriod } from './types.ts';

export const CHART_TOKENS = {
  tilgung: '#087e70',
  zinsen: '#b66b29',
  szenario: '#496e91',
  nav: '#183d3b',
  muted: '#52675f',
};

/**
 * Downsample monthly timeline points to yearly points (end of year + first/last)
 * so charts stay clean, crisp, and legible over 30-40 year horizons.
 */
export function yearlyPoints<T extends { date: string }>(points: T[]): T[] {
  if (points.length <= 24) return points;
  const out: T[] = [];
  const seenYears = new Set<string>();
  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    if (!pt) continue;
    const year = pt.date.slice(0, 4);
    const isLast = i === points.length - 1;
    const nextYear = points[i + 1]?.date.slice(0, 4);
    if (i === 0 || isLast || (year !== nextYear && !seenYears.has(year))) {
      seenYears.add(year);
      out.push(pt);
    }
  }
  return out;
}

export function buildBalanceChartSpec(
  schedule: ProjectScheduleResult,
  loanNames: Record<string, string>
): Record<string, unknown> {
  const pts = yearlyPoints(schedule.timeline);
  const labels = pts.map((p) => p.date.slice(0, 4));

  const series: Array<{ name: string; values: number[]; color?: string }> = [
    {
      name: 'Gesamtverschuldung',
      values: pts.map((p) => Math.round(p.totalBalance)),
      color: CHART_TOKENS.tilgung,
    },
  ];

  const activeIds = Object.keys(loanNames).filter((id) =>
    pts.some((p) => (p.loanBalances[id] ?? 0) > 100)
  );
  const palette = [CHART_TOKENS.szenario, CHART_TOKENS.zinsen, '#6c5ce7', '#2d6a4f'];
  activeIds.forEach((id, idx) => {
    series.push({
      name: loanNames[id] ?? id,
      values: pts.map((p) => Math.round(p.loanBalances[id] ?? 0)),
      color: palette[idx % palette.length],
    });
  });

  return {
    type: 'line',
    title: 'Restschuld im Zeitverlauf',
    labels,
    series,
    yLabel: 'EUR',
    tokens: {
      series1: CHART_TOKENS.tilgung,
      series2: CHART_TOKENS.szenario,
      series3: CHART_TOKENS.zinsen,
    },
  };
}

export function buildInterestVsRepaymentChartSpec(
  schedule: ProjectScheduleResult
): Record<string, unknown> {
  // Aggregate yearly interest and repayment totals
  const byYear = new Map<string, { interest: number; repayment: number }>();
  for (const pt of schedule.timeline) {
    const y = pt.date.slice(0, 4);
    const curr = byYear.get(y) ?? { interest: 0, repayment: 0 };
    curr.interest += pt.monthlyInterest;
    curr.repayment += pt.monthlyRepayment + pt.specialRepayment;
    byYear.set(y, curr);
  }

  const years = [...byYear.keys()].sort();
  return {
    type: 'bar',
    stacked: true,
    title: 'Jährliche Zinsen und Tilgung',
    labels: years,
    series: [
      {
        name: 'Zinsen',
        values: years.map((y) => Math.round(byYear.get(y)?.interest ?? 0)),
        color: CHART_TOKENS.zinsen,
      },
      {
        name: 'Tilgung',
        values: years.map((y) => Math.round(byYear.get(y)?.repayment ?? 0)),
        color: CHART_TOKENS.tilgung,
      },
    ],
    yLabel: 'EUR / Jahr',
    tokens: {
      series1: CHART_TOKENS.zinsen,
      series2: CHART_TOKENS.tilgung,
    },
  };
}

export function buildScenarioComparisonSpec(
  evaluations: ScenarioEvaluation[]
): Record<string, unknown> {
  const allYears = new Set<string>();
  const yearlyByScenario = evaluations.map((ev) => {
    const map = new Map<string, number>();
    for (const pt of yearlyPoints(ev.schedule.timeline)) {
      const y = pt.date.slice(0, 4);
      allYears.add(y);
      map.set(y, Math.round(pt.totalBalance));
    }
    return { scenario: ev.scenario, map };
  });

  const labels = [...allYears].sort();
  const series = yearlyByScenario.map(({ scenario, map }) => ({
    name: scenario.name,
    values: labels.map((y) => map.get(y) ?? 0),
    color: scenario.color,
  }));

  return {
    type: 'line',
    title: 'Szenarienvergleich: Restschuld',
    labels,
    series,
    yLabel: 'EUR',
  };
}

export function buildScheduleTableRows(
  periods: SchedulePeriod[],
  groupByYear = false
): Array<Record<string, string | number>> {
  if (!groupByYear) {
    return periods.map((p) => ({
      Datum: p.date,
      Anfangsschuld: p.openingBalance,
      'Sollzins %': Number((p.nominalRate * 100).toFixed(2)),
      Zinsen: p.interest,
      Tilgung: p.regularRepayment,
      Sondertilgung: p.specialRepayment,
      Gesamtrate: p.totalPayment,
      Endschuld: p.closingBalance,
      Status: p.isSimulated ? 'Simuliert' : 'Bestätigt/Hist.',
    }));
  }

  const byYear = new Map<
    string,
    {
      year: string;
      opening: number;
      closing: number;
      interest: number;
      repayment: number;
      special: number;
      total: number;
      rate: number;
      simulated: boolean;
    }
  >();

  for (const p of periods) {
    const year = p.date.slice(0, 4);
    const existing = byYear.get(year);
    if (!existing) {
      byYear.set(year, {
        year,
        opening: p.openingBalance,
        closing: p.closingBalance,
        interest: p.interest,
        repayment: p.regularRepayment,
        special: p.specialRepayment,
        total: p.totalPayment,
        rate: p.nominalRate,
        simulated: p.isSimulated,
      });
    } else {
      existing.closing = p.closingBalance;
      existing.interest += p.interest;
      existing.repayment += p.regularRepayment;
      existing.special += p.specialRepayment;
      existing.total += p.totalPayment;
      existing.rate = p.nominalRate;
      if (p.isSimulated) existing.simulated = true;
    }
  }

  return [...byYear.values()].map((y) => ({
    Jahr: y.year,
    Anfangsschuld: Math.round(y.opening),
    'Sollzins %': Number((y.rate * 100).toFixed(2)),
    'Zinsen/Jahr': Math.round(y.interest),
    'Tilgung/Jahr': Math.round(y.repayment),
    Sondertilgung: Math.round(y.special),
    Gesamtzahlung: Math.round(y.total),
    Endschuld: Math.round(y.closing),
    Status: y.simulated ? 'Simuliert' : 'Bestätigt/Hist.',
  }));
}
