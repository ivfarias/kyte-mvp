export interface MemoryContractInput {
  facts: string;
}

export function buildMemoryContract(input: MemoryContractInput): string {
  // Facts-only: behavioral mandates have moved to the compiled contract's
  // directive sections (HEARTBEAT for read/write policy, AGENTS for onboarding).
  // The MEMORY section now carries only bounded continuity facts.
  //
  // Legacy callers may pass policy lines (read_policy=, write_policy=) mixed with
  // actual facts. Filter them out — they do not belong in the facts-only section.
  const raw = input.facts ?? '';
  const facts = raw
    .split('\n')
    .filter((line) => !line.startsWith('read_policy=') && !line.startsWith('write_policy='))
    .join('\n');

  return [
    '<facts>',
    facts,
    '</facts>',
  ].join('\n');
}
