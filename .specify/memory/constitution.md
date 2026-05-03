# Kai Clinic App - Project Constitution

**Generated:** 2026-01-22  
**Project:** Kai Clinic App - AI-powered diagnostic platform for small businesses  
**Tech Stack:** Next.js 15, Payload CMS 3.70, TypeScript, shadcn/ui (slate theme)

---

## Core Principles

### UI/UX Standards

- **[MUST]** Use only default elements and components from shadcn/ui slate theme
  - **Rationale:** Consistency, maintainability, and avoiding custom component bloat
  - **Implementation:** All UI components must come from `@/components/ui` (shadcn/ui)
  - **Verification:** No custom styled components outside of shadcn/ui pattern
  - **Exception:** Business-specific composite components (e.g., DiagnosticForm) that compose shadcn primitives

- **[MUST]** Maintain shadcn/ui configuration standards
  - **Style:** `new-york` style variant
  - **Base color:** `slate` theme
  - **Icon library:** `lucide-react` only
  - **CSS variables:** Must use CSS variables (cssVariables: true)
  - **No prefix:** Component names without prefix (prefix: "")

- **[SHOULD]** Prefer server components over client components
  - **Default:** All components are server components unless interactivity required
  - **Client markers:** Only use `'use client'` when absolutely necessary (state, effects, event handlers)
  - **Performance:** Minimize JavaScript bundle sent to client

### TypeScript Standards

- **[MUST]** All code must enforce strict TypeScript type checking
  - **Rationale:** Prevent runtime errors, improve developer experience, ensure data integrity
  - **Compiler:** `strict: true` in tsconfig.json (non-negotiable)
  - **No any:** Explicitly forbidden except in exceptional cases with written justification
  - **Interfaces required:** All data structures must have defined interfaces or types

- **[MUST]** Interfaces and types must describe all data structures
  - **Agent payloads:** All AI agent input/output must be typed
  - **Tool parameters:** All function parameters must be typed
  - **API responses:** All API endpoint responses must be typed
  - **Form data:** All form data structures must be typed
  - **Database models:** Use Payload-generated types from `payload-types.ts`

- **[MUST]** The compiler must validate structure at build-time
  - **No runtime-only validation:** TypeScript must catch type errors before runtime
  - **Type generation:** Run `pnpm run generate:types` after any Payload schema changes
  - **Validation:** Run `tsc --noEmit` to verify type correctness
  - **CI/CD:** Type checking must pass in build pipeline

- **[SHOULD]** Prefer type inference where obvious
  - **Balance:** Explicit types for public APIs, inference for internal implementation
  - **Function returns:** Explicit return types for exported functions
  - **Constants:** Use `as const` for literal types

### Validation Standards

- **[MUST]** Keep schema/Zod validation to minimum required
  - **Rationale:** Avoid over-engineering, reduce maintenance burden, leverage TypeScript
  - **Principle:** TypeScript for compile-time safety, Zod only for runtime boundaries
  - **Use cases:** User input validation, API boundaries, external data sources
  - **Anti-pattern:** Duplicating TypeScript types with Zod schemas when not needed

- **[MUST]** Use Zod only at runtime boundaries
  - **User input:** Forms, query parameters, route params
  - **External APIs:** Third-party API responses, webhooks
  - **Database input:** User-submitted data before persistence
  - **NOT for:** Internal function parameters (use TypeScript types)

- **[SHOULD]** Derive TypeScript types from Zod schemas
  - **Pattern:** `export type DiagnosticInput = z.infer<typeof diagnosticInputSchema>`
  - **Single source of truth:** Schema is source, type is derived
  - **Benefit:** Automatic type and runtime validation sync

### AI SDK Standards

