# SAO-MVU Mod Kit (`SAO_MOD` v1.0)

> 适用于 **刀剑神域 SAO · MVU 角色卡（A5–A10+，推荐 A9/A10+ 享 100% 真·无损热插拔）** 的官方零侵入扩展开发套件。
> 🌐 **在线 Mod 创意工坊 & 沙盒校验台**：https://mod.yuehemagical.top/
>
> 无需修改原卡庞大的 JSON、世界书或状态栏，即可自由添加新变量、三视图状态条（饥饿值/口渴度/魔力/SAN 值）、引用卡内经验/属性自动成长的装备、以及程序化战斗专属技能与魔法。

---

## 🚦 Mod 开发、检查器接入与上架必查流程（Checklist）

> **⚠️ 无论手写还是让 AI 生成 Mod，发布/安装前请务必按以下 6 条链路逐一核对是否接上！** 漏接任意一条都可能出现“导入成功但没生效”“AI 不知道要更新变量”或“卸不干净”。

### 标准研发与上架流程图

```mermaid
flowchart LR
  A["1. 编写 Mod<br/>(纯 JSON / JS 钩子)"] --> B["2. 核对 5 条卡内链路<br/>变量/监视器/主书/UI/热插拔"]
  B --> C["3. 在线沙盒校验<br/>mod.yuehemagical.top"]
  C --> D["4. SeedFuzz 规则检查<br/>(复杂规则推荐)"]
  D --> E["5. 网页直投 Discord<br/>站长一键确认秒上架"]
```

### 必须检查是否接上的 6 条核心链路

| # | 必须检查的接入点 | 没接上的典型症状 | 验收通过标准 |
| :-: | :--- | :--- | :--- |
| **1** | **变量命名空间 (`/扩展/<modId>/...`)** | AI 改了值但状态条不动，或触发 MVU 路径报错 | `vars` 中的变量名与世界书规则里写的 `/扩展/<modId>/<变量名>` **一字不差完全一致**；只对叶子字段做 `delta`/`replace`，严禁覆写 `/扩展` 父对象 |
| **2** | **卡内变量监视器 / 检查器 (`monitor-sao.js` → `SAO_MOD.runMonitorAudit`)** | 属性加成下一轮被重置、越界不钳制、时间不衰减 | 所有攻防血敏/AP 加成一律走 `statBonuses` 或 JS `ctx.setTempBuff()`（自动注入 `/状态/临时/__mod_*` 参与官方重算），**严禁手改 `/状态/计算/合计`**；表达式路径严格使用 `AGENT_MOD_SPEC.md` 真实中文字段（如 `@主角.经验`、`@状态.计算.合计.智力`、`hasEquip('关键词')`） |
| **3** | **主世界书直并规则 (`worldbookEntries` → `[MOD:<id>]`)** | Mod 装上了，但 AI 剧情里从不触发/从不增减新变量 | 凡需 AI 在剧情中触发增减的机制，**必须把规则写进 `worldbookEntries`**；导入后在悬浮球「条目管理 → Mod」确认出现 `[MOD:<id>]` 条目并随开关联动 |
| **4** | **三视图面板 & 程序化战斗 (`bars` / `cards` / `combatActions` / `hooks`)** | 面板不显示进度条、战斗栏没出现 `✦ 扩展/魔法` 或技能扣错变量 | `bars` 能在工坊沙盒正确渲染并触发 `warnBelow`；`combatActions[].costVar.var` 与 `vars` 键名一致；JS 钩子脚本使用「先同步探测 + `setInterval` 轮询」安全挂载 `window.SAO_MOD.register(...)` |
| **5** | **100% 真·无损热插拔 (A9+ 必查)** | 关掉 Mod 后属性还留着，或 AI 仍能看到残留数据串戏 | 在悬浮球停用/卸载 Mod 后：① `/状态/临时/__mod_*` 立刻清零；② `/扩展/__active` 同步更新使 AI 快照 0 Token 隐身；③ 重开可无损续档，点「🧹 清理已停用 Mod 残留存档数据」可彻底还原纯净存档 |
| **6** | **在线沙盒 & SeedFuzz 检查器验证** | 上线后才发现 JSON 语法错、时间衰减异常或模型容易漏更新 | ① 在 https://mod.yuehemagical.top/ 「在线校验与沙盒」通过语法校验、调大推进小时确认 `turnRules`/`statBonuses` 生效；② 复杂规则用 `mvu-seedfuzz` 跑通 `selftest`；③ 通过工坊网页直投提交审核，站长在 Discord 点确认 1 秒上架 |

---

## 给 AI Agent（推荐用法）

如果你希望让 **ChatGPT / Claude / Gemini / Cursor / Antigravity** 直接帮你生成 Mod，只需把本仓库中的 **[`AGENT_MOD_SPEC.md`](./AGENT_MOD_SPEC.md)**（或其 GitHub Raw 链接）发给 AI，并附上你的想法，例如：
- *“请严格按照 `AGENT_MOD_SPEC.md` 帮我写一个纯 JSON Mod：给角色加一个 0~100 的饱食度条，低于 20 时攻击 -15%。”*
- *“请严格按照 `AGENT_MOD_SPEC.md` 帮我写一个吃主角经验自动成长的太刀 Mod，装备名含「村雨」时生效，每 400 经验升 1 阶加攻击和暴击。”*
- *“请严格按照 `AGENT_MOD_SPEC.md` 帮我写一个带 JS 钩子的酒馆助手脚本 Mod：增加 MP 条和 3 个魔法（火球术、群疗、冰霜护盾）。”*

