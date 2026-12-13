import { describe, it, expect } from 'vitest';
import { authorize } from './authz';
import { isRootOnlyFrame, ROOT_ONLY } from '../../shared/root-frames';

describe('authorize', () => {
  it('admin may send every message type', () => {
    for (const t of ['send', 'stop', 'admin-health', 'term-open', 'term-input', 'purge', 'set-meta', 'list-archived'] as const) {
      expect(authorize('admin', t)).toBe(true);
    }
  });

  it('student may read and drive own chat', () => {
    for (const t of ['send', 'stop', 'list', 'open', 'open-full', 'search', 'ctx-list', 'ctx-open', 'skill-list', 'skill-open', 'usage-list', 'upload-chunk', 'orchestrator-get', 'tts'] as const) {
      expect(authorize('student', t)).toBe(true);
    }
  });

  it('student is denied shell, admin recon, and others’ session mutations', () => {
    for (const t of ['admin-health', 'term-open', 'term-input', 'term-resize', 'term-detach', 'term-close', 'term-list', 'hide', 'unhide', 'purge', 'set-meta', 'list-archived', 'orchestrator-activity-get', 'canvas-session-peek'] as const) {
      expect(authorize('student', t)).toBe(false);
    }
  });

  it('student mexe na PRÓPRIA fila (add/remove/edit/move/clear)', () => {
    for (const t of ['queue-add', 'queue-remove', 'queue-edit', 'queue-move', 'queue-clear', 'queue-get'] as const) {
      expect(authorize('student', t)).toBe(true);
    }
  });

  it('student reads its own bots files (team-files-get/team-file-get)', () => {
    expect(authorize('student', 'team-files-get')).toBe(true);
    expect(authorize('student', 'team-file-get')).toBe(true);
  });

  it('admin and student write a bot workspace file (team-file-put)', () => {
    expect(authorize('student', 'team-file-put')).toBe(true);
    expect(authorize('admin', 'team-file-put')).toBe(true);
  });

  it('student may poll grok usage like Claude, and read computer counts', () => {
    expect(authorize('student', 'grok-usage-get')).toBe(true);
    expect(authorize('student', 'plan-usage-get')).toBe(true);
    expect(authorize('student', 'team-computer-get')).toBe(true);
    expect(authorize('student', 'team-state-get')).toBe(false);
    expect(authorize('admin', 'team-state-get')).toBe(true);
    expect(authorize('student', 'term-open')).toBe(false);
  });

  it('student may log the box Claude CLI in', () => {
    for (const t of ['claude-login-start', 'claude-login-code', 'claude-login-cancel'] as const) {
      expect(authorize('student', t)).toBe(true);
    }
  });

  it('default-deny: an unknown future message type is denied for student', () => {
    expect(authorize('student', 'totally-new-msg' as never)).toBe(false);
    expect(authorize('admin', 'totally-new-msg' as never)).toBe(true);
  });

  it('blocker text and push registration are for the owner/admin only', () => {
    for (const t of ['blocker-get', 'blocker-add', 'blocker-done', 'blocker-push-subscribe'] as const) {
      expect(authorize('student', t)).toBe(false);
      expect(authorize('student', t, false, true)).toBe(false);
      expect(authorize('admin', t)).toBe(true);
    }
  });

  it('a held message is listed and released by the owner only', () => {
    for (const t of ['team-held-get', 'team-held-deliver', 'team-held-discard', 'team-message-resend'] as const) {
      expect(authorize('admin', t, true)).toBe(true);
      expect(authorize('admin', t)).toBe(false);
      expect(authorize('student', t, false, true)).toBe(false);
      expect(isRootOnlyFrame(JSON.stringify({ t }))).toBe(true);
    }
  });

  it('drop privado é admin-only: student negado nos 4 frames', () => {
    for (const t of ['drop-put', 'drop-list', 'drop-open', 'drop-rm'] as const) {
      expect(authorize('student', t)).toBe(false);
      expect(authorize('admin', t)).toBe(true);
    }
  });

  it('vault is root-only: admin without root is denied, root admin allowed, student denied', () => {
    for (const t of ['vault-put', 'vault-list', 'vault-rm'] as const) {
      expect(authorize('student', t, true)).toBe(false);
      expect(authorize('admin', t)).toBe(false);
      expect(authorize('admin', t, true)).toBe(true);
    }
  });

  it('canvas é admin-only: o grafo expõe toda a memória e o card dispara agente', () => {
    for (const t of ['canvas-get', 'canvas-pos', 'canvas-pos-reset', 'canvas-card-save', 'canvas-card-delete'] as const) {
      expect(authorize('student', t)).toBe(false);
      expect(authorize('admin', t)).toBe(true);
    }
  });

  it('planner é admin-only', () => {
    for (const t of ['planner-get', 'planner-task-save', 'planner-task-delete', 'planner-reorder', 'planner-task-handoff'] as const) {
      expect(authorize('student', t)).toBe(false);
      expect(authorize('admin', t)).toBe(true);
    }
  });

  // Kanban triage (canvas review item 2): same admin-only surface as
  // canvas-session-status — default-deny means a new `t` needs no allowlist
  // entry to stay blocked, this just documents the intent.
  it('kanban triage/hide frames são admin-only, igual canvas-session-status', () => {
    for (const t of ['canvas-session-status', 'canvas-session-status-bulk', 'canvas-session-hide', 'canvas-session-unhide-all'] as const) {
      expect(authorize('student', t)).toBe(false);
      expect(authorize('admin', t)).toBe(true);
    }
  });

  it('financeiro DFL é root-only: student e admin negados, dono liberado', () => {
    for (const t of ['points-dfl-get', 'points-dfl-sync'] as const) {
      expect(authorize('student', t)).toBe(false);
      expect(authorize('admin', t)).toBe(false);
      expect(authorize('admin', t, true)).toBe(true);
    }
  });

  it('every owner frame needs root: admin without it is denied, the owner passes', () => {
    const owner = [
      'points-get', 'points-add', 'points-correct', 'points-note', 'points-delete',
      'points-dfl-get', 'points-dfl-sync', 'points-dfl-change', 'points-dfl-invoice',
      'pontos-agent-tasks', 'drafts-get', 'drafts-op',
      'admin-env-set', 'admin-env-unset', 'admin-mcp-add', 'admin-mcp-remove',
      'admin-cli-install', 'admin-cli-update', 'admin-deck-restart', 'admin-deck-off', 'heavy-switch', 'box-power-set',
      'agent-add-custom', 'agent-probe-draft', 'provider-probe',
      'claude-import-scan', 'claude-import-apply',
      'versions-restore', 'team-ws-repos-get', 'team-ws-connect',
      'vault-put', 'vault-list', 'vault-rm', 'incidents-get', 'team-held-get', 'team-held-deliver', 'team-held-discard', 'team-message-resend', 'claude-account-get', 'claude-logout',
    ] as const;
    expect([...ROOT_ONLY].sort()).toEqual([...owner].sort());
    for (const t of owner) {
      expect(authorize('admin', t)).toBe(false);
      expect(authorize('student', t)).toBe(false);
      expect(authorize('student', t, true)).toBe(false);
      expect(authorize('admin', t, true)).toBe(true);
    }
  });

  it('an unlisted future owner frame is denied without root by its prefix', () => {
    expect(authorize('admin', 'points-future' as never)).toBe(false);
    expect(authorize('admin', 'points-future' as never, true)).toBe(true);
  });

  it('a plain admin keeps the rest of the Painel', () => {
    for (const t of ['admin-health', 'agents-get', 'refresh-models', 'canvas-get', 'term-open'] as const) {
      expect(authorize('admin', t)).toBe(true);
    }
  });

  it('student uses the Equipe: team and cron frames pass authz (dispatch coerces them, ws/student-team.ts)', () => {
    for (const t of ['team-get', 'team-save', 'team-delete', 'crons-get', 'cron-save', 'cron-delete', 'cron-run'] as const) {
      expect(authorize('student', t)).toBe(true);
    }
  });

  it('MCP list: admin and student read it, never owner-only', () => {
    expect(authorize('admin', 'mcps-get')).toBe(true);
    expect(authorize('student', 'mcps-get')).toBe(true);
    expect(ROOT_ONLY.has('mcps-get')).toBe(false);
  });

  it('meeting frames are admin-only and never owner-only', () => {
    for (const t of ['team-meeting-start', 'team-meetings-get'] as const) {
      expect(authorize('admin', t)).toBe(true);
      expect(authorize('student', t)).toBe(false);
      expect(ROOT_ONLY.has(t)).toBe(false);
    }
  });

  it('executor frames are admin-only and never owner-only', () => {
    for (const t of ['heavy-run', 'heavy-cancel', 'heavy-get'] as const) {
      expect(authorize('admin', t)).toBe(true);
      expect(authorize('student', t)).toBe(false);
      expect(ROOT_ONLY.has(t)).toBe(false);
    }
  });

  it('connections-get is admin-only and never owner-only', () => {
    expect(authorize('admin', 'connections-get')).toBe(true);
    expect(authorize('student', 'connections-get')).toBe(false);
    expect(ROOT_ONLY.has('connections-get')).toBe(false);
  });
});

