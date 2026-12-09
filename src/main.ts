import Phaser from 'phaser';
import { Controller } from './app/controller';
import type { Session, SaveOutcome } from './app/session';
import { LAYOUT, RENDER_SCALE } from './config/layout';
import { BALANCE } from './config/balance';
import { moveUnlock } from './core/moveset';
import { getMove, getSpecies } from './core/pack';
import { bossLocation, currentLocation } from './core/journey';
import type { GameEvent, OfflineReport, Pack } from './core/types';
import { ApiError } from './net/api';
import type { User } from './net/auth';
import type { StoredSave } from './net/saveStore';
import type { SpriteMeta } from './render/sprites';
import { BootScene } from './scenes/BootScene';
import { FieldScene } from './scenes/FieldScene';
import { $ } from './ui/dom';
import { Hud } from './ui/hud';
import { REASON } from './ui/labels';
import { closeModal, isModalOpen } from './ui/modal';
import { loginModal } from './ui/login';
import {
  bossResultModal,
  chooseAccountStart,
  chooseSaveModal,
  completeModal,
  confirmDiscard,
  conflictModal,
  offlineModal,
  settingsModal,
} from './ui/modals';
import { Panel } from './ui/panel';
import { showPokemonDetail } from './ui/pokemonDetail';
import { PartyBar } from './ui/partyBar';
import { setPortraitMeta } from './ui/portraits';
import { Side } from './ui/side';
import { toast } from './ui/toast';
import { offlineResearchReward, researchReward } from './ui/researchReward';
import { confirmGym, gymResult } from './ui/gym';
import { showTravel } from './ui/travel';

