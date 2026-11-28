/**
 * SAO-MVU Mod JS 脚本范例：异界魔法与护盾技能包（03-arcane-magic-pack.js）
 * 安装方式：在 SillyTavern 酒馆助手新建脚本并启用，即可在不改动原卡的情况下增加 MP 条、
 *           3 个自定义战斗魔法（含 JS execute 结算）以及每大回合自动回蓝钩子。
 */
(function () {
  'use strict';

  function findModSdk() {
    let w = typeof window !== 'undefined' ? window : null;
    for (let i = 0; i < 8 && w; i++) {
      try {
        if (w.SAO_MOD && typeof w.SAO_MOD.register === 'function') return w.SAO_MOD;
        if (!w.parent || w.parent === w) break;
        w = w.parent;
      } catch (e) { break; }
    }
    return (typeof globalThis !== 'undefined' && globalThis.SAO_MOD) || null;
  }

  function registerArcaneMod(sdk) {
    sdk.register({
      id: 'arcane_magic_pack',
      name: '异界魔法与护盾技能包',
      version: '1.0.0',
      author: 'SAO-MVU Official Example',
      desc: 'JS 钩子范例：新增随智力成长的魔力(MP)条、炎爆术/神圣治愈/苍穹护壁，且战斗每大回合自动回蓝',
      vars: {
        魔力: { type: 'number', default: 120, min: 0, max: '100 + @状态.计算.合计.智力 * 15' },
      },
      computed: {
        魔力上限: '100 + @状态.计算.合计.智力 * 15',
      },
      bars: [
        {
          id: 'arcane_mp',
          label: 'MP',
          var: '魔力',
          max: '@mod.魔力上限',
          color: '#6366f1',
          warnBelow: 25,
          subText: '智力增幅上限 · 战中每回合 +15',
        },
      ],
      cards: [
        {
          id: 'arcane_book',
          title: '异界咏唱魔导书',
          fields: [
            { label: '当前魔力', value: "@mod.魔力 + ' / ' + @mod.魔力上限" },
            { label: '已解锁法术', value: "'炎爆术 / 神圣治愈 / 苍穹护壁'" },
          ],
        },
      ],
      combatActions: [
        {
          id: 'fireball',
          name: '炎爆术',
          apCost: 2,
          cd: 1,
          target: 'enemy',
          targets: 1,
          costVar: { var: '魔力', amount: 25 },
          desc: '耗 2 AP / 25 MP，释放无视 30% 防御的爆裂火球并高概率附加灼烧',
          effect: {
            kind: 'damage',
            base: 55,
            scaleAttr: '智力',
            scaleMult: 18,
            ignoreDefPct: 30,
            dot: { name: '烈焰灼烧', turns: 2, pctMaxHp: 4, chance: 80 },
          },
        },
        {
          id: 'holy_heal',
          name: '神圣治愈',
          apCost: 2,
          cd: 2,
          target: 'all_allies',
          costVar: { var: '魔力', amount: 30 },
          desc: '耗 2 AP / 30 MP，为全体存活队友回复生命并净化负面状态',
          execute(ctx) {
            const healAmt = Math.floor(80 + ctx.actorStats.intel * 20);
            for (const ally of ctx.targets) {
              ctx.heal(ally, healAmt, '神圣治愈');
              ally.buffs = (ally.buffs || []).filter((b) => !b.isNeg);
            }
            ctx.log(`✨ ${ctx.actor.name} 咏唱「神圣治愈」，全体回复 +${healAmt} HP 并净化异常！`, 'heal', true);
          },
        },
        {
          id: 'aegis_dome',
          name: '苍穹护壁',
          apCost: 2,
          cd: 2,
          target: 'all_allies',
          costVar: { var: '魔力', amount: 35 },
          desc: '耗 2 AP / 35 MP，为全队展开吸收伤害的魔力护盾并提升 15% 防御',
          execute(ctx) {
            const shieldAmt = Math.floor(90 + ctx.actorStats.intel * 18);
            for (const ally of ctx.targets) {
              ctx.addShield(ally, shieldAmt, '苍穹护壁');
              ctx.addBuff(ally, { name: '苍穹护壁', turns: 2, isNeg: false, pct: { 防御: 15 } });
            }
          },
        },
      ],
      hooks: {
        onRoundEnd(ctx) {
          const maxMp = 100 + (Number(ctx.get('状态.计算.合计.智力')) || 1) * 15;
          const cur = Number(ctx.mod['魔力']) || 0;
          const next = Math.min(maxMp, cur + 15);
          if (next > cur) {
            ctx.mod['魔力'] = next;
            if (typeof ctx.addLog === 'function') {
              ctx.addLog(`🔮 魔力自然回流 +${next - cur} MP（当前 ${next}/${maxMp}）`, 'buff', false);
            }
          }
        },
        onBattleEnd(ctx) {
          if (ctx.state && Array.isArray(ctx.state.modReportLines)) {
            ctx.state.modReportLines.push(`异界魔力结余 ${ctx.mod['魔力'] ?? 0} MP`);
          }
        },
      },
    });
  }

  const readySdk = findModSdk();
  if (readySdk) {
    registerArcaneMod(readySdk);
    return;
  }
  let attempts = 0;
  let timer = 0;
  timer = setInterval(function () {
    const sdk = findModSdk();
    if (sdk) {
      clearInterval(timer);
      registerArcaneMod(sdk);
    } else if (++attempts > 40) {
      clearInterval(timer);
    }
  }, 200);
})();
