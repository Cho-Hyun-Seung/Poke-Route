import Phaser from 'phaser';
import { Controller } from './app/controller';
import type { Session, SaveOutcome } from './app/session';
import { LAYOUT, RENDER_SCALE } from './config/layout';
import { BALANCE } from './config/balance';
import { bossLocation, currentLocation } from './core/journey';
import type { GameEvent, OfflineReport, Pack } from './core/types';
import type { User } from './net/auth';
import type { SpriteMeta } from './render/sprites';
import { BootScene } from './scenes/BootScene';
import { FieldScene } from './scenes/FieldScene';
import { $ } from './ui/dom';
import { Hud } from './ui/hud';
import { REASON } from './ui/labels';
import { closeModal, isModalOpen } from './ui/modal';
import {
  bossResultModal,
  chooseSaveModal,
  completeModal,
  confirmDiscard,
  conflictModal,
  loginModal,
  offlineModal,
  settingsModal,
} from './ui/modals';
import { Panel } from './ui/panel';
import { showPokemonDetail } from './ui/pokemonDetail';
import { PartyBar } from './ui/partyBar';
import { setPortraitMeta } from './ui/portraits';
import { Side } from './ui/side';
import { toast } from './ui/toast';
import { showTravel } from './ui/travel';

const SEEN_KEY = 'wildroute_seen';
function seen(flag: string): boolean {
  try {
    const s = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '{}') as Record<string, boolean>;
    if (s[flag]) return true;
    s[flag] = true;
    localStorage.setItem(SEEN_KEY, JSON.stringify(s));
  } catch {
    /* 무시 */
  }
  return false;
}

async function loadMeta(): Promise<SpriteMeta | null> {
  try {
    const r = await fetch('/sprites/meta.json');
    return r.ok ? ((await r.json()) as SpriteMeta) : null;
  } catch {
    return null;
  }
}

// ---------- 화면 배율 (UI/UX 설계서 3·9장) ----------
let game: Phaser.Game | null = null;
function layout(): void {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const mode = W >= 1024 ? 'web' : W >= 768 ? 'tablet' : 'mobile';
  document.body.classList.remove('layout-mobile', 'layout-tablet', 'layout-web');
  document.body.classList.add(`layout-${mode}`);
  let zoom: number;
  if (mode === 'mobile') {
    const fit = Math.min(W / 360, H / 640);
    zoom = fit < 1 ? fit : Math.floor(fit);
  }
  else zoom = H >= 1280 && W >= 2240 ? 2 : 1;
  const app = $('app');
  app.style.setProperty('--zoom', String(zoom));
  app.style.setProperty('--app-h', `${Math.max(640, Math.floor(H / zoom))}px`);
  game?.scale.refresh();
}

