import { useEffect, useState, useSyncExternalStore } from 'react';
import { loadProgress } from './fishing-achievements';
import { fishingNews, subscribeFishing } from './fishing-feed';

const POPUP_MS = 4000;

export function useFishing() {
  const news = useSyncExternalStore(subscribeFishing, fishingNews);
  const [stored] = useState(() => loadProgress());
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(() => news?.seq ?? 0);
  useEffect(() => {
    if (!news) return;
    const id = setTimeout(() => setSeen(news.seq), POPUP_MS);
    return () => clearTimeout(id);
  }, [news]);
  return { progress: news?.progress ?? stored, popup: news && news.seq > seen ? news : null, open, toggle: () => setOpen((v) => !v) };
}
