import assert from 'node:assert/strict';
import http from 'node:http';
import { describeAiFailure } from '../ai.js';
import { streamDirectChat } from '../agent-runtime.js';

const messages = [{ role: 'user', content: 'test' }];
const privateMarker = 'PRIVATE_SYNTHETIC_TOKEN';
const scenarios = [
  { status: 401, message: 'invalid credentials ' + privateMarker, category: 'authorization' },
  { status: 404, message: 'unavailable model ' + privateMarker, category: 'model-unavailable' },
  { status: 429, message: 'rate limit ' + privateMarker, category: 'rate-limit' },
  { status: 429, message: 'insufficient_quota ' + privateMarker, category: 'quota' },
  { status: 400, message: 'unsupported parameter ' + privateMarker, category: 'invalid-request' },
  { status: 503, message: 'service unavailable ' + privateMarker, category: 'service' }
];
let scenario;
const server = http.createServer(async (req,res) => {
  for await (const _ of req) {}
  res.writeHead(scenario.status, {'Content-Type':'application/json'});
  res.end(JSON.stringify({error:{message:scenario.message}}));
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
try {
  for (scenario of scenarios) {
    try {
      await streamDirectChat({cfg:{provider:'chatgpt',proto:'openai-responses',baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',apiKey:'fake-test',model:'test-model'},messages});
      assert.fail('Expected HTTP error');
    } catch (e) {
      const result = describeAiFailure(e,'test-model');
      assert.equal(result.category, scenario.category);
      assert.equal(result.status, scenario.status);
      assert.equal(result.phase,'模型请求');
      assert.ok(!JSON.stringify(result).includes(privateMarker),'Never persist raw provider error');
    }
  }
  assert.equal(describeAiFailure(Object.assign(new Error('subscription_sharing_usage_limit_exceeded'),{phase:'model-response'})).category,'quota');
  assert.equal(describeAiFailure(Object.assign(new Error('Could not refresh'),{code:'AUTH_EXPIRED',phase:'auth-refresh'})).needsReconnect,true);
  assert.equal(describeAiFailure(Object.assign(new Error('UnknownHostException'),{isNetworkError:true,phase:'transport'})).category,'dns');
  assert.equal(describeAiFailure(new Error('TLS handshake failed')).category,'tls');
  assert.equal(describeAiFailure(new Error('No reply within 90s')).category,'timeout');
  console.log('AI error diagnostics: 11 regression cases passed.');
} finally { server.closeAllConnections(); await new Promise(r=>server.close(r)); }
