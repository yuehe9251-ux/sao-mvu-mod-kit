/**
 * SAO-MVU Mod JS 脚本范例：前线战术指挥官（07-party-haste-commander.js）
 * 效果：
 *   1. 开战时自动为全队展开「先遣战术护盾」（onBattleStart 钩子）；
 *   2. 战斗「✦ 扩展/魔法」页签新增「🎺 突击号令」：
 *      - 消耗 2 AP（CD 3），立刻将所有存活队友拉条插队至前方行动顺位，每人回复 +1 AP 并附加 2 回合「突击号令（攻+15%）」！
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

  function registerCommanderMod(sdk) {
    sdk.register({
      id: 'tactical_commander',
      name: '前线战术指挥官（全队拉条 + 先遣护盾）',
      version: '1.0.0',
      author: 'SAO-MVU Official Example',
      desc: '开战自动为全队套上先遣护盾；战中可发动「突击号令」拉升全体队友行动条并增伤',
      vars: {
        指挥声望: { type: 'number', default: 10, min: 0, max: 500 },
      },
      bars: [
        {
          id: 'cmd_prestige',
          label: '指挥声望',
          var: '指挥声望',
          max: 500,
          color: '#f59e0b',
          subText: '开战全队护盾 · 突击号令拉条',
        },
      ],
      combatActions: [
        {
          id: 'assault_order',
          name: '突击号令·全员拉条',
          apCost: 2,
          cd: 3,
          target: 'all_allies',
          desc: '耗 2 AP：将所有存活队友行动顺位提前、每人 +1 AP 并附加 2 回合 攻击 +15%',
          execute(ctx) {
            const allies = ctx.targets.slice().reverse();
            for (const a of allies) {
              if (a.id !== ctx.actor.id) ctx.pullTurnOrder(a.id, 1);
              ctx.addBuff(a, { name: '突击号令', turns: 2, isNeg: false, pct: { 攻击: 15 } });
            }
            ctx.mod['指挥声望'] = Math.min(500, (Number(ctx.mod['指挥声望']) || 0) + 5);
            ctx.addReportLine(`${ctx.actor.name}下达「突击号令」全队提速抢攻`);
            ctx.log(`🎺 ${ctx.actor.name} 高声下达【突击号令】！全队行动条拉升并获得 2 回合「攻击 +15%」！`, 'switch', true);
          },
        },
      ],
      hooks: {
        onBattleStart(ctx) {
          const sh = 35 + Math.floor((Number(ctx.mod['指挥声望']) || 0) * 0.4);
          for (const a of (ctx.state && ctx.state.allies) || []) {
            if (!a.dead) a.shield = (Number(a.shield) || 0) + sh;
          }
          if (typeof ctx.addLog === 'function') {
            ctx.addLog(`🛡 【前线指挥官】开战阵型就绪，全队获得 ${sh} 点先遣战术护盾！`, 'buff', false);
          }
        },
      },
    });
  }

  const ready = findModSdk();
  if (ready) { registerCommanderMod(ready); return; }
  let tries = 0;
  let timer = 0;
  timer = setInterval(function () {
    const sdk = findModSdk();
    if (sdk) { clearInterval(timer); registerCommanderMod(sdk); }
    else if (++tries > 40) clearInterval(timer);
  }, 200);
})();
