import { MongoClient, type Collection, type Document, type OptionalUnlessRequiredId } from 'mongodb';

import { config } from '../../../shared/config/config.js';
import type { HeartbeatRule } from '../../../shared/types/HeartbeatRule.js';
import { asString } from '../../../shared/utils/stringHelpers.js';

const HEARTBEAT_RULES_COLLECTION = 'heartbeat_rules';

type HeartbeatRuleDocument = HeartbeatRule & Document;

let cachedMongoClient: MongoClient | null = null;
let cachedMongoClientPromise: Promise<MongoClient> | null = null;
let ensureIndexPromise: Promise<void> | null = null;

async function getMongoClient(): Promise<MongoClient> {
  if (cachedMongoClient) return cachedMongoClient;
  if (cachedMongoClientPromise) return cachedMongoClientPromise;

  const client = new MongoClient(config.mongoUri, {
    maxPoolSize: 10,
    minPoolSize: 1,
    serverSelectionTimeoutMS: 5000,
  });

  cachedMongoClientPromise = client.connect().then(() => {
    cachedMongoClient = client;
    return client;
  });

  return cachedMongoClientPromise;
}

const HEARTBEAT_RULE_FIELDS = [
  'id', 'userId', 'trigger', 'schedule', 'timeZone', 'intervalMs',
  'eventName', 'condition', 'action', 'actionType', 'payload',
  'status', 'createdAt', 'lastFiredAt', 'nextFireAt',
] as const;

function pickRuleFields(source: Record<string, unknown>): HeartbeatRule {
  const result: Record<string, unknown> = {};
  for (const key of HEARTBEAT_RULE_FIELDS) {
    result[key] = source[key];
  }
  return result as unknown as HeartbeatRule;
}

function stripMongoMetadata(document: HeartbeatRuleDocument | null): HeartbeatRule | null {
  if (!document) return null;
  return pickRuleFields(document as unknown as Record<string, unknown>);
}

export type HeartbeatRuleUpdates = Partial<Omit<HeartbeatRule, 'id' | 'userId' | 'createdAt'>>;

export interface HeartbeatRuleRepositoryDeps {
  collectionFactory?: () => Promise<Collection<HeartbeatRuleDocument>>;
}

export class HeartbeatRuleRepository {
  constructor(private readonly deps: HeartbeatRuleRepositoryDeps = {}) {}

  private async getCollection(): Promise<Collection<HeartbeatRuleDocument>> {
    if (this.deps.collectionFactory) {
      return this.deps.collectionFactory();
    }

    const client = await getMongoClient();
    const db = client.db(config.dbName);
    const collection = db.collection<HeartbeatRuleDocument>(HEARTBEAT_RULES_COLLECTION);
    await this.ensureIndexes(collection);
    return collection;
  }

  private async ensureIndexes(collection: Collection<HeartbeatRuleDocument>): Promise<void> {
    if (this.deps.collectionFactory) return;
    if (!ensureIndexPromise) {
      ensureIndexPromise = collection
        .createIndex(
          { status: 1, nextFireAt: 1 },
          { sparse: true, background: true, name: 'status_nextFireAt_idx' }
        )
        .then(() => undefined);
    }
    await ensureIndexPromise;
  }

  async insert(rule: HeartbeatRule): Promise<HeartbeatRule> {
    const collection = await this.getCollection();
    const document = pickRuleFields(rule as unknown as Record<string, unknown>) as OptionalUnlessRequiredId<HeartbeatRuleDocument>;
    await collection.insertOne(document);
    return { ...rule };
  }

  async findDue(now: Date): Promise<HeartbeatRule[]> {
    const collection = await this.getCollection();
    const nowIso = now.toISOString();
    const due = await collection
      .find({
        status: 'active',
        nextFireAt: { $lte: nowIso },
      })
      .sort({ nextFireAt: 1 })
      .toArray();

    return due
      .map(stripMongoMetadata)
      .filter((rule): rule is HeartbeatRule => rule !== null);
  }

  async updateAfterFire(
    userId: string,
    id: string,
    lastFiredAt: string,
    nextFireAt?: string,
    status?: HeartbeatRule['status']
  ): Promise<void> {
    const collection = await this.getCollection();
    const $set: Record<string, unknown> = { lastFiredAt };

    if (status) {
      $set.status = status;
    }

    const normalizedNextFireAt = asString(nextFireAt);
    if (normalizedNextFireAt) {
      $set.nextFireAt = normalizedNextFireAt;
    }

    const update: Record<string, unknown> = { $set };
    if (!normalizedNextFireAt) {
      update.$unset = { nextFireAt: '' };
    }

    await collection.updateOne({ userId, id }, update as any);
  }

  async findByUserId(userId: string): Promise<HeartbeatRule[]> {
    const collection = await this.getCollection();
    const rules = await collection
      .find({ userId })
      .sort({ createdAt: 1 })
      .toArray();

    return rules
      .map(stripMongoMetadata)
      .filter((rule): rule is HeartbeatRule => rule !== null);
  }

  async delete(userId: string, id: string): Promise<boolean> {
    const collection = await this.getCollection();
    const result = await collection.deleteOne({ userId, id });
    return result.deletedCount > 0;
  }

  async update(userId: string, id: string, updates: HeartbeatRuleUpdates): Promise<HeartbeatRule | null> {
    const collection = await this.getCollection();
    const $set = { ...updates } as Record<string, unknown>;
    const $unset: Record<string, string> = {};

    for (const key of ['actionType', 'payload', 'nextFireAt', 'lastFiredAt'] as const) {
      if (key in updates && (updates as Record<string, unknown>)[key] === undefined) {
        delete $set[key];
        $unset[key] = '';
      }
    }

    const update: Record<string, unknown> = { $set };
    if (Object.keys($unset).length > 0) {
      update.$unset = $unset;
    }

    const updateResult = await collection.updateOne({ userId, id }, update as any);
    if (updateResult.matchedCount === 0) {
      return null;
    }

    const updated = await collection.findOne({ userId, id });
    return stripMongoMetadata(updated);
  }
}

export const heartbeatRuleRepository = new HeartbeatRuleRepository();

export function resetHeartbeatRuleRepositorySingletonForTests(): void {
  cachedMongoClient = null;
  cachedMongoClientPromise = null;
  ensureIndexPromise = null;
}
