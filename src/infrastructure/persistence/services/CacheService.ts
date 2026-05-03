import { UserProfile } from "../../../shared/types/UserProfile.js";
import { AgentInputItem } from '@openai/agents';
import { cacheLogger } from "../../../shared/utils/logging.js";
import { PROCESSED_TTL_MS } from "../../../shared/constants/cache.js";

export class CacheService {
  private cache: Map<string, any> = new Map();
  private locks: Map<string, string> = new Map();
  private static instance: CacheService;
  private maxEntries: number;
  private timers: Map<string, NodeJS.Timeout> = new Map();

  constructor(maxEntries: number = 10000) {
    cacheLogger.info('Initialized cache');
    this.maxEntries = Math.max(100, maxEntries);
  }

  static getInstance(): CacheService {
    if (!CacheService.instance) {
      CacheService.instance = new CacheService();
    }
    return CacheService.instance;
  }

  get<T>(key: string): T | undefined {
    return this.cache.get(key);
  }

  set<T>(key: string, value: T, ttl?: number): void {
    if (this.cache.size >= this.maxEntries && !this.cache.has(key)) {
      const first = this.cache.keys().next();
      if (!first.done) this.delete(first.value as string);
    }
    this.cache.set(key, value);
    this.scheduleExpiry(key, ttl);
  }

  acquireLock(key: string, ttlMs: number): string | null {
    if (this.locks.has(key)) return null;
    const token = `${key}:${Date.now()}:${Math.random().toString(36).slice(2)}`;
    this.locks.set(key, token);
    this.set(key, token, ttlMs);
    return token;
  }

  releaseLock(key: string, token: string): void {
    const current = this.locks.get(key);
    if (current !== token) return;
    this.delete(key);
  }

  has(key: string): boolean {
    return this.cache.has(key);
  }

  delete(key: string): void {
    this.clearTimer(key);
    this.locks.delete(key);
    this.cache.delete(key);
  }

  clear(): void {
    for (const key of this.timers.keys()) {
      this.clearTimer(key);
    }
    this.locks.clear();
    this.cache.clear();
  }

  getUserProfile(userId: string): UserProfile | undefined {
    return this.get<UserProfile>(`user-profile-${userId}`);
  }

  setUserProfile(userId: string, profile: UserProfile, ttl?: number): void {
    this.set(`user-profile-${userId}`, profile, ttl);
  }

  invalidateUserProfile(userId: string): void {
    this.delete(`user-profile-${userId}`);
  }

  getConversationThread(userId: string, sessionId: string | null): AgentInputItem[] | undefined {
    const key = `conversation-thread-${userId}-${sessionId ?? 'latest'}`;
    return this.get<AgentInputItem[]>(key);
  }

  setConversationThread(userId: string, sessionId: string | null, thread: AgentInputItem[], ttl?: number): void {
    const key = `conversation-thread-${userId}-${sessionId ?? 'latest'}`;
    this.set(key, thread, ttl);
  }

  isProcessed(messageId: string): boolean {
    return this.has(`processed:${messageId}`);
  }

  markProcessed(messageId: string, ttlMs: number = PROCESSED_TTL_MS): void {
    this.set(`processed:${messageId}`, true, ttlMs);
  }

  private scheduleExpiry(key: string, ttl?: number): void {
    this.clearTimer(key);
    if (!ttl || ttl <= 0) return;
    const handle = setTimeout(() => {
      this.delete(key);
    }, ttl);
    // Prevent the timer from keeping the event loop alive in long-running processes.
    if (typeof handle.unref === 'function') {
      handle.unref();
    }
    this.timers.set(key, handle);
  }

  private clearTimer(key: string): void {
    const timer = this.timers.get(key);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(key);
    }
  }
}
