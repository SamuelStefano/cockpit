import { useCallback, useRef, useState } from 'react';
import type { BotFile, ClientMsg, ServerMsg } from '../../shared/protocol';

export type BotFileData =
  | { status: 'loading' }
  | { status: 'error'; error: string }
  | { status: 'ok'; mime: string; size: number; url: string; text?: string; truncated?: boolean; mtime?: number };

export type BotFileSave = { status: 'saving' } | { status: 'saved'; mtime?: number } | { status: 'error'; error: string };

export interface BotFiles {
  botFiles: Record<string, BotFile[]>;
  botFilesErrors: Record<string, string>;
  // Bumps on every listing answer, so a failed refresh (list unchanged) is still seen as an answer.
  botFilesSeq: Record<string, number>;
  botFileData: Record<string, BotFileData>;
  onBotFilesGet: (botId: string) => void;
  onBotFileGet: (botId: string, path: string, force?: boolean) => void;
  botFileSaves: Record<string, BotFileSave>;
  onBotFilePut: (botId: string, path: string, text: string, baseMtime?: number) => boolean;
  onMsg: (msg: ServerMsg) => boolean;
}

export const botFileKey = (botId: string, path: string) => `${botId}:${path}`;

// Image previews can be up to 10MB each: keep the most recent few only.
const MAX_CACHED = 24;

export function decode(dataB64: string, mime: string, size: number): BotFileData {
  const url = `data:${mime};base64,${dataB64}`;
  if (!mime.startsWith('text/') && mime !== 'application/json') return { status: 'ok', mime, size, url };
  const bytes = Uint8Array.from(atob(dataB64), (c) => c.charCodeAt(0));
  return { status: 'ok', mime, size, url, text: new TextDecoder().decode(bytes) };
}

export function useBotFiles(send: (m: ClientMsg) => boolean): BotFiles {
  const [botFiles, setBotFiles] = useState<Record<string, BotFile[]>>({});
  const [botFileData, setBotFileData] = useState<Record<string, BotFileData>>({});
  const [botFileSaves, setBotFileSaves] = useState<Record<string, BotFileSave>>({});
  const [botFilesErrors, setBotFilesErrors] = useState<Record<string, string>>({});
  const [botFilesSeq, setBotFilesSeq] = useState<Record<string, number>>({});
  const asked = useRef(new Set<string>());

  const put = useCallback((key: string, v: BotFileData) => {
    setBotFileData((prev) => {
      const next = { ...prev, [key]: v };
      const keys = Object.keys(next);
      for (const k of keys.slice(0, Math.max(0, keys.length - MAX_CACHED))) { delete next[k]; asked.current.delete(k); }
      return next;
    });
  }, []);

  const onMsg = useCallback((msg: ServerMsg) => {
    if (msg.t === 'team-files') {
      // A failed refresh keeps the list already on screen; only a first load falls back to the (empty) items.
      setBotFiles((prev) => ({ ...prev, [msg.botId]: msg.error ? (prev[msg.botId] ?? msg.items) : msg.items }));
      setBotFilesSeq((prev) => ({ ...prev, [msg.botId]: (prev[msg.botId] ?? 0) + 1 }));
      setBotFilesErrors((prev) => {
        const { [msg.botId]: _old, ...rest } = prev;
        return msg.error ? { ...rest, [msg.botId]: msg.error } : rest;
      });
      return true;
    }
    if (msg.t === 'team-file') {
      const key = botFileKey(msg.botId, msg.path);
      if (msg.error || !msg.dataB64 || !msg.mime) put(key, { status: 'error', error: msg.error ?? 'arquivo indisponível' });
      else put(key, { ...decode(msg.dataB64, msg.mime, msg.size ?? 0), ...(msg.mtime !== undefined ? { mtime: msg.mtime } : {}) });
      return true;
    }
    if (msg.t === 'team-file-saved') {
      const key = botFileKey(msg.botId, msg.path);
      setBotFileSaves((prev) => ({ ...prev, [key]: msg.ok ? { status: 'saved', mtime: msg.mtime } : { status: 'error', error: msg.error ?? 'não foi possível salvar' } }));
      if (msg.ok) {
        send({ t: 'team-files-get', botId: msg.botId });
        // Loading until the re-read lands: the cached copy is the pre-save one.
        if (send({ t: 'team-file-get', botId: msg.botId, path: msg.path })) { asked.current.add(key); put(key, { status: 'loading' }); }
      }
      return true;
    }
    return false;
  }, [put, send]);

  const onBotFilesGet = useCallback((botId: string) => { send({ t: 'team-files-get', botId }); }, [send]);
  const onBotFileGet = useCallback((botId: string, path: string, force = false) => {
    const key = botFileKey(botId, path);
    if (asked.current.has(key) && !force) return;
    if (!send({ t: 'team-file-get', botId, path })) return;
    asked.current.add(key);
    put(key, { status: 'loading' });
  }, [send, put]);

  const onBotFilePut = useCallback((botId: string, path: string, text: string, baseMtime?: number) => {
    if (!send({ t: 'team-file-put', botId, path, text, ...(baseMtime !== undefined ? { baseMtime } : {}) })) return false;
    setBotFileSaves((prev) => ({ ...prev, [botFileKey(botId, path)]: { status: 'saving' } }));
    return true;
  }, [send]);

  return { botFiles, botFilesErrors, botFilesSeq, botFileData, onBotFilesGet, onBotFileGet, botFileSaves, onBotFilePut, onMsg };
}
