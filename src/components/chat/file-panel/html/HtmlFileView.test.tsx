// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent, screen } from '@testing-library/react';
import { HtmlFileView } from './HtmlFileView';
import { HTML_RUN_SRC, htmlRunDoc } from './html-run-doc';

afterEach(cleanup);

const page = '<h1>synthetic</h1><script>window.x=1</script>';
const view = (over: Partial<Parameters<typeof HtmlFileView>[0]> = {}) => <HtmlFileView name="a.html" text={page} size={page.length} {...over} />;
const frame = () => document.querySelector('iframe');
const run = () => fireEvent.click(screen.getByText('Rodar'));

describe('HtmlFileView', () => {
  it('runs nothing until asked, and never puts the file into the Deck DOM', () => {
    render(view());
    expect(frame()).toBeNull();
    expect(screen.queryByText('synthetic')).toBeNull();
    run();
    const f = frame()!;
    expect(f.getAttribute('src')).toBe(HTML_RUN_SRC);
    expect(f.getAttribute('sandbox')).toBe('allow-scripts');
    expect(f.getAttribute('srcdoc')).toBeNull();
    expect(f.getAttribute('allow')).toContain("camera 'none'");
    expect(screen.queryByText('synthetic')).toBeNull();
  });

  it('switches between preview and code, and does not run again on the way back', () => {
    render(view());
    run();
    fireEvent.click(screen.getByRole('radio', { name: 'Código' }));
    expect(frame()).toBeNull();
    expect(document.querySelector('table')?.textContent).toContain('<h1>synthetic</h1>');
    fireEvent.click(screen.getByRole('radio', { name: 'Prévia' }));
    expect(frame()).toBeNull();
  });

  it('stops on demand', () => {
    render(view());
    run();
    fireEvent.click(screen.getByText('Parar'));
    expect(frame()).toBeNull();
  });

  it('asks again when the file changes under it', () => {
    const { rerender } = render(view());
    run();
    rerender(view({ text: '<p>new</p>' }));
    expect(frame()).toBeNull();
  });

  it('never runs a truncated file', () => {
    render(view({ truncated: true, size: 900_000 }));
    expect(screen.getByRole('status').textContent).toContain('a prévia não roda');
    expect(screen.queryByText('Rodar')).toBeNull();
    expect(screen.queryByRole('radio')).toBeNull();
    expect(document.querySelector('table')).toBeTruthy();
  });

  it('opens on the code when the reference names a line', () => {
    render(view({ line: 1 }));
    expect(screen.getByRole('radio', { name: 'Código' }).getAttribute('aria-checked')).toBe('true');
  });

  it('warns about blocked resources and external links', () => {
    render(view({ text: '<img src="a.png"><a href="https://example.com">x</a>' }));
    expect(screen.getByText(/A prévia bloqueia: imagens ou mídia/)).toBeTruthy();
    expect(screen.getByText(/Links pra fora do arquivo não abrem/)).toBeTruthy();
  });

  it('never runs inside the native iOS shell, where the bridge reaches every frame', () => {
    Object.assign(window, { ReactNativeWebView: {} });
    try {
      render(view());
      expect(screen.queryByText('Rodar')).toBeNull();
      expect(screen.getByRole('status').textContent).toContain('desligada');
    } finally { delete (window as { ReactNativeWebView?: unknown }).ReactNativeWebView; }
  });

  it('sends the document only to its own host frame, once it announces itself', () => {
    render(view());
    run();
    const host = frame()!.contentWindow!;
    const post = vi.spyOn(host, 'postMessage').mockImplementation(() => {});
    const say = (source: Window, data: unknown) => window.dispatchEvent(new MessageEvent('message', { source, data }));
    say(window, { type: 'deck:html-host-ready' });
    say(host, { type: 'anything-else', html: 'x' });
    expect(post).not.toHaveBeenCalled();
    say(host, { type: 'deck:html-host-ready' });
    expect(post).toHaveBeenCalledWith({ type: 'deck:html-doc', html: htmlRunDoc(page) }, '*');
  });
});
