// Fetches a public web page (or image) for a visitor, and refuses anything
// that could reach a private network.
export class UserError extends Error {}

const PRIVATE_V4 = [
  [0, 8], [10, 8], [100.64, 10], [127, 8], [169.254, 16], [172.16, 12],
  [192.0, 24], [192.168, 16], [198.18, 15], [224, 4], [240, 4],
];

export function isPrivateIp(ip) {
  const mapped = ip.toLowerCase().match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) ip = mapped[1];
  if (ip.includes(':')) {
    // Only global unicast (2000::/3) is public.
    return !/^[23]/.test(ip) || /^(2002|2001:0?db8|2001:0*:)/i.test(ip) || ip.split(':')[0].length !== 4;
  }
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some((n) => !(n >= 0 && n <= 255))) return true;
  const n = ((p[0] << 24) | (p[1] << 16) | (p[2] << 8) | p[3]) >>> 0;
  return PRIVATE_V4.some(([net, bits]) => {
    const [a, b = 0] = String(net).split('.').map(Number);
    const base = ((a << 24) | (b << 16)) >>> 0;
    const size = 2 ** (32 - bits);
    return n >= base && n < base + size;
  });
}

export function checkUrl(input) {
  let url;
  const text = String(input || '').trim();
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) && !/^[^/]+:\d+(\/|$)/.test(text) ? text : `https://${text}`);
  } catch {
    throw new UserError('That does not look like a web address. Try something like example.org');
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw new UserError('Only http and https addresses work here.');
  if (url.username || url.password) throw new UserError('Remove the user name and password from the address.');
  if (url.port && !['80', '443'].includes(url.port)) throw new UserError('Only public websites on the usual ports work here.');
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  const isIp = host.includes(':') || /^[\d.]+$/.test(host);
  if ((isIp && isPrivateIp(host)) || !(/\./.test(host) || isIp) || /(^|\.)(localhost|local|internal|test|lan|home|arpa)$/i.test(host)) {
    throw new UserError('That address is not a public website. Use "Paste HTML" for a page on your own computer.');
  }
  return url;
}

async function readLimited(res, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.length;
    if (size > limit) throw new UserError('That page is too large to check.');
    chunks.push(chunk);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

// `resolve(host)` returns the host's IP addresses. Node supplies it; on
// Cloudflare the platform itself cannot reach private networks.
export async function fetchPublic(input, { resolve, accept, limit, fetcher = fetch }) {
  let url = checkUrl(input);
  const signal = AbortSignal.timeout(15000);
  for (let hop = 0; hop < 6; hop++) {
    if (resolve) {
      const ips = await resolve(url.hostname).catch(() => []);
      if (!ips.length) throw new UserError('No website was found at that address. Check the spelling.');
      if (ips.some(isPrivateIp)) throw new UserError('That address is not a public website.');
    }
    let res;
    try {
      res = await fetcher(url.href, {
        redirect: 'manual', signal,
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; HearMySite/1.0; accessibility check)', Accept: accept, 'Accept-Language': 'en' },
      });
    } catch {
      throw new UserError(signal.aborted ? 'The website took too long to answer.' : 'The website could not be reached.');
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      url = checkUrl(new URL(res.headers.get('location'), url).href);
      continue;
    }
    if (!res.ok) throw new UserError(`The website answered with an error (${res.status}). It may block automatic visitors. You can paste its HTML instead.`);
    const type = res.headers.get('content-type') || '';
    return { url: url.href, type, bytes: await readLimited(res, limit) };
  }
  throw new UserError('The website redirects too many times.');
}

export async function fetchPage(input, opts) {
  const { url, type, bytes } = await fetchPublic(input, { ...opts, accept: 'text/html,application/xhtml+xml', limit: 5e6 });
  if (type && !/html/i.test(type)) throw new UserError('That address is a file, not a web page.');
  const head = new TextDecoder('latin1').decode(bytes.slice(0, 2048));
  const charset = (type.match(/charset=["']?([\w-]+)/i) || head.match(/charset=["']?([\w-]+)/i) || [])[1] || 'utf-8';
  let decoder;
  try { decoder = new TextDecoder(charset); } catch { decoder = new TextDecoder(); }
  return { url, html: decoder.decode(bytes) };
}
