import { describe, expect, it } from 'vitest';
import { BALANCE as B } from '../src/config/balance';
import { newSave } from '../src/core/state';
import { parseSave } from '../src/core/save';
import { applyOffline, tick, toSave, type World } from '../src/core/world';
import { world } from './helpers';

function runOnline(w: World, until: number): void {
  for (let t = w.now + B.TICK_MS; t <= until; t += B.TICK_MS) {
    tick(w, B.TICK_MS, t);
    w.events.length = 0;
  }
}

function forestParty() {
  const s = newSave(0, 'kanto');
  s.locationId = 'viridian_forest';
  s.stage = s.maxStage = 5;
  s.repeatStage = s.autoSkill = true;
  s.ball = 'ultra';
  for (const id of ['k016', 'k019', 'k025']) {
    s.owned[id] = { level: 50, dupes: 11, stars: 5, itemId: id === 'k016' ? 'lucky_coin' : null };
  }
  s.items.lucky_coin = 1;
  s.party[2] = 'k025';
  s.dex.push('k025');
  return s;
}

describe('offline', () => {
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
    const save = newSave(0, 'kanto');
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
    runOnline(online, rewardEnd);
    const r = applyOffline(closed, end);
    expect(toSave(closed, end)).toEqual(toSave(online, end));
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
