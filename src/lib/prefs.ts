// Chaves de preferência de UI compartilhadas entre componentes (evita string
// solta duplicada). Persistidas via usePersisted (localStorage, sync entre abas).

export const SHOW_TOOLS_KEY = 'chat.showTools';
export const SHOW_TOOLS_DEFAULT = true;

// Notas de bastidor do agente ("agora vou abrir a PR") juntas numa caixa fechada,
// deixando só a resposta final do turno solta na thread.
export const GROUP_NOTES_KEY = 'chat.groupNotes';
export const GROUP_NOTES_DEFAULT = true;

// Descrição (resumo IA/snippet) sob o título de cada sessão na sidebar: opcional.
export const SHOW_SESSION_DESC_KEY = 'sessions.showDesc';
export const SHOW_SESSION_DESC_DEFAULT = true;

// Beep no fim do turno. Default DESLIGADO: som que toca sozinho num app que fica
// aberto o dia todo irrita mais do que ajuda — quem quer, liga.
export const NOTIFY_SOUND_KEY = 'notify.sound';
export const NOTIFY_SOUND_DEFAULT = false;

const DESKTOP_QUERY = '(min-width: 1024px)';

// Abaixo de `lg` a descrição come duas linhas por sessão e a lista cai pra ~5 itens
// na tela. Só muda o DEFAULT: quem já escolheu tem o valor salvo no localStorage, e
// usePersisted só cai no fallback quando não existe valor gravado.
export function showSessionDescDefault(): boolean {
  const mq = typeof window === 'undefined' ? undefined : window.matchMedia?.(DESKTOP_QUERY);
  return mq ? mq.matches : SHOW_SESSION_DESC_DEFAULT;
}

// Perguntas ignoradas na fila "Aguardando você": id da sessão → mtime no momento
// em que foi ignorada. Guardar o mtime (e não um `true`) é o que permite soltar a
// sessão de volta pro topo quando chega uma pergunta NOVA.
export const WAITING_DISMISSED_KEY = 'waitingDismissed';

// Corte de "parada" do afunilamento, em dias. 7 é o default: uma semana sem toque
// já é sessão que ninguém reabre, e ainda deixa a semana corrente inteira de fora.
export const FUNNEL_IDLE_KEY = 'sessions.funnelIdleDays';
export const FUNNEL_IDLE_DEFAULT = 7;

// Vibração curta ao enviar, ao fim do turno e ao segurar uma mensagem. Só ponteiro
// grosso; iOS Safari não expõe navigator.vibrate, então lá vira no-op.
export const HAPTICS_KEY = 'ui.haptics';
export const HAPTICS_DEFAULT = true;

// Deck Arcade: master switch for the whole gamification layer (HUD, toasts, effects,
// easter eggs, event recording). Sound is separate and default ON: it is soft, rate
// limited, silent in hidden tabs and held back until the first user gesture.
export const GAME_ENABLED_KEY = 'game.enabled';
export const GAME_ENABLED_DEFAULT = true;
export const GAME_SOUND_KEY = 'game.sound';
export const GAME_SOUND_DEFAULT = false;
export const GAME_STATE_KEY = 'game.state';
export const GAME_RECENT_KEY = 'game.recentEvents';
export const GAME_CRT_KEY = 'game.crt';

// "Bit brincalhão": o mascote apronta no chat parado e brinca na tela de conversa
// nova. Ligado por padrão; prefers-reduced-motion desliga de qualquer jeito.
export const BIT_PLAYFUL_KEY = 'bit.playful';
export const BIT_PLAYFUL_DEFAULT = true;

// Recording mode: the team home hides task text and previews so the screen can be filmed.
export const RECORDING_MODE_KEY = 'team.recordingMode';
export const RECORDING_MODE_DEFAULT = false;

// Kanban shortcut in the chat top bar (desktop bar and phone "…" menu), per user.
export const KANBAN_BUTTON_KEY = 'ui.kanbanButton';
export const KANBAN_BUTTON_DEFAULT = true;
