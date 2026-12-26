// Cloudflare Pages entry point.
import { handleApi } from '../../lib/api.js';
export const onRequest = ({ request, env }) => handleApi(request, env);
