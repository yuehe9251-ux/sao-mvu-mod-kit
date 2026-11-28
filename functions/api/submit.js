/**
 * Cloudflare Pages Function: /api/submit
 * 玩家网页免登 GitHub 直投 Mod 至 Discord 审核频道，并暂存至 MOD_KV 生成加密的一键审核链接：
 *   - 站长在 Discord 点「✅ 点此审核并通过上架」→ 确认页点一下即可 1 秒上架 mod.yuehemagical.top 首页；
 *   - 零额外配置（自动使用 REVIEW_SECRET 或从 DISCORD_WEBHOOK_URL 派生 HMAC-SHA256 签名密钥）。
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

async function sha256Hex(text) {
  const data = new TextEncoder().encode(String(text || ''));
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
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

function sanitizeId(raw, fallback) {
  const clean = String(raw || fallback || 'community_mod')
    .trim()
    .replace(/[^A-Za-z0-9_\u4e00-\u9fa5-]/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return clean || 'community_mod';
}

function sanitizeFilename(raw, ext) {
  const base = sanitizeId(raw, 'submitted_mod');
  return `${base}.${ext}`;
}

function buildModCatalogItem({ finalId, name, author, desc, kind, filename, code, parsedJson }) {
  const tags = [kind === 'json' ? '纯JSON直装' : 'JS钩子', '社区投稿'];
  let counts = { vars: 0, bars: 0, bonuses: 0, actions: 0, wbEntries: 0, hasHooks: kind === 'js' };
  let version = '1.0.0';

  if (kind === 'json' && parsedJson) {
    version = String(parsedJson.version || '1.0.0').slice(0, 20);
    const varsCnt = parsedJson.vars && typeof parsedJson.vars === 'object' ? Object.keys(parsedJson.vars).length : 0;
    const barsCnt = Array.isArray(parsedJson.bars) ? parsedJson.bars.length : 0;
    const bonusCnt = Array.isArray(parsedJson.statBonuses) ? parsedJson.statBonuses.length : 0;
    const actCnt = Array.isArray(parsedJson.combatActions) ? parsedJson.combatActions.length : 0;
    const wbCnt = Array.isArray(parsedJson.worldbookEntries) ? parsedJson.worldbookEntries.length : 0;
    counts = { vars: varsCnt, bars: barsCnt, bonuses: bonusCnt, actions: actCnt, wbEntries: wbCnt, hasHooks: false };
    if (barsCnt) tags.push('状态条');
    if (wbCnt) tags.push('主书规则');
    if (bonusCnt) tags.push('动态加成');
    if (actCnt) tags.push('战斗技能');
    if (/@主角\.经验|hasEquip/.test(code)) tags.push('成长装备');
    if (/deltaPerHour/.test(code)) tags.push('时间演化');
  } else if (kind === 'js') {
    const vm = code.match(/version\s*:\s*['"`]([^'"`]+)['"`]/);
    if (vm) version = vm[1].trim().slice(0, 20);
    const hasBars = /\bbars\s*:\s*\[/.test(code);
    const hasActions = /\bcombatActions\s*:\s*\[/.test(code);
    counts = {
      vars: /\bvars\s*:\s*\{/.test(code) ? 1 : 0,
      bars: hasBars ? 1 : 0,
      bonuses: /\bstatBonuses\s*:\s*\[/.test(code) ? 1 : 0,
      actions: hasActions ? Math.max(1, (code.match(/apCost\s*:/g) || []).length) : 0,
      wbEntries: 0,
      hasHooks: /\bhooks\s*:/.test(code),
    };
    if (hasBars) tags.push('状态条');
    if (hasActions) tags.push('战斗技能');
    if (/counterAttack|onAfterHit/.test(code)) tags.push('弹反反击');
    if (/pullTurnOrder/.test(code)) tags.push('拉条插队');
  }

  return {
    id: finalId,
    name,
    version,
    author,
    desc: desc || '社区玩家投稿 Mod',
    kind,
    filename,
    tags,
    counts,
    community: true,
    json: kind === 'json' ? parsedJson : undefined,
    code,
    publishedAt: new Date().toISOString(),
  };
}

export async function onRequestPost({ request, env }) {
  let body = null;
  try {
    body = await request.json();
  } catch (e) {
    return jsonRes({ ok: false, error: '请求格式错误，需要 JSON 数据' }, 400);
  }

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

  const ip = request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || 'anon';
  let rlKey = '';
  if (env && env.MOD_KV) {
    rlKey = `rl:submit:${(await sha256Hex('sao_mod_sub_v1:' + ip)).slice(0, 16)}`;
    const recent = await env.MOD_KV.get(rlKey);
    if (recent) {
      return jsonRes({ ok: false, error: '提交过于频繁，请等待 60 秒后再投稿。' }, 429);
    }
  }

  const finalId = sanitizeId(modId || (parsedJson && parsedJson.id), name);
  const ext = kind === 'js' ? 'js' : 'json';
  const filename = sanitizeFilename(finalId, ext);
  const item = buildModCatalogItem({ finalId, name, author, desc, kind, filename, code, parsedJson });

  const summaryBits = [
    kind === 'json' ? '纯 JSON 直装' : 'JS 钩子脚本',
    `${(code.length / 1024).toFixed(1)} KB`,
  ];
  if (item.counts.bars) summaryBits.push(`状态条 ${item.counts.bars}`);
  if (item.counts.actions) summaryBits.push(`战技 ${item.counts.actions}`);
  if (item.counts.wbEntries) summaryBits.push(`主书规则 ${item.counts.wbEntries}`);

  // 若绑定了 MOD_KV，暂存待审记录并生成加密的一键审核直链（站长在 Discord 点一下即刻上架首页！）
  const fields = [
    { name: 'Mod ID', value: `\`${finalId}\``, inline: true },
    { name: '类型与规模', value: summaryBits.join(' · '), inline: true },
    { name: '作者署名', value: author, inline: true },
    { name: '联系方式', value: contact, inline: true },
  ];

  let subId = '';
  if (env && env.MOD_KV) {
    const rand = Array.from(crypto.getRandomValues(new Uint8Array(4)))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    subId = `sub_${Date.now().toString(36)}_${rand}`;
    const secret = String(env.REVIEW_SECRET || webhookUrl);
    const approveTok = await hmacHex(secret, `approve:${subId}`);
    const rejectTok = await hmacHex(secret, `reject:${subId}`);
    const origin = new URL(request.url).origin;
    const approveUrl = `${origin}/api/review?id=${encodeURIComponent(subId)}&action=approve&token=${approveTok}`;
    const rejectUrl = `${origin}/api/review?id=${encodeURIComponent(subId)}&action=reject&token=${rejectTok}`;

    await env.MOD_KV.put(
      `pending:${subId}`,
      JSON.stringify({ subId, contact, submittedAt: new Date().toISOString(), item }),
      { expirationTtl: 60 * 60 * 24 * 30 },
    );

    fields.push({
      name: '⚡ 站长一键审核（点击确认后 1 秒上架工坊首页）',
      value: `[✅ 通过并立即上架](${approveUrl})　｜　[❌ 拒绝并删除](${rejectUrl})`,
      inline: false,
    });
  }

  const payload = {
    username: 'SAO-MVU Mod 工坊投稿娘',
    content: `📥 收到来自 **${author}** 的新 Mod 投稿：**${name}**（附件已自动附带 \`${filename}\`）`,
    embeds: [
      {
        title: `🧩 ${name}`,
        description: desc || '（创作者未填写简介）',
        color: kind === 'json' ? 0x3ee6a8 : 0xc084fc,
        fields,
        footer: { text: `SAO-MVU Mod Workshop · ${subId || 'direct'}` },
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
    return jsonRes({ ok: true, subId, message: `投稿「${name}」已成功发送至 Discord 审核频道，站长点一下确认即可上架！` });
  } catch (err) {
    return jsonRes({ ok: false, error: '连接 Discord 服务失败：' + (err && err.message ? err.message : String(err)) }, 502);
  }
}
