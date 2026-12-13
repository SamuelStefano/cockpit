// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { PlannerTask } from '../../../shared/planner';
import type { PlannerPrStates } from '../../../shared/planner-prs';
import { PrStatesContext } from '../../planner/pr-states';
import { TaskPrChip } from './TaskPrChip';

const task = (column: PlannerTask['column'] = 'today'): PlannerTask => ({
  id: 't1', title: 't', description: 'a/b#1', links: [], difficulty: 1, column, order: 1, createdAt: 1, updatedAt: 1,
});
const view = (states: PlannerPrStates, t = task(), onComplete = vi.fn()) => {
  render(<PrStatesContext.Provider value={states}><TaskPrChip task={t} onComplete={onComplete} /></PrStatesContext.Provider>);
  return onComplete;
};
afterEach(cleanup);

describe('TaskPrChip', () => {
  it('suggests completing a merged PR and only acts on click', () => {
    const done = view({ 'a/b#1': 'merged' });
    expect(screen.getByText('PR mergeada')).toBeTruthy();
    expect(done).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Concluir?'));
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('offers nothing for open PRs or done cards, and renders nothing when unknown', () => {
    view({ 'a/b#1': 'open' });
    view({ 'a/b#1': 'merged' }, task('done'));
    expect(screen.queryByText('Concluir?')).toBeNull();
    cleanup();
    view({});
    expect(screen.queryByText(/PR /)).toBeNull();
  });
});
