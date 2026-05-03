import { prisma } from '../../db/prisma.js';

export type MessageRole = 'user' | 'assistant' | 'operator' | 'system';

export interface ConversationMessage {
  id: string;
  tenantId: string;
  wid: string;
  role: MessageRole;
  content: string;
  createdAt: Date;
}

export class ConversationRepository {
  async appendMessage(tenantId: string, wid: string, role: MessageRole, content: string): Promise<ConversationMessage> {
    return prisma.conversationMessage.create({
      data: { tenantId, wid, role, content },
    }) as Promise<ConversationMessage>;
  }

  async getHistory(tenantId: string, wid: string, limit = 50): Promise<ConversationMessage[]> {
    return prisma.conversationMessage.findMany({
      where: { tenantId, wid },
      orderBy: { createdAt: 'asc' },
      take: limit,
    }) as Promise<ConversationMessage[]>;
  }

  async listConversations(tenantId: string, page = 0, pageSize = 20): Promise<{ wid: string; lastMessageAt: Date }[]> {
    const rows = await prisma.$queryRaw<{ wid: string; last_message_at: Date }[]>`
      SELECT wid, MAX("createdAt") AS last_message_at
      FROM "ConversationMessage"
      WHERE "tenantId" = ${tenantId}
      GROUP BY wid
      ORDER BY last_message_at DESC
      LIMIT ${pageSize} OFFSET ${page * pageSize}
    `;
    return rows.map(r => ({ wid: r.wid, lastMessageAt: r.last_message_at }));
  }
}

export const conversationRepository = new ConversationRepository();
