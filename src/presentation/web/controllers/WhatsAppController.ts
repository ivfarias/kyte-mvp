import { FastifyRequest, FastifyReply } from "fastify";
import { waitUntil } from "@vercel/functions";
import { WhatsAppService } from "../../../infrastructure/persistence/services/WhatsAppService.js";
import { WhatsAppMessage } from "../../../shared/types/WhatsAppTypes.js";
import { whatsappControllerLogger } from "../../../shared/utils/logging.js";
import { CacheService } from "../../../infrastructure/persistence/services/CacheService.js";
import { config } from "../../../shared/config/config.js";
import { generateOperationalId } from "../../../shared/utils/id.js";
import { mapErrorFastify, HttpAppError } from "../../../shared/errors/errors.js";
import {
  startSpanObservation,
  updateObservation,
  endObservation,
} from "../../../infrastructure/langfuse/observability.js";
import { WhatsAppVerificationQuerySchema, WhatsAppWebhookSchema } from "./schemas/whatsappWebhook.js";

export class WhatsAppController {
  private wa: WhatsAppService;

  constructor(wa: WhatsAppService) {
    this.wa = wa;
  }

  async handleWebhookVerification(
    request: FastifyRequest,
    reply: FastifyReply
  ): Promise<void> {
    const parsedQuery = WhatsAppVerificationQuerySchema.safeParse(request.query);
    if (!parsedQuery.success) {
      if (process.env.NODE_ENV !== 'test') {
        whatsappControllerLogger.warn("Invalid webhook verification query payload", {
          issueCount: parsedQuery.error.issues.length,
        });
      }
      reply.status(400).send("Bad Request");
      return;
    }

    const query = parsedQuery.data;
    const mode = query["hub.mode"];
    const token = query["hub.verify_token"];
    const challenge = query["hub.challenge"];

    if (mode === "subscribe" && token === config.whatsapp.verifyToken) {
      reply.send(challenge);
    } else {
      reply.status(403).send("Forbidden");
    }
  }

  async handleIncomingMessage(
    request: FastifyRequest,
    reply: FastifyReply
  ): Promise<void> {
    const requestId = generateOperationalId('req');
    const startTime = Date.now();
    whatsappControllerLogger.systemHealth("Received webhook request", {
      operation: "handleIncomingMessage",
      requestId,
    });

    try {
      const parsed = WhatsAppWebhookSchema.safeParse(request.body);
      if (!parsed.success) {
        whatsappControllerLogger.warn(
          "Webhook body did not match expected shape",
          { requestId }
        );
        throw new HttpAppError(
          "BAD_WEBHOOK",
          "Invalid WhatsApp webhook payload",
          400,
          parsed.error.flatten()
        );
      }

      const body = parsed.data;
      const entries = Array.isArray(body.entry) ? body.entry.length : 0;
      const messagesFirstChange = Array.isArray(
        body.entry?.[0]?.changes?.[0]?.value?.messages
      )
        ? body.entry[0].changes[0].value.messages.length
        : 0;
      whatsappControllerLogger.debug("Webhook summary", {
        operation: "handleIncomingMessage",
        requestId,
        entries,
        messagesFirstChange,
      });

      const entry = body.entry?.[0];
      const changes = entry?.changes?.[0];
      const value = changes?.value;
      const messages: WhatsAppMessage[] = Array.isArray(value?.messages)
        ? (value.messages as WhatsAppMessage[])
        : [];

      if (messages.length === 0) {
        whatsappControllerLogger.debug("No messages found in webhook payload", {
          operation: "handleIncomingMessage",
          requestId,
        });
        const duration = Date.now() - startTime;
        whatsappControllerLogger.systemHealth("Webhook request accepted", {
          operation: "handleIncomingMessage",
          requestId,
          duration,
        });
        reply.send({ status: "accepted" });
        return;
      }

      const cache = CacheService.getInstance();
      let duplicateCount = 0;
      const messagesToProcess: WhatsAppMessage[] = [];

      for (const message of messages) {
        whatsappControllerLogger.userOperation(
          "processMessage",
          message.from,
          `Accepting webhook message ${message.id} (${message.type}) for async processing`,
          {
            messageId: message.id,
            messageType: message.type,
            requestId,
          }
        );

        if (message.id && cache.isProcessed(message.id)) {
          whatsappControllerLogger.info(
            "Duplicate webhook ignored (already processed)",
            { requestId, messageId: message.id }
          );
          duplicateCount += 1;
          continue;
        }

        // Mark as processed before any async pipeline starts so retries are deduped.
        if (message.id) {
          cache.markProcessed(message.id);
        }

        messagesToProcess.push(message);
      }

      const finalStatus: "accepted" | "duplicate" =
        messagesToProcess.length === 0 && duplicateCount > 0 ? "duplicate" : "accepted";

      for (const message of messagesToProcess) {
        this.scheduleBackgroundTask(
          () => this.enqueueMessageProcessing(message, cache, requestId),
          requestId,
          message.id
        );
      }

      const duration = Date.now() - startTime;
      whatsappControllerLogger.systemHealth("Webhook request accepted", {
        operation: "handleIncomingMessage",
        requestId,
        duration,
        acceptedCount: messagesToProcess.length,
        duplicateCount,
      });
      reply.send({ status: finalStatus });
    } catch (error) {
      const duration = Date.now() - startTime;
      whatsappControllerLogger.error(
        "Error processing incoming message",
        error as Error,
        {
          operation: "handleIncomingMessage",
          requestId,
          duration,
        }
      );
      return mapErrorFastify(reply, error);
    }
  }