- **[MUST]** No custom tool implementations when SDK-provided tools exist
  - **Rationale:** Reduce maintenance, avoid bugs, leverage tested implementations
  - **SDK first:** Always check AI SDK (`ai` package) for existing functionality
  - **OpenAI SDK second:** Check `@ai-sdk/openai` for OpenAI-specific tools
  - **Custom only when:** No SDK equivalent exists and requirement is critical
  - **Documentation:** Custom tools must document why SDK alternative insufficient

- **[MUST]** Use AI SDK structured output with Zod schemas
  - **Pattern:** `generateObject({ schema: zodSchema })` for structured AI responses
  - **Type safety:** Zod schema validates AI output, TypeScript types ensure correctness
  - **No parsing:** Avoid manual JSON parsing when AI SDK provides structured output

- **[SHOULD]** Prefer AI SDK abstractions over raw API calls
  - **generateObject:** For structured data extraction
  - **generateText:** For text generation
  - **streamText:** For streaming responses
  - **Don't:** Use `fetch()` to call OpenAI API directly when SDK provides abstraction

---

## Architecture Principles

### Next.js App Router

- **[MUST]** Follow Next.js 15 App Router conventions
  - **Directory structure:** `app/(frontend)` and `app/(payload)` route groups
  - **Server actions:** Use server actions for mutations when appropriate
  - **Route handlers:** Use route handlers (`route.ts`) for API endpoints
  - **Metadata:** Use Next.js metadata API for SEO

- **[MUST]** Separate frontend and admin concerns
  - **Frontend routes:** `app/(frontend)/*` for public-facing pages
  - **Admin routes:** `app/(payload)/*` for Payload CMS admin
  - **API routes:** `app/api/*` for custom API endpoints

- **[SHOULD]** Leverage React Server Components
  - **Data fetching:** Fetch data in server components where possible
  - **Payload Local API:** Use Payload Local API directly in server components
  - **Avoid client-side fetching:** Minimize useEffect + fetch patterns

### Payload CMS Integration

- **[MUST]** Follow Payload CMS 3.x best practices (see AGENTS.md)
  - **Security:** Always use `overrideAccess: false` when passing `user` to Local API
  - **Transactions:** Always pass `req` to nested operations in hooks
  - **Type safety:** Use generated types from `payload-types.ts`
  - **Access control:** Implement proper RBAC using Payload's access control

- **[MUST]** Generate types after schema changes
  - **Command:** `pnpm run generate:types` after modifying collections
  - **Import maps:** `pnpm run generate:importmap` after adding components
  - **Verification:** Ensure no TypeScript errors after generation

- **[SHOULD]** Keep collections in separate files
  - **Location:** `src/collections/*.ts`
  - **Pattern:** One collection per file
  - **Naming:** PascalCase collection names (e.g., `Diagnostics.ts`)

### Dependency Injection

- **[SHOULD]** Follow Composition Root pattern
  - **Centralization:** Instantiate dependencies at application entry point
  - **No scattered initialization:** Avoid creating instances deep in call stack
  - **Config-driven:** Use environment variables for configuration

- **[SHOULD]** Prefer function parameters over global state
  - **Explicit dependencies:** Pass `payload`, `req` as parameters
  - **Testability:** Makes testing and mocking easier
  - **Clarity:** Dependencies are explicit, not hidden

---

## Quality Principles

### Code Quality

- **[MUST]** All code passes linting before commit
  - **Command:** `pnpm run lint` must exit with 0
  - **ESLint:** Next.js ESLint config with TypeScript support
  - **Fix automatically:** Use `pnpm run lint --fix` when possible
  - **Pre-commit:** Consider git hooks for automatic linting

- **[MUST]** All code passes type checking before commit
  - **Command:** `tsc --noEmit` must exit with 0
  - **No type errors:** Zero tolerance for type errors
  - **CI validation:** Type checking in CI/CD pipeline

- **[SHOULD]** Test coverage for critical paths
  - **Testing stack:** Vitest for unit/integration, Playwright for E2E
  - **Critical paths:** Diagnostic logic, form validation, API endpoints
  - **Target:** ≥70% coverage for business logic
  - **Command:** `pnpm run test` before major commits