---

## 安装、直并主世界书与跨版本一键迁移

由于 SillyTavern 原生角色卡绑定附加世界书槽位有限，**A5 起内置「主世界书直并 + `[MOD:<id>]` 自动打标 + 全量备份导出」**：

| 方式 | 适合类型 | 操作步骤 |
|---|---|---|
| **① 悬浮球一键导入（最推荐，零外挂）** | 纯 JSON Mod（可内置 `worldbookEntries` 规则条目）或**任意酒馆原生世界书 JSON 包** | 打开右下角悬浮球 → 切到 **「Mod 扩展」** 页签 → 点击 **「选择 .json 文件导入」** 或直接粘贴 JSON → 系统自动把世界书条目**直接并入当前主世界书库**并统一打标 **`[MOD:<id>]`**，不占外挂世界书槽位；后续在悬浮球开关/卸载 Mod 时会**自动联动启停或清理**对应 `[MOD:<id>]` 条目！ |
| **② 跨版本升级一键迁移（A5 → A6）** | 角色卡升级保留全部 Mod 与主世界书条目 | 升级前在悬浮球「Mod 扩展」点 **「导出全部 Mod 包」** 下载 `SAO-MVU-Mods-Backup.json`；导入新版角色卡后点 **「选择 .json 文件导入」** 选回备份包，所有 JSON Mod + 主世界书 `[MOD:*]` 条目一步全部还原！ |
| **③ 酒馆助手脚本注册** | 含自定义 JS 钩子 / 复杂魔法逻辑（如范例 03） | 在 SillyTavern 酒馆助手新建脚本并启用，脚本内调用 `window.SAO_MOD.register({...})` |

---

## 目录说明（含 7 套官方范例）

- [`AGENT_MOD_SPEC.md`](./AGENT_MOD_SPEC.md) — **面向 AI Agent 的完整规范书**（含真实 `stat_data` 路径字典、安全表达式语法、JSON/JS 接口全集、受击反击/拉条钩子与红线约束）
- [`schema/sao-mod.schema.json`](./schema/sao-mod.schema.json) — JSON Schema（可供 IDE / Agent 自动校验）
- [`examples/01-survival-hunger.json`](./examples/01-survival-hunger.json) — 纯 JSON（含主书规则）：生存饥饿与口渴（时间衰减 + 饥饿虚弱）
- [`examples/02-growth-blade.json`](./examples/02-growth-blade.json) — 纯 JSON（含主书规则）：噬魂成长魔剑（引用 `@主角.经验` 与 `hasEquip('噬魂')`）
- [`examples/03-arcane-magic-pack.js`](./examples/03-arcane-magic-pack.js) — JS 钩子：异界魔法与护盾技能包（炎爆术 / 群疗 / 苍穹护壁 + 回合回蓝）
- [`examples/04-parry-riposte-stance.js`](./examples/04-parry-riposte-stance.js) — JS 钩子：**心眼弹反架势**（开启架势后受击免伤 85%、自动挥剑反击破防并立刻**拉条插队 +2 AP**）
- [`examples/05-crimson-resolve-lowhp.json`](./examples/05-crimson-resolve-lowhp.json) — 纯 JSON：红血背水觉醒（引用 `@主角.当前生命` 低于 50% 自动增伤并解锁绝境必杀技）
- [`examples/06-alchemy-craft-worldbook.json`](./examples/06-alchemy-craft-worldbook.json) — 纯 JSON（一体化多条世界书包）：艾恩葛朗特炼金工坊（直并 2 条主书规则 + 群伤爆裂瓶）
- [`examples/07-party-haste-commander.js`](./examples/07-party-haste-commander.js) — JS 钩子：前线战术指挥官（开战全队先遣护盾 + 突击号令全员拉条）
- [`seedfuzz/sao-mod-preset.mjs`](./seedfuzz/sao-mod-preset.mjs) — **MVU-SeedFuzz 联动压测预设**（直接对接 [`yuehe9251-ux/mvu-seedfuzz`](https://github.com/yuehe9251-ux/mvu-seedfuzz) 进行种子逆向真值模糊测试）
- [`sdk/mod-sdk.js`](./sdk/mod-sdk.js) — 独立版 `SAO_MOD` 运行时内核（供本地单测与 `MVU-SeedFuzz` 直接加载）

---

## 配合 `MVU-SeedFuzz` 种子压测 Mod 变量

你完全可以用 [`mvu-seedfuzz`](https://github.com/yuehe9251-ux/mvu-seedfuzz) 测试自己写的 Mod（检验 `worldbookEntries` 对模型的约束清晰度、自动衰减 `turnRules` 与成长装备 `statBonuses` 真值）：

```bash
# 1) 零 Token 确定性自检（校验表达式、时间衰减、成长装备与漂移守卫）
node path/to/mvu-seedfuzz/src/cli.mjs selftest --preset ./seedfuzz/sao-mod-preset.mjs

# 2) 接入 API 跑 10 组种子并发盲测并生成 Mod 变量脆弱度热力图
node path/to/mvu-seedfuzz/src/cli.mjs run --preset ./seedfuzz/sao-mod-preset.mjs --seeds 1001..1010 --k 3
```
