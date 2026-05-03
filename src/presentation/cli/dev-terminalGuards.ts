export function assertDevTerminalImportAllowed(): void {
  if (process.env.NODE_ENV === "production") {
    throw new Error("dev-terminal is dev-only and must not be imported in production.");
  }

  if (!process.env.MONGODB_CONNECTION_STRING) {
    throw new Error("MONGODB_CONNECTION_STRING environment variable is required");
  }
}
