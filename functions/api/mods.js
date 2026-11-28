/**
 * Cloudflare Pages Function: /api/mods
 * 读取已审核通过并发布至 MOD_KV 的社区 Mod 列表，供工坊首页与官方示例自动合并渲染：
 *   - GET /api/mods               -> { ok: true, mode: 'kv'|'static', items: [...] }
 *   - GET /api/mods?download=<id> -> 直接下载该社区 Mod 的 .json / .js 源文件
 */
const PUB_INDEX_KEY = 'pub:index';

function jsonRes(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export async function onRequestGet({ request, env }) {
  if (!env || !env.MOD_KV) {
    return jsonRes({ ok: true, mode: 'static', items: [] });
  }

  const url = new URL(request.url);
  const dlId = (url.searchParams.get('download') || '').trim();
  if (dlId) {
    const raw = await env.MOD_KV.get(`pub:mod:${dlId}`);
    if (!raw) return jsonRes({ ok: false, error: '未找到该 Mod' }, 404);
    const item = JSON.parse(raw);
    const fname = item.filename || `${dlId}.${item.kind === 'js' ? 'js' : 'json'}`;
    return new Response(String(item.code || ''), {
      status: 200,
      headers: {
        'Content-Type': item.kind === 'js' ? 'application/javascript; charset=utf-8' : 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fname)}`,
        'Cache-Control': 'no-store',
      },
    });
  }

  try {
    const idxRaw = await env.MOD_KV.get(PUB_INDEX_KEY);
    const ids = idxRaw ? JSON.parse(idxRaw) : [];
    if (!Array.isArray(ids) || !ids.length) {
      return jsonRes({ ok: true, mode: 'kv', items: [] });
    }
    const items = [];
    for (const id of ids) {
      const raw = await env.MOD_KV.get(`pub:mod:${id}`);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.id) items.push(parsed);
      } catch (e) {}
    }
    return jsonRes({ ok: true, mode: 'kv', items });
  } catch (err) {
    return jsonRes({ ok: false, error: '读取社区 Mod 列表失败' }, 500);
  }
}
