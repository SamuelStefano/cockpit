import { createContext, useContext } from 'react';

export interface TerminalToggle { onTerminal: () => void; terminalOpen?: boolean; terminalRunning?: boolean }

// The layout owns the terminal panel state. A `center` view (an agent's thread) replaces the
// layout's own ChatPanel, so it reads the toggle here instead of getting it as a prop.
export const TerminalToggleContext = createContext<TerminalToggle | null>(null);
export const useTerminalToggle = () => useContext(TerminalToggleContext);
