import "dotenv/config";
import readline from "readline";
import { resolve } from "path";
import { fileURLToPath } from "url";
import chalk from "chalk";
import { MongoClient } from "mongodb";
import { UserProfileService } from "../../infrastructure/persistence/services/UserProfileService.js";
import { WhatsAppService } from "../../infrastructure/persistence/services/WhatsAppService.js";
import { CacheService } from "../../infrastructure/persistence/services/CacheService.js";
import { openai } from "../../agents/core/openai.js";
import { config } from '../../shared/config/config.js';
import { LocalMediaHarness } from './LocalMediaHarness.js';
import {
  startLangfuseTelemetry,
  flushLangfuseTelemetry,
} from "../../infrastructure/langfuse/telemetry.js";
import {
  getScenarioById,
  listScenarios,
  normalizeScenarioId,
  runScenarioWithService,
} from "./scenarios.js";
import { assertDevTerminalImportAllowed } from "./dev-terminalGuards.js";
import { DevSessionCollector, setActiveCollector } from "../../agents/utils/DevSessionCollector.js";
import { KYTE_COLORS } from "../../shared/utils/logging.js";
import {
  buildDevTerminalContext,
  DEV_TERMINAL_SKILL_AUTHORING_MODE,
} from "./devTerminalContext.js";

assertDevTerminalImportAllowed();

type TestUserLocale = "pt" | "es" | "en";

const TEST_USER_METADATA: Record<
  TestUserLocale,
  { locale: string; label: string; prefix: string; randomDigits: number }
> = {
  pt: { locale: "pt-BR", label: "Brazilian", prefix: "local_dev_pt_", randomDigits: 8 },
  es: { locale: "es-AR", label: "LatAm", prefix: "local_dev_es_", randomDigits: 8 },
  en: { locale: "en-US", label: "English", prefix: "local_dev_en_", randomDigits: 7 },
};

function generateRandomDigits(count: number): string {
  return Array.from({ length: count }, () =>
    Math.floor(Math.random() * 10)
  ).join("");
}

function generateTestUserId(locale: TestUserLocale): string {
  const metadata = TEST_USER_METADATA[locale];
  return `${metadata.prefix}${generateRandomDigits(metadata.randomDigits)}`;
}

const DEFAULT_LOCALE: TestUserLocale = "pt";
const USER_ID_FROM_ENV = process.env.DEV_TERMINAL_USER_ID;
const DEFAULT_USER_ID =
  USER_ID_FROM_ENV ??
  generateTestUserId(DEFAULT_LOCALE);
const CLEANUP_DB_NAME = process.env.KYTE_DATA_DBNAME ?? "kyte-ai";
const CLEANUP_PROFILE_COLLECTION =
  process.env.KYTE_DATA_COLLECTION ?? "UserProfile";
const CLEANUP_THREAD_COLLECTION =
  process.env.KYTE_THREAD_COLLECTION ?? "ConversationMessages";
const MEDIA_USAGE_MESSAGE =
  'Usage: media <file> [--mode=auto|vision|whisper|document] [--prompt="..."]';
const palette = {
  divider: chalk.hex(KYTE_COLORS.divider),
  accent: chalk.hex(KYTE_COLORS.accent),
  text: chalk.hex(KYTE_COLORS.text),
  warn: chalk.hex(KYTE_COLORS.warn),
  error: chalk.hex(KYTE_COLORS.error),
};

export class DevTerminal {
  private rl: readline.Interface;
  private whatsAppService!: WhatsAppService;
  private userProfileService!: UserProfileService;
  private currentUserId: string;
  private currentSessionId: string;
  private cache: CacheService;
  private mediaHarness: LocalMediaHarness;
  private readonly testUserIds: Set<string>;
  private shuttingDown: boolean;
  private collector: DevSessionCollector;

