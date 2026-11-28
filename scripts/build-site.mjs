#!/usr/bin/env node
/**
 * scripts/build-site.mjs
 * 零依赖静态工坊构建脚本：自动扫描 examples/ 下的全部官方与社区 Mod（.json / .js），
 * 生成 docs/data/mods-catalog.json、docs/downloads/* 与官方纯 JSON 合集包，
 * 同时支持 GitHub Pages 与 Cloudflare Pages 直接部署。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const EXAMPLES_DIR = path.join(ROOT, 'examples');
const DOCS_DIR = path.join(ROOT, 'docs');
const DATA_DIR = path.join(DOCS_DIR, 'data');
const DL_DIR = path.join(DOCS_DIR, 'downloads');
const SDK_DST_DIR = path.join(DOCS_DIR, 'sdk');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(DL_DIR, { recursive: true });
fs.mkdirSync(SDK_DST_DIR, { recursive: true });

// 同步最新 mod-sdk.js 供浏览器在线校验与实时预览直接调用
fs.copyFileSync(path.join(ROOT, 'sdk', 'mod-sdk.js'), path.join(SDK_DST_DIR, 'mod-sdk.js'));
fs.copyFileSync(path.join(ROOT, 'AGENT_MOD_SPEC.md'), path.join(DATA_DIR, 'agent-spec.md'));

function extractJsMeta(code, filename) {
  const pickStr = (key) => {
    const m = code.match(new RegExp(`${key}\\s*:\\s*['"\`]([^'"\`]+)['"\`]`));
    return m ? m[1].trim() : '';
  };
  const id = pickStr('id') || filename.replace(/\.js$/i, '');
  const name = pickStr('name') || id;
  const version = pickStr('version') || '1.0.0';
  const author = pickStr('author') || '社区创作者';
  const desc = pickStr('desc') || '酒馆助手 JS 钩子脚本 Mod';
  const hasHooks = /\bhooks\s*:/.test(code);
  const hasTurnPull = /pullTurnOrder/.test(code);
  const hasCounter = /counterAttack|onAfterHit/.test(code);
  const hasBars = /\bbars\s*:\s*\[/.test(code);
  const hasActions = /\bcombatActions\s*:\s*\[/.test(code);
  const tags = ['JS钩子'];
  if (hasBars) tags.push('状态条');
  if (hasActions) tags.push('战斗技能');
  if (hasCounter) tags.push('弹反反击');
  if (hasTurnPull) tags.push('拉条插队');
  if (/魔力|MP|炎爆|治愈|护壁/.test(code)) tags.push('魔法');
  if (/护盾|指挥/.test(code)) tags.push('团队辅助');
  return {
    id,
    name,
    version,
    author,
    desc,
    kind: 'js',
    filename,
    tags,
    counts: {
      vars: (code.match(/\bvars\s*:\s*\{/) ? 1 : 0),
      bars: hasBars ? 1 : 0,
      bonuses: /\bstatBonuses\s*:\s*\[/.test(code) ? 1 : 0,
      actions: (code.match(/id\s*:\s*['"][a-z0-9_]+['"]/g) || []).length > 1 ? Math.max(1, (code.match(/apCost\s*:/g) || []).length) : 0,
      wbEntries: 0,
      hasHooks,
    },
    code,
  };
}

function extractJsonMeta(raw, filename) {
  const obj = JSON.parse(raw);
  const varsCnt = obj.vars ? Object.keys(obj.vars).length : 0;
  const barsCnt = Array.isArray(obj.bars) ? obj.bars.length : 0;
  const bonusCnt = Array.isArray(obj.statBonuses) ? obj.statBonuses.length : 0;
  const actCnt = Array.isArray(obj.combatActions) ? obj.combatActions.length : 0;
  const wbCnt = Array.isArray(obj.worldbookEntries) ? obj.worldbookEntries.length : 0;
  const tags = ['纯JSON直装'];
  if (barsCnt) tags.push('状态条');
  if (wbCnt) tags.push('主书规则');
  if (bonusCnt) tags.push('动态加成');
  if (actCnt) tags.push('战斗技能');
  if (/@主角\.经验|hasEquip/.test(raw)) tags.push('成长装备');
  if (/deltaPerHour/.test(raw)) tags.push('时间演化');
  if (/生命比例|背水/.test(raw)) tags.push('红血机制');
  return {
    id: obj.id || filename.replace(/\.json$/i, ''),
    name: obj.name || obj.id || filename,
    version: obj.version || '1.0.0',
    author: obj.author || '社区创作者',
    desc: obj.desc || '',
    kind: 'json',
    filename,
    tags,
    counts: {
      vars: varsCnt,
      bars: barsCnt,
      bonuses: bonusCnt,
      actions: actCnt,
      wbEntries: wbCnt,
      hasHooks: false,
    },
    json: obj,
    code: raw,
  };
}

const files = fs.readdirSync(EXAMPLES_DIR)
  .filter((f) => /\.(json|js)$/i.test(f))
  .sort();

const items = [];
const jsonBundleMods = [];

for (const f of files) {
  const full = path.join(EXAMPLES_DIR, f);
  const raw = fs.readFileSync(full, 'utf8');
  fs.copyFileSync(full, path.join(DL_DIR, f));
  if (/\.json$/i.test(f)) {
    const meta = extractJsonMeta(raw, f);
    items.push(meta);
    jsonBundleMods.push(Object.assign({}, meta.json, { enabled: true }));
  } else {
    items.push(extractJsMeta(raw, f));
  }
}

// 生成官方纯 JSON 一键合集备份包（悬浮球选文件直接导入全套 JSON 范例！）
const officialBundle = {
  format: 'sao-mod-bundle-v1',
  sdkVersion: '1.0.0',
  exportedAt: new Date().toISOString(),
  modCount: jsonBundleMods.length,
  worldbookEntryCount: jsonBundleMods.reduce((s, m) => s + (Array.isArray(m.worldbookEntries) ? m.worldbookEntries.length : 0), 0),
  mods: jsonBundleMods,
  worldbookEntries: [],
};
fs.writeFileSync(
  path.join(DL_DIR, 'SAO-MVU-Official-JSON-Bundle.json'),
  JSON.stringify(officialBundle, null, 2),
  'utf8',
);

const catalog = {
  generatedAt: new Date().toISOString(),
  sdkVersion: '1.0.0',
  repoUrl: 'https://github.com/yuehe9251-ux/sao-mvu-mod-kit',
  rawSpecUrl: 'https://raw.githubusercontent.com/yuehe9251-ux/sao-mvu-mod-kit/main/AGENT_MOD_SPEC.md',
  seedfuzzUrl: 'https://github.com/yuehe9251-ux/mvu-seedfuzz',
  totalCount: items.length,
  jsonCount: items.filter((x) => x.kind === 'json').length,
  jsCount: items.filter((x) => x.kind === 'js').length,
  items,
};

fs.writeFileSync(path.join(DATA_DIR, 'mods-catalog.json'), JSON.stringify(catalog, null, 2), 'utf8');

// 自动为 styles.css / mod-sdk.js / app.js 写入内容哈希版本号，彻底杜绝 Cloudflare 4 小时浏览器缓存导致新版 HTML 配旧版 JS 的问题
const shortHash = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').slice(0, 8);
const indexPath = path.join(DOCS_DIR, 'index.html');
if (fs.existsSync(indexPath)) {
  const cssVer = shortHash(path.join(DOCS_DIR, 'styles.css'));
  const sdkVer = shortHash(path.join(SDK_DST_DIR, 'mod-sdk.js'));
  const appVer = shortHash(path.join(DOCS_DIR, 'app.js'));
  let html = fs.readFileSync(indexPath, 'utf8');
  html = html
    .replace(/href="\.\/styles\.css(?:\?v=[a-f0-9]+)?"/g, `href="./styles.css?v=${cssVer}"`)
    .replace(/src="\.\/sdk\/mod-sdk\.js(?:\?v=[a-f0-9]+)?"/g, `src="./sdk/mod-sdk.js?v=${sdkVer}"`)
    .replace(/src="\.\/app\.js(?:\?v=[a-f0-9]+)?"/g, `src="./app.js?v=${appVer}"`);
  fs.writeFileSync(indexPath, html, 'utf8');
  console.log(`[build-site] Cache-busted assets: styles.css?v=${cssVer}, mod-sdk.js?v=${sdkVer}, app.js?v=${appVer}`);
}

console.log(`[build-site] Generated catalog with ${items.length} mods (${catalog.jsonCount} JSON, ${catalog.jsCount} JS) -> docs/data/mods-catalog.json`);