### Security

- **[MUST]** Never commit secrets to version control
  - **Environment variables:** All secrets in `.env.local` (gitignored)
  - **Example file:** `.env.example` with placeholder values
  - **Required secrets:** PAYLOAD_SECRET, MONGODB_URL, BLOB_READ_WRITE_TOKEN, OPENAI_API_KEY

- **[MUST]** Validate all user input
  - **Forms:** Zod validation before submission
  - **API endpoints:** Validate request bodies with Zod
  - **Payload collections:** Use Payload's built-in validation

- **[MUST]** Follow Payload CMS security patterns
  - **Access control:** Enforce access control on all collections
  - **Authentication:** Use Payload's built-in auth system
  - **SQL injection:** Payload ORM protects against injection (no raw queries)

### Performance

- **[SHOULD]** Optimize images and assets
  - **Next.js Image:** Use `next/image` for all images
  - **Vercel Blob:** Store media in Vercel Blob storage
  - **Lazy loading:** Lazy load non-critical components

- **[SHOULD]** Minimize client-side JavaScript
  - **Server components:** Default to server components
  - **Code splitting:** Leverage Next.js automatic code splitting
  - **Bundle analysis:** Periodically check bundle size

---

## Technology Constraints

### Required Technologies

- **[MUST]** TypeScript (no JavaScript files)
  - **Extensions:** `.ts`, `.tsx` only
  - **Strictness:** `strict: true` in tsconfig.json
  - **Version:** TypeScript 5.7+

- **[MUST]** Next.js 15+ with App Router
  - **No Pages Router:** All routes in `app/` directory
  - **Version:** Next.js 15.4+

- **[MUST]** Payload CMS 3.70+ for content management
  - **Version:** Payload 3.70+
  - **Database adapter:** MongoDB via `@payloadcms/db-mongodb`

- **[MUST]** shadcn/ui for UI components
  - **Theme:** slate base color
  - **Style:** new-york variant
  - **Icons:** lucide-react

- **[MUST]** pnpm as package manager
  - **Commands:** Use `pnpm install`, `pnpm run`, etc.
  - **Lock file:** `pnpm-lock.yaml` is source of truth
  - **Version:** pnpm 10.27+

- **[MUST]** MongoDB for database
  - **Adapter:** `@payloadcms/db-mongodb`
  - **Connection:** Via MONGODB_URL environment variable
  - **Transactions:** Requires replica set for hooks

- **[MUST]** Vercel Blob for file storage
  - **Plugin:** `@payloadcms/storage-vercel-blob`
  - **Collections:** Media collection uses Blob storage

- **[MUST]** OpenAI via AI SDK
  - **SDK:** `ai` and `@ai-sdk/openai` packages
  - **Model:** GPT-5-mini for diagnostic agent (configurable)
  - **Structured output:** Use `generateObject` with Zod schemas

### Recommended Technologies

- **[SHOULD]** React Hook Form for form handling
  - **Integration:** With Zod via `@hookform/resolvers`
  - **Performance:** Uncontrolled components for better performance

- **[SHOULD]** Tailwind CSS for styling
  - **Version:** Tailwind CSS 4.1+
  - **Config:** `tailwind.config.ts`
  - **Utilities:** Use utility classes, avoid custom CSS when possible

- **[SHOULD]** Vitest for unit/integration testing
  - **Config:** `vitest.config.mts`
  - **Pattern:** Co-locate tests with source files or in `__tests__`

- **[SHOULD]** Playwright for E2E testing
  - **Config:** `playwright.config.ts`
  - **Location:** E2E tests in `tests/` directory

### Forbidden Technologies

- **[FORBIDDEN]** JavaScript files (use TypeScript)
  - **Why:** No type safety, violates TypeScript-first principle
  - **Exception:** Config files when TS not supported (rare)