  constructor() {
    this.cache = new CacheService();
    this.currentUserId = DEFAULT_USER_ID;
    this.currentSessionId = `sess-${Date.now()}`;
    this.mediaHarness = new LocalMediaHarness(openai);
    this.testUserIds = new Set(
      USER_ID_FROM_ENV ? [] : [this.currentUserId]
    );
    this.shuttingDown = false;
    this.collector = new DevSessionCollector();
    setActiveCollector(this.collector);

    this.rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
  }

  static divider(
    width = 60,
    tone: (text: string) => string = palette.divider
  ): string {
    return tone("─".repeat(width));
  }

  static section(title: string): string {
    return palette.accent.bold(`\n${title}`);
  }

  static heading(title: string): string {
    return chalk
      .bgHex(KYTE_COLORS.accent)
      .hex(KYTE_COLORS.text)
      .bold(` ${title} `);
  }

  static bullet(label: string, value: string): string {
    const dot = palette.accent("•");
    const arrow = palette.divider("›");
    const labelText = palette.text.bold(label);
    return `${dot} ${labelText} ${arrow} ${value}`;
  }

  static success(text: string): string {
    return palette.accent(text);
  }

  static info(text: string): string {
    return palette.accent(text);
  }

  static text(text: string): string {
    return palette.text(text);
  }

  static warn(text: string): string {
    return palette.warn(text);
  }

  static error(text: string): string {
    return palette.error(text);
  }

  public async initialize(): Promise<void> {
    try {
      console.log(
        DevTerminal.section("🚀 Initializing Kyte AI Dev Terminal...")
      );
      console.log(DevTerminal.divider(60));

      startLangfuseTelemetry();

      if (openai)
        console.log(DevTerminal.success("✅ OpenAI client initialized"));

      console.log(
        DevTerminal.bullet(
          "Profile API",
          DevTerminal.text(
            `enabled=${config.featureFlags.useProfileApi ? "yes" : "no"} baseUrl=${config.conversationApi.baseUrl || "(empty)"}`
          )
        )
      );

      this.userProfileService = new UserProfileService();
      
      this.whatsAppService = new WhatsAppService(this.userProfileService);

      const ensuredSession = await this.ensureUserProvisioned(
        this.currentUserId,
        { refreshSession: true }
      );
      if (ensuredSession) {
        this.currentSessionId = ensuredSession;
      }

      console.log(
        DevTerminal.success("✅ All services initialized successfully")
      );
      console.log(DevTerminal.info("🎯 Ready for terminal interaction"));
      console.log(DevTerminal.divider(60));
    } catch (error) {
      console.error(
        DevTerminal.error("❌ Error initializing services:"),
        error as Error
      );
      process.exit(1);
    }
  }

  public async start(): Promise<void> {
    console.log(DevTerminal.heading("🤖 Kyte AI Dev Terminal"));
    console.log(DevTerminal.divider(60));
    console.log(
      DevTerminal.bullet(
        "Purpose:",
        DevTerminal.text("Talk directly to agents (no WhatsApp).")
      )
    );
    console.log(
      DevTerminal.bullet(
        "Services:",
        DevTerminal.text("MongoDB, OpenAI, cache.")
      )
    );
    console.log(
      DevTerminal.bullet(
        "Commands:",
        DevTerminal.text('Type "help" to list them all.')
      )
    );
    console.log(
      DevTerminal.bullet(
        "Exit:",
        DevTerminal.text('Type "quit" or press Ctrl+C.')
      )
    );
    console.log(
      DevTerminal.bullet(
        "Skill mode:",
        DevTerminal.text(
          DEV_TERMINAL_SKILL_AUTHORING_MODE
            ? "Operator skill-authoring smoke mode enabled."
            : "Operator skill-authoring smoke mode disabled."
        )
      )
    );

    this.showStatus();
    this.showHelp();

    try {
      await this.runLoop();
    } finally {
      await this.shutdown("terminal-exit");
    }
  }

