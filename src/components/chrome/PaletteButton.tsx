import { IconButton, type TooltipSide } from '../primitives';
import { comboLabel } from '../../lib/platform';

interface PaletteButtonProps {
  onClick: () => void;
  side?: TooltipSide;
  size?: 'xs' | 'sm' | 'md';
}

export function PaletteButton({ onClick, side = 'bottom', size = 'md' }: PaletteButtonProps) {
  const k = comboLabel(['⌘', 'K']);
  return <IconButton icon="search" size={size} label={`Comandos (${k})`} tip={`Buscar · ${k}`} side={side} onClick={onClick} />;
}
