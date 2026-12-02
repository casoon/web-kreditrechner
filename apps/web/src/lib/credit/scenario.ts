import { d, roundCent, toNumber } from './math.ts';
import { calculateProjectSchedule, getStichtagSnapshot } from './schedule.ts';
import type {
  EngineSettings,
  FinancingProject,
  ProjectScheduleResult,
  Scenario,
  StichtagSnapshot,
} from './types.ts';

export interface ScenarioEvaluation {
  scenario: Scenario;
  effectiveProject: FinancingProject;
  schedule: ProjectScheduleResult;
  snapshotAtStichtag: StichtagSnapshot;
  diffToBaseline: {
    remainingBalanceDiff: number;
    totalInterestDiff: number;
    totalPaymentsDiff: number;
    monthlyPaymentDiff: number;
  };
}

export function applyScenarioToProject(
  project: FinancingProject,
  scenario: Scenario
): FinancingProject {
  if (scenario.loanOverrides.length === 0 && !scenario.liquidityOverride) {
    return project;
  }

  const overrideMap = new Map(scenario.loanOverrides.map((o) => [o.loanId, o]));

  const loans = project.loans.map((loan) => {
    const ov = overrideMap.get(loan.id);
    if (!ov) return loan;

    const baseEvents = ov.replaceSimulatedEvents
      ? loan.events.filter((ev) => ev.status !== 'simulated')
      : loan.events;

    return {
      ...loan,
      monthlyPayment: ov.monthlyPayment ?? loan.monthlyPayment,
      nominalRate: ov.nominalRate ?? loan.nominalRate,
      events: [...baseEvents, ...ov.extraEvents],
    };
  });

  return {
    ...project,
    loans,
    liquidity: scenario.liquidityOverride
      ? { ...project.liquidity, ...scenario.liquidityOverride }
      : project.liquidity,
  };
}

export function evaluateScenarios(
  project: FinancingProject,
  stichtagIso: string,
  settings?: Partial<EngineSettings>
): ScenarioEvaluation[] {
  const scenarios =
    project.scenarios.length > 0
      ? project.scenarios
      : [
          {
            id: 'default-baseline',
            name: 'Bestehende Finanzierung',
            description: 'Aktueller Finanzierungsplan ohne Änderungen.',
            color: '#087e70',
            isBaseline: true,
            loanOverrides: [],
            createdAt: project.createdAt,
          },
        ];

  const evaluations: Array<{
    scenario: Scenario;
    effectiveProject: FinancingProject;
    schedule: ProjectScheduleResult;
    snapshotAtStichtag: StichtagSnapshot;
  }> = scenarios.map((scenario) => {
    const effectiveProject = applyScenarioToProject(project, scenario);
    const schedule = calculateProjectSchedule(effectiveProject, settings);
    const snapshotAtStichtag = getStichtagSnapshot(effectiveProject, schedule, stichtagIso);
    return { scenario, effectiveProject, schedule, snapshotAtStichtag };
  });

  const baseline = evaluations.find((e) => e.scenario.isBaseline) ?? evaluations[0];

  return evaluations.map((ev) => ({
    ...ev,
    diffToBaseline: {
      remainingBalanceDiff: toNumber(
        roundCent(
          d(ev.snapshotAtStichtag.remainingBalance).minus(
            d(baseline?.snapshotAtStichtag.remainingBalance ?? 0)
          )
        )
      ),
      totalInterestDiff: toNumber(
        roundCent(d(ev.schedule.totalInterest).minus(d(baseline?.schedule.totalInterest ?? 0)))
      ),
      totalPaymentsDiff: toNumber(
        roundCent(d(ev.schedule.totalPayments).minus(d(baseline?.schedule.totalPayments ?? 0)))
      ),
      monthlyPaymentDiff: toNumber(
        roundCent(
          d(ev.snapshotAtStichtag.monthlyPayment).minus(
            d(baseline?.snapshotAtStichtag.monthlyPayment ?? 0)
          )
        )
      ),
    },
  }));
}