  private async runLoop(): Promise<void> {
    while (true) {
      try {
        if (this.shuttingDown) {
          break;
        }

        const input = await this.prompt(palette.accent.bold("You: "));

        const trimmed = input.trim();
        if (!trimmed) continue;

        const [commandToken, ...commandArgs] = trimmed.split(/\s+/);
        const command = commandToken.toLowerCase();
        const remainder = commandArgs.join(" ").trim();

        if (command === "quit" || command === "exit") {
          console.log(DevTerminal.warn("\n👋 Goodbye!"));
          break;
        }

        if (command === "help") {
          this.showHelp();
          continue;
        }

        if (command === "status") {
          this.showStatus();
          continue;
        }

        if (command === "user") {
          await this.handleUserCommand(remainder);
          continue;
        }

        if (command === "clear") {
          console.clear();
          continue;
        }

        if (command === "media") {
          await this.handleMediaCommand(trimmed);
          continue;
        }

        if (command === "scenario") {
          await this.handleScenarioCommand(remainder);
          continue;
        }

        await this.processMessage(trimmed);
      } catch (error) {
        console.error(DevTerminal.error("\n❌ Error:"), error as Error);
      }
    }

    return;
  }

  private async processMessage(message: string): Promise<void> {
    try {
      console.log(DevTerminal.section("🔄 Processing message..."));
      const startTime = Date.now();
      this.collector.recordMessage('user', message);

      const sessionId = this.currentSessionId;
      const requestId = `dev-${Date.now()}`;
      const runContext = buildDevTerminalContext({
        userId: this.currentUserId,
        sessionId,
        requestId,
      });
      const response = await this.whatsAppService.processMessage(
        message,
        this.currentUserId,
        this.cache,
        requestId,
        undefined,
        { runContext }
      );

      const endTime = Date.now();
      this.collector.recordMessage('agent', response, endTime - startTime);

      console.log(DevTerminal.heading("🤖 Agent Response"));
      console.log(DevTerminal.divider(60));
      console.log(DevTerminal.text(response));
      console.log(DevTerminal.divider(60));
      console.log(
        DevTerminal.bullet(
          "⏱️  Response time:",
          DevTerminal.info(`${endTime - startTime}ms`)
        )
      );
      console.log(
        DevTerminal.bullet("🆔 Session ID:", DevTerminal.info(sessionId))
      );
      console.log(
        DevTerminal.bullet("🔎 Request ID:", DevTerminal.info(requestId))
      );
      console.log("");
    } catch (error) {
      this.collector.recordError('processMessage', error);
      console.error(
        DevTerminal.error("\n❌ Error processing message:"),
        error as Error
      );
    }
  }

  private async handleUserCommand(inlineCommand?: string): Promise<void> {
    if (typeof inlineCommand === "string" && inlineCommand.trim()) {
      await this.executeUserCommand(inlineCommand);
      return;
    }

    console.log(DevTerminal.section("👤 User Management"));
    console.log(
      DevTerminal.bullet("Active ID:", DevTerminal.info(this.currentUserId))
    );
    console.log(DevTerminal.text("\nCommands:"));
    console.log(
      DevTerminal.bullet(
        "user new",
        DevTerminal.text(
          "Create a test user for pt (Brazil), es (LatAm), or en (English)."
        )
      )
    );
    console.log(
      DevTerminal.bullet(
        "user <id>",
        DevTerminal.text("Switch to a specific user (keep session).")
      )
    );
    console.log(
      DevTerminal.bullet(
        "user info",
        DevTerminal.text("Show current user/session details.")
      )
    );

    const input = await this.prompt(palette.accent.bold("User command: "));
    await this.executeUserCommand(input);
  }

