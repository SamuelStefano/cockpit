import { useState } from 'react';
import { Button, Icon, Menu, MenuItem, Popover } from '../../../components/primitives';

interface FeedAgentFilterProps {
  value: string;
  botIds: string[];
  nameOf: (id: string) => string;
  onChange: (botId: string) => void;
}

const ALL_LABEL = 'Todos os agentes';

export function FeedAgentFilter({ value, botIds, nameOf, onChange }: FeedAgentFilterProps) {
  const [open, setOpen] = useState(false);
  const pick = (id: string) => { setOpen(false); onChange(id); };
  return (
    <Popover
      open={open} onClose={() => setOpen(false)} side="bottom" align="start" label="Filtrar por agente"
      content={(
        <Menu label="Filtrar por agente">
          {['', ...botIds].map((id) => (
            <MenuItem key={id} label={id ? nameOf(id) : ALL_LABEL} onClick={() => pick(id)}
              aria-current={id === value || undefined} right={id === value ? <Icon name="check" size={14} /> : undefined} />
          ))}
        </Menu>
      )}
    >
      <Button variant="outline" size="sm" icon="chevronDown" iconRight className="pointer-coarse:h-11"
        aria-label={`Filtrar por agente: ${value ? nameOf(value) : ALL_LABEL}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {value ? nameOf(value) : ALL_LABEL}
      </Button>
    </Popover>
  );
}
