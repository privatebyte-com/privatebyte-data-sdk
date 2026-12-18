# @privatebyte/data

Official zero-dependency TypeScript & JavaScript SDK for the **[PrivateByte Data API](https://privatebyte.com/data)** — **56 platforms / 195 live structured JSON endpoints**, **Batch API (JSON & CSV)**, and drop-in **AI Agent Tool Adapters** (OpenAI, Vercel AI SDK, LangChain).

- **Pay-per-success billing:** `$0` charged on failed calls (`$0.10` free starter credit on new verified accounts at [my.privatebyte.com/data](https://my.privatebyte.com/data)).
- **Zero runtime dependencies:** Native `fetch`, ESM + CJS, full TypeScript definitions, automatic `Idempotency-Key` + transient retry backoff.

## Install

```bash
npm install @privatebyte/data
```

## Quick Start

```ts
import { PrivateByteData, extractRecords } from '@privatebyte/data';

const pb = new PrivateByteData({
  apiKey: process.env.PRIVATEBYTE_API_KEY, // pbs_... from my.privatebyte.com/data
});

// 1. Google Maps enriched leads (emails, phones, socials, tech stack)
const leads = await pb.googleMaps.leads('dental clinics in Austin TX', { limit: 10 });
console.log(extractRecords(leads));

// 2. ATS Jobs (Greenhouse, Lever, Ashby, RemoteOK, Remotive)
const jobs = await pb.atsJobs.greenhouse('stripe', { query: 'engineer', limit: 25 });

// 3. Web Reader Pro (Markdown, Map, Crawl, Contacts)
const contacts = await pb.webReader.contacts('vercel.com');

// 4. Run ANY of the 195 live endpoints
const app = await pb.run('google_play/app', { target: 'com.whatsapp' });
```

## Batch / Bulk Enrichment (Up to 50 Items per Request — JSON or CSV)

```ts
// Enrich domains in parallel with bounded concurrency and $0-on-failure per item
const batch = await pb.batch({
  endpoint: 'web_reader/contacts',
  concurrency: 5,
  items: [
    { target: 'stripe.com' },
    { target: 'linear.app' },
    { target: 'vercel.com' },
  ],
});
console.log(batch.succeeded, batch.charged_usd);

// Or export directly as RFC-4180 CSV
const { csv } = await pb.batchCsv({
  endpoint: 'google_maps/leads',
  items: [
    { target: 'dentists Austin TX', limit: 10 },
    { target: 'dentists Denver CO', limit: 10 },
  ],
});
```

## AI Agent Tool Adapters (OpenAI, Vercel AI SDK, LangChain)

```ts
import { PrivateByteData, createOpenAITools, createVercelAITools, createLangChainTools } from '@privatebyte/data';

const pb = new PrivateByteData();

// OpenAI Chat Completions / Responses / Agents
const { tools, executeToolCall } = createOpenAITools(pb);

// Vercel AI SDK
const vercelTools = createVercelAITools(pb);

// LangChain.js
const langchainTools = createLangChainTools(pb);
```

## Links
- Portal & API Keys (`$0.10` starter credit): [my.privatebyte.com/data](https://my.privatebyte.com/data)
- Live Catalog & Schemas: [my.privatebyte.com/api/v1/data](https://my.privatebyte.com/api/v1/data)
- Remote MCP Server: `https://mcp.privatebyte.com/mcp`
