<p align="center">
  <img src="docs/images/banner.jpg" alt="Poke Route 배너: 파트너와 함께 관동을 여행하는 브라우저 방치형 수집 RPG" width="100%">
</p>

<p align="center">
  <b>휴대폰과 PC 브라우저에서 바로 즐기는 세로형 방치 수집 게임</b><br>
  파트너 포켓몬과 함께 관동을 여행하고, 잡고, 키우고, 체육관에 도전하세요.<br>
  창을 닫아도 파티는 마지막 장소에서 계속 사냥합니다.
</p>

<p align="center">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white">
  <img alt="Vite" src="https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white">
  <img alt="Phaser" src="https://img.shields.io/badge/Phaser-3.90-8B5CF6">
  <img alt="PWA" src="https://img.shields.io/badge/PWA-ready-5A0FC8?logo=pwa&logoColor=white">
</p>

---

## 목차

- [한눈에 보기](#한눈에-보기)
- [빠르게 시작하기](#빠르게-시작하기)
- [플레이 가이드](#플레이-가이드)
- [조작법](#조작법)
- [저장과 로그인](#저장과-로그인)
- [개발자 안내](#개발자-안내)
- [문서와 출처](#문서와-출처)

## 한눈에 보기

| 1. 여행 시작 | 2. 파트너 선택 | 3. 자동 사냥 | 4. 관동 지도 |
| :---: | :---: | :---: | :---: |
| <img src="docs/images/title.png" width="200" alt="타이틀 화면"> | <img src="docs/images/starter.png" width="200" alt="오박사 연구소에서 첫 파트너 고르기"> | <img src="docs/images/route.png" width="200" alt="1번도로 자동 전투"> | <img src="docs/images/map.png" width="200" alt="관동 지도"> |
| **게임 시작**을 누르면 태초마을에서 출발해요 | 오박사에게 이름을 알려 주고 첫 파트너를 골라요 | 파티가 알아서 싸우고 포획해요 | 열린 지역이면 어디든 바로 이동해요 |

**이런 게임이에요**

- 🌿 **손이 덜 가는 수집**: 출전한 포켓몬이 자동으로 전투하고, 쓰러뜨린 야생 포켓몬을 포획합니다.
- 🗺️ **관동 여행**: 58개 사냥터에서 야생 포켓몬 35종을 만나고, 단계를 올리며 새 지역을 엽니다.
- ⏰ **시간과 날씨**: 아침, 낮, 밤과 날씨에 따라 나오는 포켓몬의 비율이 달라집니다.
- 🏅 **체육관 도전**: 파티를 짜서 관장과 겨루고 배지를 모읍니다.
- 🔬 **오박사의 의뢰**: 쉬는 포켓몬을 조사에 보내 연구 도장과 영구 강화를 얻습니다.
- 💤 **오프라인 보상**: 다시 접속하면 자리를 비운 동안의 사냥 결과를 정산합니다.

## 빠르게 시작하기

Node.js LTS 버전이 필요합니다.

```bash
npm install
npm run dev
```

브라우저에서 http://localhost:5173 을 엽니다. 같은 Wi-Fi의 휴대폰에서 게스트로 테스트할 때는 `npm run dev -- --host`로 실행하고 `PC의 IP 주소:5173`으로 접속하세요. 개발용 API 프록시는 로컬 연결만 전달합니다.

> 서버 없이도 게스트로 바로 플레이할 수 있습니다. 진행은 이 기기에 저장됩니다.

## 플레이 가이드

### 1. 첫 파트너 고르기

첫 화면에서 **게임 시작**을 누르면 태초마을의 오박사 연구소가 열립니다. 트레이너 이름을 알려 주고 이상해씨, 파이리, 꼬부기 중 한 마리를 고르면 Lv.5 파트너로 합류합니다. 연구소를 나온 뒤 첫 자동 저장이 끝나거나 **저장**을 누르면, 다음 접속부터 **이어하기**로 여행을 계속할 수 있습니다.

### 2. 관동 여행

화면 위의 **지도** 버튼이나 **M** 키로 관동 지도를 엽니다. 열린 지역은 목적지를 누르면 어디서든 바로 이동합니다. 잠긴 장소를 누르면 언제 열리는지와 추천 사냥터를 알려 줍니다.

| 지역 | 열리는 조건 |
| --- | --- |
| 1번도로 | 처음부터 |
| 상록시티, 2번도로 | 1번도로 3단계 |
| 상록숲, 회색시티 | 2번도로 5단계 |
| 3번도로 | 11단계 |

1번도로에서는 구구와 꼬렛이 자주, 깨비참이 가끔, 니드런♀가 드물게 나옵니다. 지역별 발견 기록은 처음에 `???`로 보이고, 그 지역에서 직접 만나야 이름이 기록됩니다.

### 3. 파티 키우기

- **경험치**: 야생을 잡거나 놓치거나 보스를 잡으면 출전한 포켓몬 모두 경험치를 받습니다. 상대와 레벨이 비슷할수록 많이 받습니다.
- **재포획**: 이미 키우는 계열을 다시 잡으면 현재 모습에 경험치가 추가됩니다.
- **기술**: 포켓몬을 누르면 상세 화면이 열립니다. 배운 기술 중 최대 3개를 허용하면 전투 상황에 맞게 자동으로 사용합니다.
- **정렬**: 파티 탭의 **목록 정렬**에서 출전 우선, 레벨순, 이름순, 도감 번호순을 고를 수 있습니다.

### 4. 상점과 가방

| 아이템 | 가격 | 효과 |
| --- | ---: | --- |
| 슈퍼볼 | 50코인 | 포획률 ×1.5 |
| 하이퍼볼 | 250코인 | 포획률 ×2 |
| 희귀 향로 | 1,000코인 | 10분간 희귀종이 3배 잘 나옵니다 |
| 이로치 향로 | 5,000코인 | 10분간 이로치 확률이 1/512에서 1/128로 오릅니다 |
| 타입 미끼 | 10,000코인 | 야생 20회 동안 고른 타입이 3배 잘 나옵니다 (두 번째 보스 포획 후) |

기본 볼은 무제한입니다. 향로는 함께 쓸 수 있고 오프라인에서도 시간이 흐릅니다.

### 5. 체육관 도전

회색체육관에서 **체육관 도전**을 누르면 내 출전 파티와 관장의 순서를 미리 볼 수 있습니다. 90초 안에 꼬마돌과 롱스톤을 차례로 이기면 회색체육관 배지를 받고, 지면 파티를 바꿔 바로 다시 도전할 수 있습니다. 모은 배지는 **가방 → 체육관 배지 케이스**에서 볼 수 있습니다.

### 6. 오박사의 의뢰

포켓몬을 네 마리 모으면 **파티 → 오박사의 의뢰**가 열립니다. 15분마다 의뢰가 하나씩 쌓이고, 쉬는 포켓몬을 보내면 연구 도장과 경험치를 받습니다.

- **자동 파견**을 켜면 조건에 맞는 포켓몬을 알아서 보냅니다.
- 같은 타입 도장 50개를 모으거나 운 좋게 특별 관찰 의뢰를 발견하면, 그 타입 아군의 능력치가 **영구히 1%씩** 오릅니다.
- **연구 수첩**에서 누적 기록과 미발견 종의 단서를 확인할 수 있습니다.

<details>
<summary><b>더 알아보기: 이로치, 진화의 돌, 이브이</b></summary>

<br>

**이로치**: 야생 포켓몬은 1/512 확률로 이로치가 되며, 쓰러뜨리면 반드시 잡힙니다. 이로치를 한 번 잡으면 파티 상세의 **색상**에서 일반색과 이로치를 바꿀 수 있습니다.

**진화의 돌**: 야생 포획 보상으로 얻습니다. 가방에서 돌과 대상을 고르거나 포켓몬 상세의 **진화의 돌**에서 사용합니다. 레벨과 경험치는 그대로 이어집니다.

| 돌 | 진화 |
| --- | --- |
| 물의돌 | 이브이 → 샤미드 |
| 천둥의돌 | 이브이 → 쥬피썬더, 피카츄 → 라이츄 |
| 불꽃의돌 | 이브이 → 부스터, 가디 → 윈디 |
| 달의돌 | 삐삐 → 픽시, 니드리나 → 니드퀸 |

**이브이**: 무지개맨션에서 Lv.25 이브이를 선물로 받으면 7번도로에 야생 이브이가 등장합니다. 돌로 연 진화형은 **모습 변경**에서 언제든 무료로 바꿀 수 있습니다.

**레벨**: 다음 레벨까지 필요한 경험치는 `현재 레벨 × 10`이고, 최고 레벨은 50입니다. 최고 레벨이 된 종을 다시 잡으면 코인을 3배로 받습니다.

</details>

## 조작법

| 입력 | 동작 |
| --- | --- |
| **지도** 버튼, `M` | 관동 지도 열기, 열린 지역으로 바로 이동 |
| 야생 포켓몬 탭 | 5초간 집중 공격 |
| 볼이 반짝일 때 탭 | 포획률 +10% |
| 필드 아군, 파티 목록의 포켓몬 | 상세 정보, 기술 허용과 금지, 출전 관리 |
| **보스** 버튼, `B` | 보스 도전 |
| **저장** 버튼, `Ctrl+S` (`⌘+S`) | 바로 저장 |

## 저장과 로그인

- **자동 저장**: 플레이 중에는 30초마다 자동으로 저장합니다. 보스전이나 정산 중에는 잠시 멈춥니다.
- **오프라인 사냥**: 다시 열면 마지막 저장 시각부터 최대 24시간 동안 같은 파티가 사냥한 결과를 받습니다.
- **게스트**: 이 기기의 브라우저에 저장합니다.
- **로그인**: 메인 화면에서 **기존 계정으로 로그인**을 누르면 계정에 저장한 모험을 바로 이어갑니다. 서버가 진행을 확정하고 여러 탭과 기기의 기록을 합쳐 줍니다. 새 계정은 기기 기록을 한 번 가져올 수 있습니다.

## 개발자 안내

### 주요 명령

```bash
npm run dev            # 개발 서버 (http://localhost:5173)
npm run build          # 프로덕션 빌드, 기본 관동 팩
npm run preview        # 빌드 결과 미리보기
npm run check          # 타입 체크, 린트, 테스트 한 번에
```

`predev`와 `prebuild`가 `tools/sync-assets.mjs`로 팩에 필요한 스프라이트와 Galmuri 폰트를 `public/`에 복사합니다.

<details>
<summary><b>팩, 검사, 시뮬레이션 도구</b></summary>

```bash
VITE_PACK=placeholder npm run dev      # 중립 이름 팩으로 개발
npm run test:bundle                    # 중립 빌드의 이름 분리 검사
npm run pack:validate                  # 두 팩 zod 검증
npm run sim -- --minutes 120 --seed 1  # 기본 자동 편성 시뮬레이션
npm run sim -- --minutes 120 --seed 1 --starter k001 --keep-starter --quiet
npm run icons                          # PWA 아이콘 재생성
```

</details>

<details>
<summary><b>로그인 서버와 배포</b></summary>

로그인 흐름은 메모리에 저장하는 목 서버로 시험할 수 있습니다.

```bash
npm run mock-api                                   # http://127.0.0.1:8787/api
VITE_API_PROXY=http://127.0.0.1:8787 npm run dev   # 메인 화면 → 기존 계정으로 로그인 → 개발용 로그인
```

운영 배포는 Fastify API와 MongoDB를 포함한 Docker Compose를 사용합니다.

운영 설정은 저장소에 올리지 않고 `.example` 파일만 둡니다. 배포할 PC에서 복사한 뒤 실제 값을 채우세요.

```bash
cp .env.example .env                                     # APP_ORIGIN, GOOGLE_CLIENT_ID 채우기
cp deploy/nginx/web.conf.example deploy/nginx/web.conf   # web 이미지에 들어가는 설정
./deploy/init-secrets.sh                                 # ~/dev-code/poke-route/에 MongoDB 비밀 파일 생성
docker compose up -d --build --wait                      # 빌드 후 실행
```

호스트 nginx를 쓴다면 `deploy/nginx/site.conf.example`과 `pokepoke-cloudflare.inc.example`도 복사해 도메인을 바꿔 설치합니다. `.env`와 `deploy/nginx/`의 실제 설정 파일은 `.gitignore`에 들어 있습니다.

기존 MongoDB 볼륨을 사용하는 경우 `.secrets/`의 `mongo-root`와 `mongo-uri`를 같은 값으로 `~/dev-code/poke-route/`에 준비하세요. 디렉터리 권한은 `700`입니다. Compose 재기동 후 새 마운트와 서비스 상태를 확인하고 기존 사본을 제거하세요.

Google 로그인을 쓰려면 웹 OAuth 클라이언트에 `APP_ORIGIN` 주소를 등록하고 `.env`의 `GOOGLE_CLIENT_ID`를 설정한 뒤 다시 빌드합니다. 개발용 Vite에는 `VITE_GOOGLE_CLIENT_ID`와 `VITE_API_PROXY`를 설정합니다. 자세한 내용은 [백엔드 명세서](./docs/백엔드%20명세서.md)를 참고하세요.

</details>

### 프로젝트 구조

```text
src/core      게임 규칙 (전투, 포획, 진화, 체육관, 연구, 저장)
src/app       세션, 컨트롤러, 계정 플레이
src/ui        화면과 모달
src/scenes    Phaser 필드 장면
packs/        지역 데이터 팩 (kanto, placeholder)
server/       Fastify 계정 API
deploy/       nginx 설정 예시, MongoDB 초기화, 비밀 파일 스크립트
tests/        Vitest 테스트
```

## 문서와 출처

Poke Route는 게임보이 어드밴스판 「포켓몬스터 파이어레드」의 관동 지방과 포켓몬을 바탕으로 만든 비공식 팬 게임입니다. 타이틀과 설정의 **원작과 출처**에서 원작 권리 표기, 그래픽 제작자와 자료별 이용 조건을 확인할 수 있습니다. [원작 공식 소개](https://www.pokemon.co.jp/game/gba/fl/) · [스프라이트 제작자 기록](./assets/pokemon/directional-source/CREDITS.md)

**설계 문서**

- [개발 명세서](./docs/개발%20명세서.md)
- [UI/UX 설계서](./docs/UI-UX%20설계서.md) (정적 목업 `docs/ui-mockup.html`)
- [백엔드 명세서](./docs/백엔드%20명세서.md)
- [결정 기록](./DECISIONS.md)

**그래픽 출처**

- 연구소의 오박사 전신은 [파이어레드 도트](https://github.com/pret/pokefirered/blob/ce6406d8c2eaf46d543c8a2606de0c3cb1951982/graphics/oak_speech/oak/pic.png)를, 대화창 초상화는 스기모리 켄의 [TCGdex 오박사 카드](https://api.tcgdex.net/v2/en/cards/base1-88) 일러스트를 게임 팔레트로 변환했습니다. 다시 변환하려면 Python 3과 Pillow 환경에서 `python3 scripts/prepare-professor-oak.py`를 실행합니다.
- 회색체육관 배지는 PokéAPI 스프라이트 저장소의 [배지 원본](https://github.com/PokeAPI/sprites/blob/068d04e360891931c8be1533a944fa28b9bae0b2/sprites/badges/1.png)을 사용합니다.
- 폰트는 [Galmuri](https://github.com/quiple/galmuri) (SIL OFL)를 사용합니다.