  private async executeUserCommand(rawCommand: string): Promise<void> {
    const trimmed = rawCommand.trim();

    if (!trimmed) {
      console.log(
        DevTerminal.warn("⚠️ No command entered. Try one of the options above.")
      );
      return;
    }

    const normalized = trimmed.replace(/\s+/g, " ").toLowerCase();

    if (normalized === "new" || normalized === "user new") {
      await this.handleTestUserProvisioning();
      return;
    }

    if (normalized === "info" || normalized === "user info") {
      console.log(DevTerminal.section("📊 User Info:"));
      console.log(
        DevTerminal.bullet("ID:", DevTerminal.info(this.currentUserId))
      );
      console.log(
        DevTerminal.bullet("Session:", DevTerminal.info(this.currentSessionId))
      );
      console.log(
        DevTerminal.bullet(
          "Skill mode:",
          DevTerminal.text(DEV_TERMINAL_SKILL_AUTHORING_MODE ? "enabled" : "disabled")
        )
      );
      console.log(
        DevTerminal.bullet(
          "Services:",
          DevTerminal.text("Live (OpenAI, Conversation/Memory APIs).")
        )
      );
      return;
    }

    const isExplicitUserCommand = normalized.startsWith("user ");
    const isBareUserId = !normalized.includes(" ") && normalized !== "user";

    if (isExplicitUserCommand || isBareUserId) {
      const id = isExplicitUserCommand
        ? trimmed.slice(trimmed.indexOf(" ") + 1).trim()
        : trimmed;
      if (!id) {
        console.log(
          DevTerminal.error('⚠️  Please provide a user ID after "user".')
        );
        return;
      }

      this.currentUserId = id;
      const ensuredSession = await this.ensureUserProvisioned(
        this.currentUserId
      );
      if (ensuredSession) this.currentSessionId = ensuredSession;
      console.log(
        DevTerminal.success(`✅ User ID set to: ${this.currentUserId}`)
      );
      return;
    }
    console.log(
      DevTerminal.warn(
        '⚠️ Unsupported user command. Try "user new", "user <id>", or "user info".'
      )
    );
  }

  private static readonly SUPPORTED_LOCALES: ReadonlySet<string> = new Set(["pt", "es", "en"]);

  private async handleTestUserProvisioning(): Promise<void> {
    const selection = await this.prompt(
      palette.accent.bold("Select locale for the test user (pt/es/en): ")
    );
    const normalized = selection.trim().toLowerCase();

    if (!DevTerminal.SUPPORTED_LOCALES.has(normalized)) {
      console.log(
        DevTerminal.info('⚠️ Please answer with "pt", "es", or "en".')
      );
      return;
    }
    const resolvedLocale = normalized as TestUserLocale;

    const testUser = TEST_USER_METADATA[resolvedLocale];
    this.currentUserId = generateTestUserId(resolvedLocale);
    this.testUserIds.add(this.currentUserId);
    const localeLabel = testUser.label;
    const localeCode = testUser.locale;

    try {
      await this.userProfileService.seedUserProfile(
        this.currentUserId,
        { locale: localeCode, active: true },
        this.cache
      );
    } catch (error) {
      console.warn(
        DevTerminal.warn(
          `⚠️ Failed to seed test profile ${this.currentUserId}: ${
            error instanceof Error ? error.message : String(error)
          }`
        )
      );
    }
    const ensuredSession = await this.ensureUserProvisioned(
      this.currentUserId,
      { refreshSession: true }
    );
    this.currentSessionId = ensuredSession ?? `sess-${Date.now()}`;
    console.log(
      DevTerminal.success(
        `✅ Provisioned ${localeLabel} test user: ${this.currentUserId}`
      )
    );
    console.log(
      DevTerminal.success(`✅ Active session: ${this.currentSessionId}`)
    );
  }

