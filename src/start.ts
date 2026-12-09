import './app/browserValidation';
import { registerSW } from 'virtual:pwa-register';
import './styles.css';
import './ui/title.css';
import { Session } from './app/session';
import { ApiError } from './net/api';
import { devLoginAvailable, googleLoginAvailable } from './net/auth';
import { LOCAL_KEY, type LoadResult } from './net/saveStore';
import { loadActivePack } from './packData';
import { $ } from './ui/dom';
import { loginModal } from './ui/login';
import { isModalOpen } from './ui/modal';
import { animateTitleWildlife } from './ui/titleWildlife';
import { paintTitleLight } from './ui/titleLight';
import { watchTitlePeriod } from './ui/titleTime';

const button = $('title-start') as HTMLButtonElement;
const login = $('title-login') as HTMLButtonElement;
const label = $('title-action');
const message = $('boot-msg');
const title = $('boot');
const titleArt = title.querySelector<HTMLImageElement>('.title-art')!;
// The installed offline bundle already contains the PNG.
const useTitlePng = () => { titleArt.src = '/title/route-landscape.png'; };
if (titleArt.complete && !titleArt.naturalWidth) useTitlePng();
else titleArt.addEventListener('error', useTitlePng, { once: true });
const light = title.querySelector<HTMLCanvasElement>('.title-light')!;
const wildlife = title.querySelector<HTMLCanvasElement>('.title-wildlife')!;
let stopWildlife: (() => void) | undefined;
const stopClock = watchTitlePeriod((period) => {
  stopWildlife?.();
  title.dataset.period = period.id;
  paintTitleLight(light, period.id);
  stopWildlife = animateTitleWildlife(wildlife, period.cast);
});

function showError(error: unknown): void {
  console.error(error);
  $('boot-progress').hidden = true;
  label.textContent = '다시 불러오기';
  message.textContent = '게임을 열지 못했어요. 다시 시도해 주세요.';
  button.disabled = false;
  button.onclick = () => location.reload();
}

async function openTitle(): Promise<void> {
  const pack = loadActivePack();
  const session = new Session();
  const preview = await session.boot();
  let record: LoadResult = preview;
  const readLatest = () => session.loadProgress().catch(() => record);

  function showRecord(latest: LoadResult): void {
    record = latest;
    const save = record.stored?.save;
    const placeId = save ? save.locationId : pack.journey.start;
    const place = pack.journey.locations.find((entry) => entry.id === placeId);
    label.textContent = save ? '이어하기' : '게임 시작';
    message.textContent = save
      ? [save.trainerName, place?.name, `단계 ${save.stage}`, `도감 ${save.dex.length}종`].filter(Boolean).join(' · ')
      : `${place!.name}에서 출발`;
  }

  const onStorage = (event: StorageEvent) => {
    if (session.store.kind === 'local' && (event.key === LOCAL_KEY || event.key === null)) {
      void readLatest().then((latest) => { if (!button.disabled) showRecord(latest); });
    }
  };
  const onEnter = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && event.target === document.body && !event.repeat && !isModalOpen()) {
      event.preventDefault();
      button.click();
    }
  };

  async function enterGame(load: () => Promise<LoadResult>, cloudFailed: boolean): Promise<void> {
    if (button.disabled || isModalOpen()) return;
    button.disabled = true;
    login.hidden = true;
    window.removeEventListener('storage', onStorage);
    label.textContent = '준비 중…';
    message.textContent = '저장 기록을 불러오고 있어요.';
    $('boot-progress').hidden = false;
    let latest: LoadResult;
    try {
      latest = await load();
    } catch (error) {
      $('boot-progress').hidden = true;
      const expired = error instanceof ApiError && error.status === 401;
      label.textContent = expired ? '다시 로그인' : '다시 불러오기';
      message.textContent = expired ? '로그인이 만료됐어요.' : '계정 저장을 불러오지 못했어요. 다시 시도해 주세요.';
      button.disabled = false;
      button.onclick = expired ? openLogin : () => void enterGame(load, cloudFailed);
      return;
    }
    stopClock();
    stopWildlife?.();
    window.removeEventListener('keydown', onEnter);
    message.textContent = '필드를 준비하고 있어요.';
    try {
      const { startGame } = await import('./main');
      await startGame(pack, session, { ...latest, cloudFailed });
    } catch (error) {
      showError(error);
    }
  }

  function openLogin(): void {
    if (isModalOpen()) return;
    loginModal((user) => void enterGame(() => session.loadAccountProgress(user), false), title);
  }

  showRecord(preview);
  button.disabled = false;
  button.onclick = () => void enterGame(readLatest, preview.cloudFailed);
  login.hidden = !!session.user || !(googleLoginAvailable || devLoginAvailable);
  login.onclick = openLogin;
  window.addEventListener('storage', onStorage);
  window.addEventListener('keydown', onEnter);
}

registerSW({ immediate: true });
void openTitle().catch(showError);
