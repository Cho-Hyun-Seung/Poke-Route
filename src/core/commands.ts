import { BALANCE as B } from '../config/balance';
import { startBoss } from './boss';
import { evolve } from './evolution';
import { captureTap } from './capture';
import { cancelUnavailable, MAX_ALLOWED_MOVES, movePp, moveUnlock, queuedMove, quickMove, selectedMoves } from './moveset';
import { travel } from './journey';
import { getMove, getSpecies } from './pack';
import { doLevelUp, equippedCount, nextBall } from './progression';
import { applyAllyStats, findUnit, isExhausted, isTargetable, makeAlly, type World } from './state';
import type { Command, CommandResult } from './types';

const fail = (reason: string): CommandResult => ({ ok: false, reason });
const OK: CommandResult = { ok: true };

export function applyCommand(w: World, c: Command): CommandResult {
  const s = w.save;
  switch (c.type) {
    case 'travel':
      return travel(w, c.locationId);
    case 'focus': {
      if (w.boss) return fail('inBoss');
      const u = findUnit(w, c.wildId);
      if (!u || u.side !== 'wild' || !isTargetable(u)) return fail('invalidTarget');
      w.focus = { wildId: u.uid, remainingMs: B.FOCUS_MS };
      return OK;
    }
    case 'useSkill': {
      const u = w.units.find((x) => x.side === 'ally' && x.slot === c.slot);
      if (!u) return fail('emptySlot');
      if (isExhausted(u)) return fail('exhausted');
      const sp = getSpecies(w.px, u.speciesId);
      const owned = s.owned[u.speciesId];
      const id = c.moveId ?? quickMove(sp, owned, u, w.px);
      if (!id) return fail('noMoves');
      if (!sp.moves.includes(id)) return fail('invalidMove');
      if (!selectedMoves(sp, owned).includes(id)) return fail('moveBanned');
      if (u.level < moveUnlock(sp, id)) return fail('locked');
      if (movePp(sp, u, getMove(w.px, id)) < 1) return fail('noPp');
      if (queuedMove(sp, u) === id) {
        u.queuedSkill = false;
        delete u.queuedMoveId;
      } else {
        u.queuedSkill = true;
        u.queuedMoveId = id;
      }
      return OK;
    }
    case 'setAllowedMoves': {
      const owned = s.owned[c.speciesId];
      const sp = w.px.species.get(c.speciesId);
      if (!owned || !sp) return fail('notOwned');
      if (c.moveIds.length > MAX_ALLOWED_MOVES) return fail('moveLimit');
      if (new Set(c.moveIds).size !== c.moveIds.length || c.moveIds.some((id) => !sp.moves.includes(id))) {
        return fail('invalidMove');
      }
      owned.allowedMoves = [...c.moveIds];
      for (const u of w.units) {
        if (u.side === 'ally' && u.speciesId === sp.id) cancelUnavailable(sp, u, owned.allowedMoves);
      }
      return OK;
    }
    case 'captureTap': {
      const u = findUnit(w, c.wildId);
      if (!u || u.side !== 'wild') return fail('invalidTarget');
      return captureTap(w, u) ? OK : fail('window');
    }
    case 'challengeBoss':
      return startBoss(w);
    case 'levelUp':
      return doLevelUp(w, c.speciesId);
    case 'setParty': {
      if (w.boss) return fail('inBoss');
      const id = c.speciesId;
      if (id !== null) {
        if (!s.owned[id]) return fail('notOwned');
        const other = s.party.findIndex((p, i) => p === id && i !== c.slot);
        if (other >= 0) return fail('duplicate');
      }
      if (s.party[c.slot] === id) return OK;
      s.party[c.slot] = id;
      const i = w.units.findIndex((u) => u.side === 'ally' && u.slot === c.slot);
      if (i >= 0) {
        const old = w.units[i];
        w.units.splice(i, 1);
        if (old) for (const o of w.units) if (o.aggroUid === old.uid) o.aggroUid = null;
      }
      if (id !== null) w.units.push(makeAlly(w, c.slot, id));
      return OK;
    }
    case 'equipItem': {
      const o = s.owned[c.speciesId];
      if (!o) return fail('notOwned');
      if (c.itemId !== null) {
        if (!w.px.items.has(c.itemId)) return fail('unknownItem');
        if (o.itemId !== c.itemId && equippedCount(s, c.itemId) >= (s.items[c.itemId] ?? 0)) return fail('noStock');
      }
      o.itemId = c.itemId;
      for (const u of w.units) {
        if (u.side === 'ally' && u.speciesId === c.speciesId) {
          const ratio = u.maxHp > 0 ? u.hp / u.maxHp : 1;
          applyAllyStats(w, u);
          u.hp = Math.round(u.maxHp * ratio);
        }
      }
      return OK;
    }
    case 'upgradeBall': {
      const n = nextBall(s);
      if (!n) return fail('max');
      if (!n.unlocked) return fail('locked');
      if (s.coins < n.cost) return fail('coins');
      s.coins -= n.cost;
      s.ball = n.ball;
      return OK;
    }
    case 'toggleRepeat':
      s.repeatStage = !s.repeatStage;
      return OK;
    case 'evolve':
      return evolve(w, c.speciesId);
    case 'toggleAutoSkill':
      if (!s.bosses.b1.caught) return fail('locked');
      s.autoSkill = !s.autoSkill;
      return OK;
  }
}
