// 웹 전용 왼쪽 열: 계정 · 환경 시계 · 방치 보상 안내 · 활동 기록
import { BALANCE as B } from '../config/balance';
import type { Controller } from '../app/controller';
import type { Session } from '../app/session';
import { currentLocation } from '../core/journey';
import { environmentAt } from '../core/environment';
import type { GameEvent, TimeOfDay, Weather } from '../core/types';
import { $, ago, h, hm, mmss } from './dom';
import { TIME_COLOR, TIME_LABEL, WEATHER_LABEL } from './labels';
import { researchReward } from './researchReward';

export class Side {
  private account = h('div', { class: 'account' });
  private away = h('div');
  private envNow = h('div', { style: 'margin-bottom:8px' });
  private strip = h('div', { class: 'envstrip', 'aria-label': '3시간 환경 순환' });
  private log = h('div', { class: 'log scroller', 'aria-live': 'off' });
  private lastN = -1;
  private accKey = '';

  constructor(
    private ctl: Controller,
    private session: Session,
    private hooks: { onLogin: () => void; onLogout: () => void },
  ) {
    ctl.onWorldReplaced(() => this.log.replaceChildren());
    $('side').append(
      h('div', { class: 'card' }, h('h3', {}, '계정'), this.account),
      h(
        'div',
        { class: 'card' },
        h('h3', {}, '환경 시계'),
        this.envNow,
        this.strip,
        h('div', { class: 'note', style: 'margin-top:6px' }, '15분마다 시간대·날씨가 함께 바뀌어요. 3시간에 12조합이 한 바퀴.'),
      ),
      h(
        'div',
        { class: 'card' },
        h('h3', {}, '자리 비움 보상'),
        this.away,
        h('div', { class: 'capbar', style: 'margin:8px 0 4px' }, h('i', { style: 'width:100%' })),
        h('div', { class: 'caplbl' }, h('span', {}, '0시간'), h('span', {}, `최대 ${hm(B.OFFLINE_CAP_MS)}`)),
        h('div', { class: 'note' }, '저장한 사냥터에서 최대 24시간 동안 같은 속도로 사냥해요.'),
      ),
      h('div', { class: 'card log-card' }, h('h3', {}, '활동 기록'), this.log),
    );
    $('foot').append(
      h('span', {}, 'Ctrl+S 저장 · M 지도 열기 · B 보스 도전 · Esc 닫기'),
    );
  }

  render(): void {
    const w = this.ctl.world;
    const now = Date.now();
    const worldNow = Math.max(now, w.now);
    const env = environmentAt(w.save.worldStartedAt, worldNow);
    const location = currentLocation(w);
    this.away.textContent = location.slots.length ? `${location.name} · 야생 포켓몬 출현` : `${location.name} · 휴식 중`;
    this.envNow.textContent = `${TIME_LABEL[env.time]} · ${WEATHER_LABEL[env.weather]} · ${mmss(env.nextChangeAt - worldNow)} 후 변화`;
    if (env.n !== this.lastN) {
      this.lastN = env.n;
      this.strip.replaceChildren(
        ...Array.from({ length: 12 }, (_, i) => {
          const t = B.TIME_CYCLE[i % 4] as TimeOfDay;
          const wt = B.WEATHER_CYCLE[i % 3] as Weather;
          return h('i', {
            class: `${i === env.n % 12 ? 'now' : ''} ${wt === 'rain' ? 'rain-pat' : ''}`,
            title: `${TIME_LABEL[t]} · ${WEATHER_LABEL[wt]}`,
            style: `background:${TIME_COLOR[t]};${wt === 'cloudy' ? 'opacity:.7' : ''}`,
          });
        }),
      );
    }
    const ss = this.session;
    const key = `${ss.user?.id ?? ''}|${ss.lastSavedAt ? ago(now - ss.lastSavedAt) : ''}`;
    if (key !== this.accKey) {
      this.accKey = key;
      const saved = ss.lastSavedAt ? `마지막 저장 ${ago(now - ss.lastSavedAt)}` : '아직 저장하지 않았어요';
      if (ss.user) {
        this.account.replaceChildren(
          ss.user.avatarUrl ? h('img', { src: ss.user.avatarUrl, alt: '', referrerpolicy: 'no-referrer' }) : h('span', {}, '👤'),
          h('div', { class: 'who' }, h('b', {}, ss.user.displayName), h('span', { class: 'note' }, `☁️ 계정 저장 · ${saved}`)),
          h('button', { class: 'btn', onclick: () => this.hooks.onLogout() }, '로그아웃'),
        );
      } else {
        this.account.replaceChildren(
          h('span', {}, '💾'),
          h('div', { class: 'who' }, h('b', {}, '게스트'), h('span', { class: 'note' }, `이 기기에 저장 · ${saved}`)),
          h('button', { class: 'btn primary', onclick: () => this.hooks.onLogin() }, '로그인'),
        );
      }
    }
  }

  push(html: Node | string): void {
    this.log.prepend(h('div', {}, html));
    while (this.log.children.length > 40) this.log.lastElementChild?.remove();
  }

  onEvents(events: GameEvent[]): void {
    const px = this.ctl.world.px;
    const name = (id: string) => px.species.get(id)?.name ?? id;
    for (const e of events) {
      if (e.t === 'discovery') this.push(`${px.locations.get(e.locationId)!.name}에서 ${name(e.speciesId)} 발견`);
      else if (e.t === 'captureEnd') this.push(e.success ? h('span', {}, h('b', {}, `${e.shiny ? '이로치 ' : ''}${name(e.speciesId)}`), ` 포획 · ${e.coins} 코인${e.xp ? ` · 재포획 경험치 +${e.xp}` : ''}`) : `${name(e.speciesId)}가 볼에서 빠져나갔어요`);
      else if (e.t === 'habitatChange') this.push(`도착 · ${px.locations.get(e.habitatId)!.name}`);
      else if (e.t === 'stageUp') this.push(h('b', {}, `단계 ${e.stage} 도달`));
      else if (e.t === 'levelUp') this.push(`${name(e.speciesId)} Lv.${e.level} 달성`);
      else if (e.t === 'researchComplete') this.push(researchReward(e.result));
      else if (e.t === 'itemDrop') this.push(`물건 획득: ${px.items.get(e.itemId)?.name ?? e.itemId}`);
      else if (e.t === 'bossEnd') this.push(h('b', {}, e.caught ? '보스 포획!' : '보스가 버텼어요'));
    }
  }
}
