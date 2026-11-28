/**
 * Cloudflare Pages Function: /api/submit
 * 玩家网页免登 GitHub 直投 Mod 至 Discord 审核频道（Webhook 地址仅保存在 Cloudflare 加密环境变量 DISCORD_WEBHOOK_URL 中）
 *
 * - 支持自动校验 JSON 合法性、蜜罐防机器人、IP 频率冷却（60s），并同时发送精美 Embed 卡片 + 可直接下载的 .json/.js 源码附件！
 */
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
  const data = new TextEncoder().encode('sao_mod_sub_v1:' + String(ip || 'anon'));
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest)).slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function sanitizeFilename(raw, ext) {
  const base = String(raw || 'submitted-mod')
    .replace(/[^A-Za-z0-9_\u4e00-\u9fa5-]/g, '_')
    .slice(0, 48) || 'submitted-mod';
  return `${base}.${ext}`;
}

export async function onRequestPost({ request, env }) {
  let body = null;
  try {
    body = await request.json();
  } catch (e) {
    return jsonRes({ ok: false, error: '请求格式错误，需要 JSON 数据' }, 400);
  }

  // 蜜罐反垃圾拦截（真人用户不会填隐藏字段 website）
  if (body && String(body.website || '').trim()) {
    return jsonRes({ ok: true, message: '投稿已收到！' });
  }

  const webhookUrl = env && String(env.DISCORD_WEBHOOK_URL || '').trim();
  if (!webhookUrl || !/^https:\/\/(?:canary\.|ptb\.)?discord(?:app)?\.com\/api\/webhooks\//i.test(webhookUrl)) {
    return jsonRes({
      ok: false,
      error: '站长尚未在 Cloudflare Pages 环境变量中配置 DISCORD_WEBHOOK_URL，请稍后再试或改用 GitHub Issue 投稿。',
    }, 503);
  }

  const name = String((body && body.name) || '').trim().slice(0, 64);
  const modId = String((body && body.id) || '').trim().slice(0, 48);
  const author = String((body && body.author) || '').trim().slice(0, 40) || '匿名创作者';
  const contact = String((body && body.contact) || '').trim().slice(0, 60) || '未留';
  const kind = body && body.kind === 'js' ? 'js' : 'json';
  const desc = String((body && body.desc) || '').trim().slice(0, 400);
  const code = String((body && body.code) || '').trim();

  if (!name) return jsonRes({ ok: false, error: '请填写 Mod 名称' }, 400);
  if (!code) return jsonRes({ ok: false, error: '请粘贴或上传 Mod 源码' }, 400);
  if (code.length > 120000) return jsonRes({ ok: false, error: 'Mod 源码超过 120KB 上限，请精简后提交' }, 400);

  let parsedJson = null;
  if (kind === 'json') {
    try {
      parsedJson = JSON.parse(code);
      if (!parsedJson || typeof parsedJson !== 'object' || Array.isArray(parsedJson)) {
        return jsonRes({ ok: false, error: 'JSON Mod 顶层必须是对象 { ... }' }, 400);
      }
    } catch (e) {
      return jsonRes({ ok: false, error: 'JSON 语法校验失败：' + (e && e.message ? e.message : String(e)) }, 400);
    }
  }

  // IP 冷却防刷（若已绑定 MOD_KV，同一 IP 60 秒内限投 1 次）
  const ip = request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || 'anon';
  let rlKey = '';
  if (env && env.MOD_KV) {
    rlKey = `rl:submit:${await hashIp(ip)}`;
    const recent = await env.MOD_KV.get(rlKey);
    if (recent) {
      return jsonRes({ ok: false, error: '提交过于频繁，请等待 60 秒后再投稿。' }, 429);
    }
  }

  const finalId = modId || (parsedJson && parsedJson.id) || name;
  const ext = kind === 'js' ? 'js' : 'json';
  const filename = sanitizeFilename(finalId, ext);
  const wbCount = parsedJson && Array.isArray(parsedJson.worldbookEntries) ? parsedJson.worldbookEntries.length : 0;
  const barCount = parsedJson && Array.isArray(parsedJson.bars) ? parsedJson.bars.length : 0;
  const actCount = parsedJson && Array.isArray(parsedJson.combatActions) ? parsedJson.combatActions.length : 0;

  const summaryBits = [
    kind === 'json' ? '纯 JSON 直装' : 'JS 钩子脚本',
    `${(code.length / 1024).toFixed(1)} KB`,
  ];
  if (barCount) summaryBits.push(`状态条 ${barCount}`);
  if (actCount) summaryBits.push(`战技 ${actCount}`);
  if (wbCount) summaryBits.push(`主书规则 ${wbCount}`);

  const payload = {
    username: 'SAO-MVU Mod 工坊投稿娘',
    content: `📥 收到来自 **${author}** 的新 Mod 投稿：**${name}**（附件已自动附带 \`${filename}\`）`,
    embeds: [
      {
        title: `🧩 ${name}`,
        description: desc || '（创作者未填写简介）',
        color: kind === 'json' ? 0x3ee6a8 : 0xc084fc,
        fields: [
          { name: 'Mod ID', value: `\`${finalId}\``, inline: true },
          { name: '类型与规模', value: summaryBits.join(' · '), inline: true },
          { name: '作者署名', value: author, inline: true },
          { name: '联系方式', value: contact, inline: true },
        ],
        footer: { text: 'SAO-MVU Mod Workshop · mod.yuehemagical.top' },
        timestamp: new Date().toISOString(),
      },
    ],
  };

  const form = new FormData();
  form.append('payload_json', JSON.stringify(payload));
  form.append('files[0]', new Blob([code], { type: 'text/plain;charset=utf-8' }), filename);

  try {
    const resp = await fetch(webhookUrl, { method: 'POST', body: form });
    if (!resp.ok) {
      const errTxt = await resp.text().catch(() => '');
      return jsonRes({ ok: false, error: `Discord 投递失败 (${resp.status})：${errTxt.slice(0, 140)}` }, 502);
    }
    if (env && env.MOD_KV && rlKey) {
      await env.MOD_KV.put(rlKey, '1', { expirationTtl: 60 });
    }
    return jsonRes({ ok: true, message: `投稿「${name}」已成功发送至 Discord 审核频道！` });
  } catch (err) {
    return jsonRes({ ok: false, error: '连接 Discord 服务失败：' + (err && err.message ? err.message : String(err)) }, 502);
  }
}
