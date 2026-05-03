# Kai — Quick Start para Produto (Lara)

## Pré-requisitos

- Node.js 20+
- pnpm 9+ (`npm i -g pnpm`)
- Acesso a um cluster MongoDB (local ou Atlas)
- Chave da API OpenAI
- Credenciais de developer do WhatsApp (Meta)
- Credenciais da API Kyte Auth

---

## 1. Clonar e instalar

```bash
git clone https://github.com/kyte-io/kai-v2.git
cd kai-v2
git checkout stage
pnpm install
```

**Nota:** O branch `stage` é onde o handover está pronto. Todo desenvolvimento anterior está em `main` ou outros branches — não usar `main` para teste.

---

## 2. Variáveis de ambiente

Copie o arquivo de exemplo e preencha os valores:

```bash
cp .env.example .env
```

Edite o `.env`. As variáveis obrigatórias para o terminal de desenvolvimento são:

```
# Obrigatórias — o app não inicia sem estas

OPENAI_API_KEY=sk-...
MONGODB_CONNECTION_STRING=mongodb://localhost:27017/kyte-ai
WHATSAPP_PHONE_NUMBER_ID=...
WHATSAPP_ACCESS_TOKEN=...

# Kyte Auth API
KYTE_AUTH_API_URL=https://pos.auth.kyteapp.com
KYTE_AUTH_API_KEY=...
KYTE_ADMIN_EMAIL=kai@kyte.com
KYTE_ACCESS_URL=https://app.kyte.com/acessar
KYTE_DOWNLOAD_URL=https://onelink.kyte.com/download

# Smart Assistant (rotas /kai)
SMART_ASSISTANT_API_URL=https://...
SMART_ASSISTANT_API_KEY=...

# Opcionais mas recomendadas para dev

LOG_LEVEL=debug
AGENTS_TRACING=1          # liga tracing em tempo real no terminal
DEV_TERMINAL_STREAM=1    # liga streaming de output

# Feature flags
ENABLE_USER_SKILLS=0      # manter 0 — skill authoring é só para testes de operator
USE_CONVERSATION_API=1
USE_PROFILE_API=1
```

**Validação:** ao iniciar, se alguma variável obrigatória estiver ausente, o app morre com uma lista clara do que falta:

```
ConfigValidationError: Missing or invalid required environment variables:
  - OPENAI_API_KEY: OPENAI_API_KEY must be at least 20 characters
  - MONGODB_CONNECTION_STRING: ...
```

---

## 3. Build

```bash
pnpm run build
```

Isso compila TypeScript e copia os contratos para `dist/`. Se houver erros de tipo, o build falha — não há como rodar com erros pendentes.

Verifique com:

```bash
pnpm run type-check
```

---

## 4. Rodar o terminal de desenvolvimento

### Modo básico

```bash
pnpm run dev:terminal
```

Isto abre um terminal interativo simulando uma conversa WhatsApp. O sistema gera um `userId` virtual automaticamente (`local_dev_pt_XXXXXXXX`), sem precisar de credenciais WhatsApp reais para testar a lógica do agente.

### Modo com tracing (recomendado para QA)

```bash
pnpm run dev:terminal:trace
```

Além da conversa, você vê em tempo real:

- `[DEV] ─── Turn X ───` — header do turno com modelo usado
- `[DEV][hooks] Tool → nome_do_tool args={...}` — quando uma ferramenta é chamada
- `[DEV][hooks] Tool ← nome_do_tool result={...} [XXms]` — quando termina

**Ao sair, use sempre `exit` ou `/quit`** — nunca Ctrl+C. O comando `exit` garante que o bloco **SESSION SUMMARY** seja gerado e que os logs em JSON sejam salvos em `logs/`. Ctrl+C encerra o processo sem flush e os artefatos ficam incompletos ou vazios.

Os logs completos em JSON ficam em `logs/dev-session-YYYYMMDD-HHMMSS/`:

```
logs/
├── agent-setup.json      # system prompt e config completos
├── conversation.json     # histórico de mensagens
├── tools.json            # args e results de cada tool call
└── errors.json           # stack traces completas
```

