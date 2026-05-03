# Guia de Integracao — Kyte AI Smart Assistant API

## Base URL Canonica

Use o gateway APIM com o path `/kyte-ai`.

| Ambiente | URL |
| --- | --- |
| STAGE | `https://kyte-api-stage.kyte.site/kyte-ai` |
| PROD | `https://kyte-api.kyte.site/kyte-ai` |

Nao use os App Services `kyte-ai-*.azurewebsites.net` como endpoint publico para `/kai`. O contrato canonico fica atras do APIM `/kyte-ai`.

Todas as chamadas usam `Content-Type: application/json`.

## Fluxo Completo (WhatsApp / Kai)

1. Recebe uma mensagem do WhatsApp com o telefone do usuario.
2. Envia `POST /kai/register-identity` com `{ phone, aid }`.
   O objetivo aqui e registrar a identidade telefone -> conta Kyte no backend canonico.
3. Envia `POST /kai/validate-phone` com `{ phone }`.
   Se `found: true`, o backend retorna `aid`, `uid`, `email`, `is_owner`, `plan` e `plan_status`.
4. Envia `POST /kai` com `{ phone, question }`.
   Se `found: true`, o router encaminha para o fluxo com acesso aos dados da conta.
   Se `found: false`, responde pelo fluxo de onboarding/growth.
5. Retorna `{ response, agent, found }`.

## Endpoints

### 1. POST /kai/register-identity

Registra o telefone como identidade da conta Kyte antes da validacao e da consulta ao assistente.

Request:

```json
{
  "phone": "5574991604758",
  "aid": "ebPxwaSN2EfSB3"
}
```

| Campo | Tipo | Obrigatorio | Descricao |
| --- | --- | --- | --- |
| `phone` | string | sim | Telefone do usuario, com ou sem `+`. |
| `aid` | string | sim | Identificador curto da conta Kyte. |

Response:

```json
{
  "registered": true,
  "phone": "5574991604758",
  "aid": "ebPxwaSN2EfSB3",
  "message": "already registered"
}
```

### 2. POST /kai/validate-phone

Valida se um telefone esta vinculado a uma conta Kyte no backend do Smart Assistant.

Request:

```json
{
  "phone": "5574991604758"
}
```

| Campo | Tipo | Obrigatorio | Descricao |
| --- | --- | --- | --- |
| `phone` | string | sim | Telefone do usuario, com ou sem `+`. |

Response (encontrado):

```json
{
  "found": true,
  "aid": "ebPxwaSN2EfSB3",
  "uid": "ebPxwaSN2EfSB3N944PwpLP7oHA3",
  "email": "fojatib793@nexafilm.com",
  "is_owner": true,
  "plan": "grow",
  "plan_status": "trial",
  "saved_to_bank": null,
  "message": null
}
```

Response (nao encontrado):

```json
{
  "found": false,
  "aid": null,
  "uid": null,
  "email": null,
  "is_owner": false,
  "plan": null,
  "plan_status": null,
  "saved_to_bank": null,
  "message": "No account found for this phone number."
}
```

### 3. POST /kai

Envia uma pergunta ao assistente identificando o usuario pelo telefone. Nao precisa de sessao explicita.

Request:

```json
{
  "phone": "5574991604758",
  "question": "Quantos produtos tenho?"
}
```

| Campo | Tipo | Obrigatorio | Descricao |
| --- | --- | --- | --- |
| `phone` | string | sim | Telefone do usuario. |
| `question` | string | sim | Pergunta em texto livre. |

Response:

```json
{
  "response": "Sua loja possui 1 produto ativo disponivel.",
  "agent": "kyte-unified-agent",
  "found": true
}
```

Comportamento:

| Campo | Descricao |
| --- | --- |
| `response` | Texto da resposta do assistente. |
| `agent` | Agente que respondeu: `kyte-unified-agent` para dados/negocio ou `kyte-growth-agent` para onboarding/growth. |
| `found` | Indica se o telefone foi resolvido para uma conta Kyte. |

- `found: true` -> o router pode responder com dados de negocio.
- `found: false` -> apenas o fluxo de growth/onboarding responde.

### 4. POST /create-conversation-session

Cria uma sessao de conversa para o fluxo app. Nao e necessaria para o fluxo WhatsApp/Kai.

Request:

```json
{
  "aid": "1NYXLKjiGUgl3N",
  "uid": "1NYXLKjiGUgl3NU9UfSO3wXzMw43",
  "wid": "1NYXLKjiGUgl3N"
}
```

Response:

```json
{
  "_id": "mb_1773687807294_5e22_0001",
  "session_id": "1773687807294_5e22",
  "messages": [],
  "active": true,
  "title": null
}
```
