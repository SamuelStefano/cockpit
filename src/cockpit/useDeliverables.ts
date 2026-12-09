import { useCallback, useMemo, useState } from 'react';
import type { BotFile, ClientMsg, ServerMsg } from '../../shared/protocol';
import type { BotFilesApi } from '../routes/equipe/equipe-props';
import { botFileKey, decode, type BotFileData } from './useBotFiles';

// Speaks the BotFilesApi shape under one fixed key, so the bot files tab logic
// and previews serve ~/entregas too. Read only: there is no put.
export const DELIVERABLES_KEY = 'entregas';

// An image can be 10MB as a data URL: keep the most recent few only.
const MAX_CACHED = 12;

const keyed = <T,>(v: T | undefined): Record<string, T> => (v === undefined ? {} : { [DELIVERABLES_KEY]: v });

export function useDeliverables(send: (m: ClientMsg) => boolean): { api: BotFilesApi; onMsg: (msg: ServerMsg) => boolean } {
  const [list, setList] = useState<{ items?: BotFile[]; error?: string; seq: number }>({ seq: 0 });
  const [data, setData] = useState<Record<string, BotFileData>>({});

  const put = useCallback((path: string, v: BotFileData) => {
    const key = botFileKey(DELIVERABLES_KEY, path);
    setData((prev) => {
      const { [key]: _old, ...rest } = prev;
      const next: Record<string, BotFileData> = { ...rest, [key]: v };
      const keys = Object.keys(next);
      for (const k of keys.slice(0, Math.max(0, keys.length - MAX_CACHED))) delete next[k];
      return next;
    });
  }, []);

  const onMsg = useCallback((msg: ServerMsg) => {
    if (msg.t === 'deliverables') {
      // A failed refresh keeps the list already on screen.
      setList((prev) => ({ items: msg.error ? (prev.items ?? msg.items) : msg.items, error: msg.error, seq: prev.seq + 1 }));
      return true;
    }
    if (msg.t === 'deliverable') {
      // An empty file is a valid answer: only a missing payload is an error.
      if (msg.error || msg.dataB64 === undefined || !msg.mime) put(msg.path, { status: 'error', error: msg.error ?? 'arquivo indisponível' });
      else put(msg.path, decode(msg.dataB64, msg.mime, msg.size ?? 0));
      return true;
    }
    return false;
  }, [put]);

  const onBotFilesGet = useCallback(() => { send({ t: 'deliverables-get' }); }, [send]);
  const onBotFileGet = useCallback((_key: string, path: string) => {
    if (send({ t: 'deliverable-get', path })) put(path, { status: 'loading' });
  }, [send, put]);

  const api = useMemo<BotFilesApi>(() => ({
    botFiles: keyed(list.items),
    botFilesErrors: keyed(list.error),
    botFilesSeq: { [DELIVERABLES_KEY]: list.seq },
    botFileData: data,
    onBotFilesGet,
    onBotFileGet,
  }), [list, data, onBotFilesGet, onBotFileGet]);

  return { api, onMsg };
}
