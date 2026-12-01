// Same-origin tutor routes for Campus dev and preview servers.
export function tutorMiddleware(req, res, next, env = process.env) {
  const API_BASE = (env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').replace(/\/+$/, '').replace(/\/v1$/, '');
  const DEFAULT_MODEL = env.TUTOR_MODEL || 'deepseek-flash';
  const API_KEY = env.DEEPSEEK_API_KEY;
  const pathname = req.url?.split('?')[0];
  if (pathname === '/api/tutor/health') {
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    res.end(
      JSON.stringify({
        ok: true,
        hasKey: Boolean(API_KEY),
        model: DEFAULT_MODEL,
        models: [...new Set([DEFAULT_MODEL, 'deepseek-flash', 'deepseek-v4-pro'])],
        base: API_BASE,
        vision: true,
      }),
    );
    return;
  }

  if (pathname === '/api/tutor/solve' && req.method === 'POST') {
    if (!API_KEY) {
      res.writeHead(503, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'no_key', message: '服务端未配置 DEEPSEEK_API_KEY' }));
      return;
    }
    const chunks = [];
    let bytes = 0;
    const limit = 16 * 1024 * 1024; // 图片 dataURL 可能很大
    req.on('data', (c) => {
      bytes += c.length;
      if (bytes > limit) {
        if (!res.writableEnded) res.writeHead(413).end('payload too large');
      } else chunks.push(c);
    });
    req.on('end', async () => {
      if (res.writableEnded) return;
      let body;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      } catch {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'bad_json' }));
        return;
      }
      if (!Array.isArray(body?.messages) || !body.messages.length) {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'messages_required' }));
        return;
      }
      const model = String(body.model || DEFAULT_MODEL);
      const effort = body.reasoning_effort ? String(body.reasoning_effort) : 'high';
      const messages = body.messages;
      const stream = body.stream !== false;

      const payload = {
        model,
        stream,
        messages,
        max_tokens: Number(body.max_tokens || 32000),
        temperature: Number(body.temperature ?? 0.3),
        reasoning_effort: effort,
      };
      if (body.thinking) payload.thinking = body.thinking;

      const ac = new AbortController();
      // 注意：不能用 req 的 close（请求体读完后就会触发，会把上游请求立刻打断），
      // 只有响应连接真正断开时才取消上游。
      res.on('close', () => {
        if (!res.writableEnded) ac.abort();
      });
      const guard = setTimeout(() => ac.abort(), 240_000);
      res.on('finish', () => clearTimeout(guard));
      try {
        const upstream = await fetch(`${API_BASE}/v1/chat/completions`, {
          method: 'POST',
          signal: ac.signal,
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${API_KEY}`,
          },
          body: JSON.stringify(payload),
        });

        if (!upstream.ok || !upstream.body) {
          await upstream.body?.cancel();
          res.writeHead(upstream.status || 502, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: 'upstream', status: upstream.status, message: upstream.status === 401 ? '模型服务拒绝了 API 密钥（401）' : '模型请求失败（HTTP ' + upstream.status + '）' }));
          return;
        }

        if (!stream) {
          const text = await upstream.text();
          res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
          res.end(text);
          return;
        }

        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache, no-transform',
          connection: 'keep-alive',
          'x-accel-buffering': 'no',
        });
        const reader = upstream.body.getReader();
        const decoder = new TextDecoder();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          res.write(decoder.decode(value, { stream: true }));
        }
        res.end();
      } catch (e) {
        if (!res.headersSent) {
          res.writeHead(502, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: 'proxy_failed', message: String(e?.message || e) }));
        } else {
          res.end();
        }
      }
    });
    return;
  }

  next();
}
