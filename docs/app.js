(function () {
  'use strict';

  const LIKED_STORE_KEY = 'sao_mod_liked_v1';
  const LOCAL_COUNTS_KEY = 'sao_mod_local_counts_v1';

  function loadJsonLs(key, fb) {
    try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fb; } catch (e) { return fb; }
  }
  function saveJsonLs(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
  }

  const state = {
    catalog: null,
    filter: 'all',
    search: '',
    sortByHot: false,
    likesMode: 'local',
    likeCounts: loadJsonLs(LOCAL_COUNTS_KEY, {}),
    likedIds: loadJsonLs(LIKED_STORE_KEY, {}),
    promptPreset: 'bar',
    promptMode: 'json',
    modalCode: '',
  };

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  let toastTimer = 0;
  function showToast(msg) {
    const el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
  }

  async function copyText(txt, okMsg) {
    try {
      await navigator.clipboard.writeText(txt);
      showToast(okMsg || '已复制到剪贴板！');
      return true;
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = txt;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); showToast(okMsg || '已复制到剪贴板！'); } catch (e2) {}
      ta.remove();
      return false;
    }
  }

  function downloadText(filename, text) {
    const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 300);
  }

  // ── 页签切换 ──
  $$('.nav-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      const t = btn.getAttribute('data-tab');
      $$('.nav-tab').forEach((b) => b.classList.toggle('on', b === btn));
      $$('.tab-pane').forEach((p) => p.classList.toggle('on', p.getAttribute('data-pane') === t));
    });
  });

  // ── 1. Mod 工坊目录渲染 ──
  function matchesFilter(item) {
    const f = state.filter;
    if (f === 'json' && item.kind !== 'json') return false;
    if (f === 'js' && item.kind !== 'js') return false;
    if (f === 'wb' && !(item.counts && item.counts.wbEntries > 0)) return false;
    if (f === 'combat' && !(item.counts && item.counts.actions > 0)) return false;
    if (f === 'growth' && !(item.tags || []).some((t) => /成长|加成|红血|时间/.test(t))) return false;
    const kw = state.search.trim().toLowerCase();
    if (kw) {
      const hay = [item.id, item.name, item.desc, item.author, ...(item.tags || [])].join(' ').toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    return true;
  }

  function getLikeCount(modId) {
    return Math.max(0, Number(state.likeCounts && state.likeCounts[modId]) || 0);
  }

  function renderCatalog() {
    const grid = $('#mod-grid');
    if (!grid || !state.catalog) return;
    const list = (state.catalog.items || []).filter(matchesFilter).slice();
    if (state.sortByHot) {
      list.sort((a, b) => getLikeCount(b.id) - getLikeCount(a.id));
    }
    if (!list.length) {
      grid.innerHTML = '<div class="card" style="grid-column:1/-1;color:var(--dim)">没有匹配的 Mod，试试清空筛选条件或到「AI 写 Mod 提示词」生成一个专属 Mod！</div>';
      return;
    }
    grid.innerHTML = list.map((m) => {
      const isJson = m.kind === 'json';
      const c = m.counts || {};
      const statBits = [];
      if (c.wbEntries) statBits.push('主书' + c.wbEntries + '条');
      if (c.bars) statBits.push('状态条' + c.bars);
      if (c.bonuses) statBits.push('动态加成' + c.bonuses);
      if (c.actions) statBits.push('战技' + c.actions);
      if (c.hasHooks) statBits.push('JS生命周期钩子');
      const liked = !!(state.likedIds && state.likedIds[m.id]);
      const likeNum = getLikeCount(m.id);
      return `<article class="mod-card" data-mod-id="${esc(m.id)}">
        <div class="mod-hd">
          <div>
            <h3 class="mod-title">${esc(m.name)}</h3>
            <div class="mod-meta">${esc(m.id)} · v${esc(m.version)} · ${esc(m.author)}${statBits.length ? ' · ' + esc(statBits.join(' / ')) : ''}</div>
          </div>
          <span class="kind-badge ${isJson ? 'json' : 'js'}">${isJson ? '纯 JSON 直装' : 'JS 钩子'}</span>
        </div>
        <p class="mod-desc">${esc(m.desc)}</p>
        <div class="mod-tags">${(m.tags || []).map((t) => `<span class="mtag">${esc(t)}</span>`).join('')}</div>
        <div class="mod-actions">
          <button type="button" class="btn sm primary" data-act="copy" data-id="${esc(m.id)}">一键复制</button>
          <a class="btn sm emerald" href="${m.community ? ('/api/mods?download=' + encodeURIComponent(m.id)) : ('./downloads/' + encodeURIComponent(m.filename))}" download="${esc(m.filename)}">下载文件</a>
          <button type="button" class="btn sm" data-act="view" data-id="${esc(m.id)}">源码与预览</button>
          ${isJson ? `<button type="button" class="btn sm gold" data-act="sandbox" data-id="${esc(m.id)}">进沙盒测试</button>` : ''}
          <button type="button" class="like-btn ${liked ? 'liked' : ''}" data-act="like" data-id="${esc(m.id)}" title="${liked ? '取消点赞' : '为这个 Mod 点赞'}">
            <span class="heart">${liked ? '♥' : '♡'}</span><span data-like-num>${likeNum}</span>
          </button>
        </div>
      </article>`;
    }).join('');
  }

  async function fetchRemoteLikes() {
    try {
      const resp = await fetch('/api/likes', { cache: 'no-store' });
      if (!resp.ok) return;
      const data = await resp.json();
      if (data && data.ok && data.counts && typeof data.counts === 'object') {
        state.likesMode = data.mode || 'local';
        if (state.likesMode === 'kv') {
          state.likeCounts = data.counts;
          saveJsonLs(LOCAL_COUNTS_KEY, state.likeCounts);
        }
        renderCatalog();
      }
    } catch (e) {}
  }

  async function toggleModLike(modId) {
    const prevLiked = !!state.likedIds[modId];
    const nextLiked = !prevLiked;
    const prevCount = getLikeCount(modId);
    state.likedIds[modId] = nextLiked;
    state.likeCounts[modId] = Math.max(0, prevCount + (nextLiked ? 1 : -1));
    saveJsonLs(LIKED_STORE_KEY, state.likedIds);
    saveJsonLs(LOCAL_COUNTS_KEY, state.likeCounts);
    renderCatalog();

    try {
      const resp = await fetch('/api/likes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ modId, action: nextLiked ? 'like' : 'unlike' }),
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data && data.ok && data.mode === 'kv') {
          state.likesMode = 'kv';
          state.likeCounts[modId] = Number(data.count) || 0;
          state.likedIds[modId] = !!data.liked;
          saveJsonLs(LIKED_STORE_KEY, state.likedIds);
          saveJsonLs(LOCAL_COUNTS_KEY, state.likeCounts);
          renderCatalog();
        }
      }
    } catch (e) {}
  }

  function openModModal(item) {
    state.modalCode = item.code || '';
    $('#modal-title').textContent = `${item.name} (${item.filename})`;
    $('#modal-code').textContent = state.modalCode;
    const dl = $('#modal-dl');
    dl.href = item.community
      ? ('/api/mods?download=' + encodeURIComponent(item.id))
      : ('./downloads/' + encodeURIComponent(item.filename));
    dl.setAttribute('download', item.filename);

    const pvBox = $('#modal-preview-box');
    if (item.kind === 'json' && item.json && window.SAO_MOD) {
      pvBox.innerHTML = buildPreviewHtmlForJson(item.json, buildSimStat());
    } else {
      pvBox.innerHTML = '<div class="status-box">此 Mod 为酒馆助手 JS 钩子脚本：在 SillyTavern 酒馆助手新建脚本粘贴启用即可生效。</div>';
    }
    $('#code-modal').classList.add('show');
  }

  $('#modal-close').addEventListener('click', () => $('#code-modal').classList.remove('show'));
  $('#code-modal').addEventListener('click', (e) => { if (e.target === $('#code-modal')) $('#code-modal').classList.remove('show'); });
  $('#modal-copy').addEventListener('click', () => copyText(state.modalCode, '已复制 Mod 源码！'));

  $('#mod-search').addEventListener('input', (e) => { state.search = e.target.value; renderCatalog(); });
  $$('#filter-chips .fchip[data-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filter = btn.getAttribute('data-filter');
      $$('#filter-chips .fchip[data-filter]').forEach((b) => b.classList.toggle('on', b === btn));
      renderCatalog();
    });
  });
  const hotBtn = $('#btn-sort-hot');
  if (hotBtn) {
    hotBtn.addEventListener('click', () => {
      state.sortByHot = !state.sortByHot;
      hotBtn.classList.toggle('on', state.sortByHot);
      renderCatalog();
    });
  }

  $('#mod-grid').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn || !state.catalog) return;
    const act = btn.getAttribute('data-act');
    const id = btn.getAttribute('data-id');
    if (act === 'like') {
      toggleModLike(id);
      return;
    }
    const item = state.catalog.items.find((x) => x.id === id);
    if (!item) return;
    if (act === 'copy') {
      copyText(item.code, `已复制「${item.name}」，去悬浮球粘贴即可安装！`);
    } else if (act === 'view') {
      openModModal(item);
    } else if (act === 'sandbox') {
      $('#val-input').value = item.code;
      $$('.nav-tab').find((b) => b.getAttribute('data-tab') === 'validator').click();
      runValidator();
    }
  });

  // ── Discord 网页直投 Mod 弹窗逻辑 ──
  const subModal = $('#submit-modal');
  const subStatus = $('#sub-status');
  function setSubStatus(kind, msg) {
    if (!subStatus) return;
    subStatus.style.display = msg ? '' : 'none';
    subStatus.className = 'status-box' + (kind === 'ok' ? ' ok' : (kind === 'err' ? ' err' : ''));
    subStatus.textContent = msg || '';
  }
  $('#btn-open-submit')?.addEventListener('click', () => {
    setSubStatus('', '');
    subModal?.classList.add('show');
  });
  $('#submit-close')?.addEventListener('click', () => subModal?.classList.remove('show'));
  subModal?.addEventListener('click', (e) => { if (e.target === subModal) subModal.classList.remove('show'); });
  $('#btn-sub-pick-file')?.addEventListener('click', () => {
    const fi = $('#sub-file-input');
    if (fi) { fi.value = ''; fi.click(); }
  });
  $('#sub-file-input')?.addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    const isJs = /\.js$/i.test(f.name);
    $('#sub-kind').value = isJs ? 'js' : 'json';
    const reader = new FileReader();
    reader.onload = () => {
      const txt = String(reader.result || '');
      $('#sub-code').value = txt;
      if (!isJs) {
        try {
          const p = JSON.parse(txt);
          if (p.name && !$('#sub-name').value) $('#sub-name').value = p.name;
          if (p.id && !$('#sub-id').value) $('#sub-id').value = p.id;
          if (p.author && !$('#sub-author').value) $('#sub-author').value = p.author;
          if (p.desc && !$('#sub-desc').value) $('#sub-desc').value = p.desc;
          setSubStatus('ok', '✓ 已导入文件并自动识别元数据，JSON 语法合法！');
        } catch (err) {
          setSubStatus('err', '✗ 导入的 JSON 语法有误：' + (err && err.message ? err.message : String(err)));
        }
      } else {
        if (!$('#sub-name').value) $('#sub-name').value = f.name.replace(/\.js$/i, '');
        setSubStatus('ok', `✓ 已导入 JS 脚本文件：${f.name}`);
      }
    };
    reader.readAsText(f, 'utf-8');
  });
  $('#btn-sub-validate')?.addEventListener('click', () => {
    const kind = $('#sub-kind').value;
    const code = ($('#sub-code').value || '').trim();
    if (!code) { setSubStatus('err', '请先粘贴或导入源码'); return; }
    if (kind === 'js') {
      setSubStatus('ok', `✓ JS 脚本长度 ${(code.length / 1024).toFixed(1)} KB（请确保通过 SAO_MOD.register 注册且无语法错误）`);
      return;
    }
    try {
      const p = JSON.parse(code);
      const pkg = window.SAO_MOD.parseUniversalImport(p, 'submit');
      if (p.name && !$('#sub-name').value) $('#sub-name').value = p.name;
      if (p.id && !$('#sub-id').value) $('#sub-id').value = p.id;
      setSubStatus('ok', `✓ JSON 校验通过！共识别 ${pkg.mods.length} 个 Mod，可直接发送投稿。`);
    } catch (err) {
      setSubStatus('err', '✗ JSON 校验失败：' + (err && err.message ? err.message : String(err)));
    }
  });
  $('#submit-form')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const sendBtn = $('#btn-sub-send');
    const name = ($('#sub-name').value || '').trim();
    const id = ($('#sub-id').value || '').trim();
    const author = ($('#sub-author').value || '').trim();
    const contact = ($('#sub-contact').value || '').trim();
    const kind = $('#sub-kind').value;
    const desc = ($('#sub-desc').value || '').trim();
    const code = ($('#sub-code').value || '').trim();
    const website = (ev.target.querySelector('input[name="website"]')?.value || '').trim();

    if (!name || !author || !code) {
      setSubStatus('err', '请至少填写「Mod 名称」、「作者署名」和「Mod 源码」。');
      return;
    }
    if (kind === 'json') {
      try { JSON.parse(code); }
      catch (err) { setSubStatus('err', '✗ JSON 语法有误，无法提交：' + err.message); return; }
    }
    if (sendBtn) { sendBtn.disabled = true; sendBtn.textContent = '发送中…'; }
    setSubStatus('', '正在安全投递至 Discord 审核频道…');
    try {
      const resp = await fetch('/api/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, id, author, contact, kind, desc, code, website }),
      });
      const data = await resp.json().catch(() => ({ ok: false, error: '服务端响应异常' }));
      if (resp.ok && data.ok) {
        setSubStatus('ok', '🎉 ' + (data.message || '投稿已送达 Discord 审核频道！'));
        showToast('投稿成功！审核通过后将自动上架工坊');
        ev.target.reset();
      } else {
        setSubStatus('err', '✗ ' + (data.error || `提交失败 (${resp.status})`));
      }
    } catch (err) {
      setSubStatus('err', '✗ 网络异常：' + (err && err.message ? err.message : String(err)));
    } finally {
      if (sendBtn) { sendBtn.disabled = false; sendBtn.textContent = '🚀 发送投稿至 Discord'; }
    }
  });

  // ── 2. 在线校验与实时沙盒（直接调用真实 SAO_MOD 内核！） ──
  function buildSimStat() {
    const exp = Number($('#sim-exp')?.value) || 0;
    const hp = Number($('#sim-hp')?.value) || 420;
    const weapon = ($('#sim-weapon')?.value || '').trim() || '噬魂之刃';
    const intel = Number($('#sim-int')?.value) || 10;
    const hunger = Number($('#sim-hunger')?.value) || 22;
    return {
      世界: { 当前世界: 'SAO', 楼层: 1, 楼层标准等级: 11, 时间: { 年: 2022, 月: 11, 日: 6, 时: 13, 分: 0 } },
      主角: { 昵称: '测试剑士', 等级: 6, 经验: exp, 安全区: false, 当前生命: hp, 当前AP: 8 },
      状态: {
        装备: { 主手: 'eq_main' },
        临时: {},
        计算: { 合计: { 生命: 1000, 力量: 10, 敏捷: 9, 智力: intel, 耐力: 7 }, 攻击: 120, 防御: 60 },
      },
      技能: { 武器等级: { 单手剑: { 等级: 5, 经验: 600 } } },
      背包: { 珂尔: 1500, 道具: {}, 材料: {}, 备用装备: { eq_main: { 名称: weapon, 攻击力: 35 } } },
      扩展: { survival_hunger: { 饱食度: hunger, 口渴度: 72 } },
    };
  }

  function buildPreviewHtmlForJson(rawObj, simStat) {
    const sdk = window.SAO_MOD;
    if (!sdk) return '';
    // 使用临时隔离注册、测完立即卸载，不污染 localStorage
    const pkg = sdk.parseUniversalImport(rawObj, 'preview');
    const tempIds = [];
    try {
      const hours = Math.max(0, Math.min(24, Number($('#sim-hours')?.value) || 0));
      const stat = JSON.parse(JSON.stringify(simStat));
      for (const it of pkg.mods) {
        sdk.register(it.def, { source: 'script', force: true, silent: true });
        tempIds.push(it.def.id);
      }
      sdk.runMonitorAudit(stat);
      if (hours > 0) {
        stat.世界.时间.时 = (stat.世界.时间.时 + hours) % 24;
        if (13 + hours >= 24) stat.世界.时间.日 += 1;
        sdk.runMonitorAudit(stat);
      }
      const widgets = sdk.getPanelWidgets(stat);
      const actions = sdk.getCombatActions(stat, stat.扩展);
      const modBuffs = Object.keys(stat.状态.临时 || {})
        .filter((k) => k.startsWith('__mod_'))
        .map((k) => stat.状态.临时[k]);
      const wbEntries = pkg.mods.flatMap((m) => m.worldbookEntries || []);

      let html = '';
      if (widgets.bars.length) {
        html += `<div style="font-size:12px;color:var(--cyan-hi);font-weight:700;margin:6px 0 4px">状态栏实时预览（推进 ${hours}h 后）：</div>`
          + '<div class="pv-bars">' + widgets.bars.map((b) => {
            const fill = b.warn ? '#ef4444' : (b.color || '#5ad2ff');
            return `<div class="pv-bar ${b.warn ? 'warn' : ''}">
              <div class="pv-bar-hd"><b>${esc(b.label)}</b><span>${esc(b.value)} / ${esc(b.max)}${esc(b.unit || '')}</span></div>
              <div class="pv-bar-track"><i class="pv-bar-fill" style="width:${b.pct}%;background:${esc(fill)}"></i></div>
              ${b.subText ? `<div class="pv-bar-sub">${esc(b.subText)}</div>` : ''}
            </div>`;
          }).join('') + '</div>';
      }
      if (modBuffs.length) {
        html += '<div style="font-size:12px;color:var(--gold);font-weight:700;margin:8px 0 4px">生效动态加成（自动写入 状态.临时.__mod_*）：</div>'
          + modBuffs.map((bf) => `<div class="status-box" style="margin-bottom:6px"><b>${esc(bf.名称)}</b>（${esc(bf.类型)}）：${esc(bf.说明)}</div>`).join('');
      }
      if (actions.length) {
        html += '<div style="font-size:12px;color:var(--violet);font-weight:700;margin:8px 0 4px">程序化战斗新增技能（✦ 扩展/魔法）：</div>'
          + actions.map((a) => `<div class="status-box" style="margin-bottom:6px"><b>✦ ${esc(a.name)}</b>（${a.apCost} AP${a.costVar ? ' · ' + esc(a.costVar.var) + '-' + a.costVar.amount : ''}）— ${esc(a.desc)}</div>`).join('');
      }
      if (wbEntries.length) {
        html += '<div style="font-size:12px;color:var(--emerald);font-weight:700;margin:8px 0 4px">将自动并入主世界书并打标：</div>'
          + wbEntries.map((e) => `<div class="status-box" style="margin-bottom:6px"><code>${esc(e.name)}</code>（${e.constant ? '常驻' : '关键词：' + esc((e.keys || []).join('/'))}）</div>`).join('');
      }
      return html || '<div class="status-box">该 Mod 校验通过，但当前沙盒条件下暂无可见状态条或触发加成（可调整上方经验/生命/装备名再试）。</div>';
    } finally {
      for (const id of tempIds) sdk.unregister(id, { silent: true });
    }
  }

  function runValidator() {
    const raw = ($('#val-input')?.value || '').trim();
    const stBox = $('#val-status');
    const pvBox = $('#val-preview');
    if (!raw) {
      stBox.className = 'status-box';
      stBox.textContent = '请先粘贴 JSON Mod 或点击上方按钮载入范例。';
      pvBox.innerHTML = '';
      return;
    }
    try {
      const parsed = JSON.parse(raw);
      const pkg = window.SAO_MOD.parseUniversalImport(parsed, 'validate');
      const kindMap = { single_mod: '单个 SAO_MOD JSON', worldbook_pack: '酒馆原生世界书包', bundle: '跨版本全量备份包' };
      const wbTotal = pkg.mods.reduce((s, m) => s + (m.worldbookEntries || []).length, 0);
      stBox.className = 'status-box ok';
      stBox.textContent = `✓ 校验通过！识别类型：${kindMap[pkg.kind] || pkg.kind} · 含 ${pkg.mods.length} 个 Mod${wbTotal ? `、${wbTotal} 条将自动打标并入主世界书的规则条目` : ''}。`;
      pvBox.innerHTML = buildPreviewHtmlForJson(parsed, buildSimStat());
    } catch (err) {
      stBox.className = 'status-box err';
      stBox.textContent = '✗ JSON 校验失败：' + (err && err.message ? err.message : String(err));
      pvBox.innerHTML = '';
    }
  }

  $('#btn-run-validate').addEventListener('click', runValidator);
  $$('.sim-controls input').forEach((inp) => inp.addEventListener('input', () => {
    if (($('#val-input')?.value || '').trim()) runValidator();
  }));
  $$('[data-load-sample]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!state.catalog) return;
      const id = btn.getAttribute('data-load-sample');
      const hit = state.catalog.items.find((x) => x.id === id);
      if (hit) {
        $('#val-input').value = hit.code;
        runValidator();
      }
    });
  });
  $('#btn-copy-val').addEventListener('click', () => {
    const raw = ($('#val-input')?.value || '').trim();
    if (!raw) { showToast('编辑框为空'); return; }
    try { copyText(JSON.stringify(JSON.parse(raw), null, 2), '已复制格式化 JSON！'); }
    catch (e) { copyText(raw, '已复制原文！'); }
  });
  $('#btn-dl-val').addEventListener('click', () => {
    const raw = ($('#val-input')?.value || '').trim();
    if (!raw) { showToast('编辑框为空'); return; }
    let fname = 'custom-sao-mod.json';
    try { const p = JSON.parse(raw); if (p.id) fname = `SAO-Mod-${p.id}.json`; } catch (e) {}
    downloadText(fname, raw);
    showToast('已下载 ' + fname);
  });

  // ── 3. AI 写 Mod 提示词工坊 ──
  const PROMPT_PRESETS = {
    bar: '给角色增加 0~100 的理智值（SAN）进度条：野外危险区每小时 -6、安全区每小时 +10；低于 30 时触发「狂乱灵感」（伤害 +20%、防御 -15%），并附带一条 worldbookEntries 规则教 AI 描写低理智反应与回复手段。',
    growth: '做一把名为「星痕太刀」的吃经验成长武器：穿戴名称含「星痕」的武器时生效，每 400 点 @主角.经验 升 1 阶（最高 20 阶），每阶加 5 攻击与每 2 阶加 1 敏捷，显示成长进度条并附带专属战技「星痕一闪」与世界书设定。',
    parry: '做一个类似只狼/SAO 心眼的弹反架势 Mod：战斗中消耗 1 AP 开启弹反架势，受击时通过 onBeforeDamage 免伤 85%，通过 onAfterHit 自动挥剑反击破防并用 pullTurnOrder 立刻把角色拉条至下一动且回复 +2 AP。',
    magic: '做一个元素魔法包：新增随 @状态.计算.合计.智力 成长的魔力条（MP），提供「冰枪术（单体穿透+减速）」、「微风愈合（全体回血）」、「元素护盾（护盾+加防）」3 个技能，战斗每大回合自动回蓝。',
    wb: '做一个「艾恩葛朗特钓鱼与烹饪」一体化 Mod 包：含钓鱼熟稔度进度条、渔获计数，以及 2 条可直接并入主世界书的钓鱼/烹饪规则条目（自动打标，不占外挂槽位）。',
  };

  function refreshPrompt() {
    const specUrl = (state.catalog && state.catalog.rawSpecUrl) || 'https://raw.githubusercontent.com/yuehe9251-ux/sao-mvu-mod-kit/main/AGENT_MOD_SPEC.md';
    const idea = ($('#prompt-idea')?.value || '').trim() || PROMPT_PRESETS[state.promptPreset];
    const isJs = state.promptMode === 'js';
    const text = [
      `请你作为 SAO-MVU Mod 开发者，严格遵守官方规范书：${specUrl}`,
      '（请先阅读规范书中的真实 stat_data 中文字段字典、安全表达式白名单与红线约束，严禁臆造不存在的变量路径。）',
      '',
      `【产出形式】${isJs ? '输出一个完整的 SillyTavern 酒馆助手独立 JS 脚本（调用 window.SAO_MOD.register(...)，支持 onBeforeDamage / onAfterHit / pullTurnOrder / execute 等完整钩子）。' : '输出一个严格合法、无注释无尾逗号的纯 JSON Mod（可直接粘贴进角色卡悬浮球「Mod 扩展」页一键导入，并把给 AI 看的剧情规则直接放进 worldbookEntries 数组，导入后会自动并入主世界书并打 [MOD:<id>] 标签）。'}`,
      '',
      '【我的 Mod 需求】',
      idea,
      '',
      '【交付要求】',
      isJs
        ? '1. 直接给出完整可运行的 JS 代码块；\n2. 使用安全轮询挂载 SAO_MOD，不修改原卡核心文件；\n3. 数值对齐 SAO 现行标尺（Lv.1 玩家约 505 HP / 17 ATK，Lv.1 怪 210 HP）。'
        : '1. 只输出一个干净的 ```json 代码块（严格符合 JSON 标准，绝不写 // 注释或尾逗号）；\n2. 所有原卡路径引用严格使用 @主角.经验、@主角.当前生命、@状态.计算.合计.智力 等真实字段；\n3. 若包含给 AI 的规则，直接放进 worldbookEntries 数组，让玩家一键导入即同时完成 UI + 变量 + 主世界书规则。',
    ].join('\n');
    $('#prompt-out').value = text;
  }

  $$('#prompt-presets .fchip').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.promptPreset = btn.getAttribute('data-pp');
      $$('#prompt-presets .fchip').forEach((b) => b.classList.toggle('on', b === btn));
      if (state.promptPreset === 'parry' || state.promptPreset === 'magic') {
        state.promptMode = 'js';
      } else {
        state.promptMode = 'json';
      }
      $$('[data-pmode]').forEach((b) => b.classList.toggle('on', b.getAttribute('data-pmode') === state.promptMode));
      $('#prompt-idea').value = PROMPT_PRESETS[state.promptPreset];
      refreshPrompt();
    });
  });
  $$('[data-pmode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.promptMode = btn.getAttribute('data-pmode');
      $$('[data-pmode]').forEach((b) => b.classList.toggle('on', b === btn));
      refreshPrompt();
    });
  });
  $('#prompt-idea').addEventListener('input', refreshPrompt);
  $('#btn-copy-prompt').addEventListener('click', () => copyText($('#prompt-out').value, '已复制 AI 提示词，直接发给 AI 即可生成 Mod！'));
  $('#btn-copy-spec').addEventListener('click', () => {
    const u = (state.catalog && state.catalog.rawSpecUrl) || 'https://raw.githubusercontent.com/yuehe9251-ux/sao-mvu-mod-kit/main/AGENT_MOD_SPEC.md';
    copyText(u, '已复制 AGENT_MOD_SPEC Raw 直链！');
  });

  // ── 启动加载 Catalog（合并静态官方精选 + KV 一键审核上架的社区 Mod） ──
  async function boot() {
    $('#prompt-idea').value = PROMPT_PRESETS.bar;
    refreshPrompt();
    try {
      const [catRes, commRes] = await Promise.all([
        fetch('./data/mods-catalog.json', { cache: 'no-cache' }),
        fetch('/api/mods', { cache: 'no-store' }).catch(() => null),
      ]);
      const catalog = await catRes.json();
      let commItems = [];
      if (commRes && commRes.ok) {
        const commData = await commRes.json().catch(() => null);
        if (commData && commData.ok && Array.isArray(commData.items)) {
          commItems = commData.items;
        }
      }
      const seen = new Set();
      const merged = [];
      // 社区新上架 Mod 与官方精选自动按 ID 去重合并
      for (const it of [...commItems, ...(catalog.items || [])]) {
        if (!it || !it.id || seen.has(it.id)) continue;
        seen.add(it.id);
        merged.push(it);
      }
      catalog.items = merged;
      catalog.totalCount = merged.length;
      catalog.jsonCount = merged.filter((x) => x.kind === 'json').length;
      catalog.jsCount = merged.filter((x) => x.kind === 'js').length;
      catalog.communityCount = commItems.length;
      state.catalog = catalog;
      $('#hero-stats').innerHTML = `
        <span class="stat-chip"><b>${state.catalog.totalCount}</b>在线可装 Mod</span>
        <span class="stat-chip"><b>${state.catalog.jsonCount}</b>纯 JSON 直装</span>
        <span class="stat-chip"><b>${state.catalog.jsCount}</b>JS 战斗钩子</span>
        ${commItems.length ? `<span class="stat-chip"><b>${commItems.length}</b>社区已上架</span>` : `<span class="stat-chip"><b>SDK v${esc(state.catalog.sdkVersion)}</b>A5+ 兼容</span>`}
      `;
      renderCatalog();
      fetchRemoteLikes();
    } catch (err) {
      $('#mod-grid').innerHTML = `<div class="card" style="grid-column:1/-1;color:var(--red)">加载 Mod 目录失败：${esc(err && err.message ? err.message : err)}</div>`;
    }
  }
  boot();
})();
