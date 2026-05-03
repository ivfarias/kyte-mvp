function stripSandboxLinks(text: string): string {
  if (!text) return '';
  const withoutLinks = text.replace(/sandbox:\S+/g, '').replace(/[\t\r]+/g, '');
  return withoutLinks.replace(/\s+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function composeAssistantFinalMessage(original: string): string {
  return stripSandboxLinks(original);
}
