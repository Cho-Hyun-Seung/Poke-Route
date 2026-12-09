import { api, ApiError } from './api';

export interface User {
  id: string;
  displayName: string;
  email: string | null;
  avatarUrl: string | null;
}

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '';
export const googleLoginAvailable = CLIENT_ID.length > 0;

interface GoogleId {
  accounts: {
    id: {
      initialize(o: {
        client_id: string;
        callback: (r: { credential: string }) => void;
        auto_select?: boolean;
        ux_mode?: 'popup' | 'redirect';
        use_fedcm_for_prompt?: boolean;
      }): void;
      renderButton(el: HTMLElement, o: Record<string, unknown>): void;
      disableAutoSelect(): void;
    };
  };
}
declare global {
  interface Window {
    google?: GoogleId;
  }
}

let gisPromise: Promise<GoogleId> | null = null;
function loadGis(): Promise<GoogleId> {
  gisPromise ??= new Promise<GoogleId>((resolve, reject) => {
    if (window.google) return resolve(window.google);
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => (window.google ? resolve(window.google) : reject(new Error('gis')));
    s.onerror = () => reject(new Error('gis'));
    document.head.append(s);
  }).catch((error: unknown) => {
    gisPromise = null;
    throw error;
  });
  return gisPromise;
}

export async function fetchMe(): Promise<User | null> {
  try {
    const r = await api<{ user: User }>('/auth/me');
    return r.user;
  } catch (e) {
    if (e instanceof ApiError && (e.status === 401 || e.status === 404 || e.status === 0)) return null;
    return null;
  }
}

/** 구글 버튼을 그린다. 로그인에 성공하면 onUser를 부른다. */
export async function renderGoogleButton(
  el: HTMLElement,
  onUser: (u: User) => void,
  onError: (msg: string) => void,
  beginSignIn: () => boolean,
): Promise<void> {
  if (!googleLoginAvailable) {
    el.textContent = '구글 로그인이 설정되지 않았어요(VITE_GOOGLE_CLIENT_ID).';
    return;
  }
  try {
    const g = await loadGis();
    if (!el.isConnected) return;
    g.accounts.id.initialize({
      client_id: CLIENT_ID,
      ux_mode: 'popup',
      use_fedcm_for_prompt: true,
      callback: (r) => {
        if (!el.isConnected || !beginSignIn()) return;
        api<{ user: User }>('/auth/google', { method: 'POST', json: { credential: r.credential } })
          .then((res) => onUser(res.user))
          .catch((e: unknown) =>
            onError(e instanceof ApiError && e.status === 0 ? '서버에 연결할 수 없어요' : '로그인에 실패했어요'),
          );
      },
    });
    el.textContent = '';
    g.accounts.id.renderButton(el, { theme: 'filled_black', size: 'large', shape: 'pill', text: 'signin_with', locale: 'ko' });
  } catch {
    el.textContent = '구글 로그인을 불러오지 못했어요. 연결을 확인한 뒤 로그인 창을 다시 열어 주세요.';
  }
}

/** 개발용: 목 서버(tools/mock-api.ts)의 /api/auth/dev로 로그인 */
export const devLoginAvailable = import.meta.env.DEV;
export async function devLogin(name: string): Promise<User> {
  const r = await api<{ user: User }>('/auth/dev', { method: 'POST', json: { name } });
  return r.user;
}

export async function logout(): Promise<void> {
  await api('/auth/logout', { method: 'POST' });
  try {
    window.google?.accounts.id.disableAutoSelect();
  } catch {
    // Google 자동 로그인 설정은 이미 완료한 서버 로그아웃에 영향을 주지 않는다.
  }
}
