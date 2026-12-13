// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { DeployHoldLine } from './DeployHoldLine';
import { deployHoldLabel } from './deploy-hold';

describe('deploy hold line', () => {
  it('rounds the minutes left up', () => {
    expect(deployHoldLabel(10_000 + 9.5 * 60_000, 10_000)).toBe('Atualizando o Deck: bots voltam em até 10 min');
    expect(deployHoldLabel(10_000 + 5_000, 10_000)).toBe('Atualizando o Deck: bots voltam em até 1 min');
  });

  it('says nothing without a hold or after its deadline', () => {
    expect(deployHoldLabel(undefined, 10_000)).toBeNull();
    expect(deployHoldLabel(9_000, 10_000)).toBeNull();
  });

  it('renders while holding and not otherwise', () => {
    const { rerender } = render(<DeployHoldLine until={Date.now() + 4 * 60_000} />);
    expect(screen.getByRole('status').textContent).toBe('Atualizando o Deck: bots voltam em até 4 min');
    rerender(<DeployHoldLine until={Date.now() - 1} />);
    expect(screen.queryByRole('status')).toBeNull();
  });
});