const SEEN_KEY = 'wildroute_seen';
const LOGOUT_UNCONFIRMED = '서버에서 로그아웃을 확인하지 못했어요. 다시 시도해 주세요.';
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
  async function duringTitle<T>(choose: () => Promise<T>): Promise<T> {
    const title = document.getElementById('boot');
    if (!title) return choose();
    const previous = title.style.visibility, inert = $('stage').inert;
    title.style.visibility = 'hidden';
    $('stage').inert = false;
    try { return await choose(); }
    finally { title.style.visibility = previous; $('stage').inert = inert; }
  }
  async function keepGuest(): Promise<boolean> {
    try {
      await session.keepGuest(ctl);
      return true;
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      toast(LOGOUT_UNCONFIRMED, 'err');
      return false;
    }
  }
  async function chooseExisting(cloud: StoredSave, guest?: ReturnType<Controller['snapshot']>) {
    do {
      const useCloud = await duringTitle(() => new Promise<boolean>((resolve) => {
        chooseSaveModal(ctl, cloud, () => resolve(true), () => resolve(false), guest);
      }));
      if (useCloud) return session.useStored(ctl, cloud);
    } while (!await keepGuest());
    return null;
  }
  async function startWithGuest(guestSave: () => ReturnType<Controller['snapshot']>): Promise<OfflineReport | null> {
    let blockImport: 'used' | 'invalid' | undefined = session.canImportGuest ? undefined : 'used';
    for (;;) {
      const choice = await duringTitle(() => chooseAccountStart(blockImport));
      if (choice === 'guest') {
        if (await keepGuest()) return null;
        continue;
      }
      const result = await session.startAccount(ctl, choice === 'import' ? guestSave() : await chooseStarter());
      if (result.ok) return result.state.report ?? null;
      if (choice === 'import' && (result.reason === 'import_unavailable' || result.reason === 'invalid')) {
        blockImport = result.reason === 'invalid' ? 'invalid' : 'used';
        continue;
      }
      if (result.reason === 'conflict') return chooseExisting(result.current, guestSave());
      throw new Error('계정 모험을 시작하지 못했어요');
    }
  }
  if (session.user && stored?.gameId) {
    bootStart = stored.save.lastSeen;
    msg.textContent = '계정에서 방치 진행을 확인하는 중…';
    bootReport = await session.useStored(ctl, stored);
  } else if (session.user && stored) {
    bootStart = stored.save.lastSeen;
    bootReport = await startWithGuest(() => stored.save);
    if (!session.user) bootReport = await ctl.replaceWorld(stored.save);
  } else if (session.user && starter) {
    const result = await session.startAccount(ctl, starter);
    if (!result.ok && result.reason === 'conflict') bootReport = await chooseExisting(result.current);
    else if (!result.ok) throw new Error('계정 모험을 시작하지 못했어요');
  } else if (stored) {
    bootStart = stored.save.lastSeen;
    msg.textContent = '방치 중 진행을 계산하는 중…';
    bootReport = await ctl.replaceWorld(stored.save);
  }

  // ---------- UI ----------
  let switchingAdventure = false;
  let choosingAccountSave = false;
  let showingConflict = false;
  const canSave = () => !switchingAdventure && !choosingAccountSave && !showingConflict;
  const changeAdventure = async (change: () => Promise<void>): Promise<void> => {
    if (!canSave() || ctl.catchingUp) return;
    switchingAdventure = true;
    $('stage').inert = true;
    game?.scene.pause('field');
    const store = session.store;
    try {
      await session.waitForSave();
      if (session.store !== store) {
        toast('저장 중에 로그인이 만료됐어요. 계정을 다시 확인해 주세요.', 'err');
        return;
      }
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
  let lastAutoError: string | null = null;
  const showSaveResult = (r: SaveOutcome, automatic = false): void => {
    if (switchingAdventure || choosingAccountSave) return;
    if (r.ok) {
      lastAutoError = null;
      hud.flashSaved();
      if (!automatic) toast(session.store.kind === 'cloud' ? '계정에 저장했어요' : '이 기기에 저장했어요');
      return;
    }
    if (automatic && lastAutoError === r.reason) return;
    lastAutoError = automatic ? r.reason : null;
    switch (r.reason) {
      case 'boss':
        toast('보스전 중에는 저장할 수 없어요', 'err');
        break;
      case 'busy':
        break;
      case 'network':
        toast('저장하지 못했어요. 연결을 확인해 주세요', 'err');
        break;
      case 'rate_limited':
        toast(`저장 요청이 많아요. ${Math.ceil(r.retryAfterMs / 1000)}초 후 다시 저장할 수 있어요.`, 'err');
        break;
      case 'auth':
        toast('로그인이 만료됐어요. 다시 로그인해 주세요', 'err');
        loginModal(onLogin);
        break;
      case 'quota':
        toast('이 기기에 저장할 공간이 부족해요', 'err');
        break;
      case 'account_save_changed': {
        const message = r.cause === 'world_mismatch'
          ? '계정에 다른 모험이 저장되어 자동 저장을 멈췄어요.'
          : '계정 기록이 초기화되어 자동 저장을 멈췄어요.';
        toast(`${message} 게임을 다시 열어 계정 기록을 확인해 주세요.`, 'err');
        break;
      }
      case 'conflict':
        if (isModalOpen()) {
          toast('다른 저장 기록이 있어요. 저장 버튼을 눌러 이어갈 진행을 선택하세요.', 'err');
          break;
        }
        showingConflict = true;
        conflictModal(
          ctl,
          r.current,
          () => {
            void session.overwrite(ctl, r.current).then((result) => showSaveResult(result));
          },
          () => {
            const start = r.current.save.lastSeen;
            void changeAdventure(async () => afterWorldReplaced(await session.useStored(ctl, r.current), start));
          },
          session.store.kind,
          () => { showingConflict = false; },
        );
        break;
      default:
        toast('서버가 저장을 받지 않았어요', 'err');
    }
  };

  const doSave = async (): Promise<void> => {
    if (canSave()) showSaveResult(await session.save(ctl));
  };

  const onLogin = async (u: User): Promise<void> => {
    if (choosingAccountSave || switchingAdventure) return;
    choosingAccountSave = true;
    try {
      const { cloud } = await session.afterLogin(u);
      if (cloud) {
        afterWorldReplaced(await chooseExisting(cloud), cloud.save.lastSeen);
      } else {
        const start = ctl.world.save.lastSeen;
        const report = await startWithGuest(() => ctl.snapshot());
        afterWorldReplaced(report, start);
      }
      lastAutoError = null;
      toast(session.user ? `${u.displayName}님, 이제 계정에 저장해요.` : '이 기기에서 게스트로 계속해요.');
    } catch {
      if (session.user && !await keepGuest()) return;
      toast('계정 저장을 불러오지 못했어요', 'err');
    } finally {
      choosingAccountSave = false;
    }
  };

  const onLogout = (): void => {
    const go = () => void changeAdventure(async () => {
      let rep: OfflineReport | null;
      try {
        rep = await session.logout(ctl, chooseStarter);
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        toast(LOGOUT_UNCONFIRMED, 'err');
        return;
      }
      toast('로그아웃했어요. 이제 이 기기에 저장해요');
      afterWorldReplaced(rep, 0);
    });
    if (session.isDirty(ctl))
      confirmDiscard('로그아웃할까요?', '저장하지 않은 진행은 사라지고, 이 기기의 게스트 진행을 불러와요.', '로그아웃', go);
    else go();
  };

  const onBoss = async (): Promise<void> => {
    if (currentLocation(ctl.world).gym) {
      confirmGym(ctl, () => panel.select('party'), () => { panel.setExpanded(false); hud.render(); });
      return;
    }
    const r = await ctl.execute({ type: 'challengeBoss' });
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
        onReset: async () => {
          let outcome: SaveOutcome | undefined;
          await changeAdventure(async () => {
            outcome = await session.resetSave(ctl, await chooseStarter());
            if (outcome.ok) {
              afterWorldReplaced(null, 0);
              toast('첫 파트너와 새로 시작했어요');
            }
          });
          if (outcome && !outcome.ok) showSaveResult(outcome);
        },
      }),
    onBoss,
  });
  const panel = new Panel(ctl);
  const party = new PartyBar(ctl, () => panel.select('party'));
  const side = new Side(ctl, session, { onLogin: () => loginModal(onLogin), onLogout });

  function afterWorldReplaced(rep: OfflineReport | null, start: number): void {
    panel.render(true);
    if (rep?.shinyCaptures && (rep.awayMs < BALANCE.CATCHUP_LIMIT_MS || rep.gymResult)) {
      const caught = Object.entries(rep.shinyCaptures).map(([id, n]) => `${ctl.world.px.species.get(id)?.name ?? id} ×${n}`);
      toast(`자리 비운 동안 이로치 포획 · ${caught.join(', ')}`);
    }
    if (rep?.researchResults?.length && ctl.world.save.research && (rep.awayMs < BALANCE.CATCHUP_LIMIT_MS || rep.gymResult)) {
      toast(offlineResearchReward(rep.researchResults, ctl.world.save.research));
    }
    if (rep?.gymResult) {
      gymResult(ctl, rep.gymResult, () => panel.openBadgeCase());
      return;
    }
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
        case 'spawn':
          if (e.shinySpecies) toast(`이로치 ${nameOf(e.shinySpecies)} 등장! 쓰러뜨리면 반드시 잡을 수 있어요.`);
          break;
        case 'captureEnd':
          if (e.shiny && e.success) toast(`이로치 ${nameOf(e.speciesId)} 포획! · ${nameOf(e.companion ?? e.speciesId)} 상세에서 색상 선택`);
          else if (e.success && e.isNew) toast(`${nameOf(e.speciesId)} 첫 포획!`);
          break;
        case 'levelUp': {
          const px = ctl.world.px;
          const sp = getSpecies(px, e.speciesId);
          const learned = sp.moves.filter((id) => moveUnlock(sp, id) === e.level).map((id) => getMove(px, id).name);
          toast(`${sp.name} Lv.${e.level} 달성!${learned.length ? ` · ${learned.join(', ')} 습득` : ''}`);
          break;
        }
        case 'gift': {
          const places = [...ctl.world.px.locations.values()].filter((p) => p.giftEncounters?.requires === e.speciesId);
          toast(`Lv.${e.level} ${nameOf(e.speciesId)} 선물을 받았어요!${places.length ? ` 이제 ${places.map((p) => p.name).join(', ')}에서도 만날 수 있어요.` : ''}`);
          break;
        }
        case 'researchComplete':
          toast(researchReward(e.result));
          break;
        case 'itemDrop':
          if (!bossItem) toast(`물건 획득: ${ctl.world.px.items.get(e.itemId)?.name ?? e.itemId}`);
          break;
        case 'stageUp':
          toast(`단계 ${e.stage} 도달`);
          if (!seen('idleHint')) setTimeout(() => toast('마지막 저장부터 최대 24시간 동안 같은 속도로 사냥해요.'), 2200);
          break;
        case 'habitatChange':
          hud.render();
          if (!isModalOpen()) toast(`도착 · ${currentLocation(ctl.world).name}`);
          break;
        case 'gymEnd':
          gymResult(ctl, e, () => panel.openBadgeCase());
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
  session.onPlayIssue = (issue) => showSaveResult(issue);
  session.onRecoveredReport = (report) => afterWorldReplaced(report, ctl.world.save.lastSeen - report.awayMs);
  if (session.lastPlayIssue) showSaveResult(session.lastPlayIssue);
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
  const stopAutoSave = session.startAutoSave(ctl, () => !document.hidden && canSave(), (result) => showSaveResult(result, true));
  game?.events.once(Phaser.Core.Events.DESTROY, stopAutoSave);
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
      if (!e.repeat) void doSave();
      return;
    }
    if (isModalOpen()) {
      if (e.key === 'Escape') closeModal();
      return;
    }
    if (e.key === 'Escape') panel.setExpanded(false);
    else if (e.key.toLowerCase() === 'b') onBoss();
    else if (e.key.toLowerCase() === 'm' && !ctl.isBoss && !ctl.world.gym) onTravel();
  });

}
