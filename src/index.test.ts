import { generateDocs, renderMarkdown, renderHtml, schemaDocs, detectDraft } from './index';
import type { SchemaDocumentation, PropertyDoc } from './index';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const SIMPLE_SCHEMA: Record<string, unknown> = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  title: 'User',
  description: 'A user account.',
  type: 'object',
  required: ['id', 'email'],
  properties: {
    id: { type: 'integer', description: 'Unique identifier.', readOnly: true },
    email: { type: 'string', format: 'email', description: 'Email address.' },
    name: { type: 'string', minLength: 1, maxLength: 100, description: 'Display name.' },
    role: { type: 'string', enum: ['admin', 'user', 'guest'], default: 'user', description: 'User role.' },
    tags: {
      type: 'array',
      items: { type: 'string' },
      description: 'Arbitrary tags.',
    },
  },
};

const NESTED_SCHEMA: Record<string, unknown> = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  title: 'Order',
  type: 'object',
  required: ['customer', 'items'],
  properties: {
    customer: {
      type: 'object',
      description: 'Customer info.',
      required: ['name'],
      properties: {
        name: { type: 'string', description: 'Full name.' },
        email: { type: 'string', format: 'email', description: 'Contact email.' },
      },
    },
    items: {
      type: 'array',
      description: 'Ordered items.',
      items: {
        type: 'object',
        required: ['sku', 'qty'],
        properties: {
          sku: { type: 'string', description: 'Product SKU.' },
          qty: { type: 'integer', minimum: 1, description: 'Quantity.' },
        },
      },
    },
  },
};

const DEFS_SCHEMA: Record<string, unknown> = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  title: 'Config',
  type: 'object',
  properties: {
    database: { $ref: '#/definitions/DatabaseConfig' },
  },
  definitions: {
    DatabaseConfig: {
      type: 'object',
      description: 'Database connection settings.',
      required: ['host'],
      properties: {
        host: { type: 'string', description: 'Server hostname.' },
        port: { type: 'integer', default: 5432, description: 'Port number.' },
        ssl: { type: 'boolean', default: false, description: 'Use SSL.' },
      },
    },
  },
};

const $DEFS_SCHEMA: Record<string, unknown> = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  title: 'Modern',
  type: 'object',
  properties: {
    ref: { $ref: '#/$defs/Item' },
  },
  $defs: {
    Item: {
      type: 'object',
      required: ['id'],
      properties: {
        id: { type: 'string', description: 'Item id.' },
      },
    },
  },
};

// ---------------------------------------------------------------------------
// detectDraft
// ---------------------------------------------------------------------------

describe('detectDraft', () => {
  it('detects draft-07', () => {
    expect(detectDraft({ $schema: 'http://json-schema.org/draft-07/schema#' })).toBe('draft-07');
  });

  it('detects 2019-09', () => {
    expect(detectDraft({ $schema: 'http://json-schema.org/draft/2019-09/schema' })).toBe('2019-09');
  });

  it('detects 2020-12', () => {
    expect(detectDraft({ $schema: 'https://json-schema.org/draft/2020-12/schema' })).toBe('2020-12');
  });

  it('defaults to draft-07 when missing', () => {
    expect(detectDraft({})).toBe('draft-07');
  });
});

// ---------------------------------------------------------------------------
// generateDocs
// ---------------------------------------------------------------------------

