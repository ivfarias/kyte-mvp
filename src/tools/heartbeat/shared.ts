import {
  heartbeatRuleService,
  HeartbeatRuleService,
} from '../../infrastructure/persistence/services/HeartbeatRuleService.js';
import { validateService } from '../utilities/serviceUtils.js';

export function resolveRuleService(ctx: unknown): HeartbeatRuleService {
  return validateService<HeartbeatRuleService>(ctx, 'heartbeatRuleService') ?? heartbeatRuleService;
}