describe('village frames', () => {
  it('are admin-only and denied to students by default', () => {
    for (const t of ['village-get', 'village-config', 'village-dry'] as const) {
      expect(authorize('admin', t)).toBe(true);
      expect(authorize('student', t)).toBe(false);
    }
  });
});

describe('agents repo frames', () => {
  it('students read history only; connect is root-only', () => {
    expect(authorize('student', 'team-ws-log-get')).toBe(true);
    expect(authorize('student', 'team-ws-diff-get')).toBe(true);
    expect(authorize('student', 'team-ws-restore')).toBe(false);
    expect(authorize('student', 'team-ws-sync')).toBe(false);
    expect(authorize('admin', 'team-ws-connect', false)).toBe(false);
    expect(authorize('admin', 'team-ws-repos-get', true)).toBe(true);
  });
});

describe('own box frames', () => {
  const terminal = ['term-open', 'term-list', 'term-resume', 'term-input', 'term-resize', 'term-detach', 'term-close'] as const;

  it('a student gets the terminal only on a box that opted in', () => {
    for (const t of terminal) {
      expect(authorize('student', t)).toBe(false);
      expect(authorize('student', t, false, false)).toBe(false);
      expect(authorize('student', t, false, true)).toBe(true);
    }
  });

  it('the terminal opt-in grants nothing else', () => {
    for (const t of ['admin-health', 'admin-env-set', 'vault-list', 'drop-list', 'purge', 'canvas-get'] as const) {
      expect(authorize('student', t, false, true)).toBe(false);
    }
  });

  it('every account reads PRs with the box gh login', () => {
    for (const t of ['prs-get', 'prs-detail-get', 'prs-diff-get', 'prs-session-get'] as const) {
      expect(ROOT_ONLY.has(t)).toBe(false);
      expect(authorize('student', t)).toBe(true);
      expect(authorize('admin', t)).toBe(true);
    }
  });

  it('only admin merges a PR with the box gh login', () => {
    expect(ROOT_ONLY.has('prs-merge')).toBe(false);
    expect(authorize('student', 'prs-merge')).toBe(false);
    expect(authorize('student', 'prs-merge', false, true)).toBe(false);
    expect(authorize('admin', 'prs-merge')).toBe(true);
  });

  it('student cannot unblock the village round: answer, resume, resend, assign stay admin', () => {
    for (const t of ['team-talk-send', 'team-pause-set', 'planner-task-assign', 'planner-task-save'] as const) {
      expect(authorize('student', t)).toBe(false);
      expect(authorize('admin', t)).toBe(true);
    }
  });
});
