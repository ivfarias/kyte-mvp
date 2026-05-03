# Kyte AI API

Serviço FastAPI que expõe três blocos principais:

- **Histórico**: criação de sessões, inclusão/remoção de mensagens e atualização de títulos.
- **Memória**: Short Term Memory, Long Term Memory e perfis de usuário com curadoria automática e geração de resumos.
- **User Context**: 19 sinais comportamentais agregados em tempo real a partir de diferentes bases MongoDB.

Todo o armazenamento usa MongoDB; algumas rotas de memória e histórico usam OpenAI para gerar títulos, resumos e embeddings. Langfuse é opcional para tracing.

## Requisitos

- Python 3.12+
- MongoDB acessível (defina `MONGODB_CONNECTION_STRING` e `KYTE_DATA_DBNAME`)
- `OPENAI_API_KEY` para resumos/embeddings
- (Opcional) variáveis `LANGFUSE_*` se quiser observabilidade com Langfuse

## Setup rápido

```bash
python -m venv .venv
source .venv/bin/activate       # Windows: .venv\Scripts\activate
pip install --upgrade pip
pip install -r requirements.txt

# configure o .env com MONGODB_CONNECTION_STRING, KYTE_DATA_DBNAME, OPENAI_API_KEY etc.
uvicorn main:app --reload
```

## Endpoints principais

### Histórico (`api/endpoints/history.py`)

- `POST /create-conversation-session` — cria uma sessão vazia (ou com título inicial opcional).
- `PUT /add-conversation-message` — adiciona múltiplas mensagens; dispara STM/LTM em background.
- `PUT /update-conversation-title` — atualiza título da sessão.
- `PUT /remove-conversation-session` — soft delete (`active=false`).
- `GET /list-conversation-sessions` — pagina sessões com filtros de aid/uid/wid.
- `GET /conversation-session` — retorna sessão completa (inclui mensagens).

### Memória (`api/endpoints/memory.py`)

- `GET  /info` — status do módulo de memória.
- `GET/PUT  /stm` — consulta ou upsert da Short Term Memory.
- `POST  /stm/generate-summary` — gera resumo a partir do histórico (OpenAI).
- `GET  /ltm` — lista LTMs por usuário; `GET  /ltm/by-session` e `/by-user-detailed` para consultas adicionais.
- `POST  /ltm` — cria memória LTM; `PUT  /ltm/{id}` — atualiza uma memória existente.
- `GET/PUT  /user-profile` — consulta ou upsert de perfil persistente por usuário.

  **`session.conversationState` — campos relevantes**

  | Campo | Tipo | Descrição |
  | --- | --- | --- |
  | `activeWorkflow` | `'none' \| 'kyte_connect' \| 'post_connect' \| 'onboarding'` | Fluxo ativo no momento da última resposta |
  | `pendingUserIntent` | `string \| null` | Intenção do usuário aguardando execução após o connect |
  | `awaitingField` | `'none' \| 'email'` | Campo aguardado em um fluxo interativo |
  | `postConnectFeature` | `string \| null` | Feature-gate ativa no pós-connect (ex.: `'inventory_control'`) |
  | `postConnectConnectionKind` | `'new_user' \| 'existing_user' \| 'login_completed' \| undefined` | Tipo de conexão que originou o `post_connect`. Ausente em perfis criados antes deste campo; o agente usa `'new_user'` como fallback |
  | `lastToolOutcome` | `{ tool, status, summary, at } \| null` | Resultado da última ferramenta executada |

### User Context (`api/endpoints/user_context.py`)

- `GET /user-context?aid={aid}` — retorna 19 flags comportamentais (vendas, catálogo, cupons, estoque, preferências, produtos com variantes, despesas).

## Background tasks

- `add-conversation-message` agenda `process_stm_background` (resumos incrementais) e `process_ltm_background` (curadoria de longo prazo) usando `api/services/background_task_manager.py`.

## Observabilidade

- O `HistoryService` usa `langfuse` para observar geração de títulos quando `LANGFUSE_*` estiverem configuradas. Sem essas variáveis, o tracing é ignorado.

## CI/CD para Azure Web App (GH Actions)

- Branches principais: `dev`, `stage`, `main`.
- Workflow: `.github/workflows/deploy-azure.yml` constrói a imagem Docker, publica no ACR `kytehub.azurecr.io` e faz deploy automático para:
  - Dev: app `kyte-ai-api-dev`, segredo `AZURE_WEBAPP_PUBLISH_PROFILE_DEV`
  - Stage: app `kyte-ai-api-stage`, segredo `AZURE_WEBAPP_PUBLISH_PROFILE_STAGE`
  - Prod: app `kyte-ai-api`, segredo `AZURE_WEBAPP_PUBLISH_PROFILE_PROD`
- Requisitos:
  - Defina os segredos acima com o publish profile de cada WebApp.
  - Segredos do ACR: `ACR_LOGIN_SERVER=kytehub.azurecr.io`, `ACR_USERNAME=kytehub`, `ACR_PASSWORD=<senha do registry>`.
  - Porta do container: 8000 (já definida no dockerfile e apps usam WEBSITES_PORT=8000).

## Exposição via API Management (APIM)

Cada ambiente está publicado no APIM com paths separados. Header obrigatório: `Ocp-Apim-Subscription-Key`.

| Ambiente | APIM base URL | Path | Subscription Key |
| --- | --- | --- | --- |
| Dev | `https://kyte-api-dev.kyte.site` | `/` (raiz) | `5319b917cd81e972aa54aad8f5729408` |
| Stage | `https://kyte-api-stage.kyte.site` | `/` (raiz) | `427ba0315cd54048882c64cdd9094690` |
| Prod | `https://kyte-api.kyte.site` | `/kyte-ai-api` | `b3d489a4d6e40ccc039b8f3432d02af4` |

Exemplos de teste (substitua pela key do ambiente):

```bash
# health
curl -H "Ocp-Apim-Subscription-Key: <KEY>" https://kyte-api-stage.kyte.site/healthz
# docs
curl -I -H "Ocp-Apim-Subscription-Key: <KEY>" https://kyte-api-stage.kyte.site/docs
# info
curl -H "Ocp-Apim-Subscription-Key: <KEY>" https://kyte-api-stage.kyte.site/info
# user context
curl -H "Ocp-Apim-Subscription-Key: <KEY>" "https://kyte-api-stage.kyte.site/user-context?aid=F3dUHCupfwcFvY"
```

## Testes locais

1) Suba o app: `uvicorn main:app --reload`.
2) Exercite os endpoints com `curl` ou uma coleção HTTP (veja exemplos em `docs/api/history.md`, `docs/api/memory.md`, `docs/api/user_context.md`).
3) Os testes automatizados podem ser executados com `pytest` (necessário MongoDB acessível e variáveis de ambiente configuradas).
