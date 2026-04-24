/**
 * ts-schema-docs — Convert JSON Schema into structured documentation.
 *
 * Supports JSON Schema draft-07 through 2020-12.
 * Zero runtime dependencies.
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Supported JSON Schema drafts. */
export type SchemaDraft = 'draft-07' | '2019-09' | '2020-12';

/** Output format for the rendered documentation. */
export type OutputFormat = 'ast' | 'markdown' | 'html';

/** Represents a single documented property. */
export interface PropertyDoc {
  /** Property name (or key in additionalProperties pattern). */
  name: string;
  /** Resolved type string (e.g. "string", "number | null", "array"). */
  type: string;
  /** Human-readable description. */
  description: string;
  /** Default value, if specified. */
  defaultValue?: unknown;
  /** Whether the property is required. */
  required: boolean;
  /** Whether the property is read-only. */
  readOnly: boolean;
  /** Whether the property is write-only. */
  writeOnly: boolean;
  /** Allowed enum values, if any. */
  enumValues?: unknown[];
  /** Validation constraints (min, max, pattern, etc.). */
  constraints: Record<string, unknown>;
  /** Nested properties (for objects). */
  children?: PropertyDoc[];
  /** Items documentation (for arrays). */
  items?: PropertyDoc | null;
  /** Examples from the schema. */
  examples?: unknown[];
}

/** Root documentation node for a schema. */
export interface SchemaDocumentation {
  /** Title of the schema. */
  title: string;
  /** Description of the schema. */
  description: string;
  /** Detected or explicitly declared draft version. */
  draft: SchemaDraft;
  /** The documented top-level properties. */
  properties: PropertyDoc[];
  /** All `$ref`-resolved definitions keyed by name. */
  definitions: Record<string, PropertyDoc[]>;
  /** The original schema (sanitised copy). */
  schema: Record<string, unknown>;
}

