import { Avatar, Badge, Button, Input, ListRow } from '../../components/primitives';
import { roleBadge } from '../../components/chrome/role-badge';
import type { NavRole } from '../../components/chrome/nav-routes';
import { useProfileMenu } from '../../components/avatar/useProfileMenu';
import { ChangePasswordForm } from '../../components/profile/ChangePasswordForm';
import { DropButton } from '../../components/drop/DropButton';
import type { DropApi } from '../../cockpit/useDrops';
import { usePersisted } from '../../lib/persist';
import { SHOW_TOOLS_KEY, SHOW_TOOLS_DEFAULT, GROUP_NOTES_KEY, GROUP_NOTES_DEFAULT, NOTIFY_SOUND_KEY, NOTIFY_SOUND_DEFAULT, BIT_PLAYFUL_KEY, BIT_PLAYFUL_DEFAULT, HAPTICS_KEY, HAPTICS_DEFAULT, GAME_ENABLED_KEY, GAME_ENABLED_DEFAULT, GAME_SOUND_KEY, GAME_SOUND_DEFAULT, KANBAN_BUTTON_KEY, KANBAN_BUTTON_DEFAULT } from '../../lib/prefs';
import { isIOS, isStandalone } from '../../lib/platform';
import { requestNotifyPermission } from '../../lib/notify';
import { DESKTOP_DOWNLOAD_URL, inDesktopApp } from '../../lib/desktop';
import { SwitchRow } from './SwitchRow';
import { SettingsCard } from './SettingsCard';
import { DevicesSection } from '../../components/profile/DevicesSection';
import { SendDiagButton } from '../../components/chrome/SendDiagButton';
import { SUPABASE_ENABLED } from '../../lib/supabase';

export interface AccountProps {
  userId?: string;
  onSignOut?: () => void;
  onChangePassword?: (password: string) => Promise<string | null>;
  drops?: DropApi;
}

