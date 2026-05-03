import { prisma } from '../../db/prisma.js';
import type { Tenant } from '@prisma/client';

export interface CreateTenantInput {
  phoneNumberId: string;
  whatsappNumber: string;
  businessName: string;
  businessType?: string;
  language?: string;
  tone?: string;
  activeSkills?: string[];
}

export class TenantRepository {
  async findByPhoneNumberId(phoneNumberId: string): Promise<Tenant | null> {
    return prisma.tenant.findUnique({ where: { phoneNumberId } });
  }

  async findById(id: string): Promise<Tenant | null> {
    return prisma.tenant.findUnique({ where: { id } });
  }

  async create(input: CreateTenantInput): Promise<Tenant> {
    return prisma.tenant.create({
      data: {
        phoneNumberId: input.phoneNumberId,
        whatsappNumber: input.whatsappNumber,
        businessName: input.businessName,
        businessType: input.businessType ?? 'other',
        language: input.language ?? 'en',
        tone: input.tone ?? 'friendly and professional',
        activeSkills: input.activeSkills ?? [],
      },
    });
  }

  async update(
    id: string,
    data: Partial<Omit<CreateTenantInput, 'phoneNumberId' | 'whatsappNumber'>>
  ): Promise<Tenant> {
    return prisma.tenant.update({ where: { id }, data });
  }
}

export const tenantRepository = new TenantRepository();
