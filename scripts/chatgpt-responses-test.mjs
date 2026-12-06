import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const store = new Map();
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k)
};

const ai = await import(pathToFileURL(path.join(root, 'ai.js')).href);
const rt = await import(pathToFileURL(path.join(root, 'agent-runtime.js')).href);

const ssePayload = [
  'event: response.created\ndata: ' + JSON.stringify({ type: 'response.created', response: { id: 'resp_1' } }),
  'event: response.output_text.delta\ndata: ' + JSON.stringify({ type: 'response.output_text.delta', delta: '你好' }),
  'event: response.output_text.delta\ndata: ' + JSON.stringify({ type: 'response.output_text.delta', delta: '，我是 gpt-6.2-astra！' }),
  'event: response.output_text.done\ndata: ' + JSON.stringify({ type: 'response.output_text.done', text: '你好，我是 gpt-6.2-astra！' }),
  'event: response.completed\ndata: ' + JSON.stringify({ type: 'response.completed', response: { id: 'resp_1', status: 'completed', usage: { input_tokens: 12, output_tokens: 18, total_tokens: 30 } } })
].join('\n\n') + '\n\n';

const seen = [];
const srv = http.createServer(async (req, res) => {
  let raw = '';
  for await (const c of req) raw += c;
  const b = JSON.parse(raw || '{}');
  seen.push({ url: req.url, body: b });
  if (b.store !== false) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { message: 'Store must be set to false' } }));
    return;
  }
  if (b.stream !== true) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { message: 'Stream must be set to true' } }));
    return;
  }
  if (!b.instructions) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { message: 'Instructions are required' } }));
    return;
  }
  if (b.model === 'fail-model') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.end('event: response.failed\ndata: ' + JSON.stringify({ type: 'response.failed', response: { error: { message: 'subscription_sharing_usage_limit_exceeded' } } }) + '\n\n');
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  res.end(ssePayload);
});

await new Promise(r => srv.listen(0, '127.0.0.1', r));
try {
  const baseUrl = `http://127.0.0.1:${srv.address().port}/v1`;
  const deltas = [];
  const r1 = await rt.streamDirectChat({
    cfg: { provider: 'chatgpt', proto: 'openai-responses', baseUrl, apiKey: 'tok_live', model: 'gpt-6.2-astra' },
    messages: [{ role: 'user', content: '你好' }],
    onDelta: d => deltas.push(d)
  });
  assert.equal(r1, '你好，我是 gpt-6.2-astra！');
  assert.deepEqual(deltas, ['你好', '，我是 gpt-6.2-astra！']);

  globalThis.window = {
    Capacitor: {
      Plugins: {
        CapacitorHttp: {
          async post({ url, headers, data }) {
            const fr = await fetch(url, { method: 'POST', headers, body: JSON.stringify(data) });
            return { status: fr.status, data: await fr.text() };
          }
        }
      }
    }
  };
  const r2 = await ai.complete(
    [{ role: 'user', content: '你好' }],
    { provider: 'chatgpt', proto: 'openai-responses', baseUrl, apiKey: 'tok_live', model: 'gpt-6.2-astra' }
  );
  assert.equal(r2, '你好，我是 gpt-6.2-astra！');

  let failedMsg = '';
  try {
    await rt.streamDirectChat({
      cfg: { provider: 'chatgpt', proto: 'openai-responses', baseUrl, apiKey: 'tok_live', model: 'fail-model' },
      messages: [{ role: 'user', content: '你好' }]
    });
  } catch (e) {
    failedMsg = e.message;
  }
  assert.equal(failedMsg, 'subscription_sharing_usage_limit_exceeded');

  console.log(JSON.stringify({ passed: true, calls: seen.length, firstBody: seen[0].body }));
} finally {
  srv.close();
}
