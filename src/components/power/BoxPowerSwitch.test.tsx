// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BoxPowerSwitch } from './BoxPowerSwitch';
import type { BoxPower } from './box-power-view';

const setup = (power: Partial<BoxPower> = {}, inFlight = 0) => {
  const onPauseHeavy = vi.fn();
  const onDeckOff = vi.fn();
  render(<BoxPowerSwitch name="PC" power={{ state: 'on', canPowerOff: true, canPauseHeavy: true, onCommand: null, at: null, ...power }} inFlight={inFlight} onPauseHeavy={onPauseHeavy} onDeckOff={onDeckOff} />);
  const main = screen.getByRole('button', { name: /Energia de PC/ });
  return { main, onPauseHeavy, onDeckOff };
};

afterEach(cleanup);

describe('BoxPowerSwitch', () => {
  it('shows the state and stays locked for a non-owner', () => {
    const { main } = setup({ state: 'heavy-paused', canPowerOff: false, canPauseHeavy: false });
    expect(main.textContent).toContain('Pausado');
    expect((main as HTMLButtonElement).disabled).toBe(true);
  });

  it('pauses heavy work only after one confirmation', () => {
    const { main, onPauseHeavy } = setup();
    fireEvent.click(main);
    fireEvent.click(screen.getByRole('button', { name: 'Pausar trabalho pesado' }));
    expect(onPauseHeavy).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Pausar' }));
    expect(onPauseHeavy).toHaveBeenCalledWith(true);
  });

  it('asks to shut down without force first', () => {
    const { main, onDeckOff } = setup();
    fireEvent.click(main);
    fireEvent.click(screen.getByRole('button', { name: 'Desligar o Deck aqui' }));
    fireEvent.click(screen.getByRole('button', { name: 'Desligar' }));
    expect(onDeckOff).toHaveBeenCalledWith(false);
  });

  it('forces only after the box reports turns in flight', () => {
    const { onDeckOff } = setup({}, 2);
    fireEvent.click(screen.getByRole('button', { name: 'Desligar mesmo assim' }));
    expect(onDeckOff).toHaveBeenCalledWith(true);
  });

  it('explains how to turn an off box back on instead of offering actions', () => {
    const { main } = setup({ state: 'off', onCommand: 'deck-power on' });
    fireEvent.click(main);
    expect(screen.getByText('deck-power on')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Desligar o Deck aqui' })).toBeNull();
  });
});
