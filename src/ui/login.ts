import { devLogin, devLoginAvailable, googleLoginAvailable, renderGoogleButton, type User } from '../net/auth';
import { h } from './dom';
import { showModal } from './modal';
import './login.css';

export function loginModal(onUser: (user: User) => void, root?: HTMLElement): void {
  let pending = false;
  showModal((close) => {
    const status = h('p', { class: 'login-status', role: 'status' });
    const slot = h('div', { class: 'gbtn' }, '불러오는 중…');
    const actions = h('div', { class: 'login-actions' },
      googleLoginAvailable ? slot : null,
      devLoginAvailable ? h('button', { class: 'login-dev', onclick: () => {
        if (beginSignIn()) void devLogin('테스터').then(finish, () => showError('개발 서버에 연결할 수 없어요.'));
      } }, '개발용 로그인(목 서버)') : null,
      h('button', { class: 'login-later', onclick: close }, '나중에'),
    );

    function beginSignIn(): boolean {
      if (pending) return false;
      pending = true;
      actions.inert = true;
      status.textContent = '로그인 중…';
      return true;
    }
    function finish(user: User): void {
      close();
      onUser(user);
    }
    function showError(message: string): void {
      pending = false;
      actions.inert = false;
      status.textContent = message;
    }
    if (googleLoginAvailable) void renderGoogleButton(slot, finish, showError, beginSignIn);
    return h('div', { class: 'login-panel' },
      h('h2', {}, h('img', { src: '/oak/ball.png', width: 32, height: 32, alt: '' }), '계정으로 로그인'),
      h('p', { class: 'login-intro' }, '다른 기기에서도 저장한 모험을 이어가세요.'),
      actions, status,
      googleLoginAvailable ? h('p', { class: 'login-privacy' }, 'Google에서 이름, 이메일, 프로필 사진만 받아요.') : null,
    );
  }, { root, label: '로그인', get dismissable() { return !pending; } });
}
