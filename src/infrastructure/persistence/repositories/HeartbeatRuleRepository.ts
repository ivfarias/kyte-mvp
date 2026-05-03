import { prisma } from '../../db/prisma.js';

export interface HeartbeatRuleData {
  id: string;
  tenantId: string;
  wid: string;
  cronExpr: string;
  message: string;
  active: boolean;
}

export type HeartbeatRuleUpdates = Partial<HeartbeatRuleData>;

export class HeartbeatRuleRepository {
  async create(tenantId: string, wid: string, cronExpr: string, message: string): Promise<HeartbeatRuleData> {
    return prisma.heartbeatRule.create({ data: { tenantId, wid, cronExpr, message } }) as Promise<HeartbeatRuleData>;
  }

  async findByTenantAndWid(tenantId: string, wid: string): Promise<HeartbeatRuleData[]> {
    return prisma.heartbeatRule.findMany({ where: { tenantId, wid, active: true } }) as Promise<HeartbeatRuleData[]>;
  }

  async delete(id: string): Promise<void> {
    await prisma.heartbeatRule.update({ where: { id }, data: { active: false } });
  }
}

export const heartbeatRuleRepository = new HeartbeatRuleRepository();
