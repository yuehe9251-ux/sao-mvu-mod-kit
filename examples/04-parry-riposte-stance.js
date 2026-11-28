/**
 * SAO-MVU Mod JS 脚本范例：心眼弹反架势（04-parry-riposte-stance.js）
 * 效果：
 *   1. 在程序化战斗「✦ 扩展/魔法」页签新增「⚡ 弹反架势（心眼·流转）」（1 AP / CD 1）；
 *   2. 开启架势后，下一次受到敌方攻击时自动触发【完美弹反】：
 *      - 抵消 85% 来袭伤害；
 *      - 立即以「流转反击」挥剑反击攻击者（145% 面板攻击、无视 30% 防御，并附加 1 回合「破防 -20%」）；
 *      - 立即「拉条插队」把自身行动顺位提前至下一动并回复 +2 AP，无缝衔接剑技连招！
 *   3. 自动记录本存档累计完美弹反次数（/扩展/parry_riposte/累计弹反），并在面板展示「心眼弹反」进度条。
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

  function registerParryMod(sdk) {
    sdk.register({
      id: 'parry_riposte',
      name: '心眼弹反架势（反击 + 拉条）',
      version: '1.0.0',
      author: 'SAO-MVU Official Example',
      desc: '程序化战斗新增「弹反架势」：受击减伤 85%、自动挥剑反击破防，并立刻拉升行动条至下一顺位 +2 AP',
      vars: {
        累计弹反: { type: 'number', default: 0, min: 0, max: 9999 },
      },
      computed: {
        弹反段位: "min(10, floor(@mod.累计弹反 / 5))",
        下段进度: "@mod.累计弹反 % 5",
      },
      bars: [
        {
          id: 'parry_mastery',
          label: '心眼弹反',
          value: '@mod.下段进度',
          max: 5,
          color: '#38bdf8',
          subText: '弹反段位 Lv.{@mod.弹反段位} · 累计 {@mod.累计弹反} 次',
        },
      ],
      combatActions: [
        {
          id: 'parry_stance',
          name: '弹反架势·心眼流转',
          apCost: 1,
          cd: 1,
          target: 'self',
          desc: '耗 1 AP 摆出弹反架势：受击免伤 85% + 自动反击（无视 30% 防御并破防）+ 立刻拉条至下一动且 +2 AP',
          execute(ctx) {
            ctx.actor._parryReady = true;
            ctx.addBuff(ctx.actor, {
              name: '⚡弹反架势',
              turns: 1,
              isNeg: false,
              pct: { 防御: 10 },
            });
            ctx.log(`⚡ ${ctx.actor.name} 横剑入鞘摆出【弹反架势·心眼流转】，静待敌锋！`, 'buff', true);
          },
        },
      ],
      hooks: {
        onBeforeDamage(ctx) {
          if (!ctx.target || ctx.target.side !== 'ally' || !ctx.target._parryReady) return;
          ctx.box.damage = Math.max(1, Math.floor(ctx.box.damage * 0.15));
          if (Array.isArray(ctx.box.tags)) ctx.box.tags.push('⚡完美弹反·免伤85%');
        },
        onAfterHit(ctx) {
          const def = ctx.target;
          const atk = ctx.attacker;
          if (!def || def.side !== 'ally' || !def._parryReady) return;
          def._parryReady = false;
          // 清除架势标记 Buff
          def.buffs = (def.buffs || []).filter((b) => b.name !== '⚡弹反架势');

          // 累计弹反次数写入 Mod 数据（战后自动同步回 /扩展/parry_riposte/累计弹反）
          ctx.mod['累计弹反'] = (Number(ctx.mod['累计弹反']) || 0) + 1;

          // 1) 自动挥剑反击（145% 攻，无视 30% 防御 + 破防）
          const combat = (typeof globalThis !== 'undefined' && globalThis.SAO_COMBAT) || (typeof window !== 'undefined' && window.SAO_COMBAT);
          const defSt = combat && typeof combat.computeUnitStats === 'function' ? combat.computeUnitStats(def) : { atk: 60 };
          const atkSt = combat && typeof combat.computeUnitStats === 'function' ? combat.computeUnitStats(atk) : { def: 20 };
          const effDef = Math.floor((atkSt.def || 0) * 0.7);
          const counterDmg = Math.max(12, Math.floor((defSt.atk || 50) * 1.45 - effDef));
          ctx.counterAttack(counterDmg, '心眼·流转反击');
          if (atk && !atk.dead) {
            ctx.addBuff(atk, { name: '弹反破防', turns: 1, isNeg: true, pct: { 防御: -20 } });
          }

          // 2) 拉条插队至下一顺位 + 回复 2 AP！
          const pulled = ctx.pullTurnOrder(def.id, 2);
          if (pulled && typeof ctx.addLog === 'function') {
            ctx.addLog(`⏩ 【弹反拉条】${def.name} 借力卸势，行动顺位拉升至下一动并回复 +2 AP（当前 ${def.ap} AP）！`, 'switch', true);
          }
          if (ctx.state && Array.isArray(ctx.state.modReportLines)) {
            ctx.state.modReportLines.push(`${def.name}发动完美弹反反击并拉条抢攻`);
          }
        },
        onRoundEnd(ctx) {
          for (const a of (ctx.state && ctx.state.allies) || []) {
            a._parryReady = false;
          }
        },
      },
    });
  }

  const ready = findModSdk();
  if (ready) { registerParryMod(ready); return; }
  let tries = 0;
  let timer = 0;
  timer = setInterval(function () {
    const sdk = findModSdk();
    if (sdk) { clearInterval(timer); registerParryMod(sdk); }
    else if (++tries > 40) clearInterval(timer);
  }, 200);
})();
