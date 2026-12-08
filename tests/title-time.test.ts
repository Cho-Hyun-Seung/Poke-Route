import { afterEach, describe, expect, it, vi } from 'vitest';
import { titlePeriodAt, watchTitlePeriod } from '../src/ui/titleTime';

describe('타이틀의 브라우저 현지 시각', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('자정과 각 시간대의 경계를 현지 시각 기준으로 나눈다', () => {
    const at = (h: number, m: number) => titlePeriodAt(new Date(2026, 11, 2, h, m)).id;
    expect(at(0, 0)).toBe('night');
    for (const [hour, before, after] of [
      [4, 'night', 'dawn'], [6, 'dawn', 'morning'], [11, 'morning', 'day'],
      [17, 'day', 'evening'], [20, 'evening', 'night'],
    ] as const) {
      expect(at(hour - 1, 59)).toBe(before);
      expect(at(hour, 0)).toBe(after);
    }
  });

  it('경계 통과와 탭 복귀 때만 새 장면을 적용하고, 시작 버튼을 누른 뒤에는 갱신하지 않는다', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 2, 5, 59, 59, 900));
    const doc = Object.assign(new EventTarget(), { hidden: false });
    vi.stubGlobal('document', doc);
    vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
    const changes: string[] = [];
    const stop = watchTitlePeriod((period) => changes.push(period.id));
    vi.advanceTimersByTime(60_100);
    expect(changes).toEqual(['dawn', 'morning']);
    doc.hidden = true;
    doc.dispatchEvent(new Event('visibilitychange'));
    vi.setSystemTime(new Date(2026, 11, 2, 22, 15));
    doc.hidden = false;
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(changes).toEqual(['dawn', 'morning', 'night']);
    stop();
    vi.setSystemTime(new Date(2026, 11, 3, 10, 0));
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(vi.getTimerCount()).toBe(0);
    expect(changes).toEqual(['dawn', 'morning', 'night']);
  });
});
