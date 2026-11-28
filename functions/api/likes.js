/**
 * Cloudflare Pages Function: /api/likes
 * 全站 Mod 实时点赞接口（基于 Cloudflare KV 绑定 `MOD_KV`，零服务器成本；未绑定 KV 时优雅降级不报错）
 *
 * - GET  /api/likes -> { ok: true, mode: 'kv'|'local', counts: { [modId]: number } }
 * - POST /api/likes { modId, action: 'like'|'unlike' } -> { ok: true, modId, count, liked }
 */
const COUNTS_KEY = 'likes:counts';

function jsonRes(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

async function hashIp(ip) {
  const data = new TextEncoder().encode('sao_mod_like_v1:' + String(ip || 'anon'));
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest)).slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function onRequestGet({ env }) {
  if (!env || !env.MOD_KV) {
    return jsonRes({ ok: true, mode: 'local', counts: {} });
  }
  try {
    const raw = await env.MOD_KV.get(COUNTS_KEY);
    const counts = raw ? JSON.parse(raw) : {};
    return jsonRes({ ok: true, mode: 'kv', counts: counts && typeof counts === 'object' ? counts : {} });
  } catch (err) {
    return jsonRes({ ok: false, error: '读取点赞数据失败' }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  let body = null;
  try {
    body = await request.json();
  } catch (e) {
    return jsonRes({ ok: false, error: '请求体必须是合法 JSON' }, 400);
  }
  const modId = String((body && body.modId) || '').trim();
  const action = body && body.action === 'unlike' ? 'unlike' : 'like';
  if (!modId || !/^[A-Za-z0-9_\u4e00-\u9fa5-]{1,48}$/.test(modId)) {
    return jsonRes({ ok: false, error: '无效的 Mod ID' }, 400);
  }

  if (!env || !env.MOD_KV) {
    return jsonRes({ ok: true, mode: 'local', modId, count: action === 'like' ? 1 : 0, liked: action === 'like' });
  }

  try {
    const ip = request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || 'anon';
    const ipKey = `liked:${await hashIp(ip)}:${modId}`;
    const alreadyLiked = !!(await env.MOD_KV.get(ipKey));

    const raw = await env.MOD_KV.get(COUNTS_KEY);
    const counts = raw ? JSON.parse(raw) : {};
    let cur = Math.max(0, Number(counts[modId]) || 0);
    let liked = alreadyLiked;

    if (action === 'like' && !alreadyLiked) {
      cur += 1;
      liked = true;
      await env.MOD_KV.put(ipKey, '1', { expirationTtl: 60 * 60 * 24 * 180 });
    } else if (action === 'unlike' && alreadyLiked) {
      cur = Math.max(0, cur - 1);
      liked = false;
      await env.MOD_KV.delete(ipKey);
    }

    counts[modId] = cur;
    await env.MOD_KV.put(COUNTS_KEY, JSON.stringify(counts));
    return jsonRes({ ok: true, mode: 'kv', modId, count: cur, liked });
  } catch (err) {
    return jsonRes({ ok: false, error: '更新点赞失败：' + (err && err.message ? err.message : String(err)) }, 500);
  }
}
