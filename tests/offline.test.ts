import { describe, expect, it } from 'vitest';
import { BALANCE as B } from '../src/config/balance';
import { newSave } from '../src/core/state';
import { parseSave } from '../src/core/save';
import { applyOffline, tick, toSave, type World } from '../src/core/world';
import { capturingWild, stubRng, world, legacySave } from './helpers';

function runOnline(w: World, until: number): void {
  for (let t = w.now + B.TICK_MS; t <= until; t += B.TICK_MS) {
    tick(w, B.TICK_MS, t);
    w.events.length = 0;
  }
}

function forestParty() {
  const s = legacySave();
  s.locationId = 'viridian_forest';
  s.stage = s.maxStage = 5;
  s.repeatStage = true;
  s.ball = 'ultra';
  s.ballStock.ultra = 50;
  for (const id of ['k016', 'k019', 'k025']) {
    s.owned[id] = { level: 50, xp: 0, itemId: id === 'k016' ? 'lucky_coin' : null };
  }
  s.items.lucky_coin = 1;
  s.party[2] = 'k025';
  s.dex.push('k025');
  return s;
}

describe('offline', () => {
  it('포획 연출 중 저장해도 출전 경험치와 레벨 상승이 온라인 전투와 일치한다', () => {
    const save = legacySave();
    save.owned.k016!.xp = 20;
    save.owned.k019!.level = 30;
    save.ball = 'great';
    save.ballStock.great = 1;
    const online = world(save);
    const wild = capturingWild(online, 'k010');
    wild.capture!.elapsedMs = B.CAPTURE_ANIM_MS - B.TICK_MS;
    const snap = parseSave(toSave(online, online.now))!;
    const closed = world(snap, 1, snap.lastSeen);
    expect(closed.save).toMatchObject({ ball: 'poke', ballStock: { great: 0 } });
    expect(closed.units.find((u) => u.uid === wild.uid)?.capture?.ball).toBe('great');
    const end = snap.lastSeen + B.TICK_MS;
    runOnline(online, end);
    const report = applyOffline(closed, end);
    expect(report.battles).toBe(1);
    expect(report.levelUps.k016).toBe(4);
    expect(closed.save.owned.k019!.xp).toBe(1);
    expect(toSave(closed, end)).toEqual(toSave(online, end));
    expect(applyOffline(closed, end).battles).toBe(0);
  });

  it('오프라인 포획에서 얻은 진화의 돌은 가방에 남고 자동으로 사용되지 않는다', () => {
    const w = world();
    w.save.owned.k133 = { level: 25, xp: 0, itemId: null };
    w.save.party = [null, null, null];
    w.units = [];
    const pending = capturingWild(w, 'k016');
    pending.capture!.elapsedMs = B.CAPTURE_ANIM_MS - B.TICK_MS;
    const items = w.px.pack.items;
    const stone = items.findIndex((item) => item.id === 'water_stone');
    stubRng(w, [0, 0, (stone + 0.5) / items.length]);
    expect(applyOffline(w, B.TICK_MS).itemDrops).toEqual({ water_stone: 1 });
    expect(w.save.items.water_stone).toBe(1);
    expect(w.save.owned.k133?.level).toBe(25);
    expect(w.save.owned.k134).toBeUndefined();
  });

  it('닫을 때의 전투와 난수를 이어 60초 미만의 공백도 온라인과 동일하게 진행', () => {
    const online = world(forestParty());
    runOnline(online, 899_900);
    const snap = parseSave(JSON.parse(JSON.stringify(toSave(online, online.now))))!;
    const closed = world(snap, 999, snap.lastSeen);
    const end = snap.lastSeen + 59_900;
    runOnline(online, end);
    const report = applyOffline(closed, end);
    expect(report.elapsedMs).toBe(59_900);
    expect(report.battles).toBeGreaterThan(0);
    expect(toSave(closed, end)).toEqual(toSave(online, end));
  });

  it('미완료 틱은 재접속을 반복해도 누적하며 시계 역행은 재정산하지 않는다', () => {
    const fragmented = world();
    const continuous = world();
    for (const t of [20, 49, 60, 101, 230]) applyOffline(fragmented, t);
    applyOffline(continuous, 230);
    expect(toSave(fragmented, 230)).toEqual(toSave(continuous, 230));
    expect(fragmented.tickRemainderMs).toBe(30);
    const before = toSave(fragmented, 230);
    expect(applyOffline(fragmented, 120).elapsedMs).toBe(0);
    expect(toSave(fragmented, 230)).toEqual(before);
  });

  it('빈 파티도 시간이 지나며 보상은 0', () => {
    const save = newSave(0, 'kanto');
    save.party = [null, null, null];
    const w = world(save);
    const r = applyOffline(w, 120_000);
    expect(r.battles).toBe(0);
    expect(w.save.coins).toBe(0);
    expect(w.save.stats.playMs).toBe(120_000);
  });

  it('단계는 온라인과 같이 진행하고 새 보스 도전은 입력을 기다린다', () => {
    const save = legacySave();
    save.locationId = 'viridian_forest';
    save.stage = save.maxStage = 9;
    save.stageCaptures = 9;
    save.owned.k016!.level = 10;
    const w = world(save);
    const r = applyOffline(w, 3_600_000);
    expect([r.stageFrom, r.stageTo, w.save.stageCaptures]).toEqual([9, 10, B.STAGE_CAPTURES]);
    expect(w.save.bosses.b1.caught).toBe(false);
  });

  it('30시간 뒤에는 처음 24시간의 실제 전투·희귀종·드롭 전부를 1회 지급한다', () => {
    const save = forestParty();
    const start = save.lastSeen = 7 * 60_000 + 1234;
    const online = world(save);
    const closed = world(save);
    const rewardEnd = start + B.OFFLINE_CAP_MS;
    const end = start + 30 * 3_600_000;
    runOnline(online, start + B.RESEARCH_OFFLINE_CAP_MS);
    const researchAtCap = structuredClone(online.save.research);
    runOnline(online, rewardEnd);
    const r = applyOffline(closed, end);
    expect(toSave(closed, end)).toEqual({ ...toSave(online, end), research: researchAtCap });
    expect(r.capped).toBe(true);
    expect(r.elapsedMs).toBe(24 * 3_600_000);
    expect(r.awayMs).toBe(end - start);
    expect(closed.save.lastSeen).toBe(end);
    expect(r.captured.k025).toBeGreaterThan(0);
    expect(r.battles).toBeGreaterThan(15_000);
    expect(r.coins).toBe(online.save.coins - save.coins);
    expect(r.fled).toBe(online.save.stats.fled);
    expect(r.battles).toBe(online.save.stats.captures + online.save.stats.fled);
    for (const [item, count] of Object.entries(online.save.items)) {
      expect(r.itemDrops[item]).toBe(count - (save.items[item] ?? 0));
    }
    expect(applyOffline(closed, end).battles).toBe(0);
  }, 30_000);
});
