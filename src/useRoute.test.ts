// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useRoute, skillPath, legacyRedirect, menuRoute } from './useRoute';

describe('useRoute', () => {
  beforeEach(() => history.replaceState(null, '', '/'));
  afterEach(() => history.replaceState(null, '', '/'));

  it('inicia na rota atual quando válida', () => {
    history.replaceState(null, '', '/configuracoes/pessoas');
    const { result } = renderHook(() => useRoute());
    expect(result.current.route).toBe('/configuracoes/pessoas');
  });

  it('opens the three Biblioteca routes', () => {
    for (const p of ['/biblioteca', '/biblioteca/docs', '/biblioteca/mais'] as const) {
      history.replaceState(null, '', p);
      const { result, unmount } = renderHook(() => useRoute());
      expect(result.current).toMatchObject({ route: p, skillId: '' });
      expect(location.pathname).toBe(p);
      unmount();
    }
  });

  it('/painel e /uso redirecionam pra Configurações', () => {
    for (const [from, to] of [['/painel', '/configuracoes/maquina'], ['/painel#overview', '/configuracoes/maquina'], ['/painel#accounts', '/configuracoes/pessoas'], ['/uso', '/configuracoes/uso']]) {
      history.replaceState(null, '', from);
      const { result, unmount } = renderHook(() => useRoute());
      expect(result.current.route).toBe(to);
      expect(location.pathname + location.hash).toBe(to);
      unmount();
    }
  });

  it('abas de Conexões saem de /painel', () => {
    for (const [from, to] of [['/painel#models', '/configuracoes/conexoes#provedores'], ['/painel#agents', '/configuracoes/conexoes#provedores'], ['/painel#mcps', '/configuracoes/conexoes#ferramentas']]) {
      history.replaceState(null, '', from);
      const { result, unmount } = renderHook(() => useRoute());
      expect(result.current.route).toBe('/configuracoes/conexoes');
      expect(location.pathname + location.hash).toBe(to);
      unmount();
    }
  });

  it('/admin segue o mesmo caminho do /painel', () => {
    history.replaceState(null, '', '/admin#models');
    const before = history.length;
    const { result } = renderHook(() => useRoute());
    expect(result.current.route).toBe('/configuracoes/conexoes');
    expect(location.pathname + location.hash).toBe('/configuracoes/conexoes#provedores');
    expect(history.length).toBe(before);
  });

  it('telas desligadas (/notas, /play, /harness) redirecionam pro chat', () => {
    for (const p of ['/notas', '/play', '/harness']) {
      history.replaceState(null, '', p);
      const { result, unmount } = renderHook(() => useRoute());
      expect(result.current.route).toBe('/');
      expect(location.pathname).toBe('/');
      unmount();
    }
  });

  it('um voltar pra URL antiga também redireciona', () => {
    const { result } = renderHook(() => useRoute());
    act(() => {
      history.pushState(null, '', '/admin#host');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(result.current.route).toBe('/configuracoes/maquina');
    expect(location.pathname + location.hash).toBe('/configuracoes/maquina');
  });

  it('cai pra "/" quando o pathname não é uma rota conhecida', () => {
    history.replaceState(null, '', '/inexistente');
    const { result } = renderHook(() => useRoute());
    expect(result.current.route).toBe('/');
  });

  it('nav troca rota e empurra no history', () => {
    const { result } = renderHook(() => useRoute());
    act(() => result.current.nav('/configuracoes/uso'));
    expect(result.current.route).toBe('/configuracoes/uso');
    expect(location.pathname).toBe('/configuracoes/uso');
  });

  it('nav pra rota atual é no-op (não duplica history)', () => {
    history.replaceState(null, '', '/biblioteca/docs');
    const { result } = renderHook(() => useRoute());
    const before = history.length;
    act(() => result.current.nav('/biblioteca/docs'));
    expect(history.length).toBe(before);
    expect(result.current.route).toBe('/biblioteca/docs');
  });

  it('/c/<id> é a view de chat com o id extraído (decodificado)', () => {
    history.replaceState(null, '', '/c/abc%20def');
    const { result } = renderHook(() => useRoute());
    expect(result.current.route).toBe('/');
    expect(result.current.chatId).toBe('abc def');
  });

  it('/c/ sem id cai em "/" sem chat', () => {
    history.replaceState(null, '', '/c/');
    const { result } = renderHook(() => useRoute());
    expect(result.current.route).toBe('/');
    expect(result.current.chatId).toBe('');
  });

  it('navChat empurra /c/<id> no history e mantém a view de chat', () => {
    const { result } = renderHook(() => useRoute());
    const before = history.length;
    act(() => result.current.navChat('s1'));
    expect(location.pathname).toBe('/c/s1');
    expect(result.current.route).toBe('/');
    expect(result.current.chatId).toBe('s1');
    expect(history.length).toBe(before + 1);
  });

  it('navChat com replace corrige a URL sem empilhar history', () => {
    const { result } = renderHook(() => useRoute());
    act(() => result.current.navChat('new-1'));
    const before = history.length;
    act(() => result.current.navChat('uuid-1', true));
    expect(location.pathname).toBe('/c/uuid-1');
    expect(history.length).toBe(before);
  });

  it('navChat pro chat já na URL é no-op', () => {
    history.replaceState(null, '', '/c/s1');
    const { result } = renderHook(() => useRoute());
    const before = history.length;
    act(() => result.current.navChat('s1'));
    expect(history.length).toBe(before);
  });

  it('nav pra outra aba limpa o chatId', () => {
    history.replaceState(null, '', '/c/s1');
    const { result } = renderHook(() => useRoute());
    act(() => result.current.nav('/configuracoes/uso'));
    expect(result.current.chatId).toBe('');
    expect(location.pathname).toBe('/configuracoes/uso');
  });

  it('reage a popstate (voltar/avançar) revalidando a rota', () => {
    const { result } = renderHook(() => useRoute());
    act(() => {
      history.pushState(null, '', '/docs');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(result.current.route).toBe('/biblioteca/docs');
    expect(location.pathname).toBe('/biblioteca/docs');
  });

  it('parses /agentes/:id with its tab, and the bare list', () => {
    history.replaceState(null, '', '/agentes/ana01?aba=rotinas');
    const { result } = renderHook(() => useRoute());
    expect(result.current).toMatchObject({ route: '/agentes', agentId: 'ana01', agentTab: 'rotinas' });
    act(() => result.current.navAgent(''));
    expect(location.pathname).toBe('/agentes');
    expect(result.current).toMatchObject({ route: '/agentes', agentId: '' });
  });

  it('keeps the bare /agentes as the office', () => {
    history.replaceState(null, '', '/agentes');
    const { result } = renderHook(() => useRoute());
    expect(location.pathname).toBe('/agentes');
    expect(result.current).toMatchObject({ route: '/agentes', agentId: '' });
  });

  it('opens the Equipe home on /equipe', () => {
    history.replaceState(null, '', '/equipe');
    const { result } = renderHook(() => useRoute());
    expect(location.pathname).toBe('/equipe');
    expect(result.current.route).toBe('/equipe');
  });

  it('navAgent writes the tab in the query and falls back to perfil on a bad one', () => {
    const { result } = renderHook(() => useRoute());
    act(() => result.current.navAgent('novo'));
    expect(location.pathname + location.search).toBe('/agentes/novo');
    act(() => result.current.navAgent('ana01', 'arquivos'));
    expect(location.pathname + location.search).toBe('/agentes/ana01?aba=arquivos');
    history.replaceState(null, '', '/agentes/ana01?aba=zzz');
    const again = renderHook(() => useRoute());
    expect(again.result.current.agentTab).toBe('perfil');
  });

  it('/agentes/loja is the reserved store id and survives reload and back', () => {
    history.replaceState(null, '', '/agentes/loja');
    const { result } = renderHook(() => useRoute());
    expect(result.current).toMatchObject({ route: '/agentes', agentId: 'loja', agentTab: 'perfil' });
    act(() => result.current.navAgent(''));
    expect(location.pathname).toBe('/agentes');
    act(() => result.current.navAgent('loja'));
    expect(location.pathname).toBe('/agentes/loja');
    expect(result.current.agentId).toBe('loja');
  });

  it('/biblioteca/skills/<id> opens the skill page on the Skills tab', () => {
    history.replaceState(null, '', '/biblioteca/skills/deck-ops');
    const { result } = renderHook(() => useRoute());
    expect(result.current.route).toBe('/biblioteca');
    expect(result.current.skillId).toBe('deck-ops');
    act(() => result.current.navSkill(''));
    expect(location.pathname).toBe('/biblioteca');
    expect(result.current.skillId).toBe('');
    act(() => result.current.navSkill('a b'));
    expect(location.pathname).toBe('/biblioteca/skills/a%20b');
    expect(result.current.skillId).toBe('a b');
  });

  it('every old Skills, Docs and Explorar URL redirects without a new history entry, keeping query and hash', () => {
    const before = history.length;
    for (const [from, to, skillId] of [
      ['/skills', '/biblioteca', ''],
      ['/skills/', '/biblioteca', ''],
      ['/skills/deck-ops?x=1#h', '/biblioteca/skills/deck-ops?x=1#h', 'deck-ops'],
      ['/configuracoes/skills', '/biblioteca', ''],
      ['/configuracoes/skills/deck-ops?x=1#h', '/biblioteca/skills/deck-ops?x=1#h', 'deck-ops'],
      ['/docs?q=1#fila', '/biblioteca/docs?q=1#fila', ''],
      ['/configuracoes/docs#fila', '/biblioteca/docs#fila', ''],
      ['/explorar?x=1#h', '/biblioteca/mais?x=1#h', ''],
    ] as const) {
      history.replaceState(null, '', from);
      const { result, unmount } = renderHook(() => useRoute());
      expect(result.current.skillId).toBe(skillId);
      expect(location.pathname + location.search + location.hash).toBe(to);
      unmount();
    }
    expect(history.length).toBe(before);
  });

  it('old /conexoes keeps its hash tab and the GitHub install return keeps its query', () => {
    for (const [from, to] of [
      ['/conexoes', '/configuracoes/conexoes'],
      ['/conexoes#aparelhos', '/configuracoes/conexoes#aparelhos'],
      ['/conexoes#adicionar', '/configuracoes/conexoes#adicionar'],
      ['/conexoes/github?installation_id=7&code=abc', '/configuracoes/conexoes?installation_id=7&code=abc'],
    ]) {
      history.replaceState(null, '', from);
      const { result, unmount } = renderHook(() => useRoute());
      expect(result.current.route).toBe('/configuracoes/conexoes');
      expect(location.pathname + location.search + location.hash).toBe(to);
      unmount();
    }
  });

  it('skillPath builds the deep link', () => {
    expect(skillPath('x')).toBe('/biblioteca/skills/x');
    expect(skillPath('')).toBe('/biblioteca');
  });
});

describe('legacyRedirect', () => {
  it('maps the moved screens and leaves the rest alone', () => {
    expect(legacyRedirect('/skills', '', '')).toBe('/biblioteca');
    expect(legacyRedirect('/skills/a', '', '')).toBe('/biblioteca/skills/a');
    expect(legacyRedirect('/configuracoes/skills/a', '#h', '?q=1')).toBe('/biblioteca/skills/a?q=1#h');
    expect(legacyRedirect('/skillsfoo', '', '')).toBeNull();
    expect(legacyRedirect('/configuracoes/skillsfoo', '', '')).toBeNull();
    expect(legacyRedirect('/docsfoo', '', '')).toBeNull();
    expect(legacyRedirect('/configuracoes/docsfoo', '', '')).toBeNull();
    expect(legacyRedirect('/explorarfoo', '', '')).toBeNull();
    expect(legacyRedirect('/explorar', '#x', '?a=1')).toBe('/biblioteca/mais?a=1#x');
    expect(legacyRedirect('/biblioteca/skills', '', '')).toBe('/biblioteca');
    expect(legacyRedirect('/conexoes/github', '', '?installation_id=1')).toBe('/configuracoes/conexoes?installation_id=1');
    expect(legacyRedirect('/docs', '#x', '')).toBe('/biblioteca/docs#x');
    expect(legacyRedirect('/configuracoes/docs', '', '')).toBe('/biblioteca/docs');
    expect(legacyRedirect('/biblioteca', '', '')).toBeNull();
    expect(legacyRedirect('/biblioteca/skills/a', '', '')).toBeNull();
  });

  it('opens the Store as the reserved agent id under /agentes', () => {
    const { result } = renderHook(() => useRoute());
    act(() => result.current.nav('/agentes/loja'));
    expect(location.pathname).toBe('/agentes/loja');
    expect(result.current.route).toBe('/agentes');
    expect(result.current.agentId).toBe('loja');
    expect(menuRoute(result.current.route, result.current.agentId)).toBe('/agentes/loja');
    expect(menuRoute('/agentes', '')).toBe('/agentes');
  });
});
