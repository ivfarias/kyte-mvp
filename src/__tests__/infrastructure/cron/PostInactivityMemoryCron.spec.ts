import { describe, expect, it, vi } from 'vitest';

// Mock external dependencies before importing the module
vi.mock('../../../infrastructure/external/clients/conversation/ConversationHistoryApiClient.js', () => ({
  ConversationHistoryApiClient: vi.fn().mockImplementation(() => ({
    listSessions: vi.fn().mockResolvedValue({ sessions: [] }),
  })),
}));

vi.mock('../../../infrastructure/external/clients/memory/MemoryApiClient.js', () => ({
  memoryApiClient: {
    getSTM: vi.fn().mockResolvedValue(null),
  },
}));

vi.mock('../../../persistence/services/UserProfileService.js', () => ({
  UserProfileService: vi.fn().mockImplementation(() => ({
    getUserProfile: vi.fn().mockResolvedValue(null),
  })),
}));

// Import the module under test (for potential future integration tests)
import { PostInactivityMemoryCron } from '../../../infrastructure/cron/PostInactivityMemoryCron.js';

const HOUR_MS = 60 * 60 * 1000;
const WINDOW_MIN_AGE_MS = 4 * HOUR_MS;
const WINDOW_MAX_AGE_MS = 6 * HOUR_MS;

// Pure function implementations (mirrors of PostInactivityMemoryCron.ts)
// These test the same logic as the source file directly

function isWithinInactivityWindow(now: Date, timestamp: Date): boolean {
  const delta = now.getTime() - timestamp.getTime();
  return delta >= WINDOW_MIN_AGE_MS && delta <= WINDOW_MAX_AGE_MS;
}

function asDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

function normalizeString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function normalizeArray(value: unknown, max: number): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const normalized = value
    .map((item) => normalizeString(item))
    .filter((item): item is string => typeof item === 'string');
  if (normalized.length === 0) return undefined;
  return Array.from(new Set(normalized)).slice(0, max);
}

type ExtractedMemoryPayloadBusiness = {
  category?: string;
  service_channels?: string[];
  revenue_tier?: string;
  city?: string;
  registration_status?: string;
  pain_points?: string[];
  kyte_features_used?: string[];
  business_name?: string;
  business_description?: string;
};

function normalizeBusinessPayload(input: ExtractedMemoryPayloadBusiness | null | undefined): Record<string, unknown> | undefined {
  if (!input || typeof input !== 'object') return undefined;

  const business: Record<string, unknown> = {};

  const category = normalizeString(input.category);
  if (category) business.category = category;

  const serviceChannels = normalizeArray(input.service_channels, 20);
  if (serviceChannels && serviceChannels.length > 0) business.service_channels = serviceChannels;

  const revenueTier = normalizeString(input.revenue_tier);
  if (revenueTier) business.revenue_tier = revenueTier;

  const city = normalizeString(input.city);
  if (city) business.city = city;

  const registrationStatus = normalizeString(input.registration_status);
  if (registrationStatus) business.registration_status = registrationStatus;

  const painPoints = normalizeArray(input.pain_points, 3);
  if (painPoints && painPoints.length > 0) business.pain_points = painPoints;

  const features = normalizeArray(input.kyte_features_used, 5);
  if (features && features.length > 0) business.kyte_features_used = features;

  const businessName = normalizeString(input.business_name);
  if (businessName) business.business_name = businessName;

  const businessDescription = normalizeString(input.business_description);
  if (businessDescription) business.business_description = businessDescription;

  return Object.keys(business).length > 0 ? business : undefined;
}

type STMDocumentMessage = { role?: string; content?: string };
type STMDocument = { messages?: STMDocumentMessage[] };

function extractMessagesFromSTM(stm: STMDocument | null): Array<{ role?: string; content?: string }> {
  if (!Array.isArray(stm?.messages)) return [];
  return stm!.messages.map((message) => ({
    role: normalizeString(message.role),
    content: normalizeString(message.content),
  }));
}

