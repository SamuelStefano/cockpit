// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LibraryTabs } from './LibraryTabs';

beforeEach(() => history.replaceState(null, '', '/biblioteca'));
afterEach(cleanup);

describe('LibraryTabs', () => {
  it('lists Skills, Docs and Mais in order and marks the active one', () => {
    render(<LibraryTabs role="admin" active="docs" />);
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Skills', 'Docs', 'Mais']);
    expect(screen.getByRole('tab', { name: 'Docs' }).getAttribute('aria-selected')).toBe('true');
  });

  it('renders nothing for a student', () => {
    const { container } = render(<LibraryTabs role="student" active="skills" />);
    expect(container.innerHTML).toBe('');
  });

  it('navigates to the route of a tab', () => {
    render(<LibraryTabs role="root" active="skills" />);
    fireEvent.click(screen.getByRole('tab', { name: 'Mais' }));
    expect(location.pathname).toBe('/biblioteca/mais');
    fireEvent.click(screen.getByRole('tab', { name: 'Docs' }));
    expect(location.pathname).toBe('/biblioteca/docs');
  });

  it('leaves a skill page through the Skills tab', () => {
    history.replaceState(null, '', '/biblioteca/skills/deck-ops');
    render(<LibraryTabs role="admin" active="skills" />);
    fireEvent.click(screen.getByRole('tab', { name: 'Skills' }));
    expect(location.pathname).toBe('/biblioteca');
  });

  it('renders the actions slot', () => {
    render(<LibraryTabs role="admin" active="skills" actions={<button>Filtrar</button>} />);
    expect(screen.getByText('Filtrar')).toBeTruthy();
  });
});
