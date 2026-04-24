# ts-schema-docs

Convert JSON Schema (draft-07 – 2020-12) into structured documentation objects, markdown, or HTML. Zero runtime dependencies.

## Install

```bash
npm install ts-schema-docs
```

## Quick Start

```typescript
import { schemaDocs } from 'ts-schema-docs';

const schema = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  title: 'User',
  type: 'object',
  required: ['id', 'email'],
  properties: {
    id: { type: 'integer', description: 'Unique identifier.', readOnly: true },
    email: { type: 'string', format: 'email', description: 'Email address.' },
    name: { type: 'string', description: 'Display name.' },
    role: {
      type: 'string',
      enum: ['admin', 'user', 'guest'],
      default: 'user',
      description: 'User role.',
    },
  },
};

// Get a structured AST
const ast = schemaDocs(schema);

// Render as markdown
const md = schemaDocs(schema, { format: 'markdown' });
console.log(md);

// Render as HTML
const html = schemaDocs(schema, { format: 'html' });
```

## API

### `schemaDocs(schema, options?)`

Main entry point. Returns an AST object (default), markdown string, or HTML string depending on `options.format`.

### `generateDocs(schema, options?)`

Returns a `SchemaDocumentation` AST with typed properties, definitions, and metadata.

### `renderMarkdown(doc, headerLevel?)`

Renders a `SchemaDocumentation` AST to a markdown string.

### `renderHtml(doc, headerLevel?)`

Renders a `SchemaDocumentation` AST to a self-contained HTML document.

### `detectDraft(schema)`

Detects the JSON Schema draft version from the `$schema` field.

## Types

- `SchemaDocumentation` — Root documentation node
- `PropertyDoc` — Documented property with type, description, constraints, children
- `GenerateOptions` — Output format, header level, example inclusion
- `SchemaDraft` — `'draft-07' | '2019-09' | '2020-12'`
- `OutputFormat` — `'ast' | 'markdown' | 'html'`

## Features

- ✅ JSON Schema draft-07, 2019-09, 2020-12 support
- ✅ Nested object & array item resolution
- ✅ `$ref` / `definitions` / `$defs` resolution
- ✅ Constraint extraction (min/max, pattern, format, etc.)
- ✅ Enum values, defaults, examples
- ✅ Markdown & HTML renderers
- ✅ Zero runtime dependencies
- ✅ Strict TypeScript

## License

MIT © AVANT-ICONIC
