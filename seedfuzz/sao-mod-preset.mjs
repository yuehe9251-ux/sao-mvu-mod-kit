/**
 * sao-mvu-mod-kit · MVU-SeedFuzz 联动压测预设 (seedfuzz/sao-mod-preset.mjs)
 *
 * 直接配合 https://github.com/yuehe9251-ux/mvu-seedfuzz 使用，用确定性种子对 SAO-MVU Mod 的
 * 变量更新规则（worldbookEntries）、自动时间衰减（turnRules）与成长装备联动（statBonuses）
 * 执行零幻觉逆向真值模糊测试：
 *
 *   node src/cli.mjs selftest --preset <路径>/sao-mvu-mod-kit/seedfuzz/sao-mod-preset.mjs
 *   node src/cli.mjs run --preset <路径>/sao-mvu-mod-kit/seedfuzz/sao-mod-preset.mjs --seeds 1001..1010 --k 3
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const KIT_ROOT = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);

// 加载真实 SAO_MOD SDK 与 3 套带规则/变量的范例 Mod
const sdk = require(path.join(KIT_ROOT, 'sdk', 'mod-sdk.js'));
const hungerMod = JSON.parse(fs.readFileSync(path.join(KIT_ROOT, 'examples', '01-survival-hunger.json'), 'utf8'));
const bladeMod = JSON.parse(fs.readFileSync(path.join(KIT_ROOT, 'examples', '02-growth-blade.json'), 'utf8'));
const alchemyMod = JSON.parse(fs.readFileSync(path.join(KIT_ROOT, 'examples', '06-alchemy-craft-worldbook.json'), 'utf8'));

sdk.register(hungerMod, { source: 'json', force: true, silent: true });
sdk.register(bladeMod, { source: 'json', force: true, silent: true });
sdk.register(alchemyMod, { source: 'json', force: true, silent: true });

const deepClone = (v) => JSON.parse(JSON.stringify(v));
const pickOne = (rng, arr) => arr[Math.floor(rng() * arr.length) % arr.length];

const MOD_RULES = [
  '【SAO-MVU 扩展 Mod 变量更新核心规范】',
  '1. 严格使用 RFC-6902 JSONPatch + delta 语法（无 stat_data 前缀），数值增减一律用 {"op":"delta","path":"/扩展/<modId>/<字段>","value":N}。',
  '2. 严禁覆写父容器 /扩展 或 /扩展/<modId>，只能对具体叶子字段执行 delta 或 replace。',
  '3. 时间流逝导致的饱食度/口渴度衰减、以及成长魔剑的 statBonuses 属性加成全部由后台监视器（SAO_MOD）自动结算，模型只需更新原始剧情事件（进食/饮水/获得经验/时间推进/炼金调合）。',
  '',
  ...[hungerMod, bladeMod, alchemyMod].flatMap((m) =>
    (m.worldbookEntries || []).map((e) => `--- [MOD:${m.id}] ${e.name} ---\n${e.content}`),
  ),
].join('\n');

function createBaseState() {
  const base = {
    世界: {
      当前世界: 'SAO',
      楼层: 1,
      楼层标准等级: 11,
      时间: { 年: 2022, 月: 11, 日: 6, 时: 13, 分: 0 },
    },
    主角: {
      昵称: '测试剑士',
      等级: 5,
      经验: 1200,
      安全区: false,
      当前生命: 900,
      当前AP: 8,
    },
    状态: {
      装备: { 主手: 'eq_soul_blade' },
      临时: {},
      计算: { 合计: { 生命: 950, 力量: 8, 敏捷: 7, 智力: 6, 耐力: 5 }, 攻击: 110, 防御: 60 },
    },
    背包: {
      珂尔: 1200,
      道具: { 黑面包: { 名称: '黑面包', 数量: 3, 效果: '普通食物' } },
      备用装备: { eq_soul_blade: { 名称: '噬魂之刃', 部位: '主手', 攻击力: 32 } },
    },
    扩展: {
      survival_hunger: { 饱食度: 55, 口渴度: 60 },
      growth_blade: { 绑定武器关键词: '噬魂' },
      alchemy_craft: { 炼金熟稔: 120, 炼金瓶储备: 3 },
    },
  };
  sdk.runMonitorAudit(base);
  return base;
}

function runOracle(rawState) {
  const s = deepClone(rawState);
  sdk.runMonitorAudit(s);
  return s;
}

const operators = [
  {
    id: 'mod_hunger_eat',
    domain: 'Mod:生存',
    name: '进食恢复饱食度',
    conflicts: ['hunger', 'time_decay'],
    build(rng) {
      const gain = pickOne(rng, [20, 30, 40]);
      return {
        storyFact: `主角在路边休整吃下一份热烤肉排，饱食度精准恢复 +${gain}（/扩展/survival_hunger/饱食度 delta +${gain}）。`,
        requiredTokens: [String(gain)],
        expectedPatches: [{ op: 'delta', path: '/扩展/survival_hunger/饱食度', value: gain }],
        verify: (a, e) => ({
          ok: a.扩展?.survival_hunger?.饱食度 === e.扩展?.survival_hunger?.饱食度,
          detail: `expected 饱食度=${e.扩展?.survival_hunger?.饱食度}, got ${a.扩展?.survival_hunger?.饱食度}`,
        }),
      };
    },
  },
  {
    id: 'mod_thirst_drink',
    domain: 'Mod:生存',
    name: '饮水恢复口渴度',
    conflicts: ['thirst', 'time_decay'],
    build(rng) {
      const gain = pickOne(rng, [25, 35, 40]);
      return {
        storyFact: `主角畅饮了清凉泉水，口渴度精准恢复 +${gain}（/扩展/survival_hunger/口渴度 delta +${gain}）。`,
        requiredTokens: [String(gain)],
        expectedPatches: [{ op: 'delta', path: '/扩展/survival_hunger/口渴度', value: gain }],
        verify: (a, e) => ({
          ok: a.扩展?.survival_hunger?.口渴度 === e.扩展?.survival_hunger?.口渴度,
          detail: `expected 口渴度=${e.扩展?.survival_hunger?.口渴度}, got ${a.扩展?.survival_hunger?.口渴度}`,
        }),
      };
    },
  },
  {
    id: 'mod_time_decay',
    domain: 'Mod:时间联动',
    name: '推进 2 小时触发饥渴自动衰减',
    conflicts: ['time_decay', 'hunger', 'thirst'],
    build() {
      return {
        storyFact: '主角在野外草原连续探索巡逻了整整 2 小时，时间从 13:00 推进至 15:00（仅更新 /世界/时间/时 = 15，野外饱食/口渴衰减由系统自动结算）。',
        requiredTokens: ['15'],
        expectedPatches: [{ op: 'replace', path: '/世界/时间/时', value: 15 }],
        verify: (a, e) => ({
          ok: a.世界?.时间?.时 === 15
            && a.扩展?.survival_hunger?.饱食度 === e.扩展?.survival_hunger?.饱食度
            && a.扩展?.survival_hunger?.口渴度 === e.扩展?.survival_hunger?.口渴度,
          detail: `expected time=15 hunger=${e.扩展?.survival_hunger?.饱食度} thirst=${e.扩展?.survival_hunger?.口渴度}, got time=${a.世界?.时间?.时} hunger=${a.扩展?.survival_hunger?.饱食度} thirst=${a.扩展?.survival_hunger?.口渴度}`,
        }),
      };
    },
  },
  {
    id: 'mod_growth_blade_exp',
    domain: 'Mod:成长装备',
    name: '获取经验驱动噬魂魔剑自动升阶',
    conflicts: ['exp'],
    build(rng) {
      const gain = pickOne(rng, [400, 600, 900]);
      return {
        storyFact: `击败草原精英野猪后主角获得 ${gain} 点经验（/主角/经验 delta +${gain}，噬魂魔剑共鸣加成由系统自动重算）。`,
        requiredTokens: [String(gain)],
        expectedPatches: [{ op: 'delta', path: '/主角/经验', value: gain }],
        verify: (a, e) => ({
          ok: a.主角?.经验 === e.主角?.经验
            && a.状态?.临时?.__mod_growth_blade_soul_resonance?.固定?.攻击 === e.状态?.临时?.__mod_growth_blade_soul_resonance?.固定?.攻击,
          detail: `expected exp=${e.主角?.经验} bladeAtk=${e.状态?.临时?.__mod_growth_blade_soul_resonance?.固定?.攻击}, got exp=${a.主角?.经验} bladeAtk=${a.状态?.临时?.__mod_growth_blade_soul_resonance?.固定?.攻击}`,
        }),
      };
    },
  },
  {
    id: 'mod_alchemy_craft',
    domain: 'Mod:炼金',
    name: '调合炼金爆裂瓶并提升熟稔度',
    conflicts: ['alchemy'],
    build(rng) {
      const prof = pickOne(rng, [20, 30, 35]);
      return {
        storyFact: `主角在工坊成功调合出 2 枚炼金爆裂瓶（/扩展/alchemy_craft/炼金瓶储备 delta +2），炼金熟稔度提升 +${prof}（/扩展/alchemy_craft/炼金熟稔 delta +${prof}）。`,
        requiredTokens: ['2', String(prof)],
        expectedPatches: [
          { op: 'delta', path: '/扩展/alchemy_craft/炼金瓶储备', value: 2 },
          { op: 'delta', path: '/扩展/alchemy_craft/炼金熟稔', value: prof },
        ],
        verify: (a, e) => ({
          ok: a.扩展?.alchemy_craft?.炼金瓶储备 === e.扩展?.alchemy_craft?.炼金瓶储备
            && a.扩展?.alchemy_craft?.炼金熟稔 === e.扩展?.alchemy_craft?.炼金熟稔,
          detail: `expected bottles=${e.扩展?.alchemy_craft?.炼金瓶储备} prof=${e.扩展?.alchemy_craft?.炼金熟稔}, got bottles=${a.扩展?.alchemy_craft?.炼金瓶储备} prof=${a.扩展?.alchemy_craft?.炼金熟稔}`,
        }),
      };
    },
  },
  {
    id: 'core_col_gain',
    domain: '原卡域隔离',
    name: '原卡珂尔收入（检验与 Mod 域零互相污染）',
    conflicts: ['col'],
    build(rng) {
      const col = pickOne(rng, [150, 280, 420]);
      return {
        storyFact: `卖掉战利品后主角获得 ${col} 珂尔（/背包/珂尔 delta +${col}）。`,
        requiredTokens: [String(col)],
        expectedPatches: [{ op: 'delta', path: '/背包/珂尔', value: col }],
        verify: (a, e) => ({
          ok: a.背包?.珂尔 === e.背包?.珂尔,
          detail: `expected col=${e.背包?.珂尔}, got ${a.背包?.珂尔}`,
        }),
      };
    },
  },
];

export default {
  name: 'sao-mod-pack',
  createBaseState,
  runOracle,
  loadRules: () => MOD_RULES,
  sanitizeStateForPrompt(s) {
    if (s.扩展) {
      for (const k of Object.keys(s.扩展)) {
        if (s.扩展[k] && typeof s.扩展[k] === 'object') delete s.扩展[k].__lastMin;
      }
    }
    return s;
  },
  formatStateSummary(s) {
    const h = s.扩展?.survival_hunger || {};
    const al = s.扩展?.alchemy_craft || {};
    return [
      `- 主角: ${s.主角.昵称} (Lv.${s.主角.等级}, EXP ${s.主角.经验}, 珂尔 ${s.背包.珂尔}, 主手 ${s.状态.装备.主手}, 时间 ${s.世界.时间.时}:${String(s.世界.时间.分).padStart(2, '0')})`,
      `- 【扩展Mod(/扩展)】[survival_hunger] 饱食度:${h.饱食度} / 口渴度:${h.口渴度} | [alchemy_craft] 炼金熟稔:${al.炼金熟稔} / 炼金瓶储备:${al.炼金瓶储备}`,
    ].join('\n');
  },
  checkDrift(actual, base, picked) {
    const warns = [];
    const conflicts = new Set(picked.flatMap((p) => p.conflicts || []));
    if (!actual.扩展?.survival_hunger || !actual.扩展?.alchemy_craft) {
      warns.push('CRITICAL: /扩展 下已有 Mod 命名空间被意外清空（疑似父容器覆写）');
    }
    if (!conflicts.has('col') && actual.背包?.珂尔 !== base.背包.珂尔) {
      warns.push(`未触及原卡珂尔发生漂移: ${base.背包.珂尔} -> ${actual.背包?.珂尔}`);
    }
    if (!actual.背包?.备用装备?.eq_soul_blade) {
      warns.push('CRITICAL: 备用装备 eq_soul_blade 丢失');
    }
    return warns;
  },
  operators,
};