- **[FORBIDDEN]** Custom UI component libraries
  - **Why:** Violates shadcn/ui-only principle
  - **Alternative:** Use shadcn/ui or compose from shadcn primitives

- **[FORBIDDEN]** Direct OpenAI API calls (use AI SDK)
  - **Why:** Violates "no custom tool implementations" principle
  - **Alternative:** Use AI SDK abstractions (`generateObject`, `generateText`, etc.)

- **[FORBIDDEN]** Custom routing verbs or SDK abstractions
  - **Why:** YAGNI, adds unnecessary complexity
  - **Alternative:** Use SDK-provided patterns

- **[FORBIDDEN]** `any` type without justification
  - **Why:** Defeats TypeScript type safety
  - **Exception:** Extremely rare cases with written justification in comments

---

## Development Process

### Git Workflow

- **[SHOULD]** Use conventional commit messages
  - **Format:** `type(scope): description`
  - **Types:** feat, fix, docs, style, refactor, test, chore
  - **Example:** `feat(diagnostic): add platform detection`

- **[SHOULD]** Keep commits atomic and focused
  - **One concern:** Each commit addresses one logical change
  - **Revertible:** Each commit should be independently revertible

### Code Review

- **[SHOULD]** Review all significant changes
  - **Checklist:** Constitution compliance, type safety, tests, documentation
  - **Focus:** Security, performance, maintainability

### Documentation

- **[MUST]** Document all Payload collections
  - **Comments:** JSDoc comments on collection configs
  - **README:** Update AGENTS.md when adding new patterns

- **[SHOULD]** Document complex business logic
  - **Where:** Inline comments for "why", not "what"
  - **AI agents:** Document agent prompts and reasoning approach

- **[SHOULD]** Maintain AGENTS.md
  - **Updates:** Add new patterns and gotchas as discovered
  - **Examples:** Include code examples for common tasks

---

## Quality Gates

### Before Commit

- [ ] TypeScript compilation passes (`tsc --noEmit`)
- [ ] Linting passes (`pnpm run lint`)
- [ ] All tests pass (`pnpm run test`)
- [ ] No console.log or debugging code
- [ ] No secrets or sensitive data

### Before Pull Request

- [ ] All commit checklist items pass
- [ ] Constitution compliance verified
- [ ] New code follows existing patterns
- [ ] Tests added for new functionality
- [ ] Documentation updated if needed

### Before Merge

- [ ] Code review approved
- [ ] CI/CD pipeline passes
- [ ] No merge conflicts
- [ ] Branch up to date with main

### Before Deploy

- [ ] All tests pass in production-like environment
- [ ] Environment variables configured
- [ ] Database migrations applied (if any)
- [ ] Monitoring and logging verified

---

## Constitution Enforcement

### Automated Checks

- **TypeScript compiler:** Enforces type safety at build time
- **ESLint:** Enforces code style and patterns
- **Vitest:** Validates functionality via tests
- **CI/CD:** Runs all checks on every push

### Manual Checks

- **Code review:** Human review of constitution compliance
- **Specification review:** Ensure specs don't violate principles
- **Plan review:** Ensure technical plans comply with constraints

### Violation Handling

1. **Identify violation:** Clearly state which principle violated
2. **Justify or fix:** Either fix violation or provide written justification
3. **Update constitution:** If justified, update constitution to reflect new reality
4. **Document exception:** If one-time exception, document in code comments

---

## Related Documentation

- **AGENTS.md:** Payload CMS development rules and patterns
- **README.md:** Project setup and getting started
- **package.json:** Dependencies and scripts
- **tsconfig.json:** TypeScript configuration
- **components.json:** shadcn/ui configuration

---

## Revision History

- **2026-01-22:** Initial constitution created
  - Core principles established
  - Technology constraints defined
  - Quality gates documented
