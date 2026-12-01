import { journeyDex, knownSpeciesIds } from '../core/discovery';
import { BALANCE as B } from '../config/balance';
import type { Controller } from '../app/controller';
import type { Session } from '../app/session';
import { environmentAt } from '../core/environment';
import { bossMaxHp, habitatOf, zoneOf } from '../core/formulas';
import { currentLocation, leagueId } from '../core/journey';
import type { OfflineReport, SaveData, TimeOfDay, Weather } from '../core/types';
import { devLogin, devLoginAvailable, googleLoginAvailable, renderGoogleButton, type User } from '../net/auth';
import type { SaveStore, StoredSave } from '../net/saveStore';
import { ago, fmt, h, hm } from './dom';
import { ITEM_ICON, TIME_COLOR, TIME_WORD } from './labels';
import { showModal } from './modal';
import { portrait } from './portraits';
import { toast } from './toast';
import { showTravel } from './travel';

/** 5장: 방치 보상 복귀 모달. 보상은 이미 반영돼 있으므로 버튼은 '필드로 돌아가기'. */
export function offlineModal(ctl: Controller, r: OfflineReport, startedAt: number, onParty: () => void): void {
  const w = ctl.world;
  const px = w.px;
  const name = (id: string) => px.species.get(id)?.name ?? id;
  const captures = Object.values(r.captured).reduce((a, b) => a + b, 0);
  const hab = px.locations.get(r.locationId) ?? currentLocation(w);
  showModal(
    (close) => {
      const sightings = r.newSightings.length
        ? h('p', { class: 'note' }, `${hab.name} 첫 발견 · ${r.newSightings.map(name).join(', ')}`) : null;
      if (r.battles === 0) {
        const emptyParty = !w.save.party.some(Boolean);
        return h(
          'div',
          {},
          h('div', { class: 'big' }, '💤'),
          h('h2', {}, '다녀오셨어요!'),
          h('p', { class: 'sub' }, !hab.slots.length ? `${hab.name}에서 쉬었어요. 지도에서 사냥할 곳을 선택하세요.` : emptyParty ? '파티가 비어 있어 사냥하지 못했어요.' : `${hab.name}에서 사냥 중이에요. 자리를 비운 동안 끝난 전투가 없어요.`),
          sightings,
          h('p', { class: 'note' }, `자리 비움 ${hm(r.awayMs)} · 반영 ${hm(r.elapsedMs)}`),
          emptyParty
            ? h('button', { class: 'cta', onclick: () => (close(), onParty()) }, '파티 편성')
            : h('button', { class: 'cta', onclick: close }, '필드로 돌아가기'),
        );
      }
      // 지나간 환경 띠
      const segs: HTMLElement[] = [];
      const n0 = environmentAt(w.save.worldStartedAt, startedAt).n;
      const n1 = environmentAt(w.save.worldStartedAt, startedAt + r.elapsedMs - 1).n;
      for (let n = n0; n <= n1; n++) {
        const t = B.TIME_CYCLE[n % 4] as TimeOfDay;
        const wt = B.WEATHER_CYCLE[n % 3] as Weather;
        segs.push(h('i', { class: wt === 'rain' ? 'rain-pat' : '', style: `background:${TIME_COLOR[t]}` }));
      }
      const caught = h('div', { class: 'caught' });
      const sorted = Object.entries(r.captured).sort((a, b) => b[1] - a[1]);
      for (const [id, n] of sorted.slice(0, r.starUps.length ? 3 : 4)) {
        const sp = px.species.get(id);
        if (!sp) continue;
        caught.append(
          h('div', {}, r.newSpecies.includes(id) ? h('span', { class: 'new' }, 'NEW') : null, portrait(sp), h('span', {}, name(id)), h('b', {}, `×${fmt(n)}`)),
        );
      }
      if (r.starUps.length)
        caught.append(h('div', {}, h('span', { style: 'height:36px;display:grid;place-items:center;font-size:18px;color:var(--accent)' }, '★'), '별 상승', h('b', {}, `${r.starUps.length}종`)));
      const loot = Object.entries(r.itemDrops).map(([id, count]) => `${px.items.get(id)?.name ?? id} ×${fmt(count)}`);
      const gate = r.stageTo % 10 === 0 && w.save.stageCaptures >= B.STAGE_CAPTURES && !w.save.bosses[zoneOf(px, r.stageTo).bossId].caught;
      const pct = r.capped ? (r.elapsedMs / r.awayMs) * 100 : 100;
      return h(
        'div',
        {},
        h('div', { class: 'big' }, '💤'),
        h('h2', {}, '다녀오셨어요!'),
        h('p', { class: 'sub' }, `자리를 비운 ${hm(r.awayMs)} 동안 ${hab.name}에서 진행한 자동 사냥 결과예요.`),
        h('div', { class: 'capbar' }, h('i', { style: `width:${pct}%` }), r.capped ? h('u', { style: `width:${100 - pct}%` }) : null),
        h(
          'div',
          { class: 'caplbl' },
          h('span', {}, `보상 ${hm(r.elapsedMs)}`),
          h('span', {}, r.capped ? `초과 ${hm(r.awayMs - r.elapsedMs)} 제외` : `상한 ${hm(B.OFFLINE_CAP_MS)}`),
        ),
        r.capped ? h('div', { class: 'callout' }, `방치 보상은 최대 ${hm(B.OFFLINE_CAP_MS)}까지 쌓여요. 하루 한 번 들러 주세요!`) : null,
        h('div', { class: 'envrun', title: `지나간 환경 ${segs.length}구간` }, ...segs),
        h(
          'div',
          { class: 'legend' },
          ...(['morning', 'day', 'evening', 'night'] as TimeOfDay[]).map((t) => h('span', { style: `--c:${TIME_COLOR[t]}` }, TIME_WORD[t])),
          h('span', {}, `· 환경 ${segs.length}구간`),
        ),
        h(
          'div',
          { class: 'stats' },
          h('div', { class: 'stat' }, h('b', {}, fmt(r.battles)), h('span', {}, '전투')),
          h('div', { class: 'stat' }, h('b', {}, fmt(captures)), h('span', {}, `포획 · 도망 ${fmt(r.fled)}`)),
          h('div', { class: 'stat coin' }, h('b', {}, `+${fmt(r.coins)}`), h('span', {}, '코인')),
        ),
        h(
          'div',
          { class: 'stats one' },
          h(
            'div',
            { class: 'stat' },
            h('b', {}, r.stageFrom === r.stageTo ? `단계 ${r.stageTo}` : `단계 ${r.stageFrom} → ${r.stageTo}`),
            h('span', {}, gate ? `${r.stageTo}단계 보스 앞에서 대기 중 · 일반 포획만 계속했어요` : '진행'),
          ),
        ),
        caught, sightings,
        loot.length ? h('p', { class: 'note' }, `획득한 물건 · ${loot.join(', ')}`) : null,
        h('p', { class: 'note', style: 'margin:-4px 0 10px' }, '보상을 기록하려면 필드로 돌아가 저장하세요.'),
        h('button', { class: 'cta', onclick: close }, '필드로 돌아가기'),
      );
    },
    { dismissable: false, label: '방치 보상' },
  );
}

