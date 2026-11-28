# SAO-MVU Mod SDK v1.0 — AI Agent 编写规范书 (`AGENT_MOD_SPEC.md`)

> **READ THIS FIRST (FOR AI AGENTS)**
> 你正在为 **SillyTavern 刀剑神域 SAO-MVU 角色卡（A5+）** 生成外挂 Mod。
> 请**严格遵守本文档的真实字段名、表达式语法与约束红线**，严禁臆造不存在的 `stat_data` 键名或私有 API。
> 交付给用户时，优先输出 **可直接复制粘贴到悬浮球「Mod 扩展」页的纯 JSON**；只有当用户明确需要复杂自定义战斗算法、动态改写装备本体或特殊回合脚本逻辑时，才输出调用 `SAO_MOD.register(...)` 的酒馆助手 JS 脚本。

---

## 1. 架构与数据存储原则

1. **命名空间隔离**：
   - 每个 Mod 拥有唯一 `id`（推荐小写英文+下划线，如 `survival_hunger`、`growth_blade`）。
   - Mod 的持久化变量自动存放在 `stat_data.扩展.<modId>.<变量名>`。
   - **快照透传**：当 `stat_data.扩展` 非空时，`var-list.ejs` 会自动向 AI 展示 `【扩展Mod(/扩展)】[modId] 变量名:值 ...`；无 Mod 时 0 Token。
   - 键名以 `__` 开头的内部字段（如 `__lastMin`）不会暴露给 AI 快照。
2. **动态属性联动（零残留）**：
   - Mod 通过 `statBonuses`（声明式）或 `ctx.setTempBuff()`（JS 钩子）注入的增益/惩罚会自动写入 `stat_data.状态.临时.__mod_<modId>_<bonusId>`，随后立即参与原卡 `monitor-sao.js` 与 `combat-core.js` 的全部官方攻防血/AP/伤害公式。
   - 当 Mod 被关闭、卸载或触发条件 `when` 变为 `false` 时，监视器会自动清理对应 `__mod_*` 条目，**零残留**。
3. **主世界书直并 + 自动 `[MOD:<id>]` 打标 + 跨版本全量导出**：
   - 由于酒馆原生不便挂载多个外挂世界书，**强烈推荐直接把给 AI 看的世界书规则放进 Mod JSON 的 `worldbookEntries` 数组里**！
   - 玩家在悬浮球「Mod 扩展」导入该 JSON（或直接导入任意酒馆原生 Lorebook JSON）时，总控会自动将所有条目**直接并入角色卡主世界书**，并自动统一打标 `[MOD:<modId>] <标题>`（防止重名、不受楼层聚焦误关、随 Mod 开关自动启停、卸载时一键清理）。
   - 升级新版角色卡（如 A5 → A6）前，玩家只需点「导出全部 Mod 包」，系统会把所有 Mod 定义 + 主世界书内所有 `[MOD:*]` 条目打包成一个 `sao-mod-bundle-v1` 备份 JSON，装完新卡一键导入即可完整还原。
   - 仍向后兼容外挂世界书中默认禁用的 `[SAO-MOD]` 条目（0 AI Token）与独立 JS 脚本 `SAO_MOD.register(...)`（优先级：`script > json > worldbook`）。

---

## 2. 原卡真实 `stat_data` 字段字典（严禁臆造键名！）

在表达式中使用 `@路径` 读取（用 `.` 分隔；读本 Mod 变量用 `@mod.字段名`）：

### 主角与世界
| 表达式路径 | 类型 | 说明 |
|---|---|---|
| `@世界.当前世界` | string | `'SAO'` 或 `'ALO'` |
| `@世界.楼层` | number | 当前所在楼层（1~100） |
| `@世界.楼层标准等级` | number | 当前楼层标准等级 |
| `@世界.楼层攻略进度` | number | 0~100 |
| `@世界.时间.年` / `月` / `日` / `时` / `分` | number | 当前游戏内时间（JST） |
| `@主角.昵称` / `@主角.真名` | string | 角色名 |
| `@主角.等级` | number | 主角当前等级 |
| `@主角.经验` | number | 主角当前累计经验值（适合做成长装备！） |
| `@主角.自由点数` | number | 未分配属性点 |
| `@主角.安全区` | boolean | 是否位于安全区 |
| `@主角.当前生命` | number | 当前 HP |
| `@主角.当前AP` | number | 当前 AP |
| `@主角.梯级定位` | string | `'T0'` ~ `'T4'` |
| `@主角.属性.生命` / `力量` / `敏捷` / `智力` / `耐力` | number | 主角基础属性 |

