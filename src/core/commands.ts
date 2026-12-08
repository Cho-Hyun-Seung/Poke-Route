import { BALANCE as B } from '../config/balance';
import { startBoss } from './boss';
import { startGym } from './gym';
import { hasShiny } from './families';
import { changeForm, evolve } from './evolution';
import { captureTap } from './capture';
import { cancelUnavailable, MAX_ALLOWED_MOVES } from './moveset';
import { lureTypesAt } from './environment';
import { currentLocation, travel } from './journey';
import { equippedCount } from './progression';
import { isResearchMember, refreshResearch, startObservation, startResearch } from './research';
import { applyAllyStats, findUnit, isTargetable, makeAlly, type World } from './state';
import { INCENSE_USE_QUANTITIES, type Command, type CommandResult } from './types';

const fail = (reason: string): CommandResult => ({ ok: false, reason });
const OK: CommandResult = { ok: true };

export function applyCommand(w: World, c: Command): CommandResult {
  const s = w.save;
  switch (c.type) {
    case 'travel': {
      const result = travel(w, c.locationId);
      if (result.ok) refreshResearch(w);
      return result;
    }
    case 'setResearchAuto':
      if (!s.research) return fail('researchLocked');
      s.research.auto = c.enabled;
      s.research.specialType = c.specialType;
      s.research.allowStampExchange = c.enabled && !!c.specialType && c.allowStampExchange === true;
      refreshResearch(w);
      return OK;
    case 'setResearchExcluded': {
      if (!s.research) return fail('researchLocked');
      const owned = s.owned[c.speciesId];
      if (!owned) return fail('notOwned');
      if (c.excluded) owned.researchExcluded = true;
      else delete owned.researchExcluded;
      refreshResearch(w);
      return OK;
    }
    case 'startResearch':
      return startResearch(w, c.offerId, c.members);
    case 'startObservation':
      return startObservation(w, c.targetType, c.member, c.locationId, c.allowStampExchange);
    case 'focus': {
      if (w.boss) return fail('inBoss');
      const u = findUnit(w, c.wildId);
      if (!u || u.side !== 'wild' || !isTargetable(u)) return fail('invalidTarget');
      w.focus = { wildId: u.uid, remainingMs: B.FOCUS_MS };
      return OK;
    }
    case 'useSkill':
    case 'toggleAutoSkill':
      return fail('autoOnly');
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
    case 'challengeGym':
      return startGym(w, c.locationId, c.party);
    case 'challengeBoss':
      return startBoss(w);
    case 'setParty': {
      if (w.gym) return fail('gymPartyLocked');
      if (w.boss) return fail('inBoss');
      const id = c.speciesId;
      if (id !== null) {
        if (!s.owned[id]) return fail('notOwned');
        if (isResearchMember(s, id)) return fail('onResearch');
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
      refreshResearch(w);
      return OK;
    }
    case 'equipItem': {
      const o = s.owned[c.speciesId];
      if (!o) return fail('notOwned');
      if (c.itemId !== null) {
        const item = w.px.items.get(c.itemId);
        if (item?.effect.kind === 'evolutionStone') return fail('cannotEquipStone');
        if (!item) return fail('unknownItem');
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
    case 'buyBall': {
      if (c.quantity !== 1 && c.quantity !== 10) return fail('invalidQuantity');
      const cost = B.BALL_COST[c.ball] * c.quantity;
      if (s.coins < cost) return fail('coins');
      s.coins -= cost;
      s.ballStock[c.ball] += c.quantity;
      return OK;
    }
    case 'selectBall':
      if (c.ball !== 'poke' && s.ballStock[c.ball] < 1) return fail('noStock');
      s.ball = c.ball;
      return OK;
    case 'buyEncounterItem': {
      if (c.item === 'type_lure' && !s.bosses.b2.caught) return fail('locked');
      const price = B.ENCOUNTER_COST[c.item];
      if (s.coins < price) return fail('coins');
      s.coins -= price;
      s.items[c.item] = (s.items[c.item] ?? 0) + 1;
      return OK;
    }
    case 'useEncounterItem': {
      const { quantity = 1 } = c;
      if (!INCENSE_USE_QUANTITIES.includes(quantity) || (c.item === 'type_lure' && quantity !== 1)) return fail('invalidQuantity');
      const count = s.items[c.item] ?? 0;
      if (count < quantity) return fail('noStock');
      if (c.item === 'type_lure') {
        if (s.lure) return fail('lureActive');
        if (!c.targetType || !lureTypesAt(w.px, currentLocation(w)).includes(c.targetType)) return fail('lureHabitat');
        s.lure = { type: c.targetType, remaining: B.LURE_ENCOUNTERS };
      } else {
        const boosts = s.encounterBoosts ??= {};
        boosts[c.item] = Math.max(boosts[c.item] ?? 0, w.now) + quantity * B.INCENSE_DURATION_MS;
      }
      s.items[c.item] = count - quantity;
      return OK;
    }
    case 'toggleRepeat':
      s.repeatStage = !s.repeatStage;
      return OK;
    case 'setShiny': {
      const owned = s.owned[c.speciesId];
      if (!owned) return fail('notOwned');
      if (!hasShiny(w.px, s, c.speciesId)) return fail('shinyLocked');
      if (w.gym) return fail('gymPartyLocked');
      owned.shiny = c.enabled;
      return OK;
    }
    case 'changeForm':
      return changeForm(w, c.speciesId, c.to);
    case 'evolve':
      return evolve(w, c.speciesId, c.itemId);
  }
}