export function bossResultModal(ctl: Controller, bossId: string, caught: boolean): void {
  const w = ctl.world;
  const s = w.save;
  const z = w.px.zones.find((x) => x.bossId === bossId);
  if (!z) return;
  const sp = w.px.species.get(z.bossSpeciesId);
  const rec = s.bosses[z.bossId];
  const item = w.px.items.get(z.bossItemId);
  showModal(
    (close) =>
      caught
        ? h(
            'div',
            {},
            sp ? portrait(sp) : null,
            h('h2', {}, '보스 포획!'),
            h('p', { class: 'sub' }, `${sp?.name ?? ''}가 파티에 합류할 수 있어요 · 별 +1`),
            h(
              'div',
              { class: 'stats' },
              h('div', { class: 'stat' }, h('b', {}, `${s.stage}`), h('span', {}, '다음 단계')),
              h('div', { class: 'stat' }, h('b', {}, ITEM_ICON[z.bossItemId] ?? '🎁'), h('span', {}, item?.name ?? '보상')),
              h('div', { class: 'stat' }, h('b', {}, `${knownSpeciesIds(s).size}`), h('span', {}, '발견한 종')),
            ),
            bossId === 'b1' ? h('div', { class: 'callout' }, '이제 기술을 자동으로 쓸 수 있어요 — 강화 탭에서 켜고 끌 수 있어요.') : null,
            bossId === 'b1' || bossId === 'b2' ? h('div', { class: 'callout info' }, '강화 탭에서 더 좋은 볼을 살 수 있어요.') : null,
            h('div', { class: 'callout info' }, bossId === 'b3'
              ? `${w.px.locations.get(leagueId)!.name}에 도착하면 여정이 완료돼요.`
              : '저장 버튼을 눌러 진행을 지켜 주세요.'),
            h('button', { class: 'cta', onclick: () => {
              close();
              if (bossId === 'b3') showTravel(ctl, leagueId);
            } }, bossId === 'b3' ? `${w.px.locations.get(leagueId)!.name} 가는 길` : '필드로 돌아가기'),
          )
        : h(
            'div',
            {},
            h('h2', {}, '보스가 버텼어요'),
            h('p', { class: 'sub' }, `남은 HP는 그대로 이어져요. ${Math.round(B.BOSS_COOLDOWN_MS / 60000)}분 뒤 다시 도전할 수 있어요.`),
            h('div', { class: 'capbar', style: 'margin-bottom:4px' }, h('i', { style: `width:${Math.max(0, ((rec.hpLeft ?? 0) / bossMaxHp(z.stages[1])) * 100)}%;background:linear-gradient(90deg,#ff8a7a,#d8392c)` })),
            h('div', { class: 'caplbl' }, h('span', {}, `남은 HP ${fmt(rec.hpLeft ?? 0)}`), h('span', {}, `재도전 ${Math.round(B.BOSS_COOLDOWN_MS / 60000)}분 뒤`)),
            h('div', { class: 'callout' }, bossHint(ctl, z.bossSpeciesId)),
            h('button', { class: 'cta', onclick: close }, '필드로'),
          ),
    { label: '보스 결과' },
  );
}