export function Conta({ account, role }: { account: AccountProps; role: NavRole }) {
  const { name, avatar, setName, setAvatar, synced, syncFailed, uploadError, uploading, fileRef, onFile } = useProfileMenu(account.userId);
  const [showTools, setShowTools] = usePersisted<boolean>(SHOW_TOOLS_KEY, SHOW_TOOLS_DEFAULT);
  const [groupNotes, setGroupNotes] = usePersisted<boolean>(GROUP_NOTES_KEY, GROUP_NOTES_DEFAULT);
  const [notifySound, setNotifySound] = usePersisted<boolean>(NOTIFY_SOUND_KEY, NOTIFY_SOUND_DEFAULT);
  const [haptics, setHaptics] = usePersisted<boolean>(HAPTICS_KEY, HAPTICS_DEFAULT);
  const [gameOn, setGameOn] = usePersisted<boolean>(GAME_ENABLED_KEY, GAME_ENABLED_DEFAULT);
  const [gameSound, setGameSound] = usePersisted<boolean>(GAME_SOUND_KEY, GAME_SOUND_DEFAULT);
  const [kanbanButton, setKanbanButton] = usePersisted<boolean>(KANBAN_BUTTON_KEY, KANBAN_BUTTON_DEFAULT);
  const [bitPlayful, setBitPlayful] = usePersisted<boolean>(BIT_PLAYFUL_KEY, BIT_PLAYFUL_DEFAULT);
  const badge = roleBadge(role);

  return (
    <>
      <SettingsCard title="Perfil" flush>
        <ListRow
          leading={<Avatar name={name} src={avatar || undefined} size={36} />}
          label={<span className="flex items-center gap-1.5"><span className="truncate">{name || 'Sem nome'}</span>{badge && <Badge tone={badge.tone} title={badge.title} className="font-mono">{badge.label}</Badge>}</span>}
          hint={<span className={synced && syncFailed ? 'text-amber-400' : undefined}>{synced ? (syncFailed ? 'Salvo só neste device — não sincronizou' : 'Sincronizado') : 'Perfil local'}</span>}
          trailing={
            <span className="flex gap-2">
              <Button variant="ghost" size="sm" icon="paperclip" loading={uploading} onClick={() => fileRef.current?.click()}>Trocar imagem</Button>
              {avatar && <Button variant="danger" size="sm" onClick={() => setAvatar('')}>Limpar</Button>}
            </span>
          }
        />
        <ListRow
          label={<label htmlFor="profile-name">Nome</label>}
          hint={uploadError ? <span role="alert" className="text-red-400">{uploadError}</span> : 'Aparece nas iniciais do chat'}
          className="max-sm:flex-wrap"
          trailing={<span className="w-44 shrink-0 max-sm:w-full"><Input id="profile-name" size="sm" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Seu nome" /></span>}
        />
        <input ref={fileRef} type="file" accept="image/*" onChange={onFile} className="hidden" />
      </SettingsCard>
      <SettingsCard title="Preferências" flush>
        <SwitchRow label="Mostrar ferramentas" hint="Bash, Read, Grep… no chat" checked={showTools} onChange={() => setShowTools((v) => !v)} />
        <SwitchRow label="Agrupar notas do agente" hint="Só a resposta final fica solta" checked={groupNotes} onChange={() => setGroupNotes((v) => !v)} />
        {role !== 'student' && <SwitchRow label="Botão Kanban no topo do chat" hint="No celular, fica no menu do chat" checked={kanbanButton} onChange={() => setKanbanButton((v) => !v)} />}
        <SwitchRow
          label="Som ao terminar o turno"
          hint={isIOS() ? (isStandalone() ? 'No iPhone/iPad o app em segundo plano fica pausado: o aviso só sai ao voltar' : 'Avisos no iPhone: instale o Deck na tela inicial (Compartilhar › Adicionar à Tela de Início)') : 'Beep curto, só com a aba fora de foco'}
          checked={notifySound} onChange={() => { if (!notifySound) requestNotifyPermission(); setNotifySound((v) => !v); }}
        />
        <SwitchRow label="Vibração no toque" hint="Enviar, fim do turno e segurar uma mensagem (Android; o Safari do iPhone não vibra)" checked={haptics} onChange={() => setHaptics((v) => !v)} />
        <SwitchRow label="Arcade" hint="Nível, missões, conquistas e segredos. Desligado, some tudo e nada é registrado" checked={gameOn} onChange={() => setGameOn((v) => !v)} />
        {gameOn && <SwitchRow label="Sons do Arcade" hint="Efeitos de 8 bits em conquistas, e level up" checked={gameSound} onChange={() => setGameSound((v) => !v)} />}
        <SwitchRow label="Bit brincalhão" hint="O mascote apronta no chat parado e brinca na conversa nova" checked={bitPlayful} onChange={() => setBitPlayful((v) => !v)} />
        {!inDesktopApp() && !isIOS() && (
          <ListRow label="App para Windows" hint="Janela própria, bandeja e avisos nativos. Sem assinatura: o Windows avisa na primeira instalação" trailing={<a href={DESKTOP_DOWNLOAD_URL} className="text-[13px] text-orange-300 underline underline-offset-2 hover:text-orange-200">Baixar</a>} />
        )}
      </SettingsCard>
      {(account.drops || account.onChangePassword || account.onSignOut) && (
        <SettingsCard title="Segurança" flush>
          {account.onChangePassword && (
            <div className="border-t border-neutral-800 px-4 py-3"><ChangePasswordForm onSubmit={account.onChangePassword} bare /></div>
          )}
          {account.onSignOut && <div className="border-t border-neutral-800 px-4 pb-3"><DevicesSection /></div>}
          {account.drops && (
            <ListRow label="Drop privado" hint="Entrega segredo ou script ao agente sem passar pelo chat" trailing={<DropButton api={account.drops} bare />} />
          )}
        </SettingsCard>
      )}
      {SUPABASE_ENABLED && (
        <SettingsCard title="Diagnóstico" flush>
          <ListRow label="Log da conexão" hint="Manda o log da conexão pro admin" trailing={<SendDiagButton />} />
        </SettingsCard>
      )}
      {account.onSignOut && (
        <SettingsCard title="Sessão" tone="danger" flush>
          <ListRow label="Sair desta conta" trailing={<Button variant="danger" size="sm" icon="x" onClick={account.onSignOut}>Desconectar conta</Button>} />
        </SettingsCard>
      )}
    </>
  );
}
