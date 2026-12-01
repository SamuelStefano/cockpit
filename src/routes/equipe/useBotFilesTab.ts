import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { botFileKey } from '../../cockpit/useBotFiles';
import type { BotFilesApi } from './equipe-props';
import { groupFilesByAge } from './file-groups';

export const LISTING_TIMEOUT_MS = 15_000;
export const LISTING_TIMEOUT_MESSAGE = 'O servidor não respondeu a tempo.';

export function useBotFilesTab(botId: string, api: BotFilesApi, connected: boolean) {
  const { botFiles, botFileData, onBotFilesGet, onBotFileGet } = api;
  const [openPath, setOpenPath] = useState<string | null>(null);
  const [timedOut, setTimedOut] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const items = botFiles[botId];
  const serverError = api.botFilesErrors?.[botId];
  const seq = api.botFilesSeq?.[botId];
  const stop = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  // One timer at a time: starting a request supersedes the deadline of an older one.
  const request = useCallback(() => {
    stop();
    setTimedOut(false);
    onBotFilesGet(botId);
    timer.current = setTimeout(() => { timer.current = null; setTimedOut(true); }, LISTING_TIMEOUT_MS);
  }, [botId, onBotFilesGet, stop]);
  useEffect(() => { setOpenPath(null); }, [botId]);
  // Declared before the request effect: on a bot switch the answer check runs first, then the new deadline starts.
  useEffect(() => { stop(); setTimedOut(false); }, [items, serverError, seq, stop]);
  useEffect(() => {
    if (connected) request();
    else { stop(); setTimedOut(false); }
    return stop;
  }, [botId, connected, request, stop]);
  const groups = useMemo(() => groupFilesByAge(items ?? [], Date.now()), [items]);
  const open = (path: string) => {
    setOpenPath(path);
    // Always re-read: the bot may have rewritten the file since the last preview.
    onBotFileGet(botId, path, true);
  };
  const error = serverError ?? (timedOut ? LISTING_TIMEOUT_MESSAGE : undefined);
  return {
    loaded: items !== undefined || !!error,
    error,
    // True when a failed refresh left an earlier list on screen.
    stale: !!error && !!items?.length,
    groups,
    openPath,
    openData: openPath ? botFileData[botFileKey(botId, openPath)] : undefined,
    open,
    close: () => setOpenPath(null),
    refresh: request,
  };
}
