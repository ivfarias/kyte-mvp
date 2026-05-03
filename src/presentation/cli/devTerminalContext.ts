import {
  SKILL_MANAGEMENT_DEV_MODE_FLAG,
  type AppRunContext,
} from "../../shared/types/AppRunContext.js";

export const DEV_TERMINAL_SKILL_AUTHORING_MODE =
  process.env.DEV_TERMINAL_SKILL_AUTHORING === "1";

type DevTerminalContextInput = {
  userId: string;
  skillAuthoring?: boolean;
} & Partial<
  Pick<
    AppRunContext,
    | "aid"
    | "uid"
    | "wid"
    | "sessionId"
    | "requestId"
    | "preferences"
    | "flags"
    | "metadata"
  >
>;

function toOptionalString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

function filterDefined(entries: Record<string, string | undefined>): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(entries)) {
    if (value !== undefined) result[key] = value;
  }
  return result;
}

export function buildDevTerminalContext(
  input: DevTerminalContextInput
): Partial<AppRunContext> {
  const userId = String(input.userId ?? "").trim();
  const aid = toOptionalString(input.aid);
  const uid = toOptionalString(input.uid);
  const wid = toOptionalString(input.wid);
  const sessionId = toOptionalString(input.sessionId);
  const requestId = toOptionalString(input.requestId);
  const skillAuthoringEnabled =
    input.skillAuthoring ?? DEV_TERMINAL_SKILL_AUTHORING_MODE;
  const flags = {
    ...(input.flags ?? {}),
    ...(skillAuthoringEnabled ? { [SKILL_MANAGEMENT_DEV_MODE_FLAG]: true } : {}),
  };

  return {
    userId,
    wid: wid ?? userId,
    ...filterDefined({ aid, uid, sessionId, requestId }),
    ...(input.preferences ? { preferences: { ...input.preferences } } : {}),
    ...(Object.keys(flags).length > 0 ? { flags } : {}),
    ...(input.metadata ? { metadata: { ...input.metadata } } : {}),
  };
}
