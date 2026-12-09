// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BlockedHopsCard } from './BlockedHopsCard';

describe('BlockedHopsCard', () => {
  afterEach(cleanup);

  it('lists sender, receiver and cause, and closes', () => {
    const onClose = vi.fn();
    render(<BlockedHopsCard carrier={{ count: '1', rows: [{ key: 'k', from: 'Ada', to: 'Íris', cause: 'equipe pausada', time: '14:00' }] }} onClose={onClose} />);
    expect(screen.getByText('De Ada para Íris')).toBeTruthy();
    expect(screen.getByText('equipe pausada · 14:00')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Fechar recados retidos' }));
    expect(onClose).toHaveBeenCalled();
  });
});
