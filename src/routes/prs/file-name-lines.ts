const BREAK = /(?=\.)|(?<=[-_])|(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/;
const ELLIPSIS = '…';

export function fileNameLines(name: string, max: number): string[] {
  if (max < 2 || name.length <= max) return [name];
  const parts = name.split(BREAK);
  let used = 0;
  let head = '';
  while (used < parts.length && head.length + parts[used].length <= max) head += parts[used++];
  const rest = parts.slice(used).join('');
  if (head && rest.length <= max) return [head, rest];
  let tail = '';
  for (let i = parts.length - 1; i >= used && tail.length + parts[i].length < max; i--) tail = parts[i] + tail;
  return [head || name.slice(0, max - 1) + ELLIPSIS, ELLIPSIS + (tail || name.slice(1 - max))];
}
