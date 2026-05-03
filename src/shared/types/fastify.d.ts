import type { WhatsAppService } from '../infrastructure/persistence/services/WhatsAppService.ts';
import type { UserProfileService } from '../infrastructure/persistence/services/UserProfileService.ts';
import type { CacheService } from '../infrastructure/persistence/services/CacheService.ts';

declare module 'fastify' {
  interface FastifyInstance {
    whatsappService: WhatsAppService;
    userProfileService: UserProfileService;
    cacheService: CacheService;
  }
}
