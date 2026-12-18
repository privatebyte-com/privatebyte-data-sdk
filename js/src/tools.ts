import type { PrivateByteData } from './index.js';

export interface JsonSchemaObject {
  type: 'object';
  properties: Record<string, unknown>;
  required?: string[];
  additionalProperties?: boolean;
}

export interface OpenAIFunctionTool {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: JsonSchemaObject;
  };
}

const TOOL_SPECS: Array<{
  name: string;
  description: string;
  parameters: JsonSchemaObject;
}> = [
  {
    name: 'privatebyte_list_data_apis',
    description:
      'List available PrivateByte Data API platforms and endpoints (56 platforms / 195 live endpoints). Optionally filter by platform or keyword.',
    parameters: {
      type: 'object',
      properties: {
        platform: { type: 'string', description: 'Optional platform filter (e.g. google_maps, web_reader, ats_jobs, shopify, sec_edgar)' },
        query: { type: 'string', description: 'Optional keyword search across platform and action names' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'privatebyte_run_data_api',
    description:
      'Run any PrivateByte Data API endpoint and return structured JSON records (pay-per-success, $0 on failed calls).',
    parameters: {
      type: 'object',
      properties: {
        platform: { type: 'string', description: 'Platform slug (e.g. web_reader, google_maps, ats_jobs, google_play, shopify, sec_edgar)' },
        action: { type: 'string', description: 'Action slug (e.g. contacts, markdown, crawl, leads, greenhouse, app, products)' },
        input: { type: 'object', description: 'Endpoint JSON input payload (e.g. {"target": "stripe.com"})' },
      },
      required: ['platform', 'action', 'input'],
      additionalProperties: false,
    },
  },
  {
    name: 'privatebyte_batch_data_api',
    description:
      'Run up to 50 Data API items in parallel in a single request (e.g., enrich 25 domains via web_reader/contacts or pull 10 Greenhouse boards).',
    parameters: {
      type: 'object',
      properties: {
        endpoint: { type: 'string', description: 'Default platform/action for all items (e.g. web_reader/contacts)' },
        items: {
          type: 'array',
          items: { type: 'object' },
          description: 'Array of 1-50 input payloads or {endpoint, input} envelopes',
        },
        concurrency: { type: 'integer', minimum: 1, maximum: 6, description: 'Parallel workers (1-6, default 5)' },
      },
      required: ['items'],
      additionalProperties: false,
    },
  },
];

async function dispatchTool(
  client: PrivateByteData,
  name: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  if (name === 'privatebyte_list_data_apis') {
    const cat = await client.catalog();
    const plat = typeof args.platform === 'string' ? args.platform.trim().toLowerCase() : '';
    const q = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
    let list = cat.catalogue ?? [];
    if (plat) list = list.filter((e) => e.platform.toLowerCase() === plat);
    if (q) {
      list = list.filter(
        (e) =>
          e.platform.toLowerCase().includes(q) ||
          e.action.toLowerCase().includes(q) ||
          (e.name ?? '').toLowerCase().includes(q),
      );
    }
    return {
      total: list.length,
      endpoints: list.slice(0, 60).map((e) => ({
        endpoint: `${e.platform}/${e.action}`,
        name: e.name,
        inputs: e.inputs,
      })),
    };
  }
  if (name === 'privatebyte_run_data_api') {
    return client.run(
      String(args.platform ?? ''),
      String(args.action ?? ''),
      (args.input as Record<string, unknown>) ?? {},
    );
  }
  if (name === 'privatebyte_batch_data_api') {
    return client.batch({
      endpoint: typeof args.endpoint === 'string' ? args.endpoint : undefined,
      items: Array.isArray(args.items) ? (args.items as Array<Record<string, unknown>>) : [],
      concurrency: typeof args.concurrency === 'number' ? args.concurrency : undefined,
    });
  }
  throw new Error(`Unknown PrivateByte tool: ${name}`);
}

/** OpenAI Chat Completions / Responses / Agents SDK function-tool definitions + executor. */
export function createOpenAITools(client: PrivateByteData): {
  tools: OpenAIFunctionTool[];
  executeToolCall: (name: string, rawArgs: string | Record<string, unknown>) => Promise<unknown>;
} {
  const tools: OpenAIFunctionTool[] = TOOL_SPECS.map((spec) => ({
    type: 'function',
    function: {
      name: spec.name,
      description: spec.description,
      parameters: spec.parameters,
    },
  }));
  return {
    tools,
    executeToolCall: async (name, rawArgs) => {
      const args = typeof rawArgs === 'string' ? (JSON.parse(rawArgs) as Record<string, unknown>) : rawArgs;
      return dispatchTool(client, name, args ?? {});
    },
  };
}

/** Vercel AI SDK compatible tool map (`description`, `parameters`, `execute`). */
export function createVercelAITools(client: PrivateByteData): Record<
  string,
  {
    description: string;
    parameters: JsonSchemaObject;
    execute: (args: Record<string, unknown>) => Promise<unknown>;
  }
> {
  const out: Record<
    string,
    {
      description: string;
      parameters: JsonSchemaObject;
      execute: (args: Record<string, unknown>) => Promise<unknown>;
    }
  > = {};
  for (const spec of TOOL_SPECS) {
    out[spec.name] = {
      description: spec.description,
      parameters: spec.parameters,
      execute: (args) => dispatchTool(client, spec.name, args ?? {}),
    };
  }
  return out;
}

/** LangChain.js compatible tool descriptors (`name`, `description`, `schema`, `func`). */
export function createLangChainTools(client: PrivateByteData): Array<{
  name: string;
  description: string;
  schema: JsonSchemaObject;
  func: (args: Record<string, unknown>) => Promise<string>;
}> {
  return TOOL_SPECS.map((spec) => ({
    name: spec.name,
    description: spec.description,
    schema: spec.parameters,
    func: async (args) => JSON.stringify(await dispatchTool(client, spec.name, args ?? {})),
  }));
}