function bossHint(ctl: Controller, speciesId: string): string {
  const sp = ctl.world.px.species.get(speciesId);
  const weak: Record<string, string> = { electric: '땅', normal: '격투', rock: '격투·땅' };
  const t = sp?.types[0] ?? 'normal';
  return `${sp?.name ?? '보스'}는 ${weak[t] ?? '상성이 좋은'} 타입 공격에 약해요. 레벨업하거나 편성을 바꿔 보세요.`;
}

export function completeModal(ctl: Controller): void {
  const s = ctl.world.save;
  showModal(
    (close) =>
      h(
        'div',
        {},
        h('div', { class: 'big' }, '🏆'),
        h('h2', {}, `${ctl.world.px.locations.get(leagueId)!.name} 도착!`),
        h('p', { class: 'sub' }, '세 보스를 모두 포획하고 여정을 마쳤어요.'),
        h(
          'div',
          { class: 'stats' },
          h('div', { class: 'stat' }, h('b', {}, hm(s.stats.playMs)), h('span', {}, '플레이')),
          h('div', { class: 'stat' }, h('b', {}, fmt(s.stats.captures)), h('span', {}, '포획')),
          h('div', { class: 'stat' }, h('b', {}, `${knownSpeciesIds(s).size}/${journeyDex(ctl.world).length}`), h('span', {}, '발견한 종')),
        ),
        h('button', { class: 'cta', onclick: () => copyMetrics(ctl) }, '지표 복사'),
        h('button', { class: 'ghost', onclick: close }, '여행 계속하기'),
      ),
    { label: '여정 완료' },
  );
}

