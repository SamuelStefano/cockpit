import { loadProgress, recordCatch, saveProgress, type Achievement, type Progress } from './fishing-achievements';
import type { Fish } from './fishing-logic';

export interface FishingNews { seq: number; progress: Progress; fish: Fish | null; fresh: Achievement[]; note: string | null }

let news: FishingNews | null = null;
const listeners = new Set<() => void>();

const publish = (next: Omit<FishingNews, 'seq'>): void => {
  news = { ...next, seq: (news?.seq ?? 0) + 1 };
  for (const l of listeners) l();
};

export const fishingNews = (): FishingNews | null => news;

export function subscribeFishing(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function announceCatch(fish: Fish): Achievement[] {
  const { progress, fresh } = recordCatch(news?.progress ?? loadProgress(), fish.id);
  saveProgress(progress);
  publish({ progress, fish, fresh, note: null });
  return fresh;
}

export function announceMiss(note: string): void {
  publish({ progress: news?.progress ?? loadProgress(), fish: null, fresh: [], note });
}
