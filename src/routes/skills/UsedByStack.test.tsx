// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { TeamBot } from '../../../shared/protocol';
import { UsedByStack } from './UsedByStack';

afterEach(cleanup);

const bot = (id: string) => ({ id, name: id, mascot: { shape: 'drop', color: '#22c55e' } }) as unknown as TeamBot;

describe('UsedByStack', () => {
  it('keeps the agent count on one line', () => {
    render(<UsedByStack ids={['a', 'b', 'c']} bots={[bot('a'), bot('b'), bot('c')]} />);
    expect(screen.getByText('3 agentes').className).toContain('whitespace-nowrap');
  });
});
