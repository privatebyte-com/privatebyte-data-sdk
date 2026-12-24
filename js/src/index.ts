export interface PrivateByteDataOptions {
  /** Data API key (`pbs_...`) or general API key (`pb_...`). Falls back to `PRIVATEBYTE_API_KEY`. */
  apiKey?: string;
  /** Portal origin. Defaults to `https://my.privatebyte.com`. */
  baseUrl?: string;
  /** Request timeout in milliseconds. Defaults to `75000` (240000 for batch). */
  timeoutMs?: number;
  /** Max retries on transient 429 / 502 / 503 / 504 errors. Defaults to `2`. */
  maxRetries?: number;
  /** Optional custom fetch implementation (useful in tests or custom runtimes). */
  fetch?: typeof globalThis.fetch;
}

export interface RunOptions {
  idempotencyKey?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface DataRunResponse<T = Record<string, unknown>> {
  request_id: string;
  endpoint: string;
  status: 'succeeded' | 'failed' | 'pending';
  charged_micros: number;
  created_at: string;
  cached: boolean;
  funding?: string;
  error?: string;
  data?: T;
}

export interface BatchItemInput {
  id?: string;
  endpoint?: string;
  platform?: string;
  action?: string;
  input?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface BatchRequest {
  endpoint?: string;
  platform?: string;
  action?: string;
  concurrency?: number;
  stopOnInsufficientBalance?: boolean;
  format?: 'json' | 'csv';
  items: BatchItemInput[];
}

export interface BatchItemResult<T = Record<string, unknown>> {
  index: number;
  id: string;
  endpoint: string;
  status: 'succeeded' | 'failed' | 'pending' | 'skipped';
  request_id?: string;
  cached?: boolean;
  charged_micros: number;
  error?: string;
  data?: T;
}

export interface BatchResponse<T = Record<string, unknown>> {
  batch_id: string;
  status: 'completed' | 'partial' | 'failed';
  total: number;
  succeeded: number;
  failed: number;
  skipped: number;
  charged_micros: number;
  charged_usd: number;
  duration_ms: number;
  results: BatchItemResult<T>[];
}

export interface CatalogEndpoint {
  platform: string;
  action: string;
  name: string;
  path: string;
  priceMicros?: number;
  inputs?: Array<{ name: string; type: string; required?: boolean; example?: string; enum?: string[] }>;
}

export interface CatalogResponse {
  catalogue: CatalogEndpoint[];
  pricing: Record<string, unknown>;
}

export interface TrialKeyResponse {
  api_key: string;
  token_type: 'Bearer';
  expires_in_seconds: number;
  remaining_calls: number;
  total_calls: number;
  sample_limit_per_call: number;
  trial_endpoints_count: number;
  upgrade_url: string;
  mcp_keyless_url: string;
}

export interface UsageSummaryResponse {
  balanceMicros: number;
  balanceUsd: number;
  beta: Record<string, unknown> | null;
  runs: Array<Record<string, unknown>>;
}

export class PrivateByteDataError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId?: string;
  readonly details?: unknown;

  constructor(message: string, opts: { status: number; code: string; requestId?: string; details?: unknown }) {
    super(message);
    this.name = 'PrivateByteDataError';
    this.status = opts.status;
    this.code = opts.code;
    this.requestId = opts.requestId;
    this.details = opts.details;
  }

  get isPaymentRequired(): boolean {
    return this.status === 402 || this.code === 'insufficient_balance';
  }

