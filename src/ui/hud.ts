// HUD · 진행 막대 · 보스 버튼 · 보스 HUD · 저장 버튼
import { BALANCE as B } from '../config/balance';
import type { Controller } from '../app/controller';
import type { Session } from '../app/session';
import { canChallenge } from '../core/boss';
import { environmentAt } from '../core/environment';
import { bossLocation, currentLocation, isIndoors, nextJourneyStop } from '../core/journey';
import { zoneOf } from '../core/formulas';
import { $, ago, fmt, h, mmss } from './dom';
import { TIME_LABEL, WEATHER_LABEL } from './labels';

export interface HudHandlers {
  onTravel(toBoss?: boolean): void;
  onSave(): void;
  onSettings(): void;
  onBoss(): void;
}

export class Hud {
  private placeName = h('span');
  private place = h('button', { class: 'place', 'aria-haspopup': 'dialog' }, this.placeName, h('b', { class: 'map-label' }, '지도'));
  private travelHint = h('button', { class: 'travel-hint', 'aria-haspopup': 'dialog', hidden: true });
  private destinationKey = '';
  private tapHintSeen = false;
  private coins = h('span');
  private saveBtn = h('button', { class: 'save-btn', 'aria-label': '저장' });
  private envTime = h('span', { class: 'chip' });
  private envWeather = h('span', { class: 'chip' });
  private envRight = h('span', { class: 'right' });
  private progFill = h('i');
  private progTxt = h('span');
  private bossBtn = h('button', { class: 'boss-btn' }) as HTMLButtonElement;
  private bossHud = $('bossHud');
  private savedFlashUntil = 0;
  private lastKey = '';

  constructor(
    private ctl: Controller,
    private session: Session,
    hnd: HudHandlers,
  ) {
    const settings = h('button', { class: 'icon-btn', 'aria-label': '설정', title: '설정', onclick: () => hnd.onSettings() }, '⚙');
    this.place.addEventListener('click', () => hnd.onTravel());
    this.travelHint.addEventListener('click', () => hnd.onTravel());
    $('field').append(this.travelHint);
    this.saveBtn.addEventListener('click', () => hnd.onSave());
    $('hud').append(
      this.place,
      h('div', { class: 'coins', 'aria-label': '코인' }, h('span', { class: 'coin-ico' }), this.coins),
      this.saveBtn,
      settings,
      h('div', { class: 'env' }, this.envTime, this.envWeather, this.envRight),
    );
    this.bossBtn.addEventListener('click', () => {
      if (currentLocation(this.ctl.world).gym) { hnd.onBoss(); return; }
      const check = canChallenge(this.ctl.world);
      if (!check.ok && check.reason === 'bossLocation') hnd.onTravel(true);
      else hnd.onBoss();
    });
    $('prog').append(
      h('div', { class: 'bar', role: 'progressbar', 'aria-label': '단계 포획 진행' }, this.progFill, this.progTxt),
      this.bossBtn,
    );
  }

  setTapHintSeen(seen: boolean): void {
    this.tapHintSeen = seen;
    this.destinationKey = '';
  }

  flashSaved(): void {
    this.savedFlashUntil = Date.now() + 2000;
    this.render();
  }

