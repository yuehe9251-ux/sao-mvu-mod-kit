/**
 * SAO-MVU Mod SDK (v1.0) — 混合双模（纯 JSON 声明式 + 可选 JS 钩子）扩展底座
 *
 * 三通道自动发现：
 *   1. 悬浮球「Mod 管理」一键导入 / 编辑 JSON（持久化至 localStorage['sao_mod_json_v1']）
 *   2. 外挂世界书标题含 [SAO-MOD] 的条目（默认禁用 = 0 AI Token，由总控自动扫描加载）
 *   3. 酒馆助手独立脚本调用 hostWin.SAO_MOD.register(modDef)（支持完整 JS 钩子与自定义 execute）
 *
 * 零 eval / 零 new Function：内置纯递归下降安全表达式求值器，支持读取任意 stat_data 路径（@主角.经验、@状态.计算.合计.智力、@mod.xxx）
 * 及安全内置函数（floor/ceil/round/min/max/clamp/sqrt/abs/hasEquip/hasItem/len）。
 */
(function (root) {
  'use strict';

  const SDK_REV = '1.0.0';
  const JSON_STORE_KEY = 'sao_mod_json_v1';
  const STATE_STORE_KEY = 'sao_mod_enabled_v1';

  function getHostWin() {
    if (typeof window === 'undefined') return root || globalThis;
    let fallbackParent = null;
    let w = window;
    for (let i = 0; i < 8; i++) {
      let pw = null;
      try {
        if (!w.parent || w.parent === w) break;
        pw = w.parent;
        if (!pw.document) break;
      } catch (e) { break; }
      if (!fallbackParent) fallbackParent = pw;
      try {
        if (pw.document.getElementById('chat')
          || pw.document.getElementById('send_form')
          || pw.document.getElementById('sheld')
          || pw.SillyTavern) {
          return pw;
        }
      } catch (e) { break; }
      w = pw;
    }
    try {
      if (window.top && window.top !== window && window.top.document
        && (window.top.document.getElementById('chat') || window.top.SillyTavern)) {
        return window.top;
      }
    } catch (e) {}
    return fallbackParent || window;
  }

  const hostWin = getHostWin();

  // 若宿主已挂载同版本及以上 SDK，直接复用（兼容重复加载/自举）
  if (hostWin && hostWin.SAO_MOD && hostWin.SAO_MOD.__rev === SDK_REV) {
    try { if (typeof globalThis !== 'undefined') globalThis.SAO_MOD = hostWin.SAO_MOD; } catch (e) {}
    try { if (typeof window !== 'undefined') window.SAO_MOD = hostWin.SAO_MOD; } catch (e) {}
    return;
  }

  const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
  const obj = (v) => (isObj(v) ? v : {});
  const num = (v, fb = 0) => {
    if (v === '' || v === null || v === undefined || typeof v === 'boolean') return fb;
    const n = Number(v);
    return Number.isFinite(n) ? n : fb;
  };
  const str = (v, fb = '') => (v == null ? fb : String(v).trim());
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const deepClone = (v) => {
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
  };

  function safeStorageGet(key) {
    try { if (hostWin && hostWin.localStorage) return hostWin.localStorage.getItem(key); } catch (e) {}
    try { if (typeof localStorage !== 'undefined') return localStorage.getItem(key); } catch (e) {}
    return null;
  }

  function safeStorageSet(key, val) {
    try { if (hostWin && hostWin.localStorage) hostWin.localStorage.setItem(key, val); } catch (e) {}
    try { if (typeof localStorage !== 'undefined' && (!hostWin || localStorage !== hostWin.localStorage)) localStorage.setItem(key, val); } catch (e) {}
  }

  // ── 路径读取工具（支持点号 / 斜杠，自动兼容 @mod.<key> 与 @主角.经验） ──
  function getByPath(statData, modData, rawPath) {
    const p = str(rawPath).replace(/^@/, '').replace(/^\//, '').replace(/\//g, '.');
    if (!p) return undefined;
    const parts = p.split('.').filter(Boolean);
    if (!parts.length) return undefined;
    let cur = null;
    if (parts[0] === 'mod' || parts[0] === 'self') {
      cur = obj(modData);
      parts.shift();
    } else {
      cur = obj(statData);
    }
    for (let i = 0; i < parts.length; i++) {
      if (cur == null || typeof cur !== 'object') return undefined;
      cur = cur[parts[i]];
    }
    return cur;
  }

  function hasEquippedKeyword(statData, keyword) {
    const kw = str(keyword).toLowerCase();
    if (!kw) return false;
    const st = obj(statData && statData['状态']);
    const eq = obj(st['装备']);
    const repo = obj(obj(statData && statData['背包'])['备用装备']);
    const slots = ['主手', '副手', '头部', '胸部', '手部', '腿部', '饰品1', '饰品2'];
    for (let i = 0; i < slots.length; i++) {
      const v = eq[slots[i]];
      if (typeof v === 'string') {
        const k = v.trim();
        if (!k) continue;
        if (k.toLowerCase().indexOf(kw) >= 0) return true;
        const rec = obj(repo[k]);
        if (str(rec['名称']).toLowerCase().indexOf(kw) >= 0) return true;
      } else if (isObj(v)) {
        if (str(v['名称']).toLowerCase().indexOf(kw) >= 0) return true;
      }
    }
    return false;
  }

  function hasItemKeyword(statData, keyword) {
    const kw = str(keyword).toLowerCase();
    if (!kw) return false;
    const bag = obj(statData && statData['背包']);
    const pools = [obj(bag['道具']), obj(bag['材料']), obj(bag['备用装备'])];
    for (let pi = 0; pi < pools.length; pi++) {
      const pool = pools[pi];
      const ks = Object.keys(pool);
      for (let i = 0; i < ks.length; i++) {
        const k = ks[i];
        if (k === '$meta') continue;
        const rec = pool[k];
        const qty = isObj(rec) ? num(rec['数量'], 1) : (typeof rec === 'number' ? rec : 1);
        if (qty <= 0) continue;
        if (k.toLowerCase().indexOf(kw) >= 0) return true;
        if (isObj(rec) && str(rec['名称']).toLowerCase().indexOf(kw) >= 0) return true;
      }
    }
    return false;
  }

  // ── 零 eval 安全递归下降表达式求值器 ──────────────────────────────────
  // 支持：数字/布尔/字符串字面量、@路径引用、+ - * / % ! == != >= <= > < && || ?:、括号与白名单函数
  function tokenizeExpr(input) {
    const s = String(input || '');
    const tokens = [];
    let i = 0;
    const len = s.length;
    while (i < len) {
      const ch = s[i];
      if (/\s/.test(ch)) { i++; continue; }
      // 字符串字面量
      if (ch === '\'' || ch === '"') {
        const q = ch;
        let buf = '';
        i++;
        while (i < len && s[i] !== q) {
          if (s[i] === '\\' && i + 1 < len) { buf += s[i + 1]; i += 2; }
          else { buf += s[i]; i++; }
        }
        i++;
        tokens.push({ t: 'str', v: buf });
        continue;
      }
      // 数字
      if (/[0-9]/.test(ch) || (ch === '.' && i + 1 < len && /[0-9]/.test(s[i + 1]))) {
        let j = i;
        while (j < len && /[0-9.]/.test(s[j])) j++;
        tokens.push({ t: 'num', v: Number(s.slice(i, j)) });
        i = j;
        continue;
      }
      // @路径引用（支持中文、字母、数字、下划线、点号、斜杠、连字符）
      if (ch === '@') {
        let j = i + 1;
        while (j < len && /[\u4e00-\u9fa5A-Za-z0-9_./$-]/.test(s[j])) j++;
        tokens.push({ t: 'path', v: s.slice(i + 1, j) });
        i = j;
        continue;
      }
      // 双字符运算符
      const two = s.slice(i, i + 2);
      if (two === '==' || two === '!=' || two === '>=' || two === '<=' || two === '&&' || two === '||') {
        tokens.push({ t: 'op', v: two });
        i += 2;
        continue;
      }
      // 单字符运算符与分隔符
      if ('+-*/%><!?:(),'.indexOf(ch) >= 0) {
        tokens.push({ t: 'op', v: ch });
        i++;
        continue;
      }
      // 标识符（函数名或 true/false/null）
      if (/[\u4e00-\u9fa5A-Za-z_]/.test(ch)) {
        let j = i;
        while (j < len && /[\u4e00-\u9fa5A-Za-z0-9_]/.test(s[j])) j++;
        const word = s.slice(i, j);
        if (word === 'true') tokens.push({ t: 'bool', v: true });
        else if (word === 'false') tokens.push({ t: 'bool', v: false });
        else if (word === 'null') tokens.push({ t: 'null', v: null });
        else tokens.push({ t: 'id', v: word });
        i = j;
        continue;
      }
      i++;
    }
    return tokens;
  }

  function evalExpr(expr, statData, modData, fallback) {
    if (typeof expr === 'number' || typeof expr === 'boolean') return expr;
    if (expr === null || expr === undefined) return fallback;
    const raw = String(expr).trim();
    if (!raw) return fallback;
    // 纯数字快速通道
    if (/^[+-]?\d+(?:\.\d+)?$/.test(raw)) return Number(raw);
    const tokens = tokenizeExpr(raw);
    if (!tokens.length) return fallback;

    let pos = 0;
    const peek = () => tokens[pos];
    const eat = () => tokens[pos++];

    const fns = {
      floor: (x) => Math.floor(num(x, 0)),
      ceil: (x) => Math.ceil(num(x, 0)),
      round: (x) => Math.round(num(x, 0)),
      abs: (x) => Math.abs(num(x, 0)),
      sqrt: (x) => Math.sqrt(Math.max(0, num(x, 0))),
      min: (...a) => Math.min(...a.map((x) => num(x, 0))),
      max: (...a) => Math.max(...a.map((x) => num(x, 0))),
      clamp: (v, lo, hi) => clamp(num(v, 0), num(lo, 0), num(hi, 0)),
      hasEquip: (kw) => hasEquippedKeyword(statData, kw),
      hasItem: (kw) => hasItemKeyword(statData, kw),
      len: (x) => (Array.isArray(x) || typeof x === 'string') ? x.length : (isObj(x) ? Object.keys(x).filter((k) => k !== '$meta').length : 0),
      num: (x, fb) => num(x, fb || 0),
    };

    function parseTernary() {
      const cond = parseOr();
      if (peek() && peek().t === 'op' && peek().v === '?') {
        eat();
        const a = parseTernary();
        if (peek() && peek().t === 'op' && peek().v === ':') eat();
        const b = parseTernary();
        return cond ? a : b;
      }
      return cond;
    }
    function parseOr() {
      let left = parseAnd();
      while (peek() && peek().t === 'op' && peek().v === '||') {
        eat();
        const right = parseAnd();
        left = left || right;
      }
      return left;
    }
    function parseAnd() {
      let left = parseEq();
      while (peek() && peek().t === 'op' && peek().v === '&&') {
        eat();
        const right = parseEq();
        left = left && right;
      }
      return left;
    }
    function parseEq() {
      let left = parseCmp();
      while (peek() && peek().t === 'op' && (peek().v === '==' || peek().v === '!=')) {
        const op = eat().v;
        const right = parseCmp();
        left = op === '==' ? (left == right) : (left != right);
      }
      return left;
    }
    function parseCmp() {
      let left = parseAdd();
      while (peek() && peek().t === 'op' && (peek().v === '>' || peek().v === '<' || peek().v === '>=' || peek().v === '<=')) {
        const op = eat().v;
        const right = parseAdd();
        const l = num(left, 0), r = num(right, 0);
        if (op === '>') left = l > r;
        else if (op === '<') left = l < r;
        else if (op === '>=') left = l >= r;
        else left = l <= r;
      }
      return left;
    }
    function parseAdd() {
      let left = parseMul();
      while (peek() && peek().t === 'op' && (peek().v === '+' || peek().v === '-')) {
        const op = eat().v;
        const right = parseMul();
        if (op === '+') {
          left = (typeof left === 'string' || typeof right === 'string') ? (String(left ?? '') + String(right ?? '')) : (num(left, 0) + num(right, 0));
        } else {
          left = num(left, 0) - num(right, 0);
        }
      }
      return left;
    }
    function parseMul() {
      let left = parseUnary();
      while (peek() && peek().t === 'op' && (peek().v === '*' || peek().v === '/' || peek().v === '%')) {
        const op = eat().v;
        const right = parseUnary();
        const l = num(left, 0), r = num(right, 0);
        if (op === '*') left = l * r;
        else if (op === '/') left = r === 0 ? 0 : (l / r);
        else left = r === 0 ? 0 : (l % r);
      }
      return left;
    }
    function parseUnary() {
      if (peek() && peek().t === 'op' && (peek().v === '-' || peek().v === '+' || peek().v === '!')) {
        const op = eat().v;
        const v = parseUnary();
        if (op === '-') return -num(v, 0);
        if (op === '+') return num(v, 0);
        return !v;
      }
      return parsePrimary();
    }
    function parsePrimary() {
      const tk = peek();
      if (!tk) return 0;
      if (tk.t === 'num' || tk.t === 'str' || tk.t === 'bool' || tk.t === 'null') { eat(); return tk.v; }
      if (tk.t === 'path') {
        eat();
        const v = getByPath(statData, modData, tk.v);
        return v === undefined ? 0 : v;
      }
      if (tk.t === 'id') {
        eat();
        if (peek() && peek().t === 'op' && peek().v === '(') {
          eat();
          const args = [];
          while (peek() && !(peek().t === 'op' && peek().v === ')')) {
            args.push(parseTernary());
            if (peek() && peek().t === 'op' && peek().v === ',') eat();
            else break;
          }
          if (peek() && peek().t === 'op' && peek().v === ')') eat();
          const fn = fns[tk.v];
          return typeof fn === 'function' ? fn(...args) : 0;
        }
        // 未加 @ 时顺手查本 Mod 变量
        const mv = obj(modData)[tk.v];
        return mv !== undefined ? mv : 0;
      }
      if (tk.t === 'op' && tk.v === '(') {
        eat();
        const v = parseTernary();
        if (peek() && peek().t === 'op' && peek().v === ')') eat();
        return v;
      }
      eat();
      return 0;
    }

    try {
      const res = parseTernary();
      return res === undefined || (typeof res === 'number' && !Number.isFinite(res)) ? fallback : res;
    } catch (e) {
      return fallback;
    }
  }

  function renderTemplateText(tpl, statData, modData) {
    const s = str(tpl);
    if (!s || s.indexOf('{') < 0) return s;
    return s.replace(/\{([^{}]+)\}/g, (_m, inner) => {
      const v = evalExpr(inner, statData, modData, '');
      return v === undefined || v === null ? '' : String(v);
    });
  }

  // ── 注册表与三通道持久化 ──────────────────────────────────────────────
  const registry = new Map(); // id -> { def, source, enabled, errors: [] }
  const enabledOverrides = (function loadEnabledMap() {
    try {
      const raw = safeStorageGet(STATE_STORE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return isObj(parsed) ? parsed : {};
    } catch (e) { return {}; }
  })();

  function saveEnabledMap() {
    try { safeStorageSet(STATE_STORE_KEY, JSON.stringify(enabledOverrides)); } catch (e) {}
  }

  function loadJsonStore() {
    try {
      const raw = safeStorageGet(JSON_STORE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) { return []; }
  }

  function saveJsonStore(list) {
    try { safeStorageSet(JSON_STORE_KEY, JSON.stringify(list)); } catch (e) {}
  }

  function sanitizeModId(rawId, fallbackName) {
    const base = str(rawId || fallbackName || 'custom_mod')
      .replace(/[^A-Za-z0-9_\u4e00-\u9fa5-]/g, '_')
      .slice(0, 48);
    return base || ('mod_' + Math.random().toString(36).slice(2, 8));
  }

  function parseModTag(entryName) {
    const m = str(entryName).match(/\[MOD:([^\]]+)\]/i);
    return m ? str(m[1]) : '';
  }

  function isModMetaEntry(entryName) {
    return /^\[SAO-MOD\]/i.test(str(entryName));
  }

  function tagWorldbookName(modId, rawTitle) {
    const id = sanitizeModId(modId, 'mod');
    const title = str(rawTitle, '未命名条目');
    if (new RegExp('\\[MOD:' + id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\]', 'i').test(title)) {
      return title;
    }
    if (/^\[SAO-MOD\]/i.test(title)) {
      return title.replace(/^\[SAO-MOD\]\s*/i, `[SAO-MOD][MOD:${id}] `);
    }
    return `[MOD:${id}] ${title.replace(/^\[MOD:[^\]]+\]\s*/i, '')}`;
  }

  function normalizeWorldbookEntrySpec(rawEntry, modId) {
    if (!isObj(rawEntry)) return null;
    const rawName = str(rawEntry.name || rawEntry.comment || rawEntry.title, '扩展规则');
    const taggedName = modId ? tagWorldbookName(modId, rawName) : rawName;
    const isMeta = isModMetaEntry(taggedName);
    const strat = isObj(rawEntry.strategy) ? rawEntry.strategy : null;
    const posObj = isObj(rawEntry.position) ? rawEntry.position : null;
    const keysRaw = Array.isArray(rawEntry.keys)
      ? rawEntry.keys
      : (Array.isArray(rawEntry.key)
        ? rawEntry.key
        : (strat && Array.isArray(strat.keys) ? strat.keys : []));
    const keys = keysRaw.map((k) => str(k)).filter(Boolean);
    const constant = rawEntry.constant !== undefined
      ? !!rawEntry.constant
      : (strat ? strat.type === 'constant' : (keys.length === 0));
    const enabled = isMeta
      ? false
      : (rawEntry.enabled !== undefined
        ? !!rawEntry.enabled
        : (rawEntry.disable !== undefined ? !rawEntry.disable : true));
    const order = num(rawEntry.order !== undefined ? rawEntry.order : (posObj ? posObj.order : 100), 100);
    const depth = num(rawEntry.depth !== undefined ? rawEntry.depth : (posObj ? posObj.depth : 4), 4);
    const probability = clamp(num(rawEntry.probability, 100), 0, 100);
    const posType = posObj && str(posObj.type)
      ? str(posObj.type)
      : (typeof rawEntry.position === 'string' && rawEntry.position ? rawEntry.position : 'after_character_definition');
    const posNum = typeof rawEntry.position === 'number' ? rawEntry.position : 1;
    return {
      name: taggedName,
      content: String(rawEntry.content || ''),
      keys,
      constant,
      enabled,
      order,
      depth,
      probability,
      positionType: posType,
      positionNum: posNum,
      isMeta,
    };
  }

  function normalizeModDef(rawDef, source) {
    if (!isObj(rawDef)) throw new Error('Mod 定义必须是 JSON 对象');
    const id = sanitizeModId(rawDef.id, rawDef.name);
    const rawWb = Array.isArray(rawDef.worldbookEntries) ? rawDef.worldbookEntries.filter(isObj) : [];
    const def = {
      id,
      name: str(rawDef.name, id),
      version: str(rawDef.version, '1.0.0'),
      author: str(rawDef.author, '社区创作者'),
      desc: str(rawDef.desc || rawDef.description, ''),
      vars: isObj(rawDef.vars) ? rawDef.vars : {},
      computed: isObj(rawDef.computed) ? rawDef.computed : {},
      bars: Array.isArray(rawDef.bars) ? rawDef.bars.filter(isObj) : [],
      cards: Array.isArray(rawDef.cards) ? rawDef.cards.filter(isObj) : [],
      turnRules: Array.isArray(rawDef.turnRules) ? rawDef.turnRules.filter(isObj) : [],
      statBonuses: Array.isArray(rawDef.statBonuses) ? rawDef.statBonuses.filter(isObj) : [],
      combatActions: Array.isArray(rawDef.combatActions) ? rawDef.combatActions.filter(isObj) : [],
      worldbookEntries: rawWb.map((e) => normalizeWorldbookEntrySpec(e, id)).filter(Boolean),
      hooks: isObj(rawDef.hooks) ? rawDef.hooks : {},
      source: source || rawDef.source || 'script',
    };
    return def;
  }

  function recordError(modId, phase, err) {
    const rec = registry.get(modId);
    const msg = `[${phase}] ${err && err.message ? err.message : String(err)}`;
    if (rec) {
      rec.errors.push(msg);
      if (rec.errors.length > 8) rec.errors.shift();
    }
    try { console.warn('[SAO_MOD]', modId, msg); } catch (e) {}
  }

  function broadcastChange(reason, modId) {
    const detail = { reason: reason || 'update', modId: modId || '' };
    const targets = [];
    if (hostWin) targets.push(hostWin);
    try { if (typeof window !== 'undefined' && window.parent && targets.indexOf(window.parent) < 0) targets.push(window.parent); } catch (e) {}
    try { if (typeof window !== 'undefined' && targets.indexOf(window) < 0) targets.push(window); } catch (e) {}
    for (let i = 0; i < targets.length; i++) {
      try { targets[i].dispatchEvent(new CustomEvent('sao-mod-changed', { detail })); } catch (e) {}
    }
    try {
      if (hostWin && hostWin.__SAO_WB_MGR && typeof hostWin.__SAO_WB_MGR.refreshDrawer === 'function') {
        hostWin.__SAO_WB_MGR.refreshDrawer();
      }
    } catch (e) {}
  }

  function register(rawDef, opts) {
    const source = (opts && opts.source) || 'script';
    const def = normalizeModDef(rawDef, source);
    const prev = registry.get(def.id);
    // 优先级：script > json > worldbook（避免世界书重扫覆盖同名 JS 钩子脚本）
    const prio = { worldbook: 1, json: 2, script: 3 };
    if (prev && !(opts && opts.force) && (prio[prev.source] || 0) > (prio[source] || 0)) {
      return prev.def;
    }
    const enabled = Object.prototype.hasOwnProperty.call(enabledOverrides, def.id)
      ? !!enabledOverrides[def.id]
      : (rawDef.enabled !== false);
    registry.set(def.id, {
      id: def.id,
      def,
      source,
      bookName: (opts && opts.bookName) || '',
      enabled,
      errors: [],
    });
    if (!(opts && opts.silent)) broadcastChange('register', def.id);
    return def;
  }

  function unregister(modId, opts) {
    const id = str(modId);
    if (!registry.has(id)) return false;
    const rec = registry.get(id);
    registry.delete(id);
    if (rec && rec.source === 'json') {
      const list = loadJsonStore().filter((x) => sanitizeModId(x.id, x.name) !== id);
      saveJsonStore(list);
    }
    if (!(opts && opts.silent)) broadcastChange('unregister', id);
    return true;
  }

  function setEnabled(modId, on) {
    const id = str(modId);
    const rec = registry.get(id);
    if (!rec) return false;
    rec.enabled = !!on;
    enabledOverrides[id] = !!on;
    saveEnabledMap();
    broadcastChange('toggle', id);
    return rec.enabled;
  }

  function importJson(jsonInput) {
    const parsed = typeof jsonInput === 'string' ? JSON.parse(jsonInput) : jsonInput;
    const def = normalizeModDef(parsed, 'json');
    const plain = deepClone(parsed);
    plain.id = def.id;
    const list = loadJsonStore().filter((x) => sanitizeModId(x.id, x.name) !== def.id);
    list.push(plain);
    saveJsonStore(list);
    enabledOverrides[def.id] = true;
    saveEnabledMap();
    register(plain, { source: 'json', force: true });
    return def;
  }

  function exportJson(modId, primaryEntries) {
    const rec = registry.get(str(modId));
    if (!rec) return '';
    const d = rec.def;
    const liveWb = Array.isArray(primaryEntries)
      ? primaryEntries
        .filter((e) => e && parseModTag(e.name || e.comment) === d.id)
        .map((e) => normalizeWorldbookEntrySpec(e, d.id))
        .filter(Boolean)
      : (d.worldbookEntries || []);
    const out = {
      id: d.id,
      name: d.name,
      version: d.version,
      author: d.author,
      desc: d.desc,
      vars: d.vars,
      computed: d.computed,
      bars: d.bars,
      cards: d.cards,
      turnRules: d.turnRules,
      statBonuses: d.statBonuses,
      combatActions: d.combatActions.map((a) => {
        const copy = Object.assign({}, a);
        delete copy.execute;
        return copy;
      }),
    };
    if (liveWb.length) out.worldbookEntries = liveWb;
    return JSON.stringify(out, null, 2);
  }

  // ── 通用导入识别：自动兼容 ①跨版本全量备份包 ②酒馆原生世界书 JSON ③单个 SAO_MOD JSON ──
  function parseUniversalImport(input, fallbackName) {
    const parsed = typeof input === 'string' ? JSON.parse(input) : input;
    if (!isObj(parsed)) throw new Error('导入内容必须是合法 JSON 对象');

    // 1) 跨版本全量备份包（sao-mod-bundle-v1）
    if (parsed.format === 'sao-mod-bundle-v1' && Array.isArray(parsed.mods)) {
      const mods = parsed.mods.filter(isObj).map((m) => ({
        def: m,
        enabled: m.enabled !== false,
        worldbookEntries: Array.isArray(m.worldbookEntries) ? m.worldbookEntries : [],
      }));
      const orphanWb = Array.isArray(parsed.worldbookEntries) ? parsed.worldbookEntries.filter(isObj) : [];
      return { kind: 'bundle', mods, orphanWb };
    }

    // 2) 酒馆原生世界书 JSON（{ name, entries: { "0": {...} } } 或 { entries: [...] }）
    if (parsed.entries && (Array.isArray(parsed.entries) || isObj(parsed.entries)) && !parsed.vars && !parsed.bars && !parsed.combatActions) {
      const rawArr = Array.isArray(parsed.entries)
        ? parsed.entries.filter(isObj)
        : Object.keys(parsed.entries).map((k) => parsed.entries[k]).filter(isObj);
      const wbTitle = str(parsed.name || fallbackName, '世界书Mod包');
      let metaDef = null;
      for (let i = 0; i < rawArr.length; i++) {
        const nm = str(rawArr[i].name || rawArr[i].comment);
        if (isModMetaEntry(nm)) {
          try { metaDef = parseModJsonFromEntryContent(rawArr[i].content); } catch (e) {}
          if (metaDef) break;
        }
      }
      const modId = sanitizeModId((metaDef && metaDef.id) || parsed.id, (metaDef && metaDef.name) || wbTitle);
      const wbEntries = rawArr.map((e) => normalizeWorldbookEntrySpec(e, modId)).filter(Boolean);
      const def = Object.assign({
        id: modId,
        name: (metaDef && metaDef.name) || wbTitle,
        version: (metaDef && metaDef.version) || '1.0.0',
        author: (metaDef && metaDef.author) || '世界书导入',
        desc: (metaDef && metaDef.desc) || `已并入主世界书并自动打标 [MOD:${modId}]（共 ${wbEntries.length} 条）`,
      }, metaDef || {}, {
        id: modId,
        worldbookEntries: wbEntries,
      });
      return { kind: 'worldbook_pack', mods: [{ def, enabled: true, worldbookEntries: wbEntries }], orphanWb: [] };
    }

    // 3) 单个 SAO_MOD JSON（可附带 worldbookEntries）
    const id = sanitizeModId(parsed.id, parsed.name || fallbackName);
    const wbEntries = Array.isArray(parsed.worldbookEntries)
      ? parsed.worldbookEntries.map((e) => normalizeWorldbookEntrySpec(e, id)).filter(Boolean)
      : [];
    const def = Object.assign({}, parsed, { id, worldbookEntries: wbEntries });
    return { kind: 'single_mod', mods: [{ def, enabled: true, worldbookEntries: wbEntries }], orphanWb: [] };
  }

  // ── 一键导出全部 Mod 与已打标主世界书条目（供升级 A5→A6 无痛迁移） ──
  function exportBundle(primaryEntries) {
    const entriesArr = Array.isArray(primaryEntries) ? primaryEntries : [];
    const byModId = {};
    for (let i = 0; i < entriesArr.length; i++) {
      const e = entriesArr[i];
      if (!e || typeof e !== 'object') continue;
      const mid = parseModTag(e.name || e.comment);
      if (!mid) continue;
      if (!byModId[mid]) byModId[mid] = [];
      const spec = normalizeWorldbookEntrySpec(e, mid);
      if (spec) byModId[mid].push(spec);
    }
    const exportedIds = new Set();
    const mods = [];
    registry.forEach((rec) => {
      const d = rec.def;
      exportedIds.add(d.id);
      const liveWb = byModId[d.id] && byModId[d.id].length ? byModId[d.id] : (d.worldbookEntries || []);
      const item = {
        id: d.id,
        name: d.name,
        version: d.version,
        author: d.author,
        desc: d.desc,
        enabled: !!rec.enabled,
        source: rec.source,
        vars: d.vars,
        computed: d.computed,
        bars: d.bars,
        cards: d.cards,
        turnRules: d.turnRules,
        statBonuses: d.statBonuses,
        combatActions: (d.combatActions || []).map((a) => {
          const c = Object.assign({}, a);
          delete c.execute;
          return c;
        }),
      };
      if (liveWb.length) item.worldbookEntries = liveWb;
      mods.push(item);
    });
    // 兜底收录主世界书中带有 [MOD:<id>] 标签但未在 JSON 注册表中的孤立条目
    const orphanWb = [];
    Object.keys(byModId).forEach((mid) => {
      if (!exportedIds.has(mid)) {
        for (let i = 0; i < byModId[mid].length; i++) orphanWb.push(byModId[mid][i]);
      }
    });
    return JSON.stringify({
      format: 'sao-mod-bundle-v1',
      sdkVersion: SDK_REV,
      exportedAt: new Date().toISOString(),
      modCount: mods.length,
      worldbookEntryCount: mods.reduce((s, m) => s + (Array.isArray(m.worldbookEntries) ? m.worldbookEntries.length : 0), 0) + orphanWb.length,
      mods,
      worldbookEntries: orphanWb,
    }, null, 2);
  }

  // ── 世界书 [SAO-MOD] 条目自动扫描（默认禁用条目也能扫描，0 AI Token 消耗） ──
  function parseModJsonFromEntryContent(content) {
    const raw = String(content || '').trim();
    if (!raw) return null;
    const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const candidate = fenced ? fenced[1].trim() : raw;
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace < 0 || lastBrace <= firstBrace) return null;
    return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
  }

  function syncWorldbookEntries(bookEntriesMap) {
    const seenWbIds = new Set();
    const map = obj(bookEntriesMap);
    const bookNames = Object.keys(map);
    for (let bi = 0; bi < bookNames.length; bi++) {
      const bn = bookNames[bi];
      const arr = Array.isArray(map[bn]) ? map[bn] : [];
      for (let ei = 0; ei < arr.length; ei++) {
        const e = arr[ei];
        if (!e || typeof e !== 'object') continue;
        const name = str(e.name || e.comment);
        if (!/^\[SAO-MOD\]/i.test(name)) continue;
        try {
          const parsed = parseModJsonFromEntryContent(e.content);
          if (!parsed) continue;
          if (!parsed.name) parsed.name = name.replace(/^\[SAO-MOD\]\s*/i, '').trim() || parsed.id;
          const def = register(parsed, { source: 'worldbook', bookName: bn, silent: true });
          if (def && def.id) seenWbIds.add(def.id);
        } catch (err) {
          console.warn('[SAO_MOD] 解析世界书 Mod 条目失败:', name, err && err.message ? err.message : err);
        }
      }
    }
    // 清理已被移除的世界书 Mod
    let changed = false;
    registry.forEach((rec, id) => {
      if (rec.source === 'worldbook' && !seenWbIds.has(id)) {
        registry.delete(id);
        changed = true;
      }
    });
    if (changed || seenWbIds.size > 0) broadcastChange('worldbook_scan', '');
  }

  function getActiveMods() {
    const out = [];
    registry.forEach((rec) => {
      if (rec.enabled) out.push(rec.def);
    });
    return out;
  }

  function listMods() {
    const out = [];
    registry.forEach((rec) => {
      out.push({
        id: rec.id,
        name: rec.def.name,
        version: rec.def.version,
        author: rec.def.author,
        desc: rec.def.desc,
        source: rec.source,
        bookName: rec.bookName || '',
        enabled: rec.enabled,
        errors: rec.errors.slice(),
        counts: {
          vars: Object.keys(rec.def.vars || {}).length,
          bars: (rec.def.bars || []).length,
          cards: (rec.def.cards || []).length,
          bonuses: (rec.def.statBonuses || []).length,
          actions: (rec.def.combatActions || []).length,
          wbEntries: (rec.def.worldbookEntries || []).length,
          hasHooks: Object.keys(rec.def.hooks || {}).length > 0,
        },
      });
    });
    return out;
  }

  // ── 派生计算：为指定 Mod 合并存储变量 + computed 表达式 ──
  function computeModScope(modDef, statData, rawModStore) {
    const store = Object.assign({}, obj(rawModStore));
    const vars = obj(modDef.vars);
    Object.keys(vars).forEach((vk) => {
      if (store[vk] === undefined || store[vk] === null) {
        const spec = obj(vars[vk]);
        if (spec.default !== undefined) store[vk] = deepClone(spec.default);
      }
    });
    const computed = obj(modDef.computed);
    Object.keys(computed).forEach((ck) => {
      store[ck] = evalExpr(computed[ck], statData, store, 0);
    });
    return store;
  }

  function timeToTotalMinutes(tRaw) {
    const t = obj(tRaw);
    const y = num(t['年'], 2022);
    const mo = clamp(num(t['月'], 11), 1, 12);
    const d = clamp(num(t['日'], 6), 1, 31);
    const h = clamp(num(t['时'], 0), 0, 23);
    const mi = clamp(num(t['分'], 0), 0, 59);
    // 简化单调分钟戳（同月/跨月准确求正差即可）
    return (((y * 12 + mo) * 31 + d) * 24 + h) * 60 + mi;
  }

  // ── 热插拔掩码同步：停用/卸载 Mod 时立刻在 /扩展.__active 隐身（0 Token）并清除对应 __mod_ 临时加成，保留原数据随时可无损复启 ──
  function isBuffOwnedByActive(buffKey, activeIds) {
    for (let i = 0; i < activeIds.length; i++) {
      if (buffKey.indexOf('__mod_' + activeIds[i] + '_') === 0) return true;
    }
    return false;
  }

  function syncActiveMask(statData) {
    if (!isObj(statData)) return false;
    const active = getActiveMods();
    const activeIds = active.map((m) => m.id);
    let changed = false;

    const extRoot = isObj(statData['扩展']) ? statData['扩展'] : null;
    if (extRoot) {
      const prev = Array.isArray(extRoot.__active) ? extRoot.__active : null;
      if (!prev || JSON.stringify(prev) !== JSON.stringify(activeIds)) {
        extRoot.__active = activeIds.slice();
        changed = true;
      }
    }

    const stObj = isObj(statData['状态']) ? statData['状态'] : null;
    const tempMap = stObj && isObj(stObj['临时']) ? stObj['临时'] : null;
    if (tempMap) {
      Object.keys(tempMap).forEach((k) => {
        if (k.indexOf('__mod_') === 0 && !isBuffOwnedByActive(k, activeIds)) {
          delete tempMap[k];
          changed = true;
        }
      });
    }
    return changed;
  }

  function getInactiveModDataKeys(statData) {
    if (!isObj(statData) || !isObj(statData['扩展'])) return [];
    const activeSet = new Set(getActiveMods().map((m) => m.id));
    return Object.keys(statData['扩展']).filter((k) => {
      if (k === '$meta' || k.indexOf('__') === 0) return false;
      return !activeSet.has(k);
    });
  }

  function purgeInactiveModData(statData) {
    const out = { removedIds: [], removedBuffs: 0, deletedExtRoot: false, changed: false };
    if (!isObj(statData)) return out;
    const activeIds = getActiveMods().map((m) => m.id);
    const activeSet = new Set(activeIds);

    if (isObj(statData['扩展'])) {
      const ext = statData['扩展'];
      Object.keys(ext).forEach((k) => {
        if (k === '$meta' || k.indexOf('__') === 0) return;
        if (!activeSet.has(k)) {
          delete ext[k];
          out.removedIds.push(k);
          out.changed = true;
        }
      });
      const remainDataKeys = Object.keys(ext).filter((k) => k !== '$meta' && k.indexOf('__') !== 0);
      if (!remainDataKeys.length && !activeIds.length) {
        delete statData['扩展'];
        out.deletedExtRoot = true;
        out.changed = true;
      } else {
        const prev = Array.isArray(ext.__active) ? ext.__active : null;
        if (!prev || JSON.stringify(prev) !== JSON.stringify(activeIds)) {
          ext.__active = activeIds.slice();
          out.changed = true;
        }
      }
    }

    const stObj = isObj(statData['状态']) ? statData['状态'] : null;
    const tempMap = stObj && isObj(stObj['临时']) ? stObj['临时'] : null;
    if (tempMap) {
      Object.keys(tempMap).forEach((k) => {
        if (k.indexOf('__mod_') === 0 && !isBuffOwnedByActive(k, activeIds)) {
          delete tempMap[k];
          out.removedBuffs += 1;
          out.changed = true;
        }
      });
    }
    return out;
  }

  // ── 监视器联动入口：补默认值、钳制、时间衰减、成长装备 statBonuses 与 JS 钩子 ──
  function runMonitorAudit(statData) {
    if (!isObj(statData)) return false;
    const active = getActiveMods();
    let changed = false;

    const extRoot = isObj(statData['扩展']) ? statData['扩展'] : null;
    const stObj = isObj(statData['状态']) ? statData['状态'] : (statData['状态'] = {});
    const tempMap = isObj(stObj['临时']) ? stObj['临时'] : (stObj['临时'] = {});

    // 收集本轮仍有效的 __mod_ 临时加成键；凡已停用 Mod 或条件不再满足的自动清理，零残留！
    const validModBuffKeys = new Set();

    if (!active.length) {
      // 无启用 Mod 时：清理残留 __mod_ 临时条目；若存档内有遗留 /扩展 数据则写入空掩码 __active=[] 让 var-list.ejs 零 Token 隐身
      if (syncActiveMask(statData)) changed = true;
      return changed;
    }

    const ext = extRoot || (statData['扩展'] = {});
    const activeIds = active.map((m) => m.id);
    if (!Array.isArray(ext.__active) || JSON.stringify(ext.__active) !== JSON.stringify(activeIds)) {
      ext.__active = activeIds.slice();
      changed = true;
    }
    const curMin = timeToTotalMinutes(obj(statData['世界'])['时间']);
    const isSafeZone = obj(statData['主角'])['安全区'] === true;

    for (let mi = 0; mi < active.length; mi++) {
      const mod = active[mi];
      try {
        if (!isObj(ext[mod.id])) {
          ext[mod.id] = {};
          changed = true;
        }
        const mStore = ext[mod.id];

        // 1) 初始化缺省值 & 按 min/max 钳制
        const vars = obj(mod.vars);
        Object.keys(vars).forEach((vk) => {
          const spec = obj(vars[vk]);
          if (mStore[vk] === undefined || mStore[vk] === null) {
            if (spec.default !== undefined) {
              mStore[vk] = deepClone(spec.default);
              changed = true;
            }
          }
          if (spec.type === 'number' || typeof spec.default === 'number') {
            let v = num(mStore[vk], num(spec.default, 0));
            const lo = spec.min !== undefined ? num(evalExpr(spec.min, statData, mStore, spec.min), -Infinity) : -Infinity;
            const hi = spec.max !== undefined ? num(evalExpr(spec.max, statData, mStore, spec.max), Infinity) : Infinity;
            v = clamp(Math.round(v * 100) / 100, lo, hi);
            if (mStore[vk] !== v) { mStore[vk] = v; changed = true; }
          }
        });

        // 2) 声明式 turnRules（按回合或按游戏小时自动衰减/回复）
        if (mod.turnRules.length) {
          const lastMin = mStore.__lastMin;
          const elapsedHours = (typeof lastMin === 'number' && curMin > lastMin)
            ? Math.min(24, (curMin - lastMin) / 60)
            : 0;
          if (mStore.__lastMin !== curMin) {
            mStore.__lastMin = curMin;
            changed = true;
          }
          for (let ri = 0; ri < mod.turnRules.length; ri++) {
            const r = mod.turnRules[ri];
            const vk = str(r.var);
            if (!vk) continue;
            if (r.when !== undefined && !evalExpr(r.when, statData, mStore, true)) continue;
            let delta = 0;
            if (r.deltaPerHour && elapsedHours > 0) {
              const scale = (isSafeZone && r.safeZoneScale !== undefined) ? num(r.safeZoneScale, 1) : 1;
              delta += num(r.deltaPerHour, 0) * elapsedHours * scale;
            }
            if (r.deltaPerTurn && lastMin !== undefined && curMin !== lastMin) {
              delta += num(r.deltaPerTurn, 0);
            }
            if (delta !== 0) {
              const spec = obj(vars[vk]);
              const lo = spec.min !== undefined ? num(spec.min, -Infinity) : -Infinity;
              const hi = spec.max !== undefined ? num(spec.max, Infinity) : Infinity;
              const nextVal = clamp(Math.round((num(mStore[vk], 0) + delta) * 10) / 10, lo, hi);
              if (nextVal !== mStore[vk]) { mStore[vk] = nextVal; changed = true; }
            }
          }
        }

        // 3) 计算派生作用域
        const scope = computeModScope(mod, statData, mStore);

        // 4) 声明式 statBonuses（如成长装备/饥饿惩罚自动注入 状态.临时.__mod_*）
        for (let bi = 0; bi < mod.statBonuses.length; bi++) {
          const b = mod.statBonuses[bi];
          const bid = sanitizeModId(b.id, 'b' + bi);
          const bKey = `__mod_${mod.id}_${bid}`;
          const cond = b.when === undefined ? true : !!evalExpr(b.when, statData, scope, false);
          if (!cond) continue;
          const fixOut = {};
          const pctOut = {};
          let hasAny = false;
          const rawFix = obj(b.fix);
          Object.keys(rawFix).forEach((k) => {
            const v = Math.round(num(evalExpr(rawFix[k], statData, scope, 0), 0));
            if (v !== 0) { fixOut[k] = v; hasAny = true; }
          });
          const rawPct = obj(b.pct);
          Object.keys(rawPct).forEach((k) => {
            const v = Math.round(num(evalExpr(rawPct[k], statData, scope, 0), 0));
            if (v !== 0) { pctOut[k] = v; hasAny = true; }
          });
          if (!hasAny) continue;
          validModBuffKeys.add(bKey);
          const nextBuff = {
            名称: renderTemplateText(b.name || mod.name, statData, scope),
            类型: str(b.type, '增益'),
            持续回合: 0,
            固定: fixOut,
            百分比: pctOut,
            说明: renderTemplateText(b.desc || `来自 Mod「${mod.name}」`, statData, scope),
          };
          if (JSON.stringify(tempMap[bKey]) !== JSON.stringify(nextBuff)) {
            tempMap[bKey] = nextBuff;
            changed = true;
          }
        }

        // 5) 可选 JS 钩子 onMonitorAudit(ctx)
        if (mod.hooks && typeof mod.hooks.onMonitorAudit === 'function') {
          const ctx = {
            statData,
            mod: mStore,
            scope,
            get: (path) => getByPath(statData, scope, path),
            eval: (expr, fb) => evalExpr(expr, statData, scope, fb),
            setTempBuff(key, buffObj) {
              const bk = `__mod_${mod.id}_${sanitizeModId(key, 'buff')}`;
              if (!buffObj) {
                if (tempMap[bk]) { delete tempMap[bk]; changed = true; }
                return;
              }
              validModBuffKeys.add(bk);
              const next = Object.assign({ 名称: mod.name, 类型: '增益', 持续回合: 0, 固定: {}, 百分比: {}, 说明: '' }, buffObj);
              if (JSON.stringify(tempMap[bk]) !== JSON.stringify(next)) {
                tempMap[bk] = next;
                changed = true;
              }
            },
            patchEquip(keyOrKeyword, patchFn) {
              if (typeof patchFn !== 'function') return false;
              const repo = obj(obj(statData['背包'])['备用装备']);
              const kw = str(keyOrKeyword).toLowerCase();
              const keys = Object.keys(repo);
              for (let i = 0; i < keys.length; i++) {
                const ek = keys[i];
                if (ek === '$meta') continue;
                const rec = repo[ek];
                if (!isObj(rec)) continue;
                if (ek.toLowerCase() === kw || ek.toLowerCase().indexOf(kw) >= 0 || str(rec['名称']).toLowerCase().indexOf(kw) >= 0) {
                  const before = JSON.stringify(rec);
                  patchFn(rec, ek);
                  if (JSON.stringify(rec) !== before) changed = true;
                  return true;
                }
              }
              return false;
            },
          };
          const ret = mod.hooks.onMonitorAudit(ctx);
          if (ret === true) changed = true;
        }
      } catch (err) {
        recordError(mod.id, 'onMonitorAudit', err);
      }
    }

    // 清理本轮不再满足条件或已关闭 Mod 的 __mod_ 临时条目
    Object.keys(tempMap).forEach((k) => {
      if (k.indexOf('__mod_') === 0 && !validModBuffKeys.has(k)) {
        delete tempMap[k];
        changed = true;
      }
    });

    return changed;
  }

  // ── 面板槽位解析：返回当前所有已启用 Mod 的状态条 & 卡片 ──
  function getPanelWidgets(statData) {
    const active = getActiveMods();
    if (!active.length) return { bars: [], cards: [] };
    const ext = obj(statData && statData['扩展']);
    const bars = [];
    const cards = [];
    for (let mi = 0; mi < active.length; mi++) {
      const mod = active[mi];
      try {
        const scope = computeModScope(mod, statData, ext[mod.id]);
        for (let i = 0; i < mod.bars.length; i++) {
          const b = mod.bars[i];
          if (b.visibleWhen !== undefined && !evalExpr(b.visibleWhen, statData, scope, true)) continue;
          const val = b.value !== undefined
            ? num(evalExpr(b.value, statData, scope, 0), 0)
            : num(scope[b.var], 0);
          const max = Math.max(1, num(evalExpr(b.max !== undefined ? b.max : 100, statData, scope, 100), 100));
          const pct = clamp(Math.round((val / max) * 100), 0, 100);
          const warnBelow = b.warnBelow !== undefined ? num(b.warnBelow, -1) : -1;
          bars.push({
            modId: mod.id,
            id: str(b.id, mod.id + '_bar_' + i),
            label: renderTemplateText(b.label || b.var || '扩展', statData, scope),
            value: Math.round(val * 10) / 10,
            max: Math.round(max * 10) / 10,
            pct,
            unit: str(b.unit, ''),
            color: str(b.color, '#5ad2ff'),
            warn: warnBelow >= 0 && val <= warnBelow,
            subText: renderTemplateText(b.subText || '', statData, scope),
          });
        }
        for (let i = 0; i < mod.cards.length; i++) {
          const c = mod.cards[i];
          if (c.visibleWhen !== undefined && !evalExpr(c.visibleWhen, statData, scope, true)) continue;
          const fields = (Array.isArray(c.fields) ? c.fields : []).map((f) => {
            const v = f.value !== undefined
              ? evalExpr(f.value, statData, scope, '')
              : scope[f.var];
            return {
              label: renderTemplateText(f.label || f.var || '', statData, scope),
              value: (v === undefined || v === null ? '-' : String(v)) + str(f.suffix, ''),
            };
          });
          cards.push({
            modId: mod.id,
            modName: mod.name,
            id: str(c.id, mod.id + '_card_' + i),
            title: renderTemplateText(c.title || mod.name, statData, scope),
            note: renderTemplateText(c.note || '', statData, scope),
            fields,
          });
        }
      } catch (err) {
        recordError(mod.id, 'panel', err);
      }
    }
    return { bars, cards };
  }

  // ── 战斗技能与钩子解析 ────────────────────────────────────────────────
  function getCombatActions(statData, modDataRoot) {
    const active = getActiveMods();
    if (!active.length) return [];
    const ext = obj(modDataRoot || (statData && statData['扩展']));
    const out = [];
    for (let mi = 0; mi < active.length; mi++) {
      const mod = active[mi];
      try {
        const scope = computeModScope(mod, statData, ext[mod.id]);
        for (let i = 0; i < mod.combatActions.length; i++) {
          const a = mod.combatActions[i];
          if (a.visibleWhen !== undefined && !evalExpr(a.visibleWhen, statData, scope, true)) continue;
          out.push(Object.assign({}, a, {
            modId: mod.id,
            modName: mod.name,
            fullId: `${mod.id}:${sanitizeModId(a.id, 'act_' + i)}`,
            name: renderTemplateText(a.name || '扩展技能', statData, scope),
            desc: renderTemplateText(a.desc || '', statData, scope),
            apCost: Math.max(0, Math.floor(num(a.apCost, 1))),
            cdMax: Math.max(0, Math.floor(num(a.cd !== undefined ? a.cd : a.cdMax, 0))),
            target: str(a.target, 'enemy'), // enemy | ally | self | all_enemies | all_allies
            targets: Math.max(1, Math.floor(num(a.targets, 1))),
          }));
        }
      } catch (err) {
        recordError(mod.id, 'combatActions', err);
      }
    }
    return out;
  }

  function runCombatHook(hookName, payload) {
    const active = getActiveMods();
    for (let mi = 0; mi < active.length; mi++) {
      const mod = active[mi];
      if (!mod.hooks || typeof mod.hooks[hookName] !== 'function') continue;
      try {
        const ext = obj(payload && payload.state && payload.state.modData);
        if (payload && payload.state && isObj(payload.state.modData) && !isObj(payload.state.modData[mod.id])) {
          payload.state.modData[mod.id] = {};
        }
        const mStore = ext[mod.id] || {};
        mod.hooks[hookName](Object.assign({}, payload, {
          modId: mod.id,
          mod: mStore,
          get: (path) => getByPath(payload && payload.statData, mStore, path),
        }));
      } catch (err) {
        recordError(mod.id, 'combat:' + hookName, err);
      }
    }
  }

  // ── 启动时恢复已持久化的 JSON Mod ──
  const savedJsons = loadJsonStore();
  for (let i = 0; i < savedJsons.length; i++) {
    try { register(savedJsons[i], { source: 'json', silent: true }); } catch (e) {}
  }

  const sdk = {
    __rev: SDK_REV,
    version: SDK_REV,
    register,
    unregister,
    setEnabled,
    importJson,
    exportJson,
    parseUniversalImport,
    exportBundle,
    parseModTag,
    isModMetaEntry,
    tagWorldbookName,
    normalizeWorldbookEntrySpec,
    syncWorldbookEntries,
    getActiveMods,
    listMods,
    getErrors(modId) {
      const rec = registry.get(str(modId));
      return rec ? rec.errors.slice() : [];
    },
    getByPath,
    evalExpr,
    renderTemplateText,
    computeModScope,
    syncActiveMask,
    getInactiveModDataKeys,
    purgeInactiveModData,
    runMonitorAudit,
    getPanelWidgets,
    getCombatActions,
    runCombatHook,
  };

  try { if (hostWin) hostWin.SAO_MOD = sdk; } catch (e) {}
  try { if (typeof globalThis !== 'undefined') globalThis.SAO_MOD = sdk; } catch (e) {}
  try { if (typeof window !== 'undefined') window.SAO_MOD = sdk; } catch (e) {}
  try { if (typeof window !== 'undefined' && window.parent && window.parent !== hostWin) window.parent.SAO_MOD = sdk; } catch (e) {}

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = sdk;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
