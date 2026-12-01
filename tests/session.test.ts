import { afterEach, describe, expect, it, vi } from 'vitest';
import { Controller } from '../src/app/controller';
import { Session } from '../src/app/session';
import { parseSaveJson } from '../src/core/save';
import { newSave } from '../src/core/state';
import { applyOffline, createWorld, toSave } from '../src/core/world';
import { LOCAL_KEY, localStore, type StoredSave } from '../src/net/saveStore';
import { addWild, capturingWild, kanto, legacySave } from './helpers';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function storedCopy(ctl: Controller, time: number) {
  const save = parseSaveJson(JSON.stringify(ctl.snapshot(time)));
  if (!save) throw new Error('Invalid save');
  return save;
}

describe('장치 저장과 복귀', () => {
  it('빈 계정의 타이틀은 이 기기 기록을 보여주고, 시작 전 계정에 새 저장이 생기면 그 기록을 이어간다', async () => {
    const device = newSave(1_000, 'kanto');
    const data = new Map([[LOCAL_KEY, JSON.stringify(device)], ['wildroute_save_rev', '7']]);
    vi.stubGlobal('window', { localStorage: { getItem: (key: string) => data.get(key) ?? null } });
    const session = new Session();
    let server: StoredSave | null = null;
    session.store = { ...localStore, kind: 'cloud', load: async () => ({ stored: server, corrupt: false }) };
    expect((await session.loadProgress()).stored?.revision).toBe(7);
    expect(session.revision).toBeNull();

    server = { save: { ...device, locationId: 'route1' }, revision: 1, savedAt: 2_000 };
    expect((await session.loadProgress()).stored).toEqual(server);
    expect(session.revision).toBe(1);
  });

  it('아군을 눌러도 집중 공격은 유지되고 겹친 포획 볼은 누를 수 있다', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const ctl = new Controller(kanto, legacySave(Date.now()), 83);
    const ally = ctl.world.units.find((u) => u.side === 'ally')!;
    ally.x = 110;
    ally.y = 100;
    const wild = addWild(ctl.world, 'k016', 3, 84, 100);
    expect(ctl.tapAt(84, 93)).toEqual({ kind: 'focus', ok: true, speciesId: wild.speciesId });
    expect(ctl.tapAt(110, 93)).toEqual({ kind: 'ally', ok: true, speciesId: ally.speciesId });
    expect(ctl.world.focus?.wildId).toBe(wild.uid);
    const ball = capturingWild(ctl.world, 'k019');
    ball.x = 115;
    ball.capture!.elapsedMs = 800;
    expect(ctl.tapAt(110, 93)).toEqual({ kind: 'capture', ok: true, speciesId: ball.speciesId });
    expect(ball.capture?.tapBonus).toBe(true);
  });

  it('기술 선택은 즉시 미저장으로 표시되고 모두 금지한 선택도 저장 후 복원된다', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const ctl = new Controller(kanto, legacySave(Date.now()), 83);
    const session = new Session();
    let stored: ReturnType<typeof storedCopy> | null = null;
    session.store = { ...localStore, put: async (save) => {
      stored = parseSaveJson(JSON.stringify(save));
      return { ok: true, revision: 1, savedAt: Date.now() };
    } };
    const setMoves = (moveIds: string[]) => ctl.command({ type: 'setAllowedMoves', speciesId: 'k019', moveIds });
    expect(setMoves(['tail_whip']).ok).toBe(true);
    expect(session.isDirty(ctl)).toBe(true);
    expect(setMoves(['tackle', 'hyper_fang']).ok).toBe(true);
    expect(session.isDirty(ctl)).toBe(false);
    expect(setMoves([]).ok).toBe(true);
    expect(await session.save(ctl)).toEqual({ ok: true });
    expect(session.isDirty(ctl)).toBe(false);
    expect(stored).not.toBeNull();
    const reopened = new Controller(kanto, stored, 12);
    expect(reopened.world.save.owned.k019?.allowedMoves).toEqual([]);
    expect(setMoves(['tail_whip']).ok).toBe(true);
    expect(session.isDirty(ctl)).toBe(true);
  });

  it('수동 저장 시점부터 같은 탭, 새 창, 열린 창의 결과가 100ms 미만 잔여 시간까지 일치한다', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const online = new Controller(kanto, legacySave(Date.now()), 83);
    const hidden = new Controller(kanto, legacySave(Date.now()), 83);
    for (const ctl of [online, hidden]) ctl.command({ type: 'travel', locationId: 'route1' });
    const save = storedCopy(online, 12_365);
    hidden.hide(12_365);
    hidden.hide(13_000);
    const reopened = new Controller(kanto, null, 2);
    const end = 59_911;
    const report = await reopened.replaceWorld(save, end);
    const resumed = await hidden.show(end);
    expect(report?.awayMs).toBe(47_546);
    expect(resumed).toEqual(report);
    const expected = online.snapshot(end);
    expect(reopened.snapshot(end)).toEqual(expected);
    expect(hidden.snapshot(end)).toEqual(expected);
    expect(await hidden.show(end)).toBeNull();
    const reload = new Controller(kanto, null, 494);
    expect(await reload.replaceWorld(save, end)).toEqual(report);
    expect(reload.snapshot(end)).toEqual(expected);
  });

  it('시작 직후 이동하고 원래 위치로 돌아와도 새 방문 기록을 저장할 때까지 표시한다', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const ctl = new Controller(kanto, legacySave(Date.now()), 83);
    const session = new Session();
    session.store = { ...localStore, put: async () => ({ ok: true, revision: 1, savedAt: Date.now() }) };
    expect(session.isDirty(ctl)).toBe(false);
    ctl.command({ type: 'travel', locationId: 'route1' });
    ctl.command({ type: 'travel', locationId: 'pallet_town' });
    expect(session.isDirty(ctl)).toBe(true);
    expect(await session.save(ctl)).toEqual({ ok: true });
    expect(session.isDirty(ctl)).toBe(false);
    ctl.command({ type: 'travel', locationId: 'route1' });
    expect(session.isDirty(ctl)).toBe(true);
  });

  it('기존 버전 2 저장도 다음 접속의 난수와 무관하게 같은 결과를 복원한다', async () => {
    const { locationId: _location, visitedLocations: _visited, itineraryIndex: _index, ...old } = legacySave(1000);
    const legacy = parseSaveJson(JSON.stringify(old))!;
    const a = new Controller(kanto, null, 123);
    const b = new Controller(kanto, null, 456);
    await a.replaceWorld(legacy, 89_500);
    await b.replaceWorld(legacy, 89_500);
    expect(a.snapshot(89_500)).toEqual(b.snapshot(89_500));
  });

  it('수동 저장 직후 짧게 탭을 숨겨도 새 발견을 화면과 미저장 표시에 전달한다', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const ctl = new Controller(kanto, null, 80);
    const session = new Session();
    session.store = { ...localStore, put: async () => ({ ok: true, revision: 1, savedAt: Date.now() }) };
    ctl.command({ type: 'travel', locationId: 'route1' });
    await session.save(ctl);
    expect(session.isDirty(ctl)).toBe(false);
    const sightings: string[] = [];
    ctl.on((events) => {
      for (const event of events) if (event.t === 'discovery') sightings.push(event.speciesId);
    });
    ctl.hide(0);
    vi.setSystemTime(4500);
    await ctl.show(4500);
    expect(sightings.length).toBeGreaterThan(0);
    expect(sightings).toEqual(ctl.world.save.encounteredAt.route1);
    expect(session.isDirty(ctl)).toBe(true);
    await session.save(ctl);
    expect(session.isDirty(ctl)).toBe(false);
  });

  it('긴 정산 중 입력과 저장을 막고, 다시 숨겼다 돌아와도 같은 기간을 한 번만 처리한다', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    let finish!: () => void;
    class DelayedWorker {
      onmessage!: (event: { data: unknown }) => void;
      terminate() {}
      postMessage({ save, until }: { save: ReturnType<typeof newSave>; until: number }) {
        finish = () => {
          const w = createWorld(kanto, save, 0, save.lastSeen);
          const report = applyOffline(w, until);
          this.onmessage({ data: { save: toSave(w, w.now), report } });
        };
      }
    }
    vi.stubGlobal('Worker', DelayedWorker);
    const ctl = new Controller(kanto, null, 42);
    const save = storedCopy(ctl, 1234);
    ctl.hide(1234);
    const longReplay = ctl.show(101_370);
    expect(ctl.command({ type: 'toggleRepeat' }).ok).toBe(false);
    expect(await new Session().save(ctl)).toEqual({ ok: false, reason: 'busy' });
    ctl.hide(102_006);
    const next = ctl.show(105_971);
    finish();
    expect((await longReplay)?.awayMs).toBe(100_136);
    expect((await next)?.awayMs).toBe(4601);
    const expected = createWorld(kanto, save, 0, save.lastSeen);
    applyOffline(expected, 105_971);
    expect(ctl.snapshot(105_971)).toEqual(toSave(expected, expected.now));
  });

  it('오래된 탭이 최신 수동 저장의 보상을 덮어쓰려 하면 충돌 사본을 반환한다', async () => {
    const data = new Map<string, string>();
    vi.stubGlobal('window', { localStorage: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, v: string) => data.set(key, v),
      removeItem: (key: string) => data.delete(key),
    } });
    const save = newSave(1000, 'kanto');
    const first = await localStore.put(save, null);
    expect(first.ok).toBe(true);
    const recent = { ...save, coins: 900 };
    expect((await localStore.put(recent, 1)).ok).toBe(true);
    const stale = await localStore.put(save, 1);
    expect(stale).toMatchObject({ ok: false, reason: 'conflict', current: { revision: 2, save: { coins: 900 } } });
    expect((await localStore.load()).stored?.save.coins).toBe(900);
  });
});
