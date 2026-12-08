import { describe, expect, it } from 'vitest';
import { BALANCE as B } from '../src/config/balance';
import { resolveCapture, startCapture } from '../src/core/capture';
import { applyCommand } from '../src/core/commands';
import { effectiveSlots, totalWeight } from '../src/core/environment';
import { hasShiny } from '../src/core/families';
import { currentLocation } from '../src/core/journey';
import { parseSave } from '../src/core/save';
import { spawnOne } from '../src/core/spawn';
import { applyOffline, tick, toSave } from '../src/core/world';
import { addWild, legacySave, stubRng, world } from './helpers';

describe('야생 이로치와 진화 계열', () => {
  it.each([0.1, 0.99])('종 선택 난수 %s에서 동일한 1/512 경계로 이로치를 판정한다', (pick) => {
    const w = world();
    w.save.locationId = 'route1';
    const species: string[] = [];
    for (const roll of [0.999 / 512, 1 / 512]) {
      stubRng(w, [pick, 0.5, 0.5, 0.5, 0.5, roll]);
      spawnOne(w);
      const wild = w.units.at(-1)!;
      expect(!!wild.shiny).toBe(roll < 1 / 512);
      species.push(wild.speciesId);
    }
    expect(species[0]).toBe(species[1]);
  });

  it('피죤이 이로치 구구의 색상과 경험치를 받고, 다시 잡아도 선택한 일반색을 유지한다', () => {
    const w = world();
    w.save.owned.k016!.level = 18;
    applyCommand(w, { type: 'evolve', speciesId: 'k016' });
    expect(applyCommand(w, { type: 'setShiny', speciesId: 'k017', enabled: true }).ok).toBe(false);
    for (const repeat of [false, true]) {
      const wild = addWild(w, 'k016');
      wild.shiny = true;
      startCapture(w, wild, null);
      expect(w.events.at(-1)).toMatchObject({ t: 'captureStart', p: 1 });
      stubRng(w, [0.999999, 0.999999]);
      resolveCapture(w, wild);
      expect(w.save.owned.k016).toBeUndefined();
      expect(w.save.owned.k017).toMatchObject({ shiny: !repeat, xp: repeat ? 12 : 6 });
      expect(w.save.shinyDex).toEqual(['k016']);
      expect(hasShiny(w.px, w.save, 'k018')).toBe(true);
      expect(applyCommand(w, { type: 'setShiny', speciesId: 'k017', enabled: false }).ok).toBe(true);
    }
  });

  it('포획 직전 저장한 야생 이로치를 온라인과 오프라인에서 동일하게 확정 포획한다', () => {
    const w = world();
    w.save.ball = 'ultra';
    w.save.ballStock.ultra = 2;
    const wild = addWild(w, 'k025');
    wild.shiny = true;
    startCapture(w, wild, null);
    wild.capture!.elapsedMs = B.CAPTURE_ANIM_MS - B.TICK_MS;
    const snapshot = parseSave(toSave(w, 0))!;
    const online = world(snapshot);
    const offline = world(snapshot);
    tick(online, B.TICK_MS, B.TICK_MS);
    const report = applyOffline(offline, B.TICK_MS);
    expect(report.shinyCaptures).toEqual({ k025: 1 });
    expect(offline.save.ballStock.ultra).toBe(1);
    expect(applyOffline(offline, B.TICK_MS).shinyCaptures).toBeUndefined();
    expect(offline.save.owned.k025).toMatchObject({ shiny: true });
    expect(toSave(offline, B.TICK_MS)).toEqual(toSave(online, B.TICK_MS));
  });
});

