// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent, screen } from '@testing-library/react';
import { Markdown } from '../Markdown';
import { FilePathContext } from './file-path-context';

afterEach(cleanup);

const mount = (md: string, open = vi.fn()) => {
  render(<FilePathContext.Provider value={{ open }}><Markdown md={md} /></FilePathContext.Provider>);
  return open;
};

describe('MdLink', () => {
  it('opens a relative html link in the file panel instead of navigating', () => {
    const open = mount('[status.html](report-call-0000/status.html)');
    expect(document.querySelector('a')).toBeNull();
    fireEvent.click(screen.getByTitle('Abrir arquivo'));
    expect(open).toHaveBeenCalledWith('report-call-0000/status.html', undefined);
  });

  it('keeps http links as new-tab anchors', () => {
    mount('[doc](https://example.com/a.html)');
    const a = screen.getByText('doc');
    expect(a.getAttribute('href')).toBe('https://example.com/a.html');
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.getAttribute('rel')).toBe('noreferrer');
  });

  it('keeps other relative links and dangerous schemes as before', () => {
    mount('[notes](docs/a.md) and [x](javascript:alert(1))');
    expect(screen.getByText('notes').tagName).toBe('A');
    expect(screen.getByText('x').tagName).toBe('SPAN');
  });

  it('keeps the anchor where there is no file panel', () => {
    render(<Markdown md="[page](out/a.html)" />);
    expect(screen.getByText('page').tagName).toBe('A');
  });
});
