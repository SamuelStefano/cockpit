# Relay: ligar a checagem de Origin (`DECK_ORIGIN_ENFORCE=1`)

Desde o PR #1320 o relay compara o header `Origin` de todo upgrade WebSocket (`/ws` e
`/agent`) com uma lista embutida. Hoje roda em **modo só-log**: `DECK_ORIGIN_ENFORCE`
está vazio, então uma origem fora da lista ainda conecta e só gera o evento
`origin_unknown`. Este documento diz como provar que nenhum cliente real está fora da
lista, quando ligar a recusa (403) e como voltar atrás.

Código: `relay/src/guards.ts` (`DEFAULT_BROWSER_ORIGINS`, `wsOriginVerdict`) e o handler
`upgrade` em `relay/src/index.ts`.

## Como a decisão é tomada

| Situação | Resultado |
|---|---|
| Sem header `Origin` (agente Node, curl, monitor) | aceita sempre |
| `DECK_ALLOWED_ORIGINS` preenchido | só essa lista vale; fora dela = 403. `DECK_ORIGIN_ENFORCE` é ignorado |
| `DECK_ALLOWED_ORIGINS` vazio, origem na lista embutida | aceita |
| `DECK_ALLOWED_ORIGINS` vazio, origem fora, `DECK_ORIGIN_ENFORCE` vazio | aceita + `origin_unknown` |
| `DECK_ALLOWED_ORIGINS` vazio, origem fora, `DECK_ORIGIN_ENFORCE=1` | 403 + `origin_reject` |

Só o upgrade WebSocket é checado. As rotas HTTP (`/status`, `/pair/new`, `/telemetry`)
seguem aceitando qualquer origem enquanto `DECK_ALLOWED_ORIGINS` estiver vazio.

## A lista embutida e de onde vem cada origem

| Origem | Quem usa | Onde está definida |
|---|---|---|
| `https://deck.devfellowship.com` | O app web no navegador; o app desktop (Electron carrega essa URL); o app iOS de produção/TestFlight (WebView na origem https) | `desktop/src/links.ts` (`APP_ORIGIN`), `apps/ios/src/origin.ts` (`DEFAULT_WEB_ORIGIN`) |
| `deck://localhost` | App iOS na variante com o build web embutido (scheme `deck`, servido pelo `WKURLSchemeHandler` do módulo `dfl-web-bundle`) | `apps/ios/app.json` (`scheme`), `apps/ios/app.config.js` (`webOrigin = <scheme>://localhost`) |
| `deck-dev://localhost` | App iOS "Deck Dev" (dev client) com build embutido | `apps/ios/app.config.js` (`scheme: 'deck-dev'`) |
| `http://localhost:5173`, `http://127.0.0.1:5173` | `vite dev` local apontando pro relay de produção | porta padrão do Vite (nenhum `server.port` no `vite.config.ts`) |

Agentes (`server/agent-main.ts`) e o monitor usam o `ws` do Node, que não manda
`Origin`: passam sem depender da lista.

Origem que não está na lista e pode aparecer de verdade: uma build web servida em
outro host (preview, sslip, Vercel antiga), o Vite numa porta diferente de 5173, um
novo scheme de app. Qualquer uma delas precisa entrar na lista (PR em `guards.ts`)
**antes** de ligar a recusa.

## Lendo os eventos `origin_unknown`

Cada evento é uma linha JSON no stdout do relay, que o systemd manda pro journal:

```json
{"t":"2026-12-08T22:42:29.902Z","ev":"origin_unknown","host":"origin-probe.invalid","scheme":"https","path":"/ws"}
```

- `host`: host e porta da origem (`localhost:5173`, `deck.devfellowship.com`).
  `invalid` = origem que não é URL (ex.: `null` de iframe sandbox ou `file://`).
- `scheme`: o esquema (`https`, `http`, `deck`, `capacitor`...). Existe porque o host
  sozinho esconde `http://deck.devfellowship.com` e um scheme novo em `localhost`.
- `path`: `/ws` (aba) ou `/agent` (agente com Origin, o que não deveria existir).

Nada de token, IP ou user agent entra no evento.

Na VPS do relay (ver `docs/RUNBOOK.md` para o acesso):

```bash
# Janela que o journal ainda guarda (a primeira linha precisa ser anterior ao início da observação)
journalctl -u deck-relay -o cat | head -1
journalctl -u deck-relay --since "7 days ago" -o short-iso | head -1

# Origens desconhecidas por scheme+host+path, com contagem (precisa de jq)
journalctl -u deck-relay --since "7 days ago" -o cat \
  | grep '"ev":"origin_unknown"' \
  | jq -r '[.scheme, .host, .path] | @tsv' | sort | uniq -c | sort -rn

# Mesmo resultado sem jq
journalctl -u deck-relay --since "7 days ago" -o cat \
  | grep '"ev":"origin_unknown"' \
  | grep -o '"host":"[^"]*","scheme":"[^"]*","path":"[^"]*"' | sort | uniq -c | sort -rn

# Por dia, para ver se é contínuo (cliente real) ou um pico (scanner)
journalctl -u deck-relay --since "7 days ago" -o short-iso \
  | grep '"ev":"origin_unknown"' | cut -c1-10 | uniq -c
```

Contador desde o último restart (sem quebra por host) em `/ops/stats`:

```bash
curl -s -H "authorization: Bearer $DECK_OPS_TOKEN" https://deck-relay.devfellowship.com/ops/stats \
  | jq '{revision, startedAt, unknown: .counters.origin_unknown, reject: .counters.origin_reject}'
```

O contador zera a cada restart; o journal é a fonte para a janela de dias.

## Critérios para ligar `DECK_ORIGIN_ENFORCE=1`

Todos precisam ser verdade:

1. O relay no ar contém o #1320 e este PR (`revision` do `/ops/stats` ou `git log -1`
   na VPS igual ou depois do merge). Sem este PR o evento não tem `scheme`.
2. `DECK_ALLOWED_ORIGINS` está vazio no env do relay (com ele preenchido a variável
   nova não faz nada).
3. O journal cobre pelo menos **7 dias** corridos de relay no ar com o modo só-log.
4. Nesses 7 dias, todo cliente real foi usado pelo menos uma vez: web no navegador,
   desktop, iOS TestFlight e, se em uso, a variante iOS com build embutido. Confirmar
   usando cada um durante a janela: o journal não distingue o tipo de cliente
   (`browser_auth_ok` só prova que alguma aba entrou).
5. A contagem de `origin_unknown` da janela é **zero**, ou cada linha restante foi
   identificada como não-cliente (scanner, página de terceiro, teste deliberado com
   `origin-probe.invalid`). Nenhum `path: "/agent"` com Origin.
6. Toda origem real encontrada no passo 5 já entrou na lista embutida por PR mergeado
   e implantado no relay, e a contagem recomeçou do zero depois disso.

Se um item falha: não ligar, corrigir, recomeçar a janela.

## Prova antes e depois

O script abaixo faz um upgrade WebSocket em `/ws` com cada origem e confere o status
HTTP. Não precisa de token: o Origin é checado antes da autenticação, e o script
fecha o socket logo depois do `101`. Foi validado contra um relay local nos dois
modos; não foi rodado contra produção.

```bash
mkdir -p /tmp/origin-probe && cat > /tmp/origin-probe/origin-probe.cjs <<'EOF'
// Usage: NODE_PATH=<repo>/node_modules node origin-probe.cjs [wss://relay/ws]
const WebSocket = require('ws');
const url = process.argv[2] || 'wss://deck-relay.devfellowship.com/ws';
const cases = [
  ['https://deck.devfellowship.com', 101],
  ['deck://localhost', 101],
  ['deck-dev://localhost', 101],
  ['http://localhost:5173', 101],
  ['http://127.0.0.1:5173', 101],
  [null, 101],
  ['https://origin-probe.invalid', process.env.EXPECT_UNKNOWN === '403' ? 403 : 101],
];
const probe = ([origin]) => new Promise((resolve) => {
  const ws = new WebSocket(url, ['deck.v1'], origin ? { headers: { origin } } : {});
  const done = (status) => { try { ws.terminate(); } catch {} resolve(status); };
  ws.on('upgrade', () => done(101));
  ws.on('unexpected-response', (_req, res) => done(res.statusCode));
  ws.on('error', () => done(0));
  setTimeout(() => done(-1), 10_000);
});
(async () => {
  let bad = 0;
  for (const c of cases) {
    const got = await probe(c);
    const ok = got === c[1];
    if (!ok) bad++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${String(c[0]).padEnd(32)} got ${got} want ${c[1]}`);
  }
  process.exit(bad ? 1 : 0);
})();
EOF
```

**Antes** (modo só-log, a partir de qualquer máquina com o repo):

```bash
NODE_PATH=/caminho/do/cockpit/node_modules node /tmp/origin-probe/origin-probe.cjs
```

Esperado: todas as linhas `ok`, inclusive `https://origin-probe.invalid` com `101`, e
uma linha `origin_unknown` com `host":"origin-probe.invalid"` no journal. Essa linha é
de teste: descontar na contagem do critério 5.

**Ligar:**

```bash
systemctl cat deck-relay | grep EnvironmentFile   # qual arquivo de env o serviço lê
# nesse arquivo: DECK_ORIGIN_ENFORCE=1
sudo systemctl restart deck-relay
journalctl -u deck-relay -n 20 -o cat | grep 'built-in list (enforce)'
```

**Depois:**

```bash
EXPECT_UNKNOWN=403 NODE_PATH=/caminho/do/cockpit/node_modules node /tmp/origin-probe/origin-probe.cjs
```

Esperado: as origens da lista e o caso sem Origin com `101`; `origin-probe.invalid`
com `403` e um `origin_reject` no journal. Em seguida, abrir de verdade o web, o
desktop e o iOS e confirmar que conectam, e conferir no `/status` com token que os
agentes voltaram (`agents` > 0).

Nas primeiras 24 h depois de ligar, olhar `origin_reject` com o mesmo comando da
seção de leitura (trocando o nome do evento). Qualquer rejeição de cliente real =
rollback.

## Rollback

```bash
# no arquivo de env do serviço: apagar a linha DECK_ORIGIN_ENFORCE (ou deixar vazia)
sudo systemctl restart deck-relay
journalctl -u deck-relay -n 20 -o cat | grep 'built-in list (log-only)'
NODE_PATH=/caminho/do/cockpit/node_modules node /tmp/origin-probe/origin-probe.cjs   # tudo 101 de novo
```

Não precisa de deploy de código: a variável só é lida na subida do processo. Abas e
agentes reconectam sozinhos com backoff depois do restart.