export async function startGame(pack: Pack, session: Session, boot: Awaited<ReturnType<Session['boot']>>): Promise<void> {
  const msg = $('boot-msg');
  layout();
  window.addEventListener('resize', layout);
  const [meta] = await Promise.all([
    loadMeta(),
    document.fonts?.load('12px Galmuri11').catch(() => undefined),
    document.fonts?.load('10px Galmuri9').catch(() => undefined),
  ]);
  setPortraitMeta(meta);

  const chooseStarter = async () => {
    const { chooseOakStarter } = await import('./ui/oakIntro');
    return chooseOakStarter(pack);
  };
  const stored = boot.stored;
  const starter = stored ? null : await chooseStarter();
  const ctl = new Controller(pack, starter, (Date.now() >>> 0) ^ 0x5eed);
  $('stage').hidden = false;
  let bootReport: OfflineReport | null = null;
  let bootStart = 0;
  if (stored) {
    bootStart = stored.save.lastSeen;
    msg.textContent = '방치 중 진행을 계산하는 중…';
    bootReport = await ctl.replaceWorld(stored.save);
  }

  // ---------- UI ----------
  let switchingAdventure = false;
  const changeAdventure = async (change: () => Promise<void>): Promise<void> => {
    if (switchingAdventure || session.saving || ctl.catchingUp) return;
    switchingAdventure = true;
    $('stage').inert = true;
    game?.scene.pause('field');
    try {
      await change();
    } catch {
      toast('진행을 전환할 수 없어요. 다시 시도해 주세요.', 'err');
    } finally {
      switchingAdventure = false;
      $('stage').inert = false;
      game?.scene.resume('field');
      if (document.hidden) ctl.hide();
      else onVisible();
    }
  };
  const doSave = async (): Promise<void> => {
    if (switchingAdventure) return;
    const r: SaveOutcome = await session.save(ctl);
    if (r.ok) {
      hud.flashSaved();
      toast(session.store.kind === 'cloud' ? '계정에 저장했어요' : '이 기기에 저장했어요');
      return;
    }
    switch (r.reason) {
      case 'boss':
        toast('보스전 중에는 저장할 수 없어요', 'err');
        break;
      case 'busy':
        break;
      case 'network':
        toast('저장하지 못했어요. 연결을 확인해 주세요', 'err');
        break;
      case 'auth':
        toast('로그인이 만료됐어요. 다시 로그인해 주세요', 'err');
        loginModal(onLogin);
        break;
      case 'quota':
        toast('이 기기에 저장할 공간이 부족해요', 'err');
        break;
      case 'conflict':
        conflictModal(
          ctl,
          r.current,
          () => {
            void session.overwrite(ctl, r.current).then((o) => {
              if (o.ok) {
                hud.flashSaved();
                toast('이 기기 진행으로 덮어썼어요');
              } else toast('저장하지 못했어요', 'err');
            });
          },
          () => {
            const start = r.current.save.lastSeen;
            void session.useStored(ctl, r.current).then((rep) => afterWorldReplaced(rep, start));
          },
          session.store.kind,
        );
        break;
      default:
        toast('서버가 저장을 받지 않았어요', 'err');
    }
  };

  const onLogin = (u: User): void => {
    void session
      .afterLogin(u)
      .then(({ cloud }) => {
        toast(`${u.displayName}님, 반가워요`);
        if (cloud) {
          chooseSaveModal(
            ctl,
            cloud,
            () => {
              const start = cloud.save.lastSeen;
              void session.useStored(ctl, cloud).then((rep) => afterWorldReplaced(rep, start));
            },
            () => toast('저장 버튼을 누르면 이 진행이 계정에 저장돼요'),
          );
        } else toast('저장 버튼을 누르면 계정에 보관돼요');
      })
      .catch(() => toast('계정 저장을 불러오지 못했어요', 'err'));
  };

  const onLogout = (): void => {
    const go = () => void changeAdventure(async () => {
      const rep = await session.logout(ctl, chooseStarter);
      toast('로그아웃했어요. 이제 이 기기에 저장해요');
      afterWorldReplaced(rep, 0);
    });
    if (session.isDirty(ctl))
      confirmDiscard('로그아웃할까요?', '저장하지 않은 진행은 사라지고, 이 기기의 게스트 진행을 불러와요.', '로그아웃', go);
    else go();
  };

  const onBoss = (): void => {
    const r = ctl.command({ type: 'challengeBoss' });
    if (!r.ok) toast(REASON[r.reason] ?? '지금은 도전할 수 없어요', 'err');
    else panel.setExpanded(false);
  };

  const onTravel = (toBoss = false): void => showTravel(ctl, toBoss ? bossLocation(ctl.world).id : undefined);
  const hud = new Hud(ctl, session, {
    onTravel,
    onSave: () => void doSave(),
    onSettings: () =>
      settingsModal(ctl, session, {
        onSave: () => void doSave(),
        onLogin,
        onLogout,
        onReset: () => void changeAdventure(async () => {
          await session.resetSave(ctl, await chooseStarter());
          afterWorldReplaced(null, 0);
          toast('첫 파트너와 새로 시작했어요');
        }),
      }),
    onBoss,
  });
  const panel = new Panel(ctl);
  const party = new PartyBar(ctl, () => panel.select('party'));
  const side = new Side(ctl, session, { onLogin: () => loginModal(onLogin), onLogout });

  function afterWorldReplaced(rep: OfflineReport | null, start: number): void {
    panel.render(true);
    if (rep && rep.awayMs >= BALANCE.CATCHUP_LIMIT_MS) {
      game?.events.emit('zz');
      setTimeout(() => offlineModal(ctl, rep, start || ctl.world.save.lastSeen - rep.awayMs, () => panel.select('party')), 900);
    }
  }

  // ---------- 코어 이벤트 → UI ----------
  const nameOf = (id: string) => ctl.world.px.species.get(id)?.name ?? id;
  ctl.on((events: GameEvent[]) => {
    side.onEvents(events);
    let bossItem = false;
    for (const e of events) {
      switch (e.t) {
        case 'captureEnd':
          if (e.success && e.isNew) toast(`${nameOf(e.speciesId)} 첫 포획!`);
          break;
        case 'starUp':
          toast(`${nameOf(e.speciesId)} 별 ${e.stars}개! 레벨 상한 ${e.stars * 10}`);
          break;
        case 'itemDrop':
          if (!bossItem) toast(`물건 획득: ${ctl.world.px.items.get(e.itemId)?.name ?? e.itemId}`);
          break;
        case 'stageUp':
          toast(`단계 ${e.stage} 도달`);
          if (!seen('idleHint')) setTimeout(() => toast('닫기 전에 저장하면 최대 24시간 동안 같은 속도로 사냥해요.'), 2200);
          break;
        case 'habitatChange':
          hud.render();
          if (!isModalOpen()) toast(`도착 · ${currentLocation(ctl.world).name}`);
          break;
        case 'bossStart':
          bossItem = false;
          break;
        case 'bossEnd':
          bossItem = true;
          setTimeout(() => bossResultModal(ctl, e.bossId, e.caught), 700);
          break;
        case 'complete':
          completeModal(ctl);
          break;
        default:
          break;
      }
    }
    panel.render();
  });

  // 숨기는 동안 중단한 필드 하나를 이어서 정산한다. 페이지 복원·가시성 이벤트는 중복될 수 있다.
  const onHidden = () => { if (!switchingAdventure) ctl.hide(); };
  const onVisible = () => {
    if (!document.hidden && !switchingAdventure) {
      void ctl.show().then((rep) => {
        if (rep) afterWorldReplaced(rep, ctl.world.save.lastSeen - rep.awayMs);
      });
    }
  };
  document.addEventListener('visibilitychange', () => (document.hidden ? onHidden() : onVisible()));
  window.addEventListener('pagehide', onHidden);
  window.addEventListener('pageshow', onVisible);
  if (document.hidden) onHidden();

  // ---------- Phaser ----------
  msg.textContent = '필드 준비 중…';
  const reg = { pack, spriteMeta: meta, controller: ctl };
  await new Promise<void>((resolve) => {
    game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: 'phaser',
      width: LAYOUT.FIELD.w * RENDER_SCALE,
      height: LAYOUT.FIELD.h * RENDER_SCALE,
      backgroundColor: '#1b1b1f',
      pixelArt: true,
      roundPixels: true,
      antialias: false,
      scale: { mode: Phaser.Scale.NONE },
      fps: { target: 60 },
      banner: false,
      callbacks: {
        preBoot: (g) => {
          for (const [k, v] of Object.entries(reg)) g.registry.set(k, v);
        },
      },
      scene: [BootScene, FieldScene],
    });
    game.events.once('fieldReady', () => resolve());
  });
  game?.events.on('fieldTap', (r: ReturnType<Controller['tapAt']>) => {
    if (!r) return;
    if (r.kind === 'ally' && r.ok) showPokemonDetail(ctl, r.speciesId);
    if (r.kind === 'capture' && r.ok) toast('나이스 타이밍! 포획률 +10%');
    if (r.kind === 'focus' && r.ok) {
      toast(`집중 공격 · ${nameOf(r.speciesId)}`);
      hud.setTapHintSeen(true);
      seen('tapHint');
    }
  });
  $('stage').inert = false;
  $('boot').remove();
  layout();

  try {
    hud.setTapHintSeen(!!JSON.parse(localStorage.getItem(SEEN_KEY) ?? '{}').tapHint);
  } catch {
    hud.setTapHintSeen(false);
  }

  if (boot.corrupt) toast(stored ? '복구한 저장 기록으로 이어갑니다' : '저장을 불러오지 못해 새로 시작했어요', 'err');
  if (boot.cloudFailed) toast('서버에 연결할 수 없어 이 기기 저장으로 시작했어요', 'err');
  afterWorldReplaced(bootReport, bootStart);

  // ---------- 주기 렌더 ----------
  const renderFast = () => {
    hud.render();
    party.render();
    if (document.body.classList.contains('layout-web')) side.render();
  };
  session.on(() => {
    hud.render();
    side.render();
  });
  setInterval(renderFast, 100);
  setInterval(() => panel.render(), 400);
  renderFast();
  panel.render(true);
  $('hud').querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true });

  window.addEventListener('beforeunload', (e) => {
    if (!switchingAdventure && session.isDirty(ctl)) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  // ---------- 키보드 ----------
  window.addEventListener('keydown', (e) => {
    if (switchingAdventure) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') e.preventDefault();
      return;
    }
    const target = e.target as HTMLElement | null;
    if (target && /^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName)) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      void doSave();
      return;
    }
    if (isModalOpen()) {
      if (e.key === 'Escape') closeModal();
      return;
    }
    if (e.key === 'Escape') panel.setExpanded(false);
    else if (e.key === '1' || e.key === '2' || e.key === '3') party.use((Number(e.key) - 1) as 0 | 1 | 2);
    else if (e.key.toLowerCase() === 'b') onBoss();
    else if (e.key.toLowerCase() === 'm' && !ctl.isBoss) onTravel();
  });

}