/** Options for generating documentation. */
export interface GenerateOptions {
  /** Output format (default: 'ast'). */
  format?: OutputFormat;
  /** Base header level for markdown/HTML output (default: 2). */
  headerLevel?: number;
  /** Whether to include examples in output (default: true). */
  includeExamples?: boolean;
  /** Custom draft override. */
  draft?: SchemaDraft;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const KNOWN_DIALECT_PREFIXES: Record<string, SchemaDraft> = {
  'http://json-schema.org/draft-07/schema': 'draft-07',
  'http://json-schema.org/draft/2019-09/schema': '2019-09',
  'https://json-schema.org/draft/2020-12/schema': '2020-12',
};

/** Detect the JSON Schema draft from `$schema`. */
export function detectDraft(schema: Record<string, unknown>): SchemaDraft {
  const $schema = schema.$schema;
  if (typeof $schema === 'string') {
    for (const [prefix, draft] of Object.entries(KNOWN_DIALECT_PREFIXES)) {
      if ($schema.startsWith(prefix)) return draft;
    }
  }
  return 'draft-07'; // safe default
}

/** Resolve a type string from a sub-schema. */
function resolveType(sub: unknown): string {
  if (sub === null || sub === undefined) return 'any';
  if (typeof sub !== 'object' || Array.isArray(sub)) return 'any';
  const s = sub as Record<string, unknown>;

  // $ref
  if (typeof s.$ref === 'string') {
    const parts = s.$ref.split('/');
    return parts[parts.length - 1] || s.$ref;
  }

  // enum without type → literal union
  if (Array.isArray(s.enum) && !('type' in s)) {
    return s.enum.map((v: unknown) => JSON.stringify(v)).join(' | ');
  }

  // explicit type
  const t = s.type;
  if (Array.isArray(t)) return t.join(' | ');
  if (typeof t === 'string') {
    if (t === 'array' && s.items) {
      const itemType = resolveType(s.items);
      return `array<${itemType}>`;
    }
    return t;
  }

  // infer from keywords
  if (s.properties || s.additionalProperties !== undefined) return 'object';
  if (s.items) return 'array';
  if ('minimum' in s || 'maximum' in s || 'exclusiveMinimum' in s || 'exclusiveMaximum' in s || 'multipleOf' in s) return 'number';
  if ('minLength' in s || 'maxLength' in s || 'pattern' in s || 'format' in s) return 'string';
  if ('minItems' in s || 'maxItems' in s || 'uniqueItems' in s) return 'array';
  return 'any';
}

/** Extract validation constraints from a sub-schema. */
function extractConstraints(sub: Record<string, unknown>): Record<string, unknown> {
  const keys = [
    'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf',
    'minLength', 'maxLength', 'pattern', 'format',
    'minItems', 'maxItems', 'uniqueItems',
    'minProperties', 'maxProperties',
    'patternProperties', 'additionalProperties',
    'contentEncoding', 'contentMediaType',
  ];
  const out: Record<string, unknown> = {};
  for (const k of keys) {
    if (k in sub) out[k] = sub[k];
  }
  return out;
}

/** Build a PropertyDoc from a single property sub-schema. */
function buildPropertyDoc(
  name: string,
  sub: unknown,
  required: boolean,
  options: GenerateOptions,
  defs: Record<string, PropertyDoc[]>,
): PropertyDoc {
  if (sub === null || sub === undefined) {
    return { name, type: 'any', description: '', required, readOnly: false, writeOnly: false, constraints: {} };
  }
  const s = (typeof sub === 'object' && !Array.isArray(sub)) ? sub as Record<string, unknown> : {};

  const doc: PropertyDoc = {
    name,
    type: resolveType(s),
    description: typeof s.description === 'string' ? s.description : '',
    required,
    readOnly: typeof s.readOnly === 'boolean' ? s.readOnly : false,
    writeOnly: typeof s.writeOnly === 'boolean' ? s.writeOnly : false,
    constraints: extractConstraints(s),
  };

  if ('default' in s) doc.defaultValue = s.default;
  if (Array.isArray(s.enum)) doc.enumValues = s.enum;
  if (options.includeExamples !== false && Array.isArray(s.examples)) doc.examples = s.examples;

  // nested object children
  if (s.properties && typeof s.properties === 'object' && !Array.isArray(s.properties)) {
    const reqSet = new Set(Array.isArray(s.required) ? s.required as string[] : []);
    doc.children = Object.entries(s.properties).map(([k, v]) =>
      buildPropertyDoc(k, v, reqSet.has(k), options, defs),
    );
  }

  // array items
  if (s.items && typeof s.items === 'object') {
    doc.items = buildPropertyDoc('items', s.items, false, options, defs);
  }

  // resolve $ref into definitions
  if (typeof s.$ref === 'string') {
    const refName = s.$ref.split('/').pop() || s.$ref;
    if (!(refName in defs)) {
      defs[refName] = []; // placeholder to prevent cycles
    }
  }

  return doc;
}

// ---------------------------------------------------------------------------
// Core: generate documentation
// ---------------------------------------------------------------------------

/**
 * Generate structured documentation from a JSON Schema object.
 *
 * @param schema - A valid JSON Schema object.
 * @param options - Generation options.
 * @returns A `SchemaDocumentation` AST node.
 */
export function generateDocs(
  schema: Record<string, unknown>,
  options: GenerateOptions = {},
): SchemaDocumentation {
  const draft = options.draft ?? detectDraft(schema);
  const defs: Record<string, PropertyDoc[]> = {};

  // collect definitions / $defs
  const defSections = [
    typeof schema.definitions === 'object' && schema.definitions ? schema.definitions as Record<string, unknown> : null,
    typeof schema.$defs === 'object' && schema.$defs ? schema.$defs as Record<string, unknown> : null,
  ];

  for (const section of defSections) {
    if (!section) continue;
    for (const [name, sub] of Object.entries(section)) {
      if (!(name in defs)) {
        const subObj = (typeof sub === 'object' && !Array.isArray(sub)) ? sub as Record<string, unknown> : {};
        const reqSet = new Set(Array.isArray(subObj.required) ? subObj.required as string[] : []);
        const props = (subObj.properties && typeof subObj.properties === 'object' && !Array.isArray(subObj.properties))
          ? Object.entries(subObj.properties).map(([k, v]) =>
              buildPropertyDoc(k, v, reqSet.has(k), options, defs),
            )
          : [];
        defs[name] = props;
      }
    }
  }

  // top-level properties
  const properties = (schema.properties && typeof schema.properties === 'object' && !Array.isArray(schema.properties))
    ? schema.properties as Record<string, unknown>
    : {};
  const requiredSet = new Set(Array.isArray(schema.required) ? schema.required as string[] : []);

  const propDocs = Object.entries(properties).map(([name, sub]) =>
    buildPropertyDoc(name, sub, requiredSet.has(name), options, defs),
  );

  return {
    title: typeof schema.title === 'string' ? schema.title : '',
    description: typeof schema.description === 'string' ? schema.description : '',
    draft,
    properties: propDocs,
    definitions: defs,
    schema,
  };
}

// ---------------------------------------------------------------------------
// Renderers
// ---------------------------------------------------------------------------

/** Render a PropertyDoc to a markdown table row. */
function propertyToMarkdownRow(p: PropertyDoc, indent: string): string {
  const lines: string[] = [];
  const req = p.required ? 'Yes' : 'No';
  const def = p.defaultValue !== undefined ? JSON.stringify(p.defaultValue) : '—';
  lines.push(`${indent}| ${p.name} | ${p.type} | ${req} | ${def} | ${p.description} |`);

  if (p.children) {
    lines.push('');
    lines.push(`${indent}##### ${p.name} (nested)`);
    lines.push(`${indent}| Name | Type | Required | Default | Description |`);
    lines.push(`${indent}|------|------|----------|---------|-------------|`);
    for (const child of p.children) {
      lines.push(...propertyToMarkdownRow(child, indent).split('\n'));
    }
  }

  return lines.join('\n');
}

/** Render SchemaDocumentation to Markdown. */
export function renderMarkdown(doc: SchemaDocumentation, headerLevel: number = 2): string {
  const h = '#'.repeat(Math.max(1, headerLevel));
  const lines: string[] = [];

  if (doc.title) lines.push(`${h} ${doc.title}`, '');
  if (doc.description) lines.push(doc.description, '');

  if (doc.properties.length > 0) {
    lines.push(`${h}# Properties`, '');
    lines.push('| Name | Type | Required | Default | Description |');
    lines.push('|------|------|----------|---------|-------------|');
    for (const p of doc.properties) {
      lines.push(propertyToMarkdownRow(p, ''));
    }
    lines.push('');
  }

  for (const [defName, props] of Object.entries(doc.definitions)) {
    if (props.length === 0) continue;
    lines.push(`${h}# ${defName}`, '');
    lines.push('| Name | Type | Required | Default | Description |');
    lines.push('|------|------|----------|---------|-------------|');
    for (const p of props) {
      lines.push(propertyToMarkdownRow(p, ''));
    }
    lines.push('');
  }

  return lines.join('\n').trim() + '\n';
}

/** Escape HTML special characters. */
function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Render SchemaDocumentation to HTML. */
export function renderHtml(doc: SchemaDocumentation, headerLevel: number = 2): string {
  const tag = `h${Math.min(6, Math.max(1, headerLevel))}`;
  const lines: string[] = ['<!DOCTYPE html>', '<html lang="en"><head><meta charset="utf-8">',
    `<title>${esc(doc.title || 'Schema Documentation')}</title>`,
    '<style>body{font-family:system-ui,sans-serif;margin:2rem auto;max-width:60rem;color:#222}table{border-collapse:collapse;width:100%}th,td{border:1px solid #ddd;padding:.5rem;text-align:left}th{background:#f5f5f5}</style>',
    '</head><body>'];

  if (doc.title) lines.push(`<${tag}>${esc(doc.title)}</${tag}>`);
  if (doc.description) lines.push(`<p>${esc(doc.description)}</p>`);

  const renderTable = (props: PropertyDoc[]) => {
    lines.push('<table><thead><tr><th>Name</th><th>Type</th><th>Required</th><th>Default</th><th>Description</th></tr></thead><tbody>');
    for (const p of props) {
      const def = p.defaultValue !== undefined ? esc(JSON.stringify(p.defaultValue)) : '—';
      lines.push(`<tr><td>${esc(p.name)}</td><td><code>${esc(p.type)}</code></td><td>${p.required ? 'Yes' : 'No'}</td><td>${def}</td><td>${esc(p.description)}</td></tr>`);
      if (p.children) {
        lines.push(`<tr><td colspan="5"><strong>${esc(p.name)} (nested)</strong></td></tr>`);
        renderTable(p.children);
      }
    }
    lines.push('</tbody></table>');
  };

  if (doc.properties.length > 0) renderTable(doc.properties);

  for (const [defName, props] of Object.entries(doc.definitions)) {
    if (props.length === 0) continue;
    lines.push(`<${tag}>${esc(defName)}</${tag}>`);
    renderTable(props);
  }

  lines.push('</body></html>');
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Convenience: generate + render in one step
// ---------------------------------------------------------------------------

/**
 * Parse a JSON Schema and return documentation in the requested format.
 *
 * @param schema - JSON Schema object.
 * @param options - Format & rendering options.
 * @returns Documentation string (markdown/HTML) or the AST object.
 */
export function schemaDocs(
  schema: Record<string, unknown>,
  options: GenerateOptions = {},
): string | SchemaDocumentation {
  const doc = generateDocs(schema, options);
  const format = options.format ?? 'ast';

  switch (format) {
    case 'markdown':
      return renderMarkdown(doc, options.headerLevel);
    case 'html':
      return renderHtml(doc, options.headerLevel);
    case 'ast':
    default:
      return doc;
  }
}

export default schemaDocs;