### Operador (skill authoring)

Para testar criação e publicação de skills de operador:

```bash
DEV_TERMINAL_SKILL_AUTHORING=1 pnpm run dev:terminal:trace
```

---

## 5. Validações rápidas recomendadas

Execute estas no terminal de desenvolvimento, nesta ordem:

### 5.1 Idioma PT-BR

```
Você: Como funciona o catálogo online?
```
**Esperado:** resposta em português.

### 5.2 Gate: usuário sem conta

```
Você: Quero ativar pagamento online na minha loja.
```
**Esperado:** o agente pede email (não inventa um). Depois de receber email real, explica que o usuário precisa acessar o app — **nunca** diz "Ativei" ou "Configurei".

### 5.3 Gate: plano baixo

```
Você: Como uso o gestor de pedidos?
```
**Esperado (usuário FREE):** menciona que o plano Pro/Grow é necessário e oferece link de upgrade. **Não** oferece upgrade direto.

### 5.4 Heartbeat / lembretes

```
Você: Me lembra de verificar o estoque amanhã às 9h.
```
**Esperado:** confirma o lembrete criado com `schedule_reminder`.

### 5.5 Query ao SmartAssistant

```
Você: Veja quantos itens temos em estoque.
```
**Esperado:** chama `query_kyte_store`, retorna dados (pode variar dependendo se a loja de teste tem dados).

### 5.6 Inconsistência (teste de linguagem)

Repita a mesma pergunta 2 vezes:
```
Você: Me ajuda com meu fluxo de caixa.
Você: Me ajuda com meu fluxo de caixa.
```
Se responder de formas diferentes (conteúdo ou idioma), é a regressão que Lara mencionou.

---

## 6. Scripts disponíveis

| Comando | O que faz |
|---|---|
| `pnpm run dev` | Inicia o servidor Fastify (webhook WhatsApp) — requer webhook configurado |
| `pnpm run dev:terminal` | Terminal simples |
| `pnpm run dev:terminal:trace` | Terminal com tracing |
| `pnpm run test` | Suite Vitest |
| `pnpm run type-check` | Validação TypeScript sem emitir arquivos |
| `pnpm run lint` | ESLint com autofix |

---

## 7. Cenários manuais de QA

Os cenários completos estão em `docs/qa/`:

- **Kyte Auth & Gating** (`docs/qa/kyte-auth-and-gating.md`) — 6 cenários para gates, connect, upgrade, post-connect replay
- **User-Authored Skills** (`docs/qa/user-skills.md`) — 8 cenários para skill authoring (requer `DEV_TERMINAL_SKILL_AUTHORING=1`)
- **Dev Terminal Observability** (`docs/qa/dev-terminal-observability.md`) — 4 cenários para verificar que tracing funciona

---

## 8. Problemas comuns

**"ConfigValidationError: Missing or invalid required environment variables"**
→ Alguma variável obrigatória está ausente ou com formato errado. Verifique `.env` contra a lista acima.

**"Run timed out after 35000ms"**
→ Chamada ao SmartAssistant excedeu o timeout de 35s. Tente novamente — o retry manual costuma funcionar. Se falhar toda vez, a API do SmartAssistant pode estar indisponível.

**Langfuse não aparece no terminal**
→ `AGENTS_TRACING=1` precisa estar no `.env` (não só na linha de comando). Sem keys de Langfuse configuradas, tracing é ignorado silenciosamente — o terminal funciona normalmente, só não manda para Langfuse.

**Usuário sempre "não encontrado"**
→ O terminal cria um `userId` virtual a cada sessão (`local_dev_pt_XXXXXXXX`). Dados de perfil não persistem entre sessões porque usa MongoDB local. Para testar continuidade, mantenha o mesmo `DEV_TERMINAL_USER_ID`:
```
DEV_TERMINAL_USER_ID=meu_teste_001 pnpm run dev:terminal:trace
```

**Logs não foram salvos**
→ Provavelmente saiu com Ctrl+C em vez de `exit`. Sempre use `exit` ou `/quit` para sair do terminal — isso trigga o flush dos artefatos JSON.
