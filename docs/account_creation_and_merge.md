

## Create User Only Email

```json
meta {
name: Create User Only Email
type: http
seq: 1
}

post {
url: https://kyte-api.kyte.site/api/auth/create-user-only-email
body: json
auth: none
}

headers {
Content-Type: application/json
}

body:json {
{
"email": "nishio+251020a@kyte.com.br",
"lang": "pt",
"wid": "5511998881111"
}
}
```

### Example response

{
"uid": "drALpqQzr4dkswNxJUdQMW4VYff1",
"createdAt": "2025-10-30T12:19:37.522Z",
"expireAt": "2026-10-30T12:19:37.522Z",
"token": "kyte_drALpqQzr4dksw.eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1aWQiOiJkckFMcHFRenI0ZGtzd054SlVkUU1XNFZZZmYxIiwiaGFzaCI6ImE4YzU2Mjk4LTk2NTMtNDNkMC1hNzI3LWMyYzY4OTY2ZGNjYiIsImlhdCI6MTc2MTgyNjc3NywiZXhwIjoxNzkzMzYyNzc3fQ.B6juGBcWpqBfao-vcaKhXrV5dXEjuCU7cpZcAvrPj4U",
"account": {
"aid": "drALpqQzr4dksw",
"ownerUid": "drALpqQzr4dkswNxJUdQMW4VYff1",
"displayName": "Recicasdsadasdasd20998",
"email": "recicasdsadasdasd20998@dwakm.com",
"permissions": {
  "isOwner": true
}
}
}

## Find User By WID or EMAIL

```json
meta {
name: Find User
type: http
seq: 2
}

post {
url: https://kyte-api.kyte.site/api/auth/find-user
body: json
auth: none
}

headers {
Content-Type: application/json
}

body:json {
/**
* Use either email OR wid
* NEVER both
*/

{
"email": "nishio+251020a@kyte.com.br",
/** "wid": "5511998881111" */
}
}
```

### Example responses

1. Email is not present in our DB
{
"confirm": false
}

2. Email is present in our DB, but merge between KAI and Kyte hasn't occured yet.
{
"confirm": true,
"wid": null
}

3. Email is present in our DB, but merge between KAI and Kyte has occured.

{
"confirm": true,
"wid": "+*****1111"
}

## Get Token By AID (server side)

```json
meta {
name: Get Token By AID (ServerSide)
description: The token is used to log the user in without a password
type: http
seq: 5
}

post {
url: https://kyte-api.kyte.site/api/auth/get-token-by-aid?key=Prod.Auth.out23.3ImXzhsa-kjh68!saNV84N-ZSBskjhsMMLcEIa!isak
body: json
auth: none
}

params:query {
key: Prod.Auth.out23.3ImXzhsa-kjh68!saNV84N-ZSBskjhsMMLcEIa!isak
}

headers {
Content-Type: application/json
}

body:json {
/**
* NÃO Utilizar no front pois carrega uma 
* chave privada na URL
*/

{
"aid": "WF76iowwV7NOal",
"requestedBy": "...@kyte.com.br"
}
}
```

### Example response

{
"uid": "O429EbNEC3N6H5FHAxYc9TUIc5W2",
"_id": "690272c3fb40dd8fe8d28eb8",
"account": {
"aid": "O429EbNEC3N6H5",
"ownerUid": "O429EbNEC3N6H5FHAxYc9TUIc5W2",
"displayName": "Nqu78",
"email": "nqu78@tiffincrane.com",
"permissions": {
  "isOwner": true
}
},
"createdAt": "2025-10-29T20:02:11.448Z",
"expireAt": "2026-10-29T20:02:11.448Z",
"token": "kyte_O429EbNEC3N6H5.eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1aWQiOiJPNDI5RWJORUMzTjZINUZIQXhZYzlUVUljNVcyIiwiaGFzaCI6IjJlZDljOTIyLTMwMTQtNDQzMS1hN2JkLTk0YjlhOTZlYjI0OSIsImlhdCI6MTc2MTc2ODEzMSwiZXhwIjoxNzkzMzA0MTMxfQ.M0JYAwYAByi-AkV0F3t-ZNOyxf72bbl4QrWifrH005A",
"requestedBy": "...@kyte.com.br"
}

