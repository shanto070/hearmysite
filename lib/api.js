import { fetchPage, UserError } from './fetch-page.js';
import { runAi } from './ai.js';

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});

// One handler for both the local Node server and Cloudflare Pages.
export async function handleApi(request, env, opts = {}) {
  const url = new URL(request.url);
  try {
    if (request.method === 'GET' && url.pathname === '/api/status') return json({ ai: Boolean(env.GEMINI_API_KEY) });
    if (request.method === 'GET' && url.pathname === '/api/page') return json(await fetchPage(url.searchParams.get('url'), opts));
    if (request.method === 'POST' && url.pathname === '/api/ai') {
      if (!/^application\/json/.test(request.headers.get('content-type') || '')) throw new UserError('Unknown request.');
      const text = await request.text();
      if (text.length > 60000) throw new UserError('That request is too large.');
      return json(await runAi(JSON.parse(text), env, opts));
    }
    return json({ error: 'Not found.' }, 404);
  } catch (e) {
    if (e instanceof UserError) return json({ error: e.message }, 400);
    console.error(e);
    return json({ error: 'Something went wrong on the server. Try again.' }, 500);
  }
}
