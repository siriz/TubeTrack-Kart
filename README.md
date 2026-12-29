**한국어** · [English](README.en.md) · [日本語](README.ja.md)

<p align="center"><img src="public/logo.svg" alt="TubeTrack Kart" width="420"></p>

![노을 지는 도로 영상 위에서 달리는 카트](docs/images/race-ko.jpg)

진짜 주행 영상 위에서 달리는 3D 카트 레이싱입니다. YouTube 영상이나 내 동영상을 고르면 영상 속 도로가 그대로 트랙이 되고, 영상 속 차들이 장애물이 됩니다.

**바로 하기: https://siriz.github.io/TubeTrack-Kart/** (PC용 Chrome 또는 Edge, 설치 없음)

| ![커브에서 드리프트](docs/images/drift-ko.jpg) | ![영상 속 차와 부딪히면 꽝!](docs/images/crash-ko.jpg) |
|:---:|:---:|
| 커브에서 드리프트 | 영상 속 차와 부딪히면 꽝! |
| ![동네 길도 코스로](docs/images/course-ko.jpg) | ![AI가 읽은 도로와 차선](docs/images/ai-view-ko.jpg) |
| 동네 길도 코스로 | AI가 읽은 도로와 차선 |

## 시작하는 법

### YouTube 영상으로

1. 링크를 붙여넣고 **달리기!** 를 누릅니다. 추천 코스에서 고르거나 검색해도 됩니다.
2. 출발할 곳을 고르고 **시작하기**를 누른 뒤, 브라우저가 물으면 **이 탭**의 공유를 **허용**합니다. 탭 오디오도 켜 두면 소리가 게임 화면과 맞습니다.
3. 새 창에서 레이싱이 시작됩니다. 영상을 틀어 주는 YouTube 탭은 닫지 마세요.

![시작 화면: 링크 넣기, 화면 공유 허용, 새 창에서 레이싱](docs/images/menu-ko.jpg)

**왜 화면을 공유하나요?** 게임이 길을 읽으려면 영상의 그림이 필요한데, YouTube 플레이어는 그림을 직접 내주지 않습니다. 그래서 그 탭의 화면을 받아서 읽습니다. 받은 화면은 브라우저 안에서만 쓰고, 저장하거나 어디로 보내지 않습니다.

### 내 동영상으로

파일을 고르면 끝입니다. 화면 공유도 새 창도 필요 없고, 파일은 컴퓨터 밖으로 나가지 않습니다.

## 조작

| 키 | 하는 일 |
|---|---|
| ← → 또는 A D | 핸들 |
| Space + 방향 | 드리프트. 오래 끌수록 불꽃 색이 바뀌고, 놓으면 그만큼 가속 |
| Shift (↑, W) | 부스트. 코인을 모으면 칸이 찹니다 |
| Z (X, Ctrl) | 아이템 사용: 터보, 자석, 방패, 로켓 |
| ↓ 또는 S | 브레이크 |
| P, Esc | 멈춤 (멈춘 채 Esc를 누르면 메뉴) |
| V | AI가 본 화면 |
| H, M, F | 조작키 숨기기, 소리, 전체 화면 |

게임패드도 됩니다.

## 어떻게 동작하나

- 도로 AI(YOLOP)와 화면 속 점들의 움직임으로 길, 차선, 차량, 카메라 각도를 브라우저 안에서 읽습니다.
- 게임 화면은 분석보다 약 4초 늦게 나옵니다. 그래서 트랙은 예측이 아니라 영상 속 차가 실제로 지나간 길입니다.
- 3D는 Three.js로 그리고, 모델은 Blender 스크립트로 만들었습니다.

자세한 설명과 확인한 결과는 [docs/design.md](docs/design.md)에 있습니다.

## 잘 되는 영상

- 차 앞쪽을 향해 고정된 카메라로, 낮에 찍은 고속도로, 국도, 산길, 시내 영상. 직선으로 시작하지 않아도 됩니다.
- 길을 잘못 읽으면 V를 누르고 길이 멀리 사라지는 점을 클릭해 직접 맞출 수 있습니다.
- 드론, 헬멧, 오토바이처럼 카메라가 크게 움직이는 영상은 맞지 않습니다.

## 내 컴퓨터에서 실행

```bash
npm install
npm run dev
```

3D 모델 다시 만들기: `blender -b -P tools/blender/build_assets.py`

## 방문 기록

공개된 페이지(siriz.github.io)는 Google 애널리틱스로 방문과 레이스 시작·완주, 순위, YouTube인지 내 동영상인지, 언어를 셉니다. 어떤 영상인지(제목, 링크, 파일 이름), 검색어, 공유한 화면은 보내지 않습니다. 시작 화면 맨 아래 **방문 기록 안내**에서 끌 수 있고, 유럽에서는 직접 켜야만 기록합니다. 내 컴퓨터에서 실행하면 아무것도 보내지 않습니다.

## 출처

- 사진 속 주행 영상: [UK-Road-DashCam](https://huggingface.co/datasets/aap9002/UK-Road-DashCam) (MIT), [Stereo-Road-Curvature-Dashcam](https://huggingface.co/datasets/aap9002/Stereo-Road-Curvature-Dashcam) (CC0), 모두 aap9002. 위치 정보를 잘라 내고 번호판을 흐리게 했습니다.
- 외부 모델과 라이브러리: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)