  render(): void {
    const w = this.ctl.world;
    const s = w.save;
    const now = Date.now();
    const hab = currentLocation(w);
    const inBattle = this.ctl.isBoss || !!w.gym;
    const hasBadge = s.gymBadges?.includes(hab.id);
    const destinationKey = `${hab.id}|${s.stage}|${s.stageCaptures === B.STAGE_CAPTURES}|${inBattle}|${hasBadge}|${s.bosses.b3.caught}`;
    if (destinationKey !== this.destinationKey) {
      this.destinationKey = destinationKey;
      this.placeName.textContent = hab.name;
      this.place.setAttribute('aria-label', `${hab.name} · 지도 열기`);
      this.place.title = `현재 위치 · ${hab.name} / 지도 열기`;
      this.place.disabled = inBattle;
      const next = nextJourneyStop(w);
      this.travelHint.hidden = !next || inBattle || (!!hab.gym && !hasBadge);
      if (next && !this.travelHint.hidden) {
        this.travelHint.replaceChildren(h('span', {}, `${hab.slots.length ? '다음 단계' : '다음 길'} · ${next.name}`), h('b', {}, '지도 열기'));
      }
      $('hint').hidden = this.tapHintSeen || !hab.slots.length || this.ctl.isBoss;
    }
    this.coins.textContent = fmt(s.coins);

    const worldNow = Math.max(now, w.now);
    const env = environmentAt(s.worldStartedAt, worldNow);
    const cave = isIndoors(hab);
    this.envTime.textContent = TIME_LABEL[env.time];
    this.envWeather.textContent = `${cave ? '바깥 ' : ''}${WEATHER_LABEL[env.weather]}`;
    this.envRight.textContent = `다음 변화 ${mmss(env.nextChangeAt - worldNow)}`;

    // 저장 버튼
    const ss = this.session;
    const cloud = ss.store.kind === 'cloud';
    const dirty = ss.isDirty(this.ctl);
    const boss = this.ctl.isBoss;
    const retrySeconds = Math.ceil(ss.retryAfterMs / 1000);
    const justSaved = !dirty && now < this.savedFlashUntil;
    let label = justSaved ? '저장됨 ✓' : '저장';
    if (ss.autoSaveIssue === 'auth') label = '저장 확인';
    if (ss.autoSaveIssue === 'conflict') label = '저장 충돌';
    if (ss.autoSaveIssue === 'account_save_changed') label = '저장 재시도';
    if (retrySeconds) label = `저장 대기 ${retrySeconds}초`;
    if (ss.saving) label = '저장 중…';
    const key = `${label}|${dirty}|${boss}|${cloud}|${ss.lastSavedAt ? ago(now - ss.lastSavedAt) : ''}`;
    if (key !== this.lastKey) {
      this.lastKey = key;
      this.saveBtn.textContent = `${cloud ? '☁️' : '💾'} ${label}`;
      this.saveBtn.setAttribute('aria-label', label);
      this.saveBtn.className = `save-btn${dirty && !ss.saving ? ' dirty' : ''}${ss.saving ? ' saving' : ''}${justSaved ? ' done' : ''}`;
      (this.saveBtn as HTMLButtonElement).disabled = boss || ss.saving || retrySeconds > 0;
      this.saveBtn.title = `${cloud ? '계정' : '이 기기'}에 30초마다 자동 저장 · ${ss.lastSavedAt ? `마지막 저장 ${ago(now - ss.lastSavedAt)}` : '아직 저장하지 않았어요'}`;
      if (ss.autoSaveIssue === 'conflict') this.saveBtn.title = '자동 저장이 멈췄어요. 눌러서 이어갈 진행을 선택하세요.';
      if (ss.autoSaveIssue === 'account_save_changed') this.saveBtn.title = '자동 저장이 멈췄어요. 게임을 다시 열면 계정 기록을 확인해요. 이 버튼은 저장을 다시 시도해요.';
      if (ss.autoSaveIssue === 'auth') this.saveBtn.title = '계정 저장은 다시 로그인하세요. 지금 누르면 이 기기에 저장해요.';
      if (boss) this.saveBtn.title = '보스전 중에는 저장할 수 없어요';
    }

    // 진행
    this.progFill.style.width = `calc(${(s.stageCaptures / B.STAGE_CAPTURES) * 100}% - 4px)`;
    this.progTxt.textContent = `단계 ${s.stage} · 포획 ${s.stageCaptures}/${B.STAGE_CAPTURES}`;
    const z = zoneOf(w.px, s.stage);
    const rec = s.bosses[z.bossId];
    const c = canChallenge(w);
    const b = this.bossBtn;
    b.title = `보스 도전 장소 · ${bossLocation(w).name}`;
    if (hab.gym) {
      b.title = hasBadge ? '배지 획득 · 출전 파티 확인' : '출전 파티 확인';
      b.disabled = inBattle;
      b.className = inBattle ? 'boss-btn' : 'boss-btn ready';
      b.textContent = w.gym ? '출전 파티 고정' : hasBadge ? '체육관 재도전' : '체육관 도전';
    } else if (boss) {
      b.disabled = true;
      b.className = 'boss-btn';
      b.textContent = '보스전 중';
    } else if (c.ok) {
      b.disabled = false;
      b.className = 'boss-btn ready';
      b.textContent = '보스 도전!';
    } else if (c.reason === 'bossLocation') {
      b.disabled = false;
      b.className = 'boss-btn';
      b.textContent = '보스 위치 보기';
    } else if (c.reason === 'cooldown') {
      b.disabled = true;
      b.className = 'boss-btn';
      b.textContent = `재도전 ${mmss(rec.nextTryAt - Math.max(now, w.now))}`;
    } else if (rec.caught && s.stage >= 30) {
      b.disabled = true;
      b.className = 'boss-btn';
      b.textContent = '보스 모두 포획';
    } else {
      b.disabled = true;
      b.className = 'boss-btn';
      b.textContent = `보스 · ${Math.ceil(s.stage / 10) * 10}단계`;
    }

    // 보스 HUD
    if (w.gym && hab.gym) {
      const u = w.units.find((unit) => unit.side === 'trainer')!;
      this.bossHud.hidden = false;
      this.bossHud.replaceChildren(
        h('div', { class: 'row' }, h('b', {}, `${w.px.species.get(u.speciesId)!.name} Lv.${u.level}`),
          h('span', {}, mmss(w.gym.remainingMs))),
        h('div', { class: 'hpbar' }, h('i', { style: `width:${100 * u.hp / u.maxHp}%` })),
        h('div', { class: 'row' }, h('span', {}, `관장 포켓몬 ${w.gym.opponentIndex + 1} / ${hab.gym.opponents.length}`),
          h('span', {}, `HP ${fmt(u.hp)} / ${fmt(u.maxHp)}`)));
    } else if (w.boss) {
      const bu = w.units.find((u) => u.uid === w.boss?.uid);
      const sp = w.px.species.get(z.bossSpeciesId);
      const left = Math.ceil(w.boss.remainingMs / 1000);
      this.bossHud.hidden = false;
      this.bossHud.replaceChildren(
        h('div', { class: 'row' }, h('b', {}, `보스 ${sp?.name ?? ''} Lv${z.bossLevel}`), h('span', { class: left <= 10 ? 'warn' : '' }, `0:${String(left).padStart(2, '0')}`)),
        h('div', { class: 'hpbar' }, h('i', { style: `width:${bu ? (bu.hp / bu.maxHp) * 100 : 0}%` })),
        h('div', { class: 'row' }, h('span', {}, `${fmt(bu?.hp ?? 0)} / ${fmt(bu?.maxHp ?? 0)}`), h('span', {}, sp ? `${w.px.moves.get(sp.moves[0])?.name ?? ''} · 2초마다` : '')),
      );
    } else this.bossHud.hidden = true;
  }
}