### 派生计算、装备与背包
| 表达式路径 | 类型 | 说明 |
|---|---|---|
| `@状态.计算.合计.生命` | number | 最终 HP 上限 |
| `@状态.计算.合计.力量` / `敏捷` / `智力` / `耐力` | number | 最终合计四维 |
| `@状态.计算.攻击` | number | 面板攻击力 |
| `@状态.计算.防御` | number | 面板防御力 |
| `@状态.装备.主手` / `副手` / `头部` / `胸部` / `手部` / `腿部` / `饰品1` / `饰品2` | string | 已穿戴装备在仓库中的键名 |
| `@背包.珂尔` | number | 持有金钱（Col） |
| `@技能.武器等级.单手剑.等级` / `经验` | number | 对应武器技能等级与经验（其他武器名同理） |
| `@公会.已加入` / `@公会.等级` | boolean / number | 公会状态 |
| `@婚姻.已婚` | boolean | 婚姻状态 |

---

## 3. 零 `eval` 安全表达式语法（纯 JSON 可用）

支持用于 `computed`、`bars.value`、`bars.max`、`bars.visibleWhen`、`cards.fields[].value`、`statBonuses[].when`、`statBonuses[].fix/pct`、`combatActions[].effect.formula` 以及模板字符串 `{表达式}`（如 `"Lv.{@mod.武器阶数}"`）：

- **运算符**：`+` `-` `*` `/` `%` `>` `<` `>=` `<=` `==` `!=` `&&` `||` `!` `?:` 括号 `()`
- **内置函数白名单**：
  - `floor(x)`、`ceil(x)`、`round(x)`、`abs(x)`、`sqrt(x)`
  - `min(a, b, ...)`、`max(a, b, ...)`、`clamp(v, lo, hi)`、`num(x, fallback)`
  - `hasEquip('关键词')`：检测主角当前已穿戴 8 槽装备的键名或名称是否包含该关键词（返回 boolean）
  - `hasItem('关键词')`：检测主角背包道具/材料/备用装备是否持有该关键词且数量 > 0（返回 boolean）
  - `len(x)`：返回数组/字符串/对象的有效条目数量

---

## 4. 完整 JSON Mod 结构规范

