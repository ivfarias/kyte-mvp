import { z } from 'zod';
import type { ZodTypeAny } from 'zod';

type JsonSchemaLike = Record<string, unknown>;

function isRecordLike(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function isZodSchema(schema: unknown): schema is ZodTypeAny {
  return Boolean(schema && typeof (schema as { safeParse?: unknown }).safeParse === 'function');
}

function isZodObject(schema: any): schema is z.ZodObject<any> {
  return schema && typeof schema === 'object' && 'shape' in schema;
}

export function findOptionalFields(schema: ZodTypeAny, path: string[] = []): string[] {
  const issues: string[] = [];

  if (isZodObject(schema)) {
    const shape = schema.shape;
    for (const [key, value] of Object.entries(shape)) {
      const currentPath = [...path, key];
      const fieldSchema = value as ZodTypeAny;
      
      if (fieldSchema instanceof z.ZodOptional) {
        const innerType = (fieldSchema as any)._def?.innerType as ZodTypeAny | undefined;
        if (innerType && !(innerType instanceof z.ZodNullable)) {
          issues.push(currentPath.join('.'));
        }
        
        if (innerType && isZodObject(innerType)) {
          issues.push(...findOptionalFields(innerType, currentPath));
        }
      } else if (isZodObject(fieldSchema)) {
        issues.push(...findOptionalFields(fieldSchema, currentPath));
      }
      
      if (fieldSchema instanceof z.ZodArray) {
        const elementType = (fieldSchema as any)._def?.element as ZodTypeAny | undefined;
        if (elementType && isZodObject(elementType)) {
          issues.push(...findOptionalFields(elementType, [...currentPath, '[]']));
        }
      }
    }
  }

  return issues;
}

export function validateToolSchema(
  schema: unknown,
  toolName: string
): {
  valid: boolean;
  issues: string[];
  recommendations: string[];
} {
  const optionalFields = isZodSchema(schema) ? findOptionalFields(schema) : [];
  const schemaCompatibilityIssues = findOpenAiSchemaCompatibilityIssues(schema);
  
  const issues: string[] = [];
  const recommendations: string[] = [];

  if (optionalFields.length > 0) {
    issues.push(
      `Tool '${toolName}' has ${optionalFields.length} field(s) using .optional() that should use .nullable() instead:`
    );
    optionalFields.forEach(field => {
      issues.push(`  - ${field}`);
      recommendations.push(
        `Change ${field} from .optional() to .nullable() to satisfy OpenAI's strict validator. ` +
        `Note: Fields will be required but can be null (caller must pass null if not available).`
      );
    });
  }

  if (schemaCompatibilityIssues.length > 0) {
    issues.push(
      `Tool '${toolName}' has ${schemaCompatibilityIssues.length} OpenAI schema compatibility issue(s):`
    );
    for (const issue of schemaCompatibilityIssues) {
      issues.push(`  - ${issue}`);
      recommendations.push(
        'Avoid z.record(...) and untyped passthrough objects in tool parameters. Prefer explicit object schemas or catchall with a concrete primitive type.'
      );
    }
  }

  return {
    valid: optionalFields.length === 0 && schemaCompatibilityIssues.length === 0,
    issues,
    recommendations,
  };
}

function findOpenAiSchemaCompatibilityIssues(schema: unknown): string[] {
  const issues: string[] = [];
  let jsonSchema: unknown = schema;

  if (isZodSchema(schema)) {
    try {
      jsonSchema = z.toJSONSchema(schema);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      issues.push(`Failed to generate JSON schema: ${message}`);
      return issues;
    }
  } else if (!jsonSchema || typeof jsonSchema !== 'object' || Array.isArray(jsonSchema)) {
    issues.push('Schema must be a Zod schema or JSON schema object');
    return issues;
  }

  const walk = (node: unknown, path: string): void => {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return;
    const schemaNode = node as JsonSchemaLike;

    if ('propertyNames' in schemaNode) {
      issues.push(`${path}.propertyNames is not supported by OpenAI tool schemas`);
    }

    if (schemaNode.type === 'object') {
      const properties = schemaNode.properties;
      const required = schemaNode.required;
      if (isRecordLike(properties)) {
        const propertyKeys = Object.keys(properties as JsonSchemaLike);
        const requiredKeys = Array.isArray(required)
          ? required.filter((value): value is string => typeof value === 'string')
          : [];

        const missingRequiredKeys = propertyKeys.filter((key) => !requiredKeys.includes(key));
        if (missingRequiredKeys.length > 0) {
          issues.push(
            `${path}.required must include every property key; missing: ${missingRequiredKeys.join(', ')}`
          );
        }
      }
    }

    if ('additionalProperties' in schemaNode) {
      const additional = schemaNode.additionalProperties;
      if (isRecordLike(additional)) {
        const additionalSchema = additional as Record<string, unknown>;
        if (Object.keys(additionalSchema).length > 0 && typeof additionalSchema.type !== 'string') {
          issues.push(`${path}.additionalProperties must include a concrete 'type'`);
        }
      }
    }

    const childKeys = ['items', 'not', 'if', 'then', 'else', 'additionalProperties'];
    for (const key of childKeys) {
      if (key in schemaNode) {
        walk(schemaNode[key], `${path}.${key}`);
      }
    }

    const listKeys = ['anyOf', 'oneOf', 'allOf', 'prefixItems'];
    for (const key of listKeys) {
      const value = schemaNode[key];
      if (Array.isArray(value)) {
        value.forEach((entry, index) => walk(entry, `${path}.${key}[${index}]`));
      }
    }

    if (isRecordLike(schemaNode.properties)) {
      for (const [key, value] of Object.entries(schemaNode.properties as Record<string, unknown>)) {
        walk(value, `${path}.properties.${key}`);
      }
    }
  };

  walk(jsonSchema, '$');
  return issues;
}

export function validateToolSchemas(
  schemas: Array<{ name: string; schema: unknown }>
): {
  allValid: boolean;
  results: Array<{ toolName: string; valid: boolean; issues: string[]; recommendations: string[] }>;
} {
  const results = schemas.map(({ name, schema }) => ({
    toolName: name,
    ...validateToolSchema(schema, name),
  }));

  return {
    allValid: results.every(r => r.valid),
    results,
  };
}
