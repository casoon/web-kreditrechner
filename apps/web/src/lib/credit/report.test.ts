import { getDefaultRenderer } from '@casoon/lightweight-pdf';
import { describe, expect, it } from 'vitest';
import { createDemoProjects } from './demo.ts';
import { reportDocument, yearlyProjectRows } from './report.ts';
import { evaluateScenarios } from './scenario.ts';
import { calculateProjectSchedule, getStichtagSnapshot } from './schedule.ts';

const STICHTAG = '2026-12-02';

describe('PDF report', () => {
  it('renders every demo project without layout warnings', async () => {
    const renderer = await getDefaultRenderer();
    for (const project of createDemoProjects()) {
      const schedule = calculateProjectSchedule(project);
      const doc = reportDocument({
        project,
        schedule,
        snapshot: getStichtagSnapshot(project, schedule, STICHTAG),
        stichtag: STICHTAG,
        scenarios: evaluateScenarios(project, STICHTAG),
        created: '02.12.2026, 12:00',
      });
      const rendered = renderer.renderWithDiagnostics(
        JSON.stringify({ schema_version: 1, document: doc })
      );
      expect(rendered.warnings, project.id).toEqual([]);
      const pdf = new TextDecoder().decode(rendered.bytes);
      expect(pdf.startsWith('%PDF-')).toBe(true);
      // Overview, course, events/scenarios, schedules, assumptions
      expect((pdf.match(/\/Type \/Page\b/g) ?? []).length).toBeGreaterThanOrEqual(5);
    }
  });

  it('aggregates the project timeline per calendar year', () => {
    const [demo] = createDemoProjects();
    if (!demo) throw new Error('demo missing');
    const rows = yearlyProjectRows(calculateProjectSchedule(demo));
    const y2032 = rows.find((r) => r.year === '2032');
    expect(Math.abs((y2032?.balance ?? 0) - 166550.76)).toBeLessThanOrEqual(1);
    expect(y2032?.payments).toBeCloseTo(12 * 934.57, 0);
  });
});