describe('이브이 한 마리의 모습', () => {
  it('선물을 받은 뒤 7번도로에 희귀 슬롯이 열리고 현재 진화형이 이로치 색상을 받는다', () => {
    const w = world();
    w.save.locationId = 'route7';
    const slots = () => effectiveSlots(w.px, currentLocation(w), { time: 'day', weather: 'clear' });
    expect(slots().some((s) => s.speciesId === 'k133')).toBe(false);
    for (const locationId of ['celadon_city', 'celadon_mansion', 'celadon_city', 'route7']) {
      expect(applyCommand(w, { type: 'travel', locationId }).ok).toBe(true);
    }
    const table = slots();
    expect(table.find((s) => s.speciesId === 'k133')!.weight / totalWeight(table)).toBeCloseTo(0.025);
    w.save.items.water_stone = 1;
    expect(applyCommand(w, { type: 'evolve', speciesId: 'k133', itemId: 'water_stone' }).ok).toBe(true);
    stubRng(w, [0.999999, 0.5, 0.5, 0.5, 0.5, 0, 0.999999, 0.999999]);
    spawnOne(w);
    const wild = w.units.at(-1)!;
    expect(wild).toMatchObject({ speciesId: 'k133', shiny: true });
    startCapture(w, wild, null);
    resolveCapture(w, wild);
    expect(w.save.owned.k134).toMatchObject({ level: 25, xp: 7, shiny: true });
    expect(w.save.owned.k133).toBeUndefined();
    expect(hasShiny(w.px, w.save, 'k135')).toBe(true);
  });

  it('돌마다 한 번만 소모하고 자유 전환·저장 뒤 레벨, 물건, 기술 선택과 출전 슬롯을 유지한다', () => {
    const w = world();
    w.save.owned.k133 = { level: 25, xp: 47, itemId: 'quick_feather', shiny: true, allowedMoves: ['tackle'] };
    w.save.dex.push('k133');
    w.save.shinyDex = ['k133'];
    w.save.items = { water_stone: 2, thunder_stone: 1, fire_stone: 1, quick_feather: 1 };
    expect(applyCommand(w, { type: 'setParty', slot: 2, speciesId: 'k133' }).ok).toBe(true);
    const unit = w.units.find((u) => u.slot === 2)!;
    for (const [from, itemId, to] of [['k133', 'water_stone', 'k134'], ['k134', 'thunder_stone', 'k135'], ['k135', 'fire_stone', 'k136']] as const) {
      expect(applyCommand(w, { type: 'changeForm', speciesId: from, to }).ok).toBe(false);
      expect(applyCommand(w, { type: 'evolve', speciesId: from, itemId }).ok).toBe(true);
      expect(unit.speciesId).toBe(to);
    }
    expect(applyCommand(w, { type: 'evolve', speciesId: 'k136', itemId: 'water_stone' })).toEqual({ ok: false, reason: 'formUnlocked' });
    expect(applyCommand(w, { type: 'changeForm', speciesId: 'k136', to: 'k016' }).ok).toBe(false);
    const restored = world(parseSave(toSave(w, 0))!);
    let current = 'k136';
    for (const to of ['k134', 'k135', 'k133']) {
      expect(applyCommand(restored, { type: 'changeForm', speciesId: current, to }).ok).toBe(true);
      expect(restored.save.owned[to]).toMatchObject({ level: 25, xp: 47, itemId: 'quick_feather', shiny: true });
      expect(restored.save.owned[current]).toBeUndefined();
      expect(restored.save.party[2]).toBe(to);
      expect(restored.units.find((u) => u.uid === unit.uid)?.speciesId).toBe(to);
      current = to;
    }
    expect(restored.save.owned.k133!.allowedMoves).toEqual(['tackle']);
    expect(restored.save.items).toEqual({ water_stone: 1, thunder_stone: 0, fire_stone: 0, quick_feather: 1 });
    restored.save.locationId = 'pewter_gym';
    expect(applyCommand(restored, { type: 'challengeGym', locationId: 'pewter_gym', party: restored.save.party }).ok).toBe(true);
    expect(applyCommand(restored, { type: 'changeForm', speciesId: 'k133', to: 'k135' })).toEqual({ ok: false, reason: 'gymPartyLocked' });
    expect(applyCommand(restored, { type: 'setShiny', speciesId: 'k133', enabled: false }).ok).toBe(false);
    expect(applyCommand(restored, { type: 'evolve', speciesId: 'k133', itemId: 'water_stone' }).ok).toBe(false);
    expect(restored.save.party[2]).toBe('k133');
  });

  it('기존 저장의 중복 모습은 출전 슬롯 하나와 가장 높은 성장치로 이관한다', () => {
    const s = legacySave();
    s.owned.k134 = { level: 25, xp: 11, itemId: 'power_band' };
    s.owned.k136 = { level: 40, xp: 75, itemId: null, allowedMoves: ['tackle'] };
    s.party = ['k134', 'k136', 'k016'];
    s.items.power_band = 1;
    const w = world(s);
    expect(w.save.party).toEqual(['k134', null, 'k016']);
    expect(w.save.owned.k134).toMatchObject({ level: 40, xp: 75, itemId: 'power_band' });
    expect(w.save.dex).toEqual(expect.arrayContaining(['k133', 'k134', 'k136']));
    expect(applyCommand(w, { type: 'changeForm', speciesId: 'k134', to: 'k136' }).ok).toBe(true);
    expect(w.save.owned.k136!.allowedMoves).toEqual(['tackle']);
    const reopened = world(parseSave(toSave(w, 0))!);
    expect(reopened.save.owned).toEqual(w.save.owned);
  });
});