```jsonc
{
  "id": "my_mod_id",          // 必填：唯一标识（字母/数字/下划线/中文）
  "name": "展示名称",          // 必填
  "version": "1.0.0",
  "author": "作者名",
  "desc": "一句话功能简介",

  // 1) 持久化变量（存入 stat_data.扩展.<id>.<键名>）
  "vars": {
    "饱食度": {
      "type": "number",       // "number" | "string" | "boolean"
      "default": 100,
      "min": 0,               // 可填数字或表达式（如 "@主角.等级 * 10"）
      "max": 100
    }
  },

  // 2) 只读派生值（不占存档，实时按表达式计算，可通过 @mod.<键名> 引用）
  "computed": {
    "武器阶数": "clamp(1 + floor(@主角.经验 / 500), 1, 20)"
  },

  // 3) 三视图状态条（自动适配 黑金HUD / 原作银白 / 经典深蓝）
  "bars": [
    {
      "id": "hunger_bar",
      "label": "饱食",
      "var": "饱食度",         // 简写：直接读 @mod.饱食度；也可改用 "value": "@mod.下阶进度"
      "max": 100,             // 支持数字或表达式
      "unit": "",
      "color": "#f59e0b",     // CSS 颜色值
      "warnBelow": 25,        // 可选：当前值 <= 此值时整条切红预警
      "subText": "Lv.{@mod.武器阶数}", // 可选：进度条下方小字，支持 {表达式}
      "visibleWhen": "true"   // 可选：条件不满足时隐藏
    }
  ],

  // 4) 扩展信息卡（显示在角色页「扩展状态 (Mod)」区域）
  "cards": [
    {
      "id": "info_card",
      "title": "扩展摘要",
      "visibleWhen": "true",
      "fields": [
        { "label": "当前饱食", "var": "饱食度", "suffix": "/100" },
        { "label": "折算阶数", "value": "@mod.武器阶数", "suffix": " 阶" }
      ],
      "note": "提示文案，支持 {@主角.等级}"
    }
  ],

  // 5) 自动回合/时间演化规则（由 monitor-sao.js 每轮自动触发）
  "turnRules": [
    {
      "var": "饱食度",
      "deltaPerHour": -5,     // 按游戏内推进小时数自动增减（单轮封顶 24h 防跳时爆扣）
      "safeZoneScale": 0.5,   // 可选：安全区内倍率
      "deltaPerTurn": 0,      // 可选：每过 1 轮固定增减
      "when": "true"          // 可选触发条件
    }
  ],

  // 6) 动态属性加成 / 惩罚（自动注入 状态.临时.__mod_* 并参与面板与程序化战斗！）
  // 可用固定键：生命 / 力量 / 敏捷 / 智力 / 耐力 / AP / 攻击 / 防御 / 命中 / 格挡 / 回复
  // 可用百分比键：生命 / 力量 / 敏捷 / 智力 / 耐力 / AP / 攻击 / 防御 / 命中 / 格挡 / 回复 / 经验 / 伤害 / 受伤
  "statBonuses": [
    {
      "id": "starve_debuff",
      "name": "饥饿虚弱",
      "type": "减益",          // "增益" | "减益"
      "when": "@mod.饱食度 <= 20",
      "fix": { "AP": -1 },
      "pct": { "攻击": -15 },
      "desc": "饱食度过低，攻击 -15%、AP -1"
    }
  ],

  // 7) 程序化战斗自定义技能 / 魔法（自动在战斗底栏出现「✦ 扩展/魔法」分页）
  "combatActions": [
    {
      "id": "fireball",
      "name": "炎爆术",
      "apCost": 2,
      "cd": 2,
      "target": "enemy",      // "enemy" | "all_enemies" | "ally" | "all_allies" | "self"
      "targets": 1,           // target=="enemy" 时的目标上限
      "visibleWhen": "true",
      "costVar": { "var": "魔力", "amount": 25 }, // 可选：扣除本 Mod 变量，战后自动写回 /扩展
      "effect": {
        "kind": "damage",     // "damage" | "heal" | "shield" | "buff"
        "base": 60,
        "scaleAttr": "智力",  // "力量" | "敏捷" | "智力" | "耐力" | "攻击" | "防御" | "生命"
        "scaleMult": 18,
        "formula": "",        // 可选：若填写则替代 base+scaleAttr*scaleMult（如 "80 + @状态.计算.合计.智力 * 22"）
        "ignoreDefPct": 30,   // 可选：无视防御百分比 (0~100)
        "selfShield": 0,      // 可选：顺带给自身附加护盾
        "dot": { "name": "灼烧", "turns": 2, "pctMaxHp": 4, "chance": 75 } // 可选：持续伤害
      },
      "desc": "消耗 2 AP 与 25 魔力，释放无视 30% 防御的火焰爆裂"
    }
  ],

  // 8) 随 Mod 一起直接并入主世界书库的规则条目（自动打 [MOD:<id>] 标签，不占外挂槽位！）
  "worldbookEntries": [
    {
      "name": "生存饥饿与进食规则",   // 导入后自动打标为 "[MOD:my_mod_id] 生存饥饿与进食规则"
      "constant": true,               // true=常驻；false=按 keys 关键词触发
      "keys": ["饥饿", "进食", "饮水"],
      "order": 120,
      "content": "【Mod规则】当主角进食或饮水时，请通过 JSONPatch 对 /扩展/my_mod_id/饱食度 执行 delta 恢复。"
    }
  ]
}
```

---

## 5. 进阶 JS 脚本 Mod 接口（酒馆助手独立脚本）

当纯 JSON 不足以表达复杂机制时，生成一个独立的酒馆助手脚本（等待 `SAO_MOD` 就绪后注册）：

