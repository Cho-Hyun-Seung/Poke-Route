import grassPortrait from '../../assets/pokemon/gen-1/1.png';
import firePortrait from '../../assets/pokemon/gen-1/4.png';
import waterPortrait from '../../assets/pokemon/gen-1/7.png';
import { STARTER_IDS, TRAINER_NAME_MAX_LENGTH, type StarterId, type StarterSelection } from '../core/starters';
import type { Pack } from '../core/types';
import { h } from './dom';
import { typeIcons } from './typeIcons';
import './oakIntro.css';

const illustrations = {
  k001: { image: grassPortrait, line: '등에 난 씨앗을 보렴. 햇볕이 좋은 길이라면 이 아이가 먼저 나설 게다.' },
  k004: { image: firePortrait, line: '네가 다가오니 꼬리 끝의 불꽃이 활활 타는구나. 벌써 길을 나서고 싶은 모양이야.' },
  k007: { image: waterPortrait, line: '등껍질에서 고개를 쏙 내밀었구나. 방금 네 쪽으로 물을 뿜은 건 인사란다.' },
} satisfies Record<StarterId, { image: string; line: string }>;

function action(text: string, click: () => void, secondary = false): HTMLButtonElement {
  return h('button', { type: 'button', class: secondary ? 'oak-back' : 'oak-next', onclick: click }, text);
}

export function chooseOakStarter(pack: Pack): Promise<StarterSelection> {
  const choices = STARTER_IDS.map((id) => {
    const species = pack.species.find((entry) => entry.id === id);
    if (!species) throw new Error(`시작 포켓몬 데이터 누락 (${id})`);
    return { id, species, ...illustrations[id] };
  });
  type Choice = (typeof choices)[number];
  const location = (id: string) => pack.journey.locations.find((entry) => entry.id === id)?.name;
  const professor = pack.id === 'kanto' ? '오박사' : '박사';
  const lab = location('oak_lab') ?? '연구소';
  const route = location('route1') ?? '첫 번째 도로';
  const speech = h('p', { id: 'oak-speech', 'aria-live': 'polite', 'aria-atomic': 'true' });
  const stage = h('div', { class: 'oak-controls' });
  const balls = choices.map((_choice, index) => h('img', {
    class: 'oak-ball', src: '/oak/ball.png', alt: '', style: `left: ${(150 + index * 22) / 240 * 100}%`,
  }));
  const dialog = h('dialog', { id: 'oak-intro', 'aria-labelledby': 'oak-location', 'aria-describedby': 'oak-speech' },
    h('div', { class: 'oak-scene' },
      h('div', { class: 'oak-interior', 'aria-hidden': 'true' },
        h('img', { class: 'oak-lab', src: '/oak/lab.png', alt: '' }),
        h('img', { class: 'oak-professor', src: '/oak/professor-standing.png', alt: '' }),
        ...balls,
      ),
      h('h2', { id: 'oak-location' }, lab),
    ),
    h('div', { class: 'oak-panel' },
      h('div', { class: 'oak-dialogue' },
        h('div', { class: 'oak-speaker-pic', 'aria-hidden': 'true' },
          h('img', { src: '/oak/professor.png', alt: '' }),
        ),
        h('div', { class: 'oak-lines' }, h('strong', { class: 'oak-speaker' }, professor), speech),
      ),
      stage,
    ),
  );
  dialog.addEventListener('cancel', (event) => event.preventDefault());
  dialog.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') event.preventDefault();
    if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault();
  });

  return new Promise((resolve) => {
    let trainerName = '';
    function display(
      phase: 'intro' | 'choose' | 'confirm' | 'received',
      line: string,
      controls: HTMLElement,
      focus: HTMLButtonElement | HTMLInputElement,
    ): void {
      dialog.dataset.phase = phase;
      speech.textContent = line;
      stage.replaceChildren(controls);
      focus.focus({ preventScroll: true });
    }

    function choose(previous?: Choice): void {
      const row = h('div', { class: 'oak-choices', role: 'group', 'aria-label': '첫 파트너 후보' });
      const buttons = choices.map((choice) => {
        const icons = typeIcons(choice.species.types);
        icons.id = `oak-type-${choice.id}`;
        const button = h('button', {
          class: 'oak-choice',
          type: 'button',
          'data-starter': choice.id,
          'aria-label': `${choice.species.name} 선택`,
          'aria-describedby': icons.id,
          onclick: () => confirm(choice),
        },
        h('span', { class: 'oak-sprite-bed' }, h('img', { src: choice.image, alt: '' })),
        h('strong', {}, choice.species.name),
        icons,
        );
        row.append(button);
        return button;
      });
      const index = previous ? choices.indexOf(previous) : 0;
      const greeting = previous ? '다시 한번 살펴보렴.' : `반갑구나, ${trainerName}! 자, 친구들과 인사해 보렴.`;
      display('choose', `${greeting} 어느 아이와 첫 여행을 떠나고 싶니?`, row, buttons[index]!);
    }

    function partner(choice: Choice, received: boolean): HTMLElement {
      return h('div', { class: 'oak-partner', 'data-partner': choice.id },
        h('span', { class: 'oak-sprite-bed' }, h('img', { src: choice.image, alt: '' })),
        h('div', {},
          h('strong', {}, received ? `첫 파트너 · ${choice.species.name}` : choice.species.name),
          typeIcons(choice.species.types),
        ),
      );
    }

    function confirm(choice: Choice): void {
      const back = action('다시 고르기', () => choose(choice), true);
      const accept = action('파트너로 선택', () => receive(choice));
      display('confirm', `${choice.line} 이 아이로 정하겠니?`,
        h('div', {}, partner(choice, false), h('div', { class: 'oak-actions' }, back, accept)), accept);
    }

    function receive(choice: Choice): void {
      balls[choices.indexOf(choice)]!.hidden = true;
      const finish = action('연구소 나가기', () => {
        if (!dialog.open) return;
        dialog.close();
        dialog.remove();
        resolve({ starterId: choice.id, trainerName });
      });
      display('received', `자, 이 몬스터볼은 네 것이란다. 지도를 펼쳐 ${route} 쪽으로 가 보렴. 풀숲에선 둘이 함께 걷는 거야!`,
        h('div', {}, partner(choice, true), h('div', { class: 'oak-actions' }, finish)), finish);
    }

    const name = h('input', {
      type: 'text', id: 'oak-trainer-name', name: 'trainerName', required: true,
      maxlength: TRAINER_NAME_MAX_LENGTH, placeholder: `최대 ${TRAINER_NAME_MAX_LENGTH}자`,
      autocomplete: 'nickname', enterkeyhint: 'done', spellcheck: 'false',
    });
    name.addEventListener('input', () => name.setCustomValidity(
      name.value && !name.value.trim() ? '이름을 입력해 주세요.' : '',
    ));
    const form = h('form', { class: 'oak-name-form' },
      h('label', { for: name.id }, '트레이너 이름'),
      name, h('button', { type: 'submit', class: 'oak-next' }, '포켓몬 살펴보기'),
    );
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      trainerName = name.value.trim();
      if (trainerName) choose();
    });
    document.body.append(dialog);
    dialog.showModal();
    display('intro', '기다리고 있었단다! 첫 파트너를 만나기 전에, 네 이름부터 알려 주겠니?', form, name);
  });
}
