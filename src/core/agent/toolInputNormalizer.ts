import { AgentToolDescriptor } from "./agentTypes";

export interface ToolInputNormalizationRequest {
  toolName: string;
  input: unknown;
  tools: AgentToolDescriptor[];
}

export class ToolInputNormalizationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ToolInputNormalizationError";
  }
}

export function normalizeToolInput(
  request: ToolInputNormalizationRequest,
): Record<string, unknown> {
  const tool = findToolDescriptor(request.tools, request.toolName);
  const parsed = parseToolInputValue(request.input);
  const objectInput = Array.isArray(parsed)
    ? wrapArrayInputForTool(request.toolName, parsed, tool)
    : parsed;

  if (!objectInput || typeof objectInput !== "object" || Array.isArray(objectInput)) {
    throw new ToolInputNormalizationError(
      `${request.toolName} input must be a JSON object.`,
    );
  }

  const normalized = repairEscapedTextValues(
    objectInput,
  ) as Record<string, unknown>;

  validateTopLevelObjectSchema(request.toolName, normalized, tool?.inputSchema);
  return normalized;
}

export function parsePossiblyEscapedJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    const repaired = repairInvalidEscapedAngleBrackets(value);

    if (repaired === value) {
      return undefined;
    }

    try {
      return JSON.parse(repaired);
    } catch {
      return undefined;
    }
  }
}

export function repairInvalidEscapedAngleBrackets(value: string): string {
  return value.replace(/\\(?=[<>])/g, "");
}

function parseToolInputValue(input: unknown): unknown {
  if (typeof input !== "string") {
    return input;
  }

  const parsed = parsePossiblyEscapedJson(input);

  if (parsed === undefined) {
    throw new ToolInputNormalizationError("Tool input string must contain JSON.");
  }

  return parsed;
}

function repairEscapedTextValues(value: unknown): unknown {
  if (typeof value === "string") {
    return repairInvalidEscapedAngleBrackets(value);
  }

  if (Array.isArray(value)) {
    return value.map(repairEscapedTextValues);
  }

  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [
        key,
        repairEscapedTextValues(item),
      ]),
    );
  }

  return value;
}

function wrapArrayInputForTool(
  toolName: string,
  input: unknown[],
  tool: AgentToolDescriptor | undefined,
): Record<string, unknown> {
  const arrayProperties = getTopLevelArraySchemaProperties(tool?.inputSchema);

  if (arrayProperties.length !== 1) {
    throw new ToolInputNormalizationError(
      `${toolName} received an array input, but its schema does not have exactly one top-level array property.`,
    );
  }

  return {
    [arrayProperties[0]]: input,
  };
}

function findToolDescriptor(
  tools: AgentToolDescriptor[],
  toolName: string,
): AgentToolDescriptor | undefined {
  const exact = tools.find((tool) => tool.name === toolName);

  if (exact) {
    return exact;
  }

  const matches = tools.filter((tool) => tool.name.split(".").at(-1) === toolName);

  return matches.length === 1 ? matches[0] : undefined;
}

function getTopLevelArraySchemaProperties(
  schema: Record<string, unknown> | undefined,
): string[] {
  const properties = getObject(schema?.properties);

  if (!properties) {
    return [];
  }

  return Object.entries(properties)
    .filter(([, propertySchema]) => getObject(propertySchema)?.type === "array")
    .map(([name]) => name);
}

function validateTopLevelObjectSchema(
  toolName: string,
  input: Record<string, unknown>,
  schema: Record<string, unknown> | undefined,
): void {
  if (!schema) {
    return;
  }

  const required = Array.isArray(schema.required)
    ? schema.required.filter((item): item is string => typeof item === "string")
    : [];
  const missing = required.filter((key) => input[key] === undefined);

  if (missing.length) {
    throw new ToolInputNormalizationError(
      `${toolName} input is missing required field(s): ${missing.join(", ")}.`,
    );
  }

  const properties = getObject(schema.properties);

  if (schema.additionalProperties === false && properties) {
    const allowed = new Set(Object.keys(properties));
    const extra = Object.keys(input).filter((key) => !allowed.has(key));

    if (extra.length) {
      throw new ToolInputNormalizationError(
        `${toolName} input has unsupported field(s): ${extra.join(", ")}.`,
      );
    }
  }

  if (properties) {
    for (const [key, value] of Object.entries(input)) {
      const propertySchema = getObject(properties[key]);

      if (propertySchema) {
        validateJsonValueType(toolName, key, value, propertySchema);
      }
    }
  }
}

function validateJsonValueType(
  toolName: string,
  key: string,
  value: unknown,
  schema: Record<string, unknown>,
): void {
  const type = schema.type;

  if (type === undefined || value === undefined) {
    return;
  }

  const valid =
    type === "array"
      ? Array.isArray(value)
      : type === "object"
        ? Boolean(value) && typeof value === "object" && !Array.isArray(value)
        : type === "string"
          ? typeof value === "string"
          : type === "number" || type === "integer"
            ? typeof value === "number" && Number.isFinite(value)
            : type === "boolean"
              ? typeof value === "boolean"
              : true;

  if (!valid) {
    throw new ToolInputNormalizationError(
      `${toolName} input field "${key}" must be ${String(type)}.`,
    );
  }
}

function getObject(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}