```js
(function () {
  'use strict';
  function getSdk() {
    let w = window;
    for (let i = 0; i < 8 && w; i++) {
      try {
        if (w.SAO_MOD && typeof w.SAO_MOD.register === 'function') return w.SAO_MOD;
        if (!w.parent || w.parent === w) break;
        w = w.parent;
      } catch (e) { break; }
    }
    return null;
  }

  function mount(sdk) {
    sdk.register({
      id: 'my_js_mod',
      name: '示例 JS 扩展',
      version: '1.0.0',
      author: 'Agent',
      desc: '含自定义 execute 与生命周期钩子的 Mod',
      vars: { 魔力: { type: 'number', default: 120, min: 0, max: 120 } },
      bars: [{ id: 'mp', label: 'MP', var: '魔力', max: 120, color: '#38bdf8', warnBelow: 25 }],
      combatActions: [
        {
          id: 'frost_nova',
          name: '霜冻新星',
          apCost: 2,
          cd: 2,
          target: 'all_enemies',
          costVar: { var: '魔力', amount: 30 },
          desc: '对全体敌人造成智力倍率寒冰伤害并降低其攻击',
          execute(ctx) {
            // ctx: { state, actor, actorStats, targets, statData, mod, get, eval, dealDamage, heal, addShield, addBuff, pullTurnOrder(unitId, apBonus), addReportLine, log }
            const power = 45 + ctx.actorStats.intel * 16;
            for (const t of ctx.targets) {
              ctx.dealDamage(t, power, '霜冻新星');
              if (!t.dead) {
                ctx.addBuff(t, { name: '寒霜减速', turns: 2, isNeg: true, pct: { 攻击: -15 } });
              }
            }
            ctx.addShield(ctx.actor, 80, '冰晶护壳');
          },
        },
      ],
      hooks: {
        // 每轮变量审计触发：可直接读 statData、挂受控 Buff、甚至改写成长装备本体属性
        onMonitorAudit(ctx) {
          // ctx: { statData, mod, scope, get, eval, setTempBuff(key, buffObj), patchEquip(keyword, fn) }
          const lv = Number(ctx.get('主角.等级')) || 1;
          ctx.patchEquip('成长魔剑', (eq) => {
            eq.攻击力 = 20 + lv * 5;
          });
        },
        onBattleStart(ctx) { /* { state, statData, mod, get, addLog } */ },
        // 任意敌我攻击伤害结算前触发（可改写 ctx.box.damage 实现弹反免伤/护体减伤，并往 ctx.box.tags 压入战报标签）
        onBeforeDamage(ctx) { /* { state, statData, attacker, target, skill, box: { damage, tags }, mod, get, addLog } */ },
        // 任意受击结算后触发（适合弹反架势：支持 ctx.counterAttack(dmg, label) 反击 + ctx.pullTurnOrder(target.id, apBonus) 拉条插队！）
        onAfterHit(ctx) { /* { state, statData, attacker, target, skill, totalDmg, realHpLoss, counterAttack, pullTurnOrder, addShield, addBuff, addLog, mod, get } */ },
        onAfterAttack(ctx) { /* { state, statData, attacker, targets, skill, mod, get } */ },
        onRoundEnd(ctx) {
          // 例：每大回合自动恢复 15 点魔力
          ctx.mod.魔力 = Math.min(120, (Number(ctx.mod.魔力) || 0) + 15);
        },
        onBattleEnd(ctx) { /* { state, statData, mode, mod, get } */ },
      },
    });
  }

  const ready = getSdk();
  if (ready) { mount(ready); return; }
  let tries = 0;
  let timer = 0;
  timer = setInterval(function () {
    const sdk = getSdk();
    if (sdk) { clearInterval(timer); mount(sdk); }
    else if (++tries > 40) clearInterval(timer);
  }, 250);
})();
```

---

## 6. AI Agent 交付前必查接入清单（Mandatory Checklist）

交付任何 Mod 前，必须逐项自检以下 6 条链路是否全部接上：

1. **变量路径一致（`/扩展/<modId>/<字段名>`）**：`vars` 声明的键名、`bars`/`statBonuses`/`combatActions.costVar` 引用的键名、以及 `worldbookEntries` 教 AI 写的 JSONPatch 路径必须**一字不差完全一致**；严禁覆写 `/扩展` 或 `/扩展/<modId>` 父容器。
2. **接入卡内变量监视器 / 检查器（`monitor-sao.js`）**：
   - 严禁手改 `/状态/计算/合计`（会被监视器重算覆盖），属性与伤害增减一律走 `statBonuses` 或 JS `ctx.setTempBuff()`（自动写入 `/状态/临时/__mod_<modId>_*`，停用/卸载时自动清零零残留）；
   - 时间/回合演化一律走 `turnRules`，数值范围限制写明 `min` / `max` 交由监视器自动钳制；
   - 引用原卡变量严格使用第 2 节真实路径字典（如 `@主角.经验`、`@主角.当前生命`、`@状态.计算.合计.智力`、`hasEquip('关键词')`），严禁臆造字段。
3. **接入主世界书规则（`worldbookEntries`）**：只要该 Mod 需要 AI 在剧情中主动触发或增减变量（如进食、饮水、炼金、释放特殊能力），**必须**附带简洁明确的 `worldbookEntries` 条目，明示触发时机与精确的 JSONPatch `delta` 路径。
4. **安全表达式 & 无损热插拔兼容**：
   - 严禁使用 `eval` / `new Function`（纯 JSON 只用第 3 节白名单语法）；
   - 不随意污染原卡核心字段，确保玩家在悬浮球停用/卸载后可通过 `/扩展/__active` 立即对 AI 0 Token 隐身、零幽灵 Buff，随时重开无损续档。
5. **JS 钩子脚本挂载安全**：若输出酒馆助手 JS 脚本，必须采用第 5 节的「同步探测 `getSdk()` + `let timer = 0; timer = setInterval(...)`」模板（避免 TDZ 报错与加载时序竞态）。
6. **JSON 严格合法 & 数值平衡**：不能含 `//` 注释、尾逗号或未转义换行；数值对齐 SAO 现行标尺（Lv.1 玩家约 `505 HP / 17 ATK`，Lv.1 普通怪 `210 HP`，Lv.10 玩家约 `1500+ HP / 180+ ATK`）；建议引导用户把成品粘贴至 https://mod.yuehemagical.top/ 「在线校验与沙盒」实测通过后再导入或投稿。
