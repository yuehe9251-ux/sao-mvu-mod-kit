/**
 * Cloudflare Pages Function: /api/review
 * 站长一键审核端点（搭配 Discord Webhook 卡片直链，零 Discord Bot 配置）：
 *   - GET  /api/review?id=<subId|modId>&action=approve|reject|unpublish&token=<hmac>
 *     展示 SAO 暗黑玻璃确认页（绝不在 GET 里修改数据，彻底防止 Discord 链接预览爬虫误触发审核！）
 *   - POST /api/review
 *     二次校验 HMAC 签名后执行上架（写入 MOD_KV pub:index + pub:mod:<id>）、拒绝或一键下架，并自动向 Discord 回执！
 */
const PUB_INDEX_KEY = 'pub:index';

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function hmacHex(secret, message) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(String(secret)),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(String(message)));
  return Array.from(new Uint8Array(sig)).slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function timingSafeEq(a, b) {
  const sa = String(a || '');
  const sb = String(b || '');
  if (sa.length !== sb.length || !sa.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  return diff === 0;
}

function getSecret(env) {
  return String((env && (env.REVIEW_SECRET || env.DISCORD_WEBHOOK_URL)) || '').trim();
}

function htmlPage(title, bodyHtml, status = 200) {
  const doc = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>${esc(title)} · SAO-MVU Mod 审核台</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;min-height:100vh;padding:24px 16px;font:14px/1.6 "Noto Sans SC",system-ui,sans-serif;color:#e6f1fb;
    background:radial-gradient(circle at 18% 0%,rgba(90,210,255,.16),transparent 42%),linear-gradient(180deg,#060c14,#0b1320);
    display:flex;align-items:center;justify-content:center}
  .card{width:100%;max-width:720px;background:rgba(13,22,36,.92);border:1px solid rgba(90,210,255,.32);border-radius:16px;
    padding:22px 24px;box-shadow:0 24px 60px rgba(0,0,0,.55)}
  .pill{display:inline-block;padding:3px 10px;border-radius:999px;font-size:12px;font-weight:700;
    background:rgba(90,210,255,.14);border:1px solid rgba(90,210,255,.36);color:#9be8ff;margin-bottom:10px}
  .pill.ok{background:rgba(62,230,168,.14);border-color:rgba(62,230,168,.42);color:#9bf7d3}
  .pill.err{background:rgba(248,113,113,.14);border-color:rgba(248,113,113,.42);color:#fecaca}
  h1{margin:0 0 8px;font-size:22px;color:#fff}
  .meta{color:#91aac4;font-size:12.5px;margin-bottom:12px}
  .desc{padding:10px 12px;border-radius:10px;background:rgba(7,13,22,.82);border:1px solid rgba(90,210,255,.18);margin-bottom:14px;color:#cfe2f4}
  pre{margin:0 0 16px;padding:12px;max-height:320px;overflow:auto;border-radius:10px;background:#050a11;
    border:1px solid rgba(90,210,255,.2);color:#bfe5ff;font:12px/1.5 ui-monospace,Consolas,monospace;white-space:pre-wrap;word-break:break-word}
  .actions{display:flex;gap:10px;flex-wrap:wrap;margin-top:8px}
  .btn{appearance:none;border:1px solid rgba(90,210,255,.45);border-radius:10px;padding:11px 18px;font-size:14px;font-weight:700;
    cursor:pointer;text-decoration:none;color:#eaf6ff;background:rgba(18,34,54,.85);transition:.15s;display:inline-flex;align-items:center;gap:6px}
  .btn:hover{filter:brightness(1.12)}
  .btn.approve{border-color:#3ee6a8;background:linear-gradient(135deg,rgba(62,230,168,.32),rgba(14,72,54,.92));color:#c8ffea}
  .btn.reject{border-color:#f87171;background:linear-gradient(135deg,rgba(248,113,113,.28),rgba(90,22,22,.92));color:#ffe4e6}
  .btn.primary{border-color:#5ad2ff;background:linear-gradient(135deg,rgba(90,210,255,.28),rgba(18,52,86,.92))}
</style>
</head>
<body><div class="card">${bodyHtml}</div></body>
</html>`;
  return new Response(doc, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

async function notifyDiscord(env, content) {
  const webhookUrl = env && String(env.DISCORD_WEBHOOK_URL || '').trim();
  if (!webhookUrl) return;
  try {
    await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'SAO-MVU Mod 工坊投稿娘',
        content,
      }),
    });
  } catch (e) {}
}

export async function onRequestGet({ request, env }) {
  if (!env || !env.MOD_KV) {
    return htmlPage('未绑定 KV', '<span class="pill err">配置缺失</span><h1>未检测到 MOD_KV 绑定</h1><p class="meta">请先在 Cloudflare Pages 绑定 MOD_KV。</p>', 503);
  }
  const secret = getSecret(env);
  if (!secret) {
    return htmlPage('配置缺失', '<span class="pill err">配置缺失</span><h1>未配置审核密钥</h1>', 503);
  }

  const url = new URL(request.url);
  const id = (url.searchParams.get('id') || '').trim();
  const action = (url.searchParams.get('action') || '').trim();
  const token = (url.searchParams.get('token') || '').trim();

  if (!id || !['approve', 'reject', 'unpublish'].includes(action)) {
    return htmlPage('无效链接', '<span class="pill err">参数无效</span><h1>审核链接参数不完整</h1>', 400);
  }
  const expected = await hmacHex(secret, `${action}:${id}`);
  if (!timingSafeEq(token, expected)) {
    return htmlPage('签名无效', '<span class="pill err">鉴权失败</span><h1>审核链接签名无效或已被篡改</h1>', 403);
  }

  if (action === 'unpublish') {
    const rawPub = await env.MOD_KV.get(`pub:mod:${id}`);
    if (!rawPub) {
      return htmlPage('已下架', `<span class="pill">无需重复操作</span><h1>Mod「${esc(id)}」已不在工坊首页</h1><div class="actions"><a class="btn primary" href="/">返回 Mod 创意工坊</a></div>`);
    }
    const item = JSON.parse(rawPub);
    return htmlPage('确认下架', `
      <span class="pill err">下架确认</span>
      <h1>确认从工坊首页下架「${esc(item.name)}」？</h1>
      <div class="meta">ID: <code>${esc(item.id)}</code> · 作者：${esc(item.author)} · 类型：${esc(item.kind.toUpperCase())}</div>
      <div class="desc">${esc(item.desc)}</div>
      <form method="POST" action="/api/review" class="actions">
        <input type="hidden" name="id" value="${esc(id)}">
        <input type="hidden" name="action" value="unpublish">
        <input type="hidden" name="token" value="${esc(token)}">
        <button type="submit" class="btn reject">🗑️ 确认立即下架</button>
        <a class="btn" href="/">取消并返回工坊</a>
      </form>
    `);
  }

  const rawPending = await env.MOD_KV.get(`pending:${id}`);
  if (!rawPending) {
    return htmlPage('已处理或已过期', `
      <span class="pill">记录已处理</span>
      <h1>该条投稿已完成审核或已过期</h1>
      <p class="meta">投稿编号：<code>${esc(id)}</code></p>
      <div class="actions"><a class="btn primary" href="/">前往 Mod 创意工坊查看</a></div>
    `);
  }

  const rec = JSON.parse(rawPending);
  const item = rec.item || {};
  const isApprove = action === 'approve';
  const altAction = isApprove ? 'reject' : 'approve';
  const altToken = await hmacHex(secret, `${altAction}:${id}`);

  return htmlPage(isApprove ? '确认通过上架' : '确认拒绝投稿', `
    <span class="pill ${isApprove ? 'ok' : 'err'}">${isApprove ? '✅ 准备上架至 mod.yuehemagical.top' : '❌ 准备拒绝并删除投稿'}</span>
    <h1>🧩 ${esc(item.name || id)}</h1>
    <div class="meta">
      Mod ID：<code>${esc(item.id)}</code> · 版本：v${esc(item.version || '1.0.0')} · 作者：${esc(item.author || '匿名')} · 联系：${esc(rec.contact || '未留')}
    </div>
    <div class="desc">${esc(item.desc || '（无简介）')}</div>
    <pre>${esc(String(item.code || '').slice(0, 12000))}</pre>
    <div class="actions">
      <form method="POST" action="/api/review" style="display:inline">
        <input type="hidden" name="id" value="${esc(id)}">
        <input type="hidden" name="action" value="${esc(action)}">
        <input type="hidden" name="token" value="${esc(token)}">
        <button type="submit" class="btn ${isApprove ? 'approve' : 'reject'}">${isApprove ? '✅ 确认通过并 1 秒上架工坊首页' : '❌ 确认拒绝并删除此投稿'}</button>
      </form>
      <form method="POST" action="/api/review" style="display:inline">
        <input type="hidden" name="id" value="${esc(id)}">
        <input type="hidden" name="action" value="${esc(altAction)}">
        <input type="hidden" name="token" value="${esc(altToken)}">
        <button type="submit" class="btn">${isApprove ? '改为拒绝' : '改为通过上架'}</button>
      </form>
      <a class="btn" href="/">取消</a>
    </div>
  `);
}

export async function onRequestPost({ request, env }) {
  if (!env || !env.MOD_KV) {
    return htmlPage('未绑定 KV', '<span class="pill err">错误</span><h1>MOD_KV 未绑定</h1>', 503);
  }
  const secret = getSecret(env);
  if (!secret) {
    return htmlPage('配置缺失', '<span class="pill err">错误</span><h1>未配置审核密钥</h1>', 503);
  }

  let id = '';
  let action = '';
  let token = '';
  const ct = request.headers.get('Content-Type') || '';
  if (ct.includes('application/json')) {
    const b = await request.json().catch(() => ({}));
    id = String(b.id || '').trim();
    action = String(b.action || '').trim();
    token = String(b.token || '').trim();
  } else {
    const fd = await request.formData();
    id = String(fd.get('id') || '').trim();
    action = String(fd.get('action') || '').trim();
    token = String(fd.get('token') || '').trim();
  }

  if (!id || !['approve', 'reject', 'unpublish'].includes(action)) {
    return htmlPage('参数无效', '<span class="pill err">错误</span><h1>请求参数无效</h1>', 400);
  }
  const expected = await hmacHex(secret, `${action}:${id}`);
  if (!timingSafeEq(token, expected)) {
    return htmlPage('签名无效', '<span class="pill err">鉴权失败</span><h1>审核签名校验失败</h1>', 403);
  }

  const origin = new URL(request.url).origin;

  if (action === 'approve') {
    const rawPending = await env.MOD_KV.get(`pending:${id}`);
    if (!rawPending) {
      return htmlPage('已处理', '<span class="pill">已处理</span><h1>该投稿已经处理过或不存在</h1><div class="actions"><a class="btn primary" href="/">前往工坊首页</a></div>');
    }
    const rec = JSON.parse(rawPending);
    const item = Object.assign({}, rec.item, {
      community: true,
      publishedAt: new Date().toISOString(),
    });
    const modId = item.id;

    await env.MOD_KV.put(`pub:mod:${modId}`, JSON.stringify(item));
    const idxRaw = await env.MOD_KV.get(PUB_INDEX_KEY);
    const idx = idxRaw ? JSON.parse(idxRaw) : [];
    const nextIdx = [modId, ...(Array.isArray(idx) ? idx.filter((x) => x !== modId) : [])];
    await env.MOD_KV.put(PUB_INDEX_KEY, JSON.stringify(nextIdx));
    await env.MOD_KV.delete(`pending:${id}`);

    const unpubTok = await hmacHex(secret, `unpublish:${modId}`);
    const unpubUrl = `${origin}/api/review?id=${encodeURIComponent(modId)}&action=unpublish&token=${unpubTok}`;

    await notifyDiscord(
      env,
      `✅ **已通过并上架工坊首页**：**${item.name}** (\`${modId}\`，作者：${item.author})\n🌐 线上访问：${origin}/\n🗑️ 如需撤回：[点此一键下架](${unpubUrl})`,
    );

    return htmlPage('上架成功', `
      <span class="pill ok">🎉 已立即上线</span>
      <h1>「${esc(item.name)}」已成功上架工坊首页！</h1>
      <div class="meta">Mod ID：<code>${esc(modId)}</code> · 玩家刷新首页即可复制、下载、沙盒预览与点赞</div>
      <div class="actions">
        <a class="btn primary" href="/">🌐 打开 Mod 创意工坊查看</a>
        <a class="btn reject" href="${esc(unpubUrl)}">🗑️ 误操作？点此下架</a>
      </div>
    `);
  }

  if (action === 'reject') {
    const rawPending = await env.MOD_KV.get(`pending:${id}`);
    let name = id;
    if (rawPending) {
      try { name = JSON.parse(rawPending).item?.name || id; } catch (e) {}
      await env.MOD_KV.delete(`pending:${id}`);
    }
    await notifyDiscord(env, `❌ **已拒绝并清理投稿**：**${name}** (\`${id}\`)`);
    return htmlPage('已拒绝', `
      <span class="pill err">已拒绝</span>
      <h1>已拒绝并删除投稿「${esc(name)}」</h1>
      <div class="actions"><a class="btn primary" href="/">返回 Mod 创意工坊</a></div>
    `);
  }

  // unpublish
  const rawPub = await env.MOD_KV.get(`pub:mod:${id}`);
  let name = id;
  if (rawPub) {
    try { name = JSON.parse(rawPub).name || id; } catch (e) {}
  }
  await env.MOD_KV.delete(`pub:mod:${id}`);
  const idxRaw = await env.MOD_KV.get(PUB_INDEX_KEY);
  if (idxRaw) {
    const idx = JSON.parse(idxRaw);
    const nextIdx = Array.isArray(idx) ? idx.filter((x) => x !== id) : [];
    await env.MOD_KV.put(PUB_INDEX_KEY, JSON.stringify(nextIdx));
  }
  await notifyDiscord(env, `🗑️ **已从工坊首页下架**：**${name}** (\`${id}\`)`);
  return htmlPage('已下架', `
    <span class="pill">已下架</span>
    <h1>已将「${esc(name)}」从工坊首页下架</h1>
    <div class="actions"><a class="btn primary" href="/">返回 Mod 创意工坊</a></div>
  `);
}