  private enqueueMessageProcessing(
    message: WhatsAppMessage,
    cache: CacheService,
    requestId: string
  ): Promise<void> {
    return (async () => {
      const hasMedia = message.type !== "text";
      const captureMessageBodies = Boolean(config.langfuse?.captureMessageBodies);
      const ingressObservation = startSpanObservation("whatsapp_ingress", {
        input: captureMessageBodies
          ? { type: message.type, text: message.text?.body ?? "", hasMedia }
          : {
              messageId: message.id,
              type: message.type,
              hasMedia,
              redacted: true,
            },
        metadata: {
          messageId: message.id,
          channel: "whatsapp",
          hasMedia,
          requestId,
        },
      });

      try {
        const result = await this.wa.handleWebhookMessage(
          message,
          cache,
          requestId,
          ingressObservation
        );

        let sendFailed = false;
        if (!result.queued && result.answer && result.answer.trim()) {
          try {
            await this.wa.sendMessage(message.from, result.answer);
            whatsappControllerLogger.userOperation(
              "sendMessage",
              message.from,
              "AI response sent successfully",
              {
                messageId: message.id,
                answerLength: result.answer.length,
                requestId,
              }
            );
          } catch (sendError) {
            whatsappControllerLogger.error(
              "Error sending WhatsApp response",
              sendError as Error,
              {
                operation: "sendMessage",
                messageId: message.id,
                requestId,
              }
            );
            sendFailed = true;
          }
        }

        let deliveryStatus = "processed";
        if (sendFailed) deliveryStatus = "send-error";
        else if (result.queued) deliveryStatus = "queued";

        updateObservation(ingressObservation, {
          output: captureMessageBodies
            ? { answer: result.answer }
            : { answerLength: result.answer?.length ?? 0, redacted: true },
          metadata: {
            status: deliveryStatus,
            answerLength: result.answer?.length ?? 0,
          },
        });

        whatsappControllerLogger.debug("Message processed asynchronously", {
          operation: "enqueueMessageProcessing",
          messageId: message.id,
          queued: Boolean(result.queued),
          answerLength: result.answer?.length || 0,
          requestId,
        });
      } catch (error) {
        updateObservation(ingressObservation, {
          metadata: {
            status: "error",
            errorName: error instanceof Error ? error.name : "unknown",
          },
          output: { redacted: true },
        });
        whatsappControllerLogger.error(
          'Error processing queued WhatsApp message',
          error as Error,
          {
            requestId,
            messageId: message.id,
          }
        );
      } finally {
        endObservation(ingressObservation);
      }
    })();
  }

  private scheduleBackgroundTask(
    taskFactory: () => Promise<void>,
    requestId: string,
    messageId?: string
  ): void {
    const runGuardedTask = () =>
      Promise.resolve()
        .then(() => taskFactory())
        .catch((error) => {
          whatsappControllerLogger.error(
            'Background WhatsApp task failed',
            error as Error,
            {
              requestId,
              messageId,
            }
          );
        });

    // Prefer waitUntil in any Vercel runtime (Edge and Node serverless) so
    // background work remains attached to the invocation lifecycle after reply.
    // If waitUntil is unavailable/misconfigured, degrade to fire-and-forget.
    try {
      const guardedTask = runGuardedTask();
      waitUntil(guardedTask);
      return;
    } catch (error) {
      whatsappControllerLogger.warn('waitUntil failed; falling back', {
        requestId,
        messageId,
        hasEdgeRuntime: typeof (globalThis as any).EdgeRuntime !== 'undefined',
        error: error instanceof Error ? error.message : String(error),
      });
    }

    // Non-Vercel/local fallback: schedule on next tick so the reply path stays fast.
    if (typeof setImmediate === 'function') {
      setImmediate(() => void runGuardedTask());
    } else {
      void runGuardedTask();
    }
  }
}
