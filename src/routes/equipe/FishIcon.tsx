const SHEET = `${import.meta.env.BASE_URL}world/v2/ui/fishing.png`;

export function FishIcon({ frame, hidden = false }: { frame: number; hidden?: boolean }) {
  return <span aria-hidden className={`inline-block h-6 w-8 shrink-0 [image-rendering:pixelated] ${hidden ? 'opacity-40 brightness-0 invert' : ''}`} style={{ backgroundImage: `url(${SHEET})`, backgroundPosition: `-${frame * 32}px 0` }} />;
}
