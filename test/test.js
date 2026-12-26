import test from 'node:test';
import assert from 'node:assert/strict';
import { checkUrl, isPrivateIp, fetchPage } from '../lib/fetch-page.js';
import { keepProven, runAi } from '../lib/ai.js';

test('addresses without https work', () => {
  assert.equal(checkUrl('example.org').href, 'https://example.org/');
  assert.equal(checkUrl('example.org:443/a').href, 'https://example.org/a');
});
test('private and odd addresses are refused', () => {
  for (const u of ['localhost', 'http://127.0.0.1', 'http://2130706433', 'http://0x7f.1', 'http://[::1]', 'http://[::ffff:127.0.0.1]', '10.0.0.4', 'http://169.254.169.254/x', 'file:///etc/passwd', 'http://a:b@example.org', 'http://example.org:22', 'http://router.local', 'http://localhost.', ''])
    assert.throws(() => checkUrl(u), undefined, u);
});
test('private IP ranges', () => {
  for (const ip of ['10.1.1.1', '172.20.0.1', '192.168.1.1', '100.64.0.1', '0.0.0.0', '::1', 'fe80::1', 'fd00::1', '::ffff:10.0.0.1']) assert.ok(isPrivateIp(ip), ip);
  for (const ip of ['8.8.8.8', '172.32.0.1', '100.128.0.1', '2606:4700::1111', '192.0.2.200'.replace('2.200', '66.1')]) assert.ok(!isPrivateIp(ip), ip);
});
test('a redirect or a name that leads to a private network is refused', async () => {
  const fetcher = async () => new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/admin' } });
  await assert.rejects(fetchPage('example.org', { fetcher, resolve: async () => ['93.184.216.34'] }), /public website/);
  await assert.rejects(fetchPage('example.org', { fetcher, resolve: async () => ['192.168.0.9'] }), /public website/);
});
test('the page charset is respected', async () => {
  const fetcher = async () => new Response(new Uint8Array([0x3c, 0x70, 0x3e, 0xe9]), { headers: { 'content-type': 'text/html; charset=iso-8859-1' } });
  assert.equal((await fetchPage('example.org', { fetcher })).html, '<p>é');
});
test('AI findings must quote the page exactly', () => {
  const items = [{ id: 1, type: 'link', text: 'Read more' }, { id: 2, type: 'image', text: 'photo2' }];
  const good = { id: 1, quote: 'Read more', why: 'Vague.', better: 'Read more about eye tests' };
  assert.deepEqual(keepProven([good, good, { id: 2, quote: 'photo 2', why: 'x', better: 'y' }, { id: 9, quote: 'z', why: 'x', better: 'y' }, { id: 2, quote: 'photo2', why: 'x', better: ' ' }], items), [good]);
  assert.deepEqual(keepProven([{ ...good, better: 'Eye tests' }], items), []);
  assert.deepEqual(keepProven(null, items), []);
});
test('an AI answer that invents text never reaches the page', async () => {
  const answer = [{ id: 1, quote: 'Read more', why: 'Vague.', better: 'Read more about fees' }, { id: 1, quote: 'Click here', why: 'x', better: 'y' }];
  let sent;
  const env = { GEMINI_API_KEY: 'test', fetcher: async (u, o) => { sent = o; return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] }); } };
  const out = await runAi({ kind: 'review', items: [{ id: 1, type: 'link', text: 'Read more', near: 'Fees' }] }, env);
  assert.equal(out.findings.length, 1); assert.equal(out.dropped, 1); assert.equal(sent.headers['x-goog-api-key'], 'test');
});
test('AI is refused politely without a key', () => assert.rejects(runAi({ kind: 'review', items: [] }, {}), /not set up/));
