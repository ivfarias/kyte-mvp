# MEMORY.md

## Ivan

- Head of Growth at Kyte — small business / retail SaaS (POS e ferramentas para varejo)
- Brasil (GMT-3), inglês e português
- Foco atual: construir agentes de IA e soluções AI-first para aquisição
- Memory wiped: update openclaw + state dir migration (11/03/2026)

---

## Kyte Growth — Visão Macro

**Repo:** `/Users/ivanfarias/Documents/Development/growth/growth-tasks/`

### O Negócio

Kyte vende ferramentas de gestão para PMEs de varejo — PDV, catálogo, estoque, relatórios. Serve o lojista pequeno com operação desorganizada (física + WhatsApp + Instagram).

### ICP

PMEs com faturamento >R$20k/mês, múltiplos canais de venda, dor de desorganização operacional.
Sinal primário no produto: **AD5 PDV** — quem ativa o PDV em até 5 dias tem a maior probabilidade de conversão e retenção.

### Micropersonas Top (definidas Sprint 4, ainda válidas)

1. **Malabarista do WhatsApp** — perde vendas por caos de mensagens (emoção: frustração)
2. **Contador Cego** — não sabe qual canal é mais lucrativo (emoção: ansiedade)
3. **Poliglota de Apps** — múltiplos apps desconectados (emoção: sobrecarga)
4. **Orquestrador Exausto** — faz-tudo, sem processos (emoção: cansaço)
5. **Vendedor do Labirinto** — checkout longo no WhatsApp (emoção: escassez)

Proibido em copy: "Simples", "Fácil", "Grátis" — posicionamento VGF é dor visceral → promessa de controle → gatilho.

### Mercados

- Brasil (PT-BR) — principal
- LatAm / México (ES) — extensão pós-validação Brasil. México tem contexto cultural distinto (ex: criativo cotidiano > estilizado)

---

## Canais — O Que Sabemos

### SEO / ASO

- **Canal dominante**: 38/40 vendas Prime no Sprint 4 vieram de SEO.
- ASO iOS: +33% novas vendas no Sprint 4. Tendência positiva.
- Gap: LPs ainda com copy genérico — não refletem micropersonas nem Método VGF.
- Sprint 5 focus: CPPs com posicionamento VGF por cluster de persona.

### Paid Media

- CTR LATAM: 1,92% → 3,53% com micropersonas ICP em criativos (+83%).
- Temática WhatsApp = melhor conceito criativo.
- Vídeos > estáticos.
- Budget de teste: R$2k por criativo. Bruna tem autonomia dentro do teto.
- Kai Clinic (T012–T016): campanhas prontas mas nunca foram ao ar — bloqueio carry-over desde Sprint 002.

### CRM / WhatsApp

- Sprint 4: funil WA outbound falhou estruturalmente (142→26→3→0). Causa: sem template utility aprovado + sem opt-in explícito.
- **Decisão permanente: WhatsApp = inbound only.** Canal primário de outbound = email + push (Odoo).
- Base desbloqueada: 1.200 contatos no Odoo ao final do Sprint 4.
- Sprint 5: ativar jornadas email + push para converter base.

---

## Time

| Pessoa   | Frente                      | Observação                                                    |
| -------- | --------------------------- | --------------------------------------------------------------- |
| Ivan     | Estratégia / Tech / Budget | Aprova tudo. Faz deploys técnicos.                             |
| Jéssica | Posicionamento / SEO / Hub  | Daily 1:1 com cada pessoa do time. Ponto de sync central.       |
| Bruna    | Paid Media                  | Autonomia em criativos dentro do teto. Bloqueada em Kai Clinic. |
| Zoraia   | CRM / WhatsApp / Odoo       | Botleneck JRN-001 é P1 do ciclo.                               |
| Lavínia | Social / Distribuição     | Calendário social no GitHub toda sexta.                        |
| Ana      | Educacional / Kyte Academy  | Upload ES Udemy pendente — bloqueia frente ES inteira.         |

---

## Sprint Ativo: Sprint 5 (08–22/03/2026)

**Meta primária:** 20 assinaturas Prime via CRM/WhatsApp (carry-over Sprint 002)

**OKRs:**

- KR T2.1: MRR Iniciadas → R$2.534.422
- KR O2.1.1: AD5 App → 8.999
- KR O2.1.2: MRR Novos Web → R$92.424 | ARPA R$66,51 (atual: R$63,57 🔴, 3 semanas em queda)

**Alertas ativos:**

- 🔴 JRN-001: 298 envios → 78 "quero sim" → só 3 chegaram ao Step 2. É P1 absoluto.
- 🔴 Upload ES Udemy pendente (Ana) — bloqueia US11 (criativos ES Bruna) e ES Kai Clinic
- 🔴 Campanhas Kai Clinic bloqueadas desde Sprint 002 (T012–T016)
- 🔴 ARPA Web em queda há 3 semanas
- 🟡 Mapa Academy V2 aguarda aprovação Ivan até D+5 (13/03)

**Gate mid-cycle:** 15/03 — critérios para liberar P3 (US12 + US13)

---

## Aprendizados Cross-Ciclo (destilados)

- Micropersonas ICP em criativos = resultado direto e mensurável (+83% CTR)
- SEO é o canal mais confiável; ASO iOS em crescimento
- WhatsApp outbound sem template utility é estruturalmente quebrado
- Readiness de produto/infra precisa ser verificada ANTES do ciclo, não durante
- Decisões devem ser registradas durante o ciclo, não só no final
- Nunca gerar documentação de artefatos vazios (DEC-017)
