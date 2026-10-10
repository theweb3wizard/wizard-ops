/** Repeatable regression set for corrected errors (privacy-reviewed synthetic/approved cases). */

export interface RegressionCase {
  id: string;
  tenantId: string;
  prompt: string;
  expectedSourceId: string | 'abstain';
  category: string;
}

export interface RegressionOutcome {
  caseId: string;
  pass: boolean;
  got: string | 'abstain';
}

/**
 * Runs each case through `answer`: returns the sourceId cited or 'abstain'.
 * Reports pass rate + repeat-error rate (1 - pass rate on previously-failed set).
 */
export async function evaluateRegressions(
  cases: RegressionCase[],
  answer: (prompt: string) => Promise<string | 'abstain'>
): Promise<{ outcomes: RegressionOutcome[]; passRate: number; repeatErrorRate: number }> {
  const outcomes: RegressionOutcome[] = [];
  for (const c of cases) {
    const got = await answer(c.prompt);
    outcomes.push({ caseId: c.id, pass: got === c.expectedSourceId, got });
  }
  const passRate = outcomes.length === 0 ? 1 : outcomes.filter((o) => o.pass).length / outcomes.length;
  return { outcomes, passRate, repeatErrorRate: 1 - passRate };
}