  private async cleanupTestUsers(): Promise<void> {
    const userIds = Array.from(this.testUserIds);
    if (userIds.length === 0) return;

    let client: MongoClient | null = null;
    try {
      const mongoUri = process.env.MONGODB_CONNECTION_STRING;
      if (!mongoUri) {
        throw new Error('MONGODB_CONNECTION_STRING env var is not set; cannot clean up test users.');
      }
      client = new MongoClient(mongoUri, {
        serverSelectionTimeoutMS: 5000,
      });
      await client.connect();

      const db = client.db(CLEANUP_DB_NAME);
      const profileCollection = db.collection(CLEANUP_PROFILE_COLLECTION);
      const messageCollection = db.collection(CLEANUP_THREAD_COLLECTION);

      const idSelector = { $in: userIds };
      const profileQuery = {
        $or: [
          { wid: idSelector },
          { uid: idSelector },
          { aid: idSelector },
          { userId: idSelector },
          { identities: idSelector },
        ],
      };

      const messageQuery = {
        $or: [
          { userId: idSelector },
          { wid: idSelector },
          { aid: idSelector },
          { uid: idSelector },
          { "metadata.userId": idSelector },
          { participants: idSelector },
          { phoneNumber: idSelector },
        ],
      };

      const [profileResult, messageResult] = await Promise.all([
        profileCollection.deleteMany(profileQuery),
        messageCollection.deleteMany(messageQuery),
      ]);

      const profileCount = profileResult.deletedCount;
      const messageCount = messageResult.deletedCount;
      if (profileCount > 0 || messageCount > 0) {
        console.log(
          DevTerminal.info(
            `🧹 Removed ${profileCount} test profiles and ${messageCount} conversation messages.`
          )
        );
      }
    } catch (error) {
      console.warn(
        DevTerminal.warn(
          `⚠️ Mongo cleanup failed: ${
            error instanceof Error ? error.message : String(error)
          }`
        )
      );
    } finally {
      if (client) {
        try {
          await client.close();
        } catch {
          /* ignore close errors */
        }
      }
    }
  }

  public async shutdown(reason: string): Promise<void> {
    if (this.shuttingDown) return;
    this.shuttingDown = true;
    try {
      const sessionDir = DevSessionCollector.makeSessionDir();
      console.log(this.collector.buildTerminalSummary(sessionDir));
      try {
        await this.collector.writeReports(sessionDir);
      } catch (err) {
        console.warn(DevTerminal.warn(
          `⚠️ Failed to write session reports: ${err instanceof Error ? err.message : String(err)}`
        ));
      }
      setActiveCollector(null);

      console.log(DevTerminal.info(`\n🔚 Cleaning up (${reason}).`));
      await Promise.all([
        this.cleanupTestUsers(),
        flushLangfuseTelemetry(),
      ]);
    } finally {
      try {
        this.rl.close();
      } catch {
        /* noop */
      }
    }
  }