  get isRateLimited(): boolean {
    return this.status === 429;
  }
}

const RECORD_LIST_KEYS = [
  'records',
  'items',
  'results',
  'posts',
  'videos',
  'comments',
  'products',
  'jobs',
  'places',
  'reviews',
  'tweets',
  'markets',
  'events',
  'repos',
  'models',
  'datasets',
  'companies',
  'filings',
  'channels',
  'episodes',
] as const;

export function extractRecords<T = Record<string, unknown>>(
  res: DataRunResponse<unknown> | Record<string, unknown> | unknown,
): T[] {
  if (!res || typeof res !== 'object') return [];
  const obj = res as Record<string, unknown>;
  const container = obj.data !== undefined && obj.data !== null && typeof obj.data === 'object' ? obj.data : obj;
  if (Array.isArray(container)) return container as T[];
  const rec = container as Record<string, unknown>;
  for (const key of RECORD_LIST_KEYS) {
    if (Array.isArray(rec[key])) return rec[key] as T[];
  }
  return [rec as T];
}

function makeIdempotencyKey(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `pb_${globalThis.crypto.randomUUID().replace(/-/g, '')}`;
  }
  return `pb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class PrivateByteData {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly fetchImpl: typeof globalThis.fetch;
  readonly trialInfo?: TrialKeyResponse;

  constructor(options: PrivateByteDataOptions & { trialInfo?: TrialKeyResponse } = {}) {
    const envKey = typeof process !== 'undefined' ? process.env?.PRIVATEBYTE_API_KEY : undefined;
    this.apiKey = (options.apiKey ?? envKey ?? '').trim();
    this.baseUrl = (options.baseUrl ?? 'https://my.privatebyte.com').replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs ?? 75_000;
    this.maxRetries = Math.max(0, options.maxRetries ?? 2);
    this.fetchImpl = options.fetch ?? globalThis.fetch;
    this.trialInfo = options.trialInfo;
  }

  /**
   * Mint an instant 24-hour temporary trial key (`pbt_...`, 20 free calls across 128 owned endpoints, zero signup)
   * and return a ready-to-use `PrivateByteData` client.
   */
  static async trial(options: Omit<PrivateByteDataOptions, 'apiKey'> = {}): Promise<PrivateByteData> {
    const baseUrl = (options.baseUrl ?? 'https://my.privatebyte.com').replace(/\/+$/, '');
    const fetchImpl = options.fetch ?? globalThis.fetch;
    const res = await fetchImpl(`${baseUrl}/api/v1/data/trial-key`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'User-Agent': '@privatebyte/data/0.2.0' },
    });
    const text = await res.text();
    let payload: Record<string, unknown> | undefined;
    try {
      payload = JSON.parse(text) as Record<string, unknown>;
    } catch {
      // non-JSON
    }
    if (!res.ok || !payload || typeof payload.api_key !== 'string') {
      const errObj = payload?.error as Record<string, unknown> | string | undefined;
      const code =
        typeof errObj === 'string'
          ? errObj
          : typeof errObj?.code === 'string'
            ? errObj.code
            : `http_${res.status}`;
      throw new PrivateByteDataError(`Failed to mint PrivateByte trial key (${res.status} ${code})`, {
        status: res.status,
        code,
        details: payload,
      });
    }
    const trialInfo = payload as unknown as TrialKeyResponse;
    return new PrivateByteData({ ...options, apiKey: trialInfo.api_key, trialInfo });
  }

  private authHeaders(extra?: Record<string, string>): Record<string, string> {
    if (!this.apiKey) {
      throw new PrivateByteDataError(
        'Missing PrivateByte API key. Pass { apiKey }, set PRIVATEBYTE_API_KEY, or call await PrivateByteData.trial() for 20 free calls without signup.',
        { status: 401, code: 'missing_api_key' },
      );
    }
    return {
      Authorization: `Bearer ${this.apiKey}`,
      'User-Agent': '@privatebyte/data/0.2.0',
      ...extra,
    };
  }

  private async requestRaw(
    path: string,
    init: {
      method: 'GET' | 'POST';
      headers?: Record<string, string>;
      body?: string;
      timeoutMs?: number;
      signal?: AbortSignal;
      retryable?: boolean;
    },
  ): Promise<Response> {
    const url = `${this.baseUrl}${path}`;
    const timeout = init.timeoutMs ?? this.timeoutMs;
    const retries = init.retryable ? this.maxRetries : 0;

    let lastErr: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeout);
      const onAbort = () => controller.abort();
      init.signal?.addEventListener('abort', onAbort, { once: true });

      try {
        const res = await this.fetchImpl(url, {
          method: init.method,
          headers: init.headers,
          body: init.body,
          signal: controller.signal,
        });
        clearTimeout(timer);
        init.signal?.removeEventListener('abort', onAbort);

        const isTransient = res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504;
        if (isTransient && attempt < retries) {
          const retryAfter = Number(res.headers.get('retry-after'));
          const delayMs = Number.isFinite(retryAfter) && retryAfter > 0
            ? Math.min(retryAfter * 1000, 10_000)
            : 400 * Math.pow(2, attempt);
          await sleep(delayMs);
          continue;
        }

        if (!res.ok) {
          let payload: Record<string, unknown> | undefined;
          let text = '';
          try {
            text = await res.text();
            payload = JSON.parse(text) as Record<string, unknown>;
          } catch {
            // non-JSON error body
          }
          const errVal = payload?.error as Record<string, unknown> | string | undefined;
          const code =
            typeof errVal === 'string'
              ? errVal
              : typeof errVal?.code === 'string'
                ? errVal.code
                : `http_${res.status}`;
          const reqId = typeof payload?.request_id === 'string' ? payload.request_id : undefined;
          throw new PrivateByteDataError(
            `PrivateByte Data API error (${res.status} ${code})${text && !payload ? `: ${text.slice(0, 180)}` : ''}`,
            { status: res.status, code, requestId: reqId, details: payload },
          );
        }

        return res;
      } catch (err) {
        clearTimeout(timer);
        init.signal?.removeEventListener('abort', onAbort);
        if (err instanceof PrivateByteDataError) throw err;
        lastErr = err;
        if (attempt < retries && !init.signal?.aborted) {
          await sleep(400 * Math.pow(2, attempt));
          continue;
        }
        throw new PrivateByteDataError(
          err instanceof Error ? err.message : String(err),
          { status: 0, code: 'network_error', details: err },
        );
      }
    }
    throw lastErr;
  }

  /** Run a single Data API endpoint (`"platform/action"` or `(platform, action, input)`). */
  async run<T = Record<string, unknown>>(
    endpoint: string,
    input: Record<string, unknown>,
    options?: RunOptions,
  ): Promise<DataRunResponse<T>>;
  async run<T = Record<string, unknown>>(
    platform: string,
    action: string,
    input: Record<string, unknown>,
    options?: RunOptions,
  ): Promise<DataRunResponse<T>>;
  async run<T = Record<string, unknown>>(
    arg1: string,
    arg2: string | Record<string, unknown>,
    arg3?: Record<string, unknown> | RunOptions,
    arg4?: RunOptions,
  ): Promise<DataRunResponse<T>> {
    let platform: string;
    let action: string;
    let input: Record<string, unknown>;
    let options: RunOptions | undefined;

    if (typeof arg2 === 'string') {
      platform = arg1.trim();
      action = arg2.trim();
      input = (arg3 as Record<string, unknown>) ?? {};
      options = arg4;
    } else {
      const parts = arg1.trim().replace(/^\/+/, '').split('/');
      if (parts.length !== 2 || !parts[0] || !parts[1]) {
        throw new PrivateByteDataError(`Invalid endpoint "${arg1}". Expected "platform/action".`, {
          status: 400,
          code: 'invalid_endpoint',
        });
      }
      platform = parts[0];
      action = parts[1];
      input = arg2 ?? {};
      options = arg3 as RunOptions | undefined;
    }

    if (platform === 'truth_social') platform = 'truth-social';
    const idem = options?.idempotencyKey?.trim() || makeIdempotencyKey();

    const res = await this.requestRaw(
      `/api/v1/data/run/${encodeURIComponent(platform)}/${encodeURIComponent(action)}`,
      {
        method: 'POST',
        headers: this.authHeaders({
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'Idempotency-Key': idem,
        }),
        body: JSON.stringify(input),
        timeoutMs: options?.timeoutMs,
        signal: options?.signal,
        retryable: true,
      },
    );
    return (await res.json()) as DataRunResponse<T>;
  }

  /** Run up to 50 Data API items in one parallel metered batch (JSON response). */
  async batch<T = Record<string, unknown>>(
    request: Omit<BatchRequest, 'format'>,
    options?: RunOptions,
  ): Promise<BatchResponse<T>> {
    const idem = options?.idempotencyKey?.trim() || makeIdempotencyKey();
    const res = await this.requestRaw('/api/v1/data/batch', {
      method: 'POST',
      headers: this.authHeaders({
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'Idempotency-Key': idem,
      }),
      body: JSON.stringify({ ...request, format: 'json' }),
      timeoutMs: options?.timeoutMs ?? 240_000,
      signal: options?.signal,
      retryable: true,
    });
    return (await res.json()) as BatchResponse<T>;
  }

  /** Run a batch and return RFC-4180 CSV directly (ideal for CRM/lead exports). */
  async batchCsv(
    request: Omit<BatchRequest, 'format'>,
    options?: RunOptions,
  ): Promise<{ csv: string; batchId: string; total: number; succeeded: number; failed: number; chargedMicros: number }> {
    const idem = options?.idempotencyKey?.trim() || makeIdempotencyKey();
    const res = await this.requestRaw('/api/v1/data/batch?format=csv', {
      method: 'POST',
      headers: this.authHeaders({
        'Content-Type': 'application/json',
        Accept: 'text/csv',
        'Idempotency-Key': idem,
      }),
      body: JSON.stringify({ ...request, format: 'csv' }),
      timeoutMs: options?.timeoutMs ?? 240_000,
      signal: options?.signal,
      retryable: true,
    });
    const csv = await res.text();
    return {
      csv,
      batchId: res.headers.get('x-pb-batch-id') ?? '',
      total: Number(res.headers.get('x-pb-batch-total') ?? 0),
      succeeded: Number(res.headers.get('x-pb-batch-succeeded') ?? 0),
      failed: Number(res.headers.get('x-pb-batch-failed') ?? 0),
      chargedMicros: Number(res.headers.get('x-pb-batch-charged-micros') ?? 0),
    };
  }

  /** Fetch the full keyless catalog of all live platforms, endpoints, input schemas, and pricing. */
  async catalog(): Promise<CatalogResponse> {
    const res = await this.requestRaw('/api/v1/data', {
      method: 'GET',
      headers: { Accept: 'application/json', 'User-Agent': '@privatebyte/data/0.1.0' },
      retryable: true,
    });
    return (await res.json()) as CatalogResponse;
  }

  /** Fetch current balance (micro-USD & USD) and recent run history. */
  async usage(): Promise<UsageSummaryResponse> {
    const res = await this.requestRaw('/api/v1/data/usage-summary', {
      method: 'GET',
      headers: this.authHeaders({ Accept: 'application/json' }),
      retryable: true,
    });
    const raw = (await res.json()) as {
      balanceMicros: number;
      beta: Record<string, unknown> | null;
      runs: Array<Record<string, unknown>>;
    };
    return {
      ...raw,
      balanceUsd: Number(((raw.balanceMicros ?? 0) / 1_000_000).toFixed(6)),
    };
  }

  // ---- Ergonomic vertical helpers ----

  readonly webReader = {
    markdown: (target: string, options?: RunOptions) => this.run('web_reader', 'markdown', { target }, options),
    map: (target: string, opts?: { query?: string; limit?: number }, options?: RunOptions) =>
      this.run('web_reader', 'map', { target, ...opts }, options),
    crawl: (target: string, opts?: { include_path?: string; limit?: number }, options?: RunOptions) =>
      this.run('web_reader', 'crawl', { target, ...opts }, options),
    contacts: (target: string, opts?: { limit?: number }, options?: RunOptions) =>
      this.run('web_reader', 'contacts', { target, ...opts }, options),
  };

  readonly googleMaps = {
    search: (target: string, opts?: { limit?: number; hl?: string; gl?: string }, options?: RunOptions) =>
      this.run('google_maps', 'search', { target, ...opts }, options),
    leads: (target: string, opts?: { limit?: number; hl?: string; gl?: string }, options?: RunOptions) =>
      this.run('google_maps', 'leads', { target, ...opts }, options),
    autocomplete: (target: string, opts?: { limit?: number }, options?: RunOptions) =>
      this.run('google_maps', 'autocomplete', { target, ...opts }, options),
  };

  readonly atsJobs = {
    greenhouse: (target: string, opts?: { query?: string; location?: string; limit?: number }, options?: RunOptions) =>
      this.run('ats_jobs', 'greenhouse', { target, ...opts }, options),
    lever: (target: string, opts?: { query?: string; location?: string; limit?: number }, options?: RunOptions) =>
      this.run('ats_jobs', 'lever', { target, ...opts }, options),
    ashby: (target: string, opts?: { query?: string; location?: string; limit?: number }, options?: RunOptions) =>
      this.run('ats_jobs', 'ashby', { target, ...opts }, options),
    remoteok: (opts?: { target?: string; query?: string; location?: string; limit?: number }, options?: RunOptions) =>
      this.run('ats_jobs', 'remoteok', { ...opts }, options),
    remotive: (opts?: { target?: string; query?: string; location?: string; limit?: number }, options?: RunOptions) =>
      this.run('ats_jobs', 'remotive', { ...opts }, options),
  };

  readonly googlePlay = {
    search: (target: string, opts?: { limit?: number; hl?: string; gl?: string }, options?: RunOptions) =>
      this.run('google_play', 'search', { target, ...opts }, options),
    app: (target: string, opts?: { hl?: string; gl?: string }, options?: RunOptions) =>
      this.run('google_play', 'app', { target, ...opts }, options),
    reviews: (target: string, opts?: { limit?: number; hl?: string; gl?: string }, options?: RunOptions) =>
      this.run('google_play', 'reviews', { target, ...opts }, options),
  };

  readonly shopify = {
    products: (target: string, opts?: { limit?: number }, options?: RunOptions) =>
      this.run('shopify', 'products', { target, ...opts }, options),
    collections: (target: string, opts?: { limit?: number }, options?: RunOptions) =>
      this.run('shopify', 'collections', { target, ...opts }, options),
  };

  readonly secEdgar = {
    company: (target: string, options?: RunOptions) => this.run('sec_edgar', 'company', { target }, options),
    filings: (target: string, opts?: { limit?: number }, options?: RunOptions) =>
      this.run('sec_edgar', 'filings', { target, ...opts }, options),
    insiderTrades: (target: string, opts?: { limit?: number }, options?: RunOptions) =>
      this.run('sec_edgar', 'insider_trades', { target, ...opts }, options),
    search: (target: string, opts?: { limit?: number }, options?: RunOptions) =>
      this.run('sec_edgar', 'search', { target, ...opts }, options),
  };
}

export { createOpenAITools, createVercelAITools, createLangChainTools } from './tools.js';