describe('generateDocs', () => {
  it('produces a SchemaDocumentation AST', () => {
    const doc = generateDocs(SIMPLE_SCHEMA);
    expect(doc.title).toBe('User');
    expect(doc.description).toBe('A user account.');
    expect(doc.draft).toBe('draft-07');
    expect(doc.properties).toHaveLength(5);
  });

  it('marks required properties correctly', () => {
    const doc = generateDocs(SIMPLE_SCHEMA);
    const id = doc.properties.find(p => p.name === 'id')!;
    const email = doc.properties.find(p => p.name === 'email')!;
    const name = doc.properties.find(p => p.name === 'name')!;
    expect(id.required).toBe(true);
    expect(email.required).toBe(true);
    expect(name.required).toBe(false);
  });

  it('captures enum values and defaults', () => {
    const doc = generateDocs(SIMPLE_SCHEMA);
    const role = doc.properties.find(p => p.name === 'role')!;
    expect(role.enumValues).toEqual(['admin', 'user', 'guest']);
    expect(role.defaultValue).toBe('user');
  });

  it('resolves array item types', () => {
    const doc = generateDocs(SIMPLE_SCHEMA);
    const tags = doc.properties.find(p => p.name === 'tags')!;
    expect(tags.type).toBe('array<string>');
    expect(tags.items).toBeDefined();
    expect(tags.items!.type).toBe('string');
  });

  it('captures constraints', () => {
    const doc = generateDocs(SIMPLE_SCHEMA);
    const name = doc.properties.find(p => p.name === 'name')!;
    expect(name.constraints.minLength).toBe(1);
    expect(name.constraints.maxLength).toBe(100);
  });

  it('handles nested objects with children', () => {
    const doc = generateDocs(NESTED_SCHEMA);
    const customer = doc.properties.find(p => p.name === 'customer')!;
    expect(customer.children).toHaveLength(2);
    const cName = customer.children!.find(c => c.name === 'name')!;
    expect(cName.required).toBe(true);
    const cEmail = customer.children!.find(c => c.name === 'email')!;
    expect(cEmail.required).toBe(false);
  });

  it('handles array items with object schemas', () => {
    const doc = generateDocs(NESTED_SCHEMA);
    const items = doc.properties.find(p => p.name === 'items')!;
    expect(items.type).toBe('array<object>');
    expect(items.items).toBeDefined();
    expect(items.items!.children).toHaveLength(2);
  });

  it('resolves definitions (draft-07 style)', () => {
    const doc = generateDocs(DEFS_SCHEMA);
    expect(doc.definitions).toHaveProperty('DatabaseConfig');
    const db = doc.definitions['DatabaseConfig'];
    expect(db).toHaveLength(3);
    const port = db.find(p => p.name === 'port')!;
    expect(port.defaultValue).toBe(5432);
  });

  it('resolves $defs (2020-12 style)', () => {
    const doc = generateDocs($DEFS_SCHEMA);
    expect(doc.definitions).toHaveProperty('Item');
    expect(doc.definitions['Item']).toHaveLength(1);
  });

  it('handles $ref type resolution', () => {
    const doc = generateDocs(DEFS_SCHEMA);
    const database = doc.properties.find(p => p.name === 'database')!;
    expect(database.type).toBe('DatabaseConfig');
  });

  it('handles readOnly and writeOnly', () => {
    const doc = generateDocs(SIMPLE_SCHEMA);
    const id = doc.properties.find(p => p.name === 'id')!;
    expect(id.readOnly).toBe(true);
    expect(id.writeOnly).toBe(false);
  });

  it('returns empty properties for empty schema', () => {
    const doc = generateDocs({});
    expect(doc.properties).toEqual([]);
    expect(doc.definitions).toEqual({});
  });

  it('supports draft override via options', () => {
    const doc = generateDocs({}, { draft: '2020-12' });
    expect(doc.draft).toBe('2020-12');
  });

  it('captures examples when includeExamples is true', () => {
    const schema: Record<string, unknown> = {
      type: 'object',
      properties: {
        color: { type: 'string', examples: ['red', 'blue'], description: 'Color.' },
      },
    };
    const doc = generateDocs(schema, { includeExamples: true });
    const color = doc.properties.find(p => p.name === 'color')!;
    expect(color.examples).toEqual(['red', 'blue']);
  });

  it('omits examples when includeExamples is false', () => {
    const schema: Record<string, unknown> = {
      type: 'object',
      properties: {
        color: { type: 'string', examples: ['red'], description: 'Color.' },
      },
    };
    const doc = generateDocs(schema, { includeExamples: false });
    const color = doc.properties.find(p => p.name === 'color')!;
    expect(color.examples).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// renderMarkdown
// ---------------------------------------------------------------------------

describe('renderMarkdown', () => {
  it('renders a markdown document', () => {
    const doc = generateDocs(SIMPLE_SCHEMA);
    const md = renderMarkdown(doc);
    expect(md).toContain('## User');
    expect(md).toContain('| id | integer | Yes');
    expect(md).toContain('| role | string | No | "user"');
  });

  it('includes nested property tables', () => {
    const doc = generateDocs(NESTED_SCHEMA);
    const md = renderMarkdown(doc);
    expect(md).toContain('customer (nested)');
    expect(md).toContain('| name | string | Yes');
  });

  it('includes definition sections', () => {
    const doc = generateDocs(DEFS_SCHEMA);
    const md = renderMarkdown(doc);
    expect(md).toContain('DatabaseConfig');
    expect(md).toContain('| host | string | Yes');
  });

  it('respects headerLevel', () => {
    const doc = generateDocs(SIMPLE_SCHEMA);
    const md = renderMarkdown(doc, 3);
    expect(md).toContain('### User');
  });
});

// ---------------------------------------------------------------------------
// renderHtml
// ---------------------------------------------------------------------------

describe('renderHtml', () => {
  it('renders a valid HTML document', () => {
    const doc = generateDocs(SIMPLE_SCHEMA);
    const html = renderHtml(doc);
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('<title>User</title>');
    expect(html).toContain('<td>id</td>');
    expect(html).toContain('</html>');
  });

  it('escapes HTML in descriptions', () => {
    const schema: Record<string, unknown> = {
      title: 'Test <script>',
      description: 'A & B < C',
      type: 'object',
      properties: {
        x: { type: 'string', description: 'Foo <b>bar</b>' },
      },
    };
    const doc = generateDocs(schema);
    const html = renderHtml(doc);
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('A &amp; B &lt; C');
  });
});

// ---------------------------------------------------------------------------
// schemaDocs convenience
// ---------------------------------------------------------------------------

describe('schemaDocs', () => {
  it('returns AST by default', () => {
    const result = schemaDocs(SIMPLE_SCHEMA);
    expect(typeof result).toBe('object');
    expect((result as SchemaDocumentation).title).toBe('User');
  });

  it('returns markdown string', () => {
    const result = schemaDocs(SIMPLE_SCHEMA, { format: 'markdown' });
    expect(typeof result).toBe('string');
    expect((result as string).includes('## User')).toBe(true);
  });

  it('returns HTML string', () => {
    const result = schemaDocs(SIMPLE_SCHEMA, { format: 'html' });
    expect(typeof result).toBe('string');
    expect((result as string).includes('<!DOCTYPE html>')).toBe(true);
  });
});