  private async handleMediaCommand(raw: string): Promise<void> {
    console.log(DevTerminal.section("🧪 Local Media Test"));

    const argsSegment = raw.length > "media".length ? raw.slice("media".length).trim() : "";
    if (!argsSegment) {
      console.log(DevTerminal.info(MEDIA_USAGE_MESSAGE));
      return;
    }

    const tokens = this.splitArgs(argsSegment);
    if (tokens.length === 0) {
      console.log(DevTerminal.info(MEDIA_USAGE_MESSAGE));
      return;
    }

    const filePath = tokens[0];
    let prompt: string | undefined;
    let mode: "auto" | "vision" | "whisper" | "document" = "auto";

    try {
      const nextToken = (i: number): string | undefined => tokens[i + 1];

      for (let i = 1; i < tokens.length; i++) {
        const token = tokens[i];
        if (token.startsWith("--prompt=")) {
          prompt = token.slice(9);
        } else if (token === "--prompt") {
          const value = nextToken(i);
          if (value === undefined) {
            console.log(DevTerminal.info("⚠️ Missing value after --prompt; using default prompt."));
          } else {
            prompt = value;
            i++;
          }
        } else if (token.startsWith("--mode=")) {
          mode = this.normalizeMode(token.slice(7));
        } else if (token === "--mode") {
          const value = nextToken(i);
          if (value === undefined) {
            console.log(DevTerminal.info("⚠️ Missing value after --mode; falling back to auto."));
            mode = "auto";
          } else {
            mode = this.normalizeMode(value);
            i++;
          }
        } else {
          console.log(DevTerminal.info(`⚠️ Ignoring unknown option: ${token}`));
        }
      }

      const result = await this.mediaHarness.process(filePath, {
        mode,
        prompt,
      });

      console.log(DevTerminal.divider(60));
      console.log(
        DevTerminal.bullet(
          "File:",
          DevTerminal.text(
            `${result.meta.filename} (${this.formatBytes(result.meta.size)})`
          )
        )
      );
      console.log(
        DevTerminal.bullet("MIME:", DevTerminal.text(result.meta.mimeType))
      );
      console.log(DevTerminal.bullet("Mode:", DevTerminal.info(result.mode)));
      console.log(
        DevTerminal.bullet(
          "Prompt:",
          DevTerminal.text(result.promptUsed || "[none]")
        )
      );
      console.log(DevTerminal.heading("🧾 Extracted Text"));
      console.log(
        result.text
          ? DevTerminal.text(result.text)
          : DevTerminal.error("[Empty result]")
      );

      if (!result.text.trim()) {
        console.log(
          DevTerminal.info(
            "⚠️ Skipping agent handoff because no text was produced."
          )
        );
        return;
      }

      console.log(
        DevTerminal.info(
          "↪ Forwarding extracted text to agent for full processing..."
        )
      );
      await this.processMessage(
        `Media summary (${result.mode}):\n${result.text}`
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(
        DevTerminal.error("\n❌ Media processing failed:"),
        message
      );
    }
  }

  private handleScenarioList(): void {
    const summaries = listScenarios();
    console.log(DevTerminal.section("📋 Customer Experience Scenarios"));
    console.log(DevTerminal.divider(60));
    summaries.forEach((summary) => {
      console.log(
        DevTerminal.bullet(
          `${summary.id} (${summary.stepCount} passo${
            summary.stepCount > 1 ? "s" : ""
          })`,
          DevTerminal.text(summary.title)
        )
      );
      console.log(DevTerminal.text(`→ ${summary.description}`));
      console.log(DevTerminal.divider(60));
    });
  }

  private async handleScenarioCommand(inlineCommand?: string): Promise<void> {
    const trimmed = inlineCommand?.trim();
    if (!trimmed || trimmed === "list") {
      this.handleScenarioList();
      return;
    }

    const normalizedInput = trimmed.startsWith("run ")
      ? trimmed.slice(4).trim()
      : trimmed;
    const scenarioId = normalizeScenarioId(normalizedInput);

    if (!scenarioId) {
      console.log(
        DevTerminal.warn(
          '⚠️  Invalid scenario. Use "scenario list" to inspect options.'
        )
      );
      return;
    }

    const scenario = getScenarioById(scenarioId);
    if (!scenario) {
      console.log(
        DevTerminal.warn(
          `⚠️  Scenario ${scenarioId} not found. Run "scenario list" for ids.`
        )
      );
      return;
    }

    console.log(
      DevTerminal.heading(
        `🧪 Running ${scenario.id.toUpperCase()} – ${scenario.title}`
      )
    );
    console.log(DevTerminal.text(scenario.description));
    console.log(DevTerminal.divider(60));

    try {
      const result = await runScenarioWithService({
        service: this.whatsAppService,
        scenarioId,
        userId: this.currentUserId,
        cache: this.cache,
      });

      result.steps.forEach((stepResult, idx) => {
        console.log(
          DevTerminal.section(`Step ${idx + 1}: ${stepResult.step.label}`)
        );
        console.log(DevTerminal.text(`You: ${stepResult.step.customer}`));
        console.log(DevTerminal.text(`Agent: ${stepResult.actualResponse}`));
        console.log(
          DevTerminal.text(
            `Expected: ${stepResult.step.expected} (${stepResult.step.goal})`
          )
        );
        if (stepResult.validations.length > 0) {
          stepResult.validations.forEach((validation) => {
            console.log(
              DevTerminal.bullet(
                validation.passed ? "✅ Validation" : "⚠️ Validation",
                DevTerminal.text(
                  `${validation.rule} ${
                    validation.passed ? "matched" : "missing"
                  }`
                )
              )
            );
          });
        } else {
          console.log(
            DevTerminal.info("No validations configured for this step.")
          );
        }
        console.log(DevTerminal.divider(60));
      });

      console.log(
        DevTerminal.bullet(
          "Results:",
          DevTerminal.info(
            `${result.passedValidations}/${result.totalValidations} validations matched`
          )
        )
      );
      console.log("");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.log(
        DevTerminal.error(
          `Failed to run ${scenario.id}. ${message || "Unknown error."}`
        )
      );
    }
  }

  private showStatus(): void {
    const healthStatus = this.whatsAppService.getHealthStatus();
    const capabilities = Array.isArray(healthStatus.capabilities)
      ? healthStatus.capabilities.join(", ")
      : "None reported";

    console.log(DevTerminal.section("📊 System Status:"));
    console.log(DevTerminal.divider(60));
    console.log(
      DevTerminal.bullet(
        "Environment:",
        DevTerminal.text("Development (Terminal)")
      )
    );
    console.log(
      DevTerminal.bullet("User ID:", DevTerminal.info(this.currentUserId))
    );
    console.log(
      DevTerminal.bullet(
        "Skill mode:",
        DevTerminal.text(DEV_TERMINAL_SKILL_AUTHORING_MODE ? "enabled" : "disabled")
      )
    );
    console.log(
      DevTerminal.bullet(
        "WhatsApp Config:",
        healthStatus.config
          ? DevTerminal.success("Available")
          : DevTerminal.error("Not configured (bypassed)")
      )
    );
    console.log(
      DevTerminal.bullet(
        "Services:",
        DevTerminal.text("MongoDB, OpenAI, cache")
      )
    );
    console.log(
      DevTerminal.bullet(
        "Capabilities:",
        DevTerminal.text(capabilities || "None reported")
      )
    );
    console.log("");
  }

  private showHelp(): void {
    console.log(DevTerminal.section("📖 Available Commands:"));
    console.log(DevTerminal.divider(60));
    console.log(
      DevTerminal.bullet(
        "<message>",
        DevTerminal.text("Send message to agents.")
      )
    );
    console.log(
      DevTerminal.bullet(
        "media <file>",
        DevTerminal.text(
          "Process local media (add --mode/--prompt for custom runs)."
        )
      )
    );
    console.log(
      DevTerminal.bullet(
        "scenario [list|run <id>]",
        DevTerminal.text("Run scripted QA flows from PLANS §5.9.")
      )
    );
    console.log(
      DevTerminal.bullet("help", DevTerminal.text("Show this help panel."))
    );
    console.log(
      DevTerminal.bullet("status", DevTerminal.text("Show system status."))
    );
    console.log(
      DevTerminal.bullet(
        "user",
        DevTerminal.text("Manage user/session context.")
      )
    );
    console.log(
      DevTerminal.bullet("clear", DevTerminal.text("Clear terminal screen."))
    );
    console.log(
      DevTerminal.bullet("quit/exit", DevTerminal.text("Exit terminal."))
    );
    console.log("");
    console.log(DevTerminal.section("💡 Tips:"));
    console.log(DevTerminal.divider(60));
    console.log(
      DevTerminal.bullet(
        "Agents:",
        DevTerminal.text("All messages hit the same flows as WhatsApp.")
      )
    );
    console.log(
      DevTerminal.bullet(
        "Live Services:",
        DevTerminal.text("MongoDB, OpenAI, and cache stay active.")
      )
    );
    console.log(
      DevTerminal.bullet(
        "Safe Sandbox:",
        DevTerminal.text("WhatsApp transport is bypassed here.")
      )
    );
    console.log(
      DevTerminal.bullet(
        "Experiment:",
        DevTerminal.text('Use "user new" to create fresh contexts.')
      )
    );
    console.log(
      DevTerminal.bullet(
        "Media:",
        DevTerminal.text('Run "media <file>" to test Whisper/Vision parsing.')
      )
    );
    console.log("");
  }

  private prompt(question: string): Promise<string> {
    return new Promise((resolve) => {
      this.rl.question(question, resolve);
    });
  }

  private splitArgs(input: string): string[] {
    const tokens: string[] = [];
    let current = "";
    let quote: '"' | "'" | null = null;

    for (let i = 0; i < input.length; i++) {
      const char = input[i];

      if (quote) {
        if (char === "\\" && i + 1 < input.length) {
          current += input[i + 1];
          i++;
          continue;
        }
        if (char === quote) {
          quote = null;
          continue;
        }
        current += char;
        continue;
      }

      if (char === '"' || char === "'") {
        quote = char;
        continue;
      }

      if (char === " " || char === "\t") {
        if (current) {
          tokens.push(current);
          current = "";
        }
        continue;
      }

      current += char;
    }

    if (quote) throw new Error("Unterminated quote in arguments.");
    if (current) tokens.push(current);
    return tokens;
  }

  private static readonly VALID_MODES = new Set(["auto", "vision", "whisper", "document"]);

  private normalizeMode(
    value?: string
  ): "auto" | "vision" | "whisper" | "document" {
    if (!value) return "auto";
    const normalized = value.toLowerCase();
    if (DevTerminal.VALID_MODES.has(normalized)) {
      return normalized as "auto" | "vision" | "whisper" | "document";
    }
    throw new Error(`Unsupported mode: ${value}`);
  }

  private formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  private async ensureUserProvisioned(
    userId: string,
    opts?: { refreshSession?: boolean }
  ): Promise<string | undefined> {
    try {
      if (opts?.refreshSession) {
        return await this.userProfileService.ensureSessionId(userId, this.cache);
      }

      const profile = await this.userProfileService.getUserProfile(userId, this.cache);
      if (!profile) {
        return await this.userProfileService.ensureSessionId(userId, this.cache);
      }
      return undefined;
    } catch (error) {
      console.warn(
        DevTerminal.warn(
          `⚠️ Failed to verify user ${userId}: ${
            error instanceof Error ? error.message : String(error)
          }`
        )
      );
      return undefined;
    }
  }

}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  (async () => {
    try {
      if (config.tracingEnabled) {
        const mod: any = await import("@openai/agents-openai");
        if (typeof mod.setDefaultOpenAITracingExporter === "function") {
          mod.setDefaultOpenAITracingExporter();
          console.log(
            DevTerminal.success("🛰️  Agents tracing exporter enabled")
          );
        }
      }
    } catch {}
  })();

  const devTerminal = new DevTerminal();

  const handleSignal = (signal: NodeJS.Signals) => {
    console.log(DevTerminal.warn(`\n🛑 Received ${signal}, shutting down...`));
    void devTerminal.shutdown(signal).finally(() => process.exit(0));
  };

  process.once("SIGINT", handleSignal);
  process.once("SIGTERM", handleSignal);

  devTerminal
    .initialize()
    .then(() => {
      return devTerminal.start();
    })
    .then(() => {
      process.exit(0);
    })
    .catch((error) => {
      console.error(DevTerminal.error("❌ Fatal error:"), error as Error);
      process.exit(1);
    });
}
