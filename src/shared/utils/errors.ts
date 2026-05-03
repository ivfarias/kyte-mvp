import type { IdentityErrorMeta } from '../types/identity/Identity.js';

export class DomainAppError extends Error {
  public readonly code: string;
  public readonly meta?: Record<string, any>;

  constructor(message: string, code: string = 'APP_ERROR', meta?: Record<string, any>) {
    super(message);
    this.name = this.constructor.name;
    this.code = code;
    this.meta = meta;
    Error.captureStackTrace(this, this.constructor);
  }

  toJSON() {
    return {
      name: this.name,
      code: this.code,
      message: this.message,
      meta: this.meta,
      stack: this.stack,
    };
  }
}

export class IdentityError extends DomainAppError {
  constructor(message: string, meta?: IdentityErrorMeta) {
    super(message, 'IDENTITY_ERROR', meta);
  }

  get identifierType(): string | undefined { return this.meta?.identifierType; }
  get identifierValue(): string | undefined { return this.meta?.identifierValue; }
  get context(): string | undefined { return this.meta?.context; }
  get validationRule(): string | undefined { return this.meta?.validationRule; }
}

export class ValidationError extends DomainAppError {
  constructor(message: string, meta?: Record<string, any>) {
    super(message, 'VALIDATION_ERROR', meta);
  }
}

export class ConfigError extends DomainAppError {
  constructor(message: string, meta?: Record<string, any>) {
    super(message, 'CONFIG_ERROR', meta);
  }
}

export class ExternalApiError extends DomainAppError {
  constructor(message: string, meta?: Record<string, any>) {
    super(message, 'EXTERNAL_API_ERROR', meta);
  }
}