## Get User By WID (server side)

```json
meta {
name: Get User By Wid (ServerSide)
type: http
seq: 3
}

post {
url: https://kyte-api.kyte.site/api/auth/get-user-by-wid?key=Prod.Auth.out23.3ImXzhsa-kjh68!saNV84N-ZSBskjhsMMLcEIa!isak
body: json
auth: none
}

params:query {
key: Prod.Auth.out23.3ImXzhsa-kjh68!saNV84N-ZSBskjhsMMLcEIa!isak
}

headers {
Content-Type: application/json
}

body:json {
/**
* NÃO Utilizar no front pois carrega uma 
* chave privada na URL
*/

{
"wid": "5511998881111",
"requestedBy": "...@kyte.com.br"
}
}
```

### Example response

NOTES: If we're going to get the subscription information, we must do it via get user by wid
{
"uid": "O429EbNEC3N6H5FHAxYc9TUIc5W2",
"wid": "559999912349",
"email": "nqu78@tiffincrane.com",
"account": {
"_id": "O429EbNEC3N6H5",
"dateCreation": "2025-10-29T20:02:10.000Z",
"ownerUid": "O429EbNEC3N6H5FHAxYc9TUIc5W2",
"active": true,
"terms": {
  "acceptionDate": "2025-10-29T20:02:10.000Z",
  "hasAccepted": true,
  "uid": "O429EbNEC3N6H5FHAxYc9TUIc5W2",
  "ipAddress": "52.173.78.64",
  "uniqueId": "web-52.173.78.64"
},
"app": "web",
"intercom": {
  "id": "690272c3cbe6d6f963eb7c4e"
}
},
"subscription": {
"plan": "grow",
"toleranceEndDate": "2025-11-05T20:02:11.095Z",
"endDate": "2025-11-05T20:02:11.095Z",
"status": "trial",
"intermediaryInfo": {}
},
"requestedBy": "ivan@kyte.com.br"
}


## PUT /user-profile com new_wid — Trocar o wid de um perfil

  curl -X PUT https://kyte-api-gateway.azure-api.net/kyte-ai-api/user-profile \
    -H "Ocp-Apim-Subscription-Key: b3d489a4d6e40ccc039b8f3432d02af4" \
    -H "Content-Type: application/json" \
    -d '{
      "aid": "abc123",
      "uid": "user456",
      "wid": "workspace_antigo",
      "new_wid": "workspace_novo"
    }'

  Comportamento:
  - wid = o wid atual do perfil (pra encontrar o documento)
  - new_wid = o novo valor que vai substituir
  - Só funciona se o perfil já existir (na criação, new_wid é ignorado)
  - Se já existir um perfil com aid/uid/new_wid → retorna 409 Conflict

## POST /aid/migrate com target_wid — Migrar aid + wid em todas as collections

  curl -X POST https://kyte-api-gateway.azure-api.net/kyte-ai-api/aid/migrate \
    -H "Ocp-Apim-Subscription-Key: b3d489a4d6e40ccc039b8f3432d02af4" \
    -H "Content-Type: application/json" \
    -d '{
      "wid": "workspace_atual",
      "uid": "user456",
      "source_aid": "aid_antigo",
      "target_aid": "aid_novo",
      "target_wid": "workspace_novo"
    }'

  Comportamento:
  - Atualiza aid e wid em 4 collections: ConversationMessages, ShortTermMemory, LongTermMemory, UserProfile
  - target_uid também é opcional se quiser trocar o uid junto
  - Retorna a contagem de documentos migrados por collection:
  {
    "migrated_counts": {
      "ConversationMessages": 3,
      "ShortTermMemory": 1,
      "LongTermMemory": 5,
      "UserProfile": 1
    }
  }