export async function copyMetrics(ctl: Controller): Promise<void> {
  const s = ctl.world.save;
  const data = { ...s.stats, stage: s.stage, dex: s.dex.length, userAgent: navigator.userAgent, at: new Date().toISOString() };
  try {
    await navigator.clipboard.writeText(JSON.stringify(data, null, 2));
    toast('지표를 복사했어요');
  } catch {
    toast('복사하지 못했어요', 'err');
  }
}

export interface SettingsHooks {
  onSave(): void;
  onLogin(user: User): void;
  onLogout(): void;
  onReset(): void;
}

export function loginModal(onUser: (u: User) => void): void {
  showModal(
    (close) => {
      const slot = h('div', { class: 'gbtn' }, '불러오는 중…');
      void renderGoogleButton(
        slot,
        (u) => {
          close();
          onUser(u);
        },
        (msg) => toast(msg, 'err'),
      );
      return h(
        'div',
        {},
        h('h2', {}, '계정으로 저장하기'),
        h('p', { class: 'sub' }, '구글로 로그인하면 저장한 진행을 다른 기기에서도 이어서 할 수 있어요. 이름·이메일·프로필 사진만 받아요.'),
        slot,
        devLoginAvailable
          ? h(
              'button',
              {
                class: 'ghost',
                onclick: () =>
                  void devLogin('테스터')
                    .then((u) => (close(), onUser(u)))
                    .catch(() => toast('목 서버가 꺼져 있어요(npm run mock-api)', 'err')),
              },
              '개발용 로그인(목 서버)',
            )
          : null,
        h('button', { class: 'ghost', onclick: close }, '나중에'),
      );
    },
    { label: '로그인' },
  );
}

export function settingsModal(ctl: Controller, ss: Session, hooks: SettingsHooks): void {
  showModal(
    (close) => {
      const now = Date.now();
      const saved = ss.lastSavedAt ? `마지막 저장 ${ago(now - ss.lastSavedAt)}` : '아직 저장하지 않았어요';
      const account = ss.user
        ? h(
            'div',
            { class: 'settings-row' },
            h('div', {}, ss.user.displayName, h('small', {}, `${ss.user.email ?? ''} · 계정에 저장`)),
            h('button', { class: 'btn', onclick: () => (close(), hooks.onLogout()) }, '로그아웃'),
          )
        : h(
            'div',
            { class: 'settings-row' },
            h('div', {}, '게스트', h('small', {}, googleLoginAvailable ? '로그인하면 다른 기기에서도 이어서 해요' : '이 기기에만 저장돼요')),
            googleLoginAvailable || devLoginAvailable
              ? h('button', { class: 'btn primary', onclick: () => (close(), loginModal(hooks.onLogin)) }, '로그인')
              : h('span', { class: 'note' }, '로그인 미설정'),
          );
      return h(
        'div',
        {},
        h('h2', {}, '설정'),
        h('p', { class: 'sub' }, `${ss.store.kind === 'cloud' ? '☁️ 계정' : '💾 이 기기'} · ${saved}`),
        account,
        h(
          'div',
          { class: 'settings-row' },
          h('div', {}, '지금 저장', h('small', {}, '진행은 저장 버튼을 눌러야 저장돼요(Ctrl+S)')),
          h('button', { class: 'btn primary', disabled: ctl.isBoss, onclick: () => (close(), hooks.onSave()) }, '저장'),
        ),
        h(
          'div',
          { class: 'settings-row' },
          h('div', {}, '방치 보상', h('small', {}, `마지막 저장부터 최대 ${hm(B.OFFLINE_CAP_MS)} · 자동 사냥 효율 100% · 희귀종 포획과 물건 획득 가능`)),
        ),
        h(
          'div',
          { class: 'settings-row' },
          h('div', {}, '지표 복사', h('small', {}, '포획·도망·플레이 시간·기기 정보')),
          h('button', { class: 'btn', onclick: () => copyMetrics(ctl) }, '복사'),
        ),
        h(
          'div',
          { class: 'settings-row' },
          h('div', {}, '세이브 초기화', h('small', {}, '처음부터 다시 시작해요')),
          h('button', { class: 'btn danger', onclick: () => (close(), confirmReset(hooks.onReset)) }, '초기화'),
        ),
        h('button', { class: 'ghost', onclick: close }, '닫기'),
      );
    },
    { label: '설정' },
  );
}

