import { describe, it, expect } from 'vitest';
import { settingsSections, sectionOf } from './sections';

const ids = (r: Parameters<typeof settingsSections>[0], acc = true) => settingsSections(r, acc).map((s) => s.id);

describe('settingsSections', () => {
  it('shows a student Conta and Máquinas only', () => {
    expect(ids('student')).toEqual(['conta', 'maquinas']);
  });
  it('gives an admin everything but Pessoas', () => {
    expect(ids('admin')).toEqual(['conta', 'uso', 'maquina', 'maquinas', 'conexoes', 'avancado']);
  });
  it('gives root every section when accounts exist', () => {
    expect(ids('root')).toEqual(['conta', 'uso', 'pessoas', 'maquina', 'maquinas', 'conexoes', 'avancado']);
  });
  it('hides Pessoas from root without accounts (loopback)', () => {
    expect(ids('root', false)).toEqual(['conta', 'uso', 'maquina', 'maquinas', 'conexoes', 'avancado']);
  });
  it('maps routes to sections and falls back to conta', () => {
    expect(sectionOf('/configuracoes/maquina')).toBe('maquina');
    expect(sectionOf('/configuracoes/maquinas')).toBe('maquinas');
    expect(sectionOf('/configuracoes')).toBe('conta');
    expect(sectionOf('/configuracoes/conexoes')).toBe('conexoes');
    expect(settingsSections('root', true).map((s) => s.label)).not.toEqual(expect.arrayContaining(['Skills']));
    expect(settingsSections('root', true).map((s) => s.label)).not.toEqual(expect.arrayContaining(['Docs']));
  });
});
