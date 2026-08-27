# Actions Hub — dashboard do GitHub Actions para Chrome

Extensão Chrome (Manifest V3) que reúne os **workflow runs de todos os seus
repositórios** em um único painel, sem precisar abrir a aba Actions de cada repo.

![status](https://img.shields.io/badge/manifest-v3-blue) ![build](https://img.shields.io/badge/build-sem%20bundler-green)

## O que ela faz

- **Visão única** de tudo que está rodando, na fila, falhando ou passando na sua
  org e nos seus repos pessoais.
- **Filtros** por status, repositório e workflow (clique para focar, `Cmd/Ctrl` +
  clique para multi-seleção).
- **Favoritos** — marque repositórios e workflows críticos com estrela; eles sobem
  no topo das listas e podem virar o único alvo das notificações.
- **Busca** instantânea em repo, workflow, branch, mensagem de commit, autor, SHA,
  evento e número do run.
- **Notificações do sistema** quando um build quebra — e, opcionalmente, quando
  volta a passar.
- **Badge no ícone** com o número de falhas novas (vermelho) ou de runs ativos
  (amarelo).
- **Ações rápidas** direto da lista: re-executar os jobs que falharam, cancelar um
  run em andamento, abrir no GitHub.
- **Popup** compacto com o resumo e o que precisa de atenção.
- Tema claro/escuro, seguindo o sistema por padrão.

## Instalação (modo desenvolvedor)

1. Abra `chrome://extensions/`.
2. Ative **Modo do desenvolvedor** (canto superior direito).
3. Clique em **Carregar sem compactação** e selecione esta pasta.
4. A tela de configurações abre sozinha na primeira instalação.

Não há build: o código é ES modules puro, carregado direto pelo Chrome.

## Configuração

1. Crie um **Personal Access Token (classic)** em
   [github.com/settings/tokens](https://github.com/settings/tokens/new?scopes=repo&description=Actions%20Hub)
   com o escopo `repo` (ou só `public_repo` se você monitora apenas repositórios
   públicos). Para tokens *fine-grained*, conceda a permissão **Actions: read**
   (e **read/write** se quiser usar os botões de re-executar/cancelar).
2. Cole o token na tela de configurações e clique em **Salvar e validar**.
3. Escolha os repositórios: por padrão a extensão acompanha automaticamente os
   30 repositórios com push mais recente. Você também pode marcar repositórios
   fixos — eles são sempre monitorados.

Se sua organização usa **SAML SSO**, autorize o token para a org na página de
tokens do GitHub, senão a API responde 403 nos repositórios privados dela.

## Como funciona o polling

Um `chrome.alarms` dispara a cada N minutos (padrão: 2) e o service worker
consulta `GET /repos/{owner}/{repo}/actions/runs` de cada repositório monitorado,
com no máximo 6 requisições simultâneas.

Cada resposta guarda o `ETag`; a requisição seguinte manda `If-None-Match`, e o
GitHub responde `304 Not Modified` — **que não consome o rate limit** de 5.000
req/h. Na prática, 30 repositórios a cada 2 minutos custa bem menos do que o
limite, e o consumo restante aparece no canto superior direito do dashboard.

## Atalhos

| Atalho | Ação |
| --- | --- |
| `Alt` + `Shift` + `A` | Abre o dashboard (configurável em `chrome://extensions/shortcuts`) |
| `/` | Foca a busca |
| `Esc` | Limpa a busca |
| `R` | Atualiza agora |
| `Cmd/Ctrl` + clique numa facet | Adiciona/remove da seleção múltipla |

## Estrutura

```
manifest.json
icons/                  ícones gerados por scripts/make-icons.mjs
src/
  lib/
    github.js           cliente REST (ETag, paginação, rate limit, erros)
    state.js            persistência em chrome.storage.local
    format.js           status, tempo relativo, duração, tema
    icons.js            ícones SVG inline
  background/
    service-worker.js   polling, diff de status, notificações, badge
  dashboard/            painel principal (filtros, busca, favoritos, ações)
  popup/                resumo rápido no ícone da extensão
  options/              token, repositórios, notificações, aparência
  ui/theme.css          tokens de design compartilhados
dev/                    preview das telas fora do Chrome (dados falsos)
scripts/make-icons.mjs  gerador de PNG sem dependências
```

### Rodando o preview das telas

Útil para mexer em CSS sem recarregar a extensão:

```bash
python3 -m http.server 8777
# http://localhost:8777/dev/preview.html          (dashboard)
# http://localhost:8777/dev/preview-options.html  (configurações)
# http://localhost:8777/dev/preview-popup.html    (popup)
```

`dev/mock-chrome.js` substitui as APIs `chrome.*` por um stub com dados fictícios.
A pasta `dev/` não é referenciada pelo manifest e pode ser apagada antes de
publicar.

### Regerando os ícones

```bash
node scripts/make-icons.mjs
```

## Privacidade

O token e o cache de runs ficam apenas em `chrome.storage.local`, neste navegador.
A extensão só faz requisições para `https://api.github.com` — não há telemetria,
servidor intermediário nem qualquer outro destino. "Apagar todos os dados", nas
configurações, remove tudo.