function confirmReset(onReset: () => void): void {
  showModal(
    (close) =>
      h(
        'div',
        {},
        h('h2', {}, '정말 처음부터 할까요?'),
        h('p', { class: 'sub' }, '저장된 진행과 도감이 모두 사라지고 되돌릴 수 없어요.'),
        h('button', { class: 'cta', style: 'background:var(--danger);color:#fff', onclick: () => (close(), onReset()) }, '초기화'),
        h('button', { class: 'ghost', onclick: close }, '취소'),
      ),
    { label: '초기화 확인' },
  );
}

export function confirmDiscard(title: string, body: string, ok: string, onOk: () => void): void {
  showModal(
    (close) =>
      h(
        'div',
        {},
        h('h2', {}, title),
        h('p', { class: 'sub' }, body),
        h('button', { class: 'cta', onclick: () => (close(), onOk()) }, ok),
        h('button', { class: 'ghost', onclick: close }, '취소'),
      ),
    { label: title },
  );
}

function summary(s: SaveData, px: Controller['world']['px'], when: string): HTMLElement[] {
  return [
    h('b', {}, `단계 ${s.stage} · 발견 ${knownSpeciesIds(s).size}종`),
    h('span', {}, `${px.locations.get(s.locationId)?.name ?? habitatOf(px, s.stage).name} · ${fmt(s.coins)} 코인`),
    h('span', {}, when),
  ];
}

/** 로그인 직후 이 기기 진행과 계정 진행 중 하나를 고른다. */
export function chooseSaveModal(ctl: Controller, cloud: StoredSave, onCloud: () => void, onLocal: () => void): void {
  const local = ctl.snapshot();
  showModal(
    (close) =>
      h(
        'div',
        {},
        h('h2', {}, '어느 진행으로 할까요?'),
        h('p', { class: 'sub' }, '이 계정에 저장된 진행이 있어요. 하나를 고르면 다른 쪽은 다음 저장 때 덮어써져요.'),
        h(
          'div',
          { class: 'compare' },
          h('button', { onclick: () => (close(), onCloud()) }, h('span', {}, '☁️ 계정'), ...summary(cloud.save, ctl.world.px, `저장 ${ago(Date.now() - cloud.savedAt)}`)),
          h('button', { onclick: () => (close(), onLocal()) }, h('span', {}, '📱 지금 이 기기'), ...summary(local, ctl.world.px, '플레이 중')),
        ),
      ),
    { dismissable: false, label: '진행 선택' },
  );
}

export function conflictModal(
  ctl: Controller, current: StoredSave, onOverwrite: () => void, onLoad: () => void,
  kind: SaveStore['kind'] = 'cloud',
): void {
  const local = kind === 'local';
  showModal(
    (close) =>
      h(
        'div',
        {},
        h('h2', {}, local ? '다른 탭에서 저장했어요' : '다른 기기에서 저장했어요'),
        h('p', { class: 'sub' }, local ? '이 기기에 더 최근 저장이 있어요. 어느 쪽을 남길까요?' : '계정에 더 최근 저장이 있어요. 어느 쪽을 남길까요?'),
        h(
          'div',
          { class: 'compare' },
          h('button', { onclick: () => (close(), onLoad()) }, h('span', {}, local ? '다른 탭의 저장 불러오기' : '☁️ 계정 진행 불러오기'), ...summary(current.save, ctl.world.px, `저장 ${ago(Date.now() - current.savedAt)}`)),
          h('button', { onclick: () => (close(), onOverwrite()) }, h('span', {}, local ? '현재 탭의 진행으로 덮어쓰기' : '📱 이 기기로 덮어쓰기'), ...summary(ctl.snapshot(), ctl.world.px, '플레이 중')),
        ),
        h('button', { class: 'ghost', onclick: close }, '취소'),
      ),
    { label: '저장 충돌' },
  );
}
