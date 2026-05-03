import { endObservation, startEventObservation } from './observability.js';
import { config } from '../../shared/config/config.js';
import { createLogger, maskEmail, maskId } from '../../shared/utils/logging.js';

const cxTelemetryLogger = createLogger('CxTelemetry');

export interface CxAuthAlertPayload {
  operation: string;
  errorCode?: string;
  errorName?: string;
  userId?: string;
  wid?: string | null;
  email?: string | null;
  attempt?: number;
  metadata?: Record<string, unknown>;
}

export function emitCxAuthAlert(payload: CxAuthAlertPayload): void {
  const { operation, errorCode, errorName, userId, wid, email, attempt, metadata } = payload;
  const maskedWid = wid ? maskId(wid) : undefined;
  const maskedUser = userId ? maskId(userId) : undefined;
  const maskedEmail = email ? maskEmail(email) : undefined;

  if (config.langfuse.enabled) {
    const observation = startEventObservation('kyte_auth_cx_alert', {
      metadata: {
        channel: 'cx_alerts',
        operation,
        errorCode: errorCode ?? null,
        errorName: errorName ?? null,
        maskedWid: maskedWid ?? null,
        maskedUser: maskedUser ?? null,
        maskedEmail: maskedEmail ?? null,
        attempt: attempt ?? null,
        ...(metadata ?? {}),
      },
    });

    endObservation(observation, {
      metadata: {
        status: 'error',
        operation,
        errorCode: errorCode ?? null,
        errorName: errorName ?? null,
      },
    });
  }

  cxTelemetryLogger.warn('Kyte auth failure routed to CX queue', {
    operation,
    errorCode: errorCode ?? errorName ?? 'unknown_error',
    maskedWid,
    maskedUser,
    maskedEmail,
    attempt,
    ...(metadata ?? {}),
  });
}