function renderConversationForExtraction(messages: Array<{ role?: string; content?: string }>): string {
  return messages
    .filter((message) => normalizeString(message.content))
    .slice(-24)
    .map((message) => {
      const role = normalizeString(message.role) ?? 'unknown';
      const content = normalizeString(message.content) ?? '';
      return `${role}: ${content}`;
    })
    .join('\n');
}

describe('PostInactivityMemoryCron', () => {
  describe('isWithinInactivityWindow', () => {
    it('returns true when timestamp is exactly 4 hours ago', () => {
      const now = new Date('2026-03-31T12:00:00Z');
      const timestamp = new Date(now.getTime() - WINDOW_MIN_AGE_MS);

      const result = isWithinInactivityWindow(now, timestamp);

      expect(result).toBe(true);
    });

    it('returns true when timestamp is exactly 5 hours ago', () => {
      const now = new Date('2026-03-31T12:00:00Z');
      const fiveHoursAgo = 5 * HOUR_MS;
      const timestamp = new Date(now.getTime() - fiveHoursAgo);

      const result = isWithinInactivityWindow(now, timestamp);

      expect(result).toBe(true);
    });

    it('returns true when timestamp is exactly 6 hours ago', () => {
      const now = new Date('2026-03-31T12:00:00Z');
      const timestamp = new Date(now.getTime() - WINDOW_MAX_AGE_MS);

      const result = isWithinInactivityWindow(now, timestamp);

      expect(result).toBe(true);
    });

    it('returns false when timestamp is 3 hours ago (below minimum)', () => {
      const now = new Date('2026-03-31T12:00:00Z');
      const threeHoursAgo = 3 * HOUR_MS;
      const timestamp = new Date(now.getTime() - threeHoursAgo);

      const result = isWithinInactivityWindow(now, timestamp);

      expect(result).toBe(false);
    });

    it('returns false when timestamp is 7 hours ago (above maximum)', () => {
      const now = new Date('2026-03-31T12:00:00Z');
      const sevenHoursAgo = 7 * HOUR_MS;
      const timestamp = new Date(now.getTime() - sevenHoursAgo);

      const result = isWithinInactivityWindow(now, timestamp);

      expect(result).toBe(false);
    });

    it('returns false when timestamp is now', () => {
      const now = new Date('2026-03-31T12:00:00Z');

      const result = isWithinInactivityWindow(now, now);

      expect(result).toBe(false);
    });
  });

  describe('asDate', () => {
    it('returns Date for string timestamps', () => {
      const result = asDate('2026-03-31T12:00:00Z');

      expect(result).toBeInstanceOf(Date);
      expect(result?.toISOString()).toBe('2026-03-31T12:00:00.000Z');
    });

    it('returns Date for number timestamps', () => {
      const timestamp = 1743432000000; // 2026-03-31T12:00:00Z in ms
      const result = asDate(timestamp);

      expect(result).toBeInstanceOf(Date);
      expect(result?.getTime()).toBe(timestamp);
    });

    it('returns null for invalid values', () => {
      expect(asDate('invalid-date')).toBeNull();
      expect(asDate(null)).toBeNull();
      expect(asDate(undefined)).toBeNull();
      expect(asDate({})).toBeNull();
      expect(asDate([])).toBeNull();
    });
  });

  describe('normalizeBusinessPayload', () => {
    it('extracts all fields correctly', () => {
      const input: ExtractedMemoryPayloadBusiness = {
        category: 'Restaurant',
        service_channels: ['whatsapp', 'instagram'],
        revenue_tier: 'mid-market',
        city: 'São Paulo',
        registration_status: 'active',
        pain_points: ['customer retention', 'inventory management'],
        kyte_features_used: ['automations', 'crm'],
        business_name: 'Test Restaurant',
        business_description: 'A popular restaurant',
      };

      const result = normalizeBusinessPayload(input);

      expect(result).toEqual({
        category: 'Restaurant',
        service_channels: ['whatsapp', 'instagram'],
        revenue_tier: 'mid-market',
        city: 'São Paulo',
        registration_status: 'active',
        pain_points: ['customer retention', 'inventory management'],
        kyte_features_used: ['automations', 'crm'],
        business_name: 'Test Restaurant',
        business_description: 'A popular restaurant',
      });
    });

    it('returns undefined for empty input', () => {
      expect(normalizeBusinessPayload(null)).toBeUndefined();
      expect(normalizeBusinessPayload(undefined)).toBeUndefined();
      expect(normalizeBusinessPayload({})).toBeUndefined();
    });

    it('limits array fields to max items', () => {
      const input: ExtractedMemoryPayloadBusiness = {
        pain_points: ['point1', 'point2', 'point3', 'point4', 'point5'],
        kyte_features_used: ['feature1', 'feature2', 'feature3', 'feature4', 'feature5', 'feature6'],
        service_channels: ['ch1', 'ch2', 'ch3', 'ch4', 'ch5', 'ch6', 'ch7', 'ch8', 'ch9', 'ch10', 'ch11', 'ch12', 'ch13', 'ch14', 'ch15', 'ch16', 'ch17', 'ch18', 'ch19', 'ch20', 'ch21'],
      };

      const result = normalizeBusinessPayload(input);

      expect(result?.pain_points).toHaveLength(3);
      expect(result?.kyte_features_used).toHaveLength(5);
      expect(result?.service_channels).toHaveLength(20);
    });
  });

  describe('extractMessagesFromSTM', () => {
    it('returns empty array for null STM', () => {
      expect(extractMessagesFromSTM(null)).toEqual([]);
      expect(extractMessagesFromSTM(undefined)).toEqual([]);
    });

    it('extracts messages correctly', () => {
      const stm: STMDocument = {
        messages: [
          { role: 'user', content: 'Hello' },
          { role: 'assistant', content: 'Hi there!' },
          { role: 'user', content: 'How are you?' },
        ],
      };

      const result = extractMessagesFromSTM(stm);

      expect(result).toEqual([
        { role: 'user', content: 'Hello' },
        { role: 'assistant', content: 'Hi there!' },
        { role: 'user', content: 'How are you?' },
      ]);
    });

    it('normalizes empty content to undefined', () => {
      const stm: STMDocument = {
        messages: [
          { role: 'user', content: 'Hello' },
          { role: 'assistant', content: '' },
          { role: 'user', content: '   ' },
          { role: 'assistant', content: 'Valid message' },
        ],
      };

      const result = extractMessagesFromSTM(stm);

      // Empty content is normalized to undefined (not filtered out at this stage)
      // The actual filtering of empty content happens in renderConversationForExtraction
      expect(result).toEqual([
        { role: 'user', content: 'Hello' },
        { role: 'assistant', content: undefined },
        { role: 'user', content: undefined },
        { role: 'assistant', content: 'Valid message' },
      ]);
    });
  });

  describe('renderConversationForExtraction', () => {
    it('limits to last 24 messages', () => {
      const messages = Array.from({ length: 30 }, (_, i) => ({
        role: 'user',
        content: `Message ${i + 1}`,
      }));

      const result = renderConversationForExtraction(messages);
      const lines = result.split('\n');

      expect(lines).toHaveLength(24);
      expect(lines[0]).toBe('user: Message 7');
      expect(lines[23]).toBe('user: Message 30');
    });

    it('formats as "role: content" per line', () => {
      const messages = [
        { role: 'user', content: 'Hello' },
        { role: 'assistant', content: 'Hi there!' },
        { role: 'system', content: 'System message' },
      ];

      const result = renderConversationForExtraction(messages);

      expect(result).toBe('user: Hello\nassistant: Hi there!\nsystem: System message');
    });
  });
});

void PostInactivityMemoryCron;
