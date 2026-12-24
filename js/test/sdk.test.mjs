import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PrivateByteData,
  PrivateByteDataError,
  extractRecords,
  createOpenAITools,
  createVercelAITools,
  createLangChainTools,
} from '../dist/esm/index.js';

function jsonRes(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

test('run() supports both "platform/action" and (platform, action) with retries preserving Idempotency-Key', async () => {
  const calls = [];
  let attempt = 0;
  const client = new PrivateByteData({
    apiKey: 'pbs_test_key',
    maxRetries: 2,
    fetch: async (url, init) => {
      calls.push({ url: String(url), headers: init.headers, body: JSON.parse(init.body) });
      attempt++;
      if (attempt === 1) return jsonRes({ error: 'rate_limited' }, 429, { 'retry-after': '0' });
      return jsonRes({
        request_id: 'req_1',
        endpoint: 'web_reader/contacts',
        status: 'succeeded',
        charged_micros: 3000,
        created_at: '2026-12-18T00:00:00Z',
        cached: false,
        data: { records: [{ domain: 'stripe.com', emails: ['press@stripe.com'] }] },
      });
    },
  });

  const res = await client.run('web_reader/contacts', { target: 'stripe.com' });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, 'https://my.privatebyte.com/api/v1/data/run/web_reader/contacts');
  assert.equal(calls[0].headers['Authorization'], 'Bearer pbs_test_key');
  assert.equal(calls[0].headers['Idempotency-Key'], calls[1].headers['Idempotency-Key']);
  assert.deepEqual(extractRecords(res), [{ domain: 'stripe.com', emails: ['press@stripe.com'] }]);
});

test('batch() and batchCsv() call /api/v1/data/batch properly', async () => {
  const seen = [];
  const client = new PrivateByteData({
    apiKey: 'pbs_test_key',
    fetch: async (url, init) => {
      seen.push({ url: String(url), body: JSON.parse(init.body) });
      if (String(url).includes('format=csv')) {
        return new Response('_batch_index,domain\r\n0,stripe.com\r\n', {
          status: 200,
          headers: {
            'content-type': 'text/csv',
            'x-pb-batch-id': 'bat_csv1',
            'x-pb-batch-total': '1',
            'x-pb-batch-succeeded': '1',
            'x-pb-batch-failed': '0',
            'x-pb-batch-charged-micros': '3000',
          },
        });
      }
      return jsonRes({
        batch_id: 'bat_1',
        status: 'completed',
        total: 2,
        succeeded: 2,
        failed: 0,
        skipped: 0,
        charged_micros: 6000,
        charged_usd: 0.006,
        duration_ms: 210,
        results: [],
      });
    },
  });

  const b = await client.batch({
    endpoint: 'web_reader/contacts',
    items: [{ target: 'stripe.com' }, { target: 'vercel.com' }],
  });
  assert.equal(b.batch_id, 'bat_1');
  assert.equal(seen[0].url, 'https://my.privatebyte.com/api/v1/data/batch');

  const c = await client.batchCsv({
    endpoint: 'web_reader/contacts',
    items: [{ target: 'stripe.com' }],
  });
  assert.equal(c.batchId, 'bat_csv1');
  assert.equal(c.chargedMicros, 3000);
  assert.match(c.csv, /stripe\.com/);
});

test('402 error exposes PrivateByteDataError.isPaymentRequired', async () => {
  const client = new PrivateByteData({
    apiKey: 'pbs_test_key',
    fetch: async () => jsonRes({ error: 'insufficient_balance' }, 402),
  });
  await assert.rejects(
    () => client.googleMaps.leads('dentists Austin TX', { limit: 5 }),
    (err) => err instanceof PrivateByteDataError && err.isPaymentRequired && err.code === 'insufficient_balance',
  );
});

test('OpenAI, Vercel AI, and LangChain tool adapters execute against client', async () => {
  const client = new PrivateByteData({
    apiKey: 'pbs_test_key',
    fetch: async (url) => {
      if (String(url).endsWith('/api/v1/data')) {
        return jsonRes({
          catalogue: [{ platform: 'ats_jobs', action: 'greenhouse', name: 'Greenhouse Jobs' }],
          pricing: {},
        });
      }
      return jsonRes({ request_id: 'r1', endpoint: 'ats_jobs/greenhouse', status: 'succeeded', charged_micros: 3000, data: { records: [{ title: 'SWE' }] } });
    },
  });

  const oai = createOpenAITools(client);
  assert.equal(oai.tools.length, 3);
  const listed = await oai.executeToolCall('privatebyte_list_data_apis', JSON.stringify({ platform: 'ats_jobs' }));
  assert.equal(listed.total, 1);

  const vercel = createVercelAITools(client);
  const runRes = await vercel.privatebyte_run_data_api.execute({ platform: 'ats_jobs', action: 'greenhouse', input: { target: 'stripe' } });
  assert.equal(runRes.status, 'succeeded');

  const lc = createLangChainTools(client);
  assert.equal(lc.length, 3);
  const lcOut = JSON.parse(await lc[0].func({ query: 'greenhouse' }));
  assert.equal(lcOut.total, 1);
});

test('PrivateByteData.trial() mints a 24h pbt_ key and runs owned endpoints cleanly', async () => {
  const seen = [];
  const client = await PrivateByteData.trial({
    fetch: async (url, init) => {
      seen.push({ url: String(url), method: init.method, auth: init.headers?.Authorization });
      if (String(url).endsWith('/api/v1/data/trial-key')) {
        return jsonRes({
          api_key: 'pbt_test_instant_key_123456789012',
          token_type: 'Bearer',
          expires_in_seconds: 86400,
          remaining_calls: 20,
          total_calls: 20,
          sample_limit_per_call: 10,
          trial_endpoints_count: 128,
          upgrade_url: 'https://my.privatebyte.com/data',
          mcp_keyless_url: 'https://mcp.privatebyte.com/mcp',
        }, 201);
      }
      return jsonRes({
        request_id: 'trl_1',
        endpoint: 'wikipedia/summary',
        status: 'succeeded',
        charged_usd: 0,
        data: { records: [{ title: 'OpenAI' }] },
      });
    },
  });
  assert.equal(client.trialInfo?.remaining_calls, 20);
  const res = await client.run('wikipedia/summary', { target: 'OpenAI' });
  assert.equal(res.status, 'succeeded');
  assert.equal(seen[0].url, 'https://my.privatebyte.com/api/v1/data/trial-key');
  assert.equal(seen[1].auth, 'Bearer pbt_test_instant_key_123456789012');
});
