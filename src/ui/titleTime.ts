import periods from './titlePeriods.json';

export type TitlePeriod = (typeof periods)[number];

/** 첫 구간이 시작되기 전까지 전날 밤이 이어진다. */
export function titlePeriodAt(localTime: Date): TitlePeriod {
  let current = periods[periods.length - 1]!;
  for (const period of periods) {
    if (localTime.getHours() < period.fromHour) break;
    current = period;
  }
  return current;
}

export function watchTitlePeriod(onChange: (period: TitlePeriod) => void): () => void {
  let current: TitlePeriod | undefined;
  let timer: number | undefined;
  function sync() {
    window.clearTimeout(timer);
    if (document.hidden) return;
    const now = new Date();
    const period = titlePeriodAt(now);
    if (period !== current) {
      current = period;
      onChange(period);
    }
    // 로컬 시계·시간대 변경과 절전 복귀도 실제 시각을 다시 읽어 반영한다.
    timer = window.setTimeout(sync, 60_000 - now.getSeconds() * 1000 - now.getMilliseconds());
  }
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('pageshow', sync);
  sync();
  return () => {
    window.clearTimeout(timer);
    document.removeEventListener('visibilitychange', sync);
    window.removeEventListener('pageshow', sync);
  };
}
