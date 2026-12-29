// Every word on screen, in every language. To add a language, add it to LANGS and TEXT; after changing
// words run tools/fonts.py, because the display fonts hold only the letters used here.
// The browser's language decides at first, then what the player chose; ?lang=ko|en|ja in the address wins.

export const LANGS = { ko: '한국어', en: 'English', ja: '日本語' };
const STORED = 'ttk.lang';

const TEXT = {
  ko: {
    // start page
    lead: '진짜 도로가 레이싱 트랙이 됩니다!',
    language: '언어',
    linkTitle: 'YouTube 링크로 달리기', linkLabel: 'YouTube 주소', linkHere: '여기에 링크 붙여넣기 (Ctrl+V)', go: '달리기!',
    fileTitle: '내 동영상으로 달리기', fileLabel: '동영상 파일 고르기', fileDrop: '파일 고르기', fileSub: '끌어다 놓아도 됩니다. 화면 공유는 필요 없습니다.',
    steps: ['영상 링크 넣기', '화면 공유 허용', '새 창에서 레이싱!'],
    why: '공유한 화면에서 도로를 읽어 트랙을 만듭니다', safe: '화면은 이 컴퓨터 밖으로 나가지 않습니다',
    length: '레이스 길이', minutes: (n) => `${n}분`,
    picks: '추천 코스', recent: '달려 본 코스', found: '검색 결과',
    searchHere: 'YouTube에서 찾기 (예: 제주 해안도로)', searchLabel: 'YouTube 검색어', search: '찾기',
    keyLabel: 'YouTube Data API 키', save: '저장',
    picksNote: '앞유리 너머로 찍은 주행 영상이면 무엇이든 됩니다.', recentNone: '아직 달려 본 YouTube 영상이 없습니다.', foundNone: '찾은 영상이 없습니다. 다른 말로 찾아보세요.',
    from: (time) => `${time}부터 이어서`, best: (n) => `최고 ${n}점`,
    notYouTube: 'YouTube 영상 주소가 아닙니다. 주소창에서 youtube.com/watch?v=… 또는 youtu.be/… 를 복사해 주세요.',
    keyHelp: 'Google Cloud에서 [YouTube Data API v3](https://console.cloud.google.com/apis/library/youtube.googleapis.com)를 켜고 만든 API 키를 넣으세요. 무료이고, 키는 이 브라우저에만 저장됩니다.',
    searchOpened: 'YouTube 검색을 새 탭에 열었습니다. 마음에 드는 영상의 주소를 복사해 이 화면에서 Ctrl+V 하세요. 여기서 바로 검색하려면 [API 키를 넣으세요](#key).',
    searching: '찾는 중…', changeKey: '키 바꾸기',
    searchOffline: 'YouTube 검색 서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.', searchQuota: '오늘 쓸 수 있는 검색 횟수를 다 썼습니다. 내일 다시 하거나, 링크를 직접 붙여 넣어 주세요.', searchKey: 'API 키가 맞지 않습니다. 키와 YouTube Data API v3 사용 설정을 확인해 주세요.', searchFailed: (n) => `YouTube 검색에 실패했습니다 (${n}).`,
    searchWords: '드라이브 주행 영상 4K',
    levels: ['', '쉬움', '보통', '어려움'],
    roads: { highway: '고속도로', city: '도시고속', leftside: '고속도로 · 좌측통행', country: '지방도', coast: '해안도로', mountain: '산길', night: '밤길' },
    presets: {
      '2t1i5LYoZXo': '한국 고속도로 4K', NmWQeaYHkPY: '서울에서 부산까지, 말과 음악 없는 고속도로', '1iWhIGnckuo': '해운대에서 울산까지 고속도로 4K', rAQmUsC3Z8E: '맑은 날 서울 올림픽대로와 여의도 4K', R5MThLiCDyo: '맑은 날 서울 강변북로와 롯데타워 4K', 'jn_eiyZBBGo': '일본 주오 고속도로 4K',
      'W-cRiMKTpWw': '울산에서 해운대까지 경치 좋은 지방도 4K', WtuHuanJ7lQ: '제주도 1132 해안 일주도로', cHTEuEBw_wk: '캘리포니아 1번 국도 빅서 해안 절벽길 4K', t8eqQpuczIc: '강릉에서 대관령 옛길 넘어 횡계까지', pz6pdnYNa9Q: '이탈리아 알프스 스텔비오 고개 전 구간 4K', '0_WRkKJzY2E': '서울 올림픽대로 야간 드라이브 4K',
    },
    // controls
    controls: '조작 방법', mine: '내 카트',
    key: { steer: '핸들', drift: '드리프트', boost: '부스트', item: '아이템', brake: '브레이크', pause: '멈춤', keys: '조작키 숨기기', ai: 'AI가 본 화면', sound: '소리', full: '전체 화면' },
    tip: { steer: '코인을 모으고 장애물을 피하세요', drift: '커브에서 방향키와 함께, 놓으면 가속', boost: '코인으로 칸을 채워서 사용', item: '물음표 상자에서 얻은 아이템 사용', brake: '속도 줄이기' },
    // YouTube tab
    needChrome: 'YouTube 영상으로 달리려면 PC용 Chrome이나 Edge 최신 버전이 필요합니다. 내 동영상 파일은 다른 브라우저에서도 됩니다.',
    toMenu: '메뉴로', begin: '시작하기', loadingVideo: '영상을 불러오는 중…', ready: '준비됐습니다',
    chooseStart: '재생 막대로 출발할 곳을 고를 수 있습니다.',
    allow: '허용', allowTitle: '‘허용’을 눌러 주세요', allowText: '게임이 앞길을 볼 수 있게 됩니다. 탭 오디오도 켜 두세요.', dialogTab: '이 탭을 공유할까요?', dialogAudio: '탭 오디오',
    otherShared: '다른 화면이 공유됐습니다. 다시 눌러 이 탭을 골라 주세요.', notShared: '공유가 허용되지 않았습니다. 시작하기를 다시 눌러 ‘허용’을 골라 주세요.',
    openTitle: '이제 게임 창을 여세요', openText: '이 탭은 영상을 틀어 주는 곳이니 닫지 마세요.', openGame: '게임 창 열기',
    popupBlocked: '브라우저가 새 창을 막았습니다. 주소창 오른쪽의 팝업 차단 표시를 눌러 허용한 뒤 다시 눌러 주세요.',
    racingTitle: '게임 창에서 달리는 중', racingText: '이 탭을 닫지 마세요. 광고가 나오면 여기서 건너뛸 수 있습니다.', showGame: '게임 창 보기', stop: '그만하기',
    playerLoad: 'YouTube 플레이어를 불러오지 못했습니다. 인터넷 연결이나 광고 차단 프로그램을 확인해 주세요.', playerSlow: 'YouTube 플레이어가 준비되지 않았습니다. 잠시 뒤 다시 시도해 주세요.', playerError: (n) => `YouTube 오류 ${n}`,
    player: { 2: '영상 주소가 올바르지 않습니다.', 5: 'YouTube 플레이어가 이 영상을 재생하지 못했습니다. 다른 영상을 골라 주세요.', 100: '삭제되었거나 비공개인 영상입니다.', 101: '올린 사람이 YouTube 밖에서는 재생하지 못하게 한 영상입니다. 다른 영상을 골라 주세요.', 153: 'YouTube가 이 페이지를 확인하지 못했습니다. 주소창이 https:// 또는 http://localhost 로 시작하는지, 추적 차단 확장 프로그램이 막고 있지 않은지 확인해 주세요.' },
    alone: '이 창은 메뉴에서 YouTube 영상을 고르면 열립니다.',
    // getting ready
    prepare: '준비 중', loadModels: '카트와 트랙을 불러오는 중…', almost: '거의 다 됐습니다…',
    load: { engine: 'AI를 불러오는 중…', model: '차선 모델을 불러오는 중…', gpu: 'GPU 가속 준비 중…', cpu: 'CPU 모드 준비 중…', shader: 'GPU 셰이더 준비 중…', fallback: 'GPU를 쓸 수 없어 CPU로 준비합니다…' },
    reading: '길을 읽는 중', readingText: '카메라 각도와 속도를 재고 있습니다.', readingAhead: '앞길을 미리 재고 있습니다.', soon: '곧 출발합니다', soonText: '영상 속 차가 움직이면 바로 출발합니다.',
    readTips: ['몇 초면 끝납니다.', '차가 서 있거나 화면이 멈춰 있으면 조금 더 걸립니다.', 'V 키를 누른 뒤 길이 멀리 사라지는 점을 클릭하면 직접 맞출 수도 있습니다.'],
    waiting: '영상을 기다리는 중', waitingText: 'YouTube 영상이 시작되면 길을 읽기 시작합니다.', waitingAd: '광고가 나오면 YouTube 탭에서 건너뛸 수 있습니다.', waitingLong: '오래 걸리면 YouTube 탭에서 영상이 재생되고 있는지 확인해 주세요.',
    buffering: 'YouTube가 영상을 불러오는 중입니다', shareEnded: '탭 공유가 끝났습니다. 메뉴로 돌아가 다시 시작해 주세요.', failed: '계속할 수 없습니다',
    fileBad: '이 동영상 파일을 열 수 없습니다. MP4(H.264)나 WebM 파일을 써 주세요.', fileShort: '영상이 너무 짧습니다. 30초보다 긴 주행 영상을 골라 주세요.', noCodec: '이 브라우저에는 영상을 잠깐 담아 둘 코덱(WebCodecs)이 없습니다.',
    paused: '일시정지', resume: '계속 달리기', soundOff: '소리 끔', soundOn: '소리 켬', pointSet: '소실점을 직접 맞췄습니다',
    // race
    place: (n) => ['위', n], placeSay: (n) => `${n}위로!`, combo: '콤보', score: (x) => `점수 ×${x}`, points: (n) => `${n}점`,
    start: '출발!', light: '신호 대기', startsIn: (n) => `${n}초 뒤 출발!`, charge: 'Shift 연타로 로켓 스타트',
    bendAhead: (m, left) => `${m}m 앞 ${left ? '왼쪽' : '오른쪽'}`, bendNow: '지금 드리프트!', bendGood: '드리프트 점수!', bend: '드리프트 구간', bendSharp: '급커브 드리프트 구간',
    items: { turbo: '터보', magnet: '자석', shield: '방패', rocket: '로켓' }, itemGot: (item) => `${item}! Z로 사용`,
    rivals: { bolt: '번개', acorn: '도토리', mint: '민트', plum: '자두', peach: '복숭아' }, me: '나',
    spark: ['', '파란 불꽃', '주황 불꽃!', '보라 불꽃!!'], drifted: ['', '드리프트 가속', '좋은 드리프트!', '완벽한 드리프트!'],
    rocketStart: '로켓 스타트!', boost: '부스트!', pad: '가속 발판', empty: '부스트 부족', line: '코인 줄 완성! +50', gem: '젬! 코인 +5',
    pass: '진짜 차 추월!', passOver: '진짜 차를 뛰어넘었다!', near: '아슬아슬 추월!!', nearOver: '뛰어넘기 묘기!', crash: '꽝!', lost: (n) => `코인 -${n}`, shielded: '방패가 막았다!', smash: '뚫고 지나감!', rocketHit: (name) => `${name} 명중!`,
    missionDone: (text) => `미션 완료: ${text} +500`, warp: '새로운 길로!', finish: '도착!', done: '완료',
    mission: { coin: (n) => `코인 ${n}개 모으기`, pass: (n) => `진짜 차 ${n}대 추월하기`, near: (n) => `진짜 차 옆을 아슬아슬하게 ${n}번`, drift: (n) => `주황 불꽃 드리프트 ${n}번`, clean: (n) => `${n}초 동안 부딪히지 않기`, line: (n) => `코인 줄 ${n}개 다 먹기` },
    // result
    next: '이어서 한 판 더', recordNew: '이 영상 최고 기록!', recordBefore: (n) => `이 영상 최고 기록! (이전 ${n}점)`, recordFirst: '이 영상 첫 기록!', recordIs: (n) => `최고 기록 ${n}점`,
    stat: { coins: '코인', passed: '진짜 차 추월', near: '아슬아슬 추월', combo: '최고 콤보', crashes: '부딪힘' },
    // AI view
    ai: (o) => [`AI ${o.backend ?? '꺼짐'} ${o.modelMs}ms, 초당 ${o.modelHz}번 · 움직임 ${o.motionMs}ms, 초당 ${o.motionHz}번 · 화면 ${o.fps}fps`, o.cam ? `소실점 x ${o.cam.x} 지평선 ${o.cam.y} · 카메라 높이 ${o.cam.h}m · 장면 전환 ${o.cuts}번` : `자동 보정 중 ${o.progress}%`, `앞서 읽은 길 ${o.lead === null ? '끝까지' : `${o.lead}초`} · 영상 속 속도 ${o.speed}km/h${o.cars === null ? '' : ` · 진짜 차 ${o.cars}대`}`],
    privacy: {
      label: '방문 기록 안내', close: '닫기', allow: '이 브라우저의 방문 기록하기', google: 'Google이 데이터를 사용하는 방법',
      why: '게임을 얼마나 즐기는지 알고 고치기 위해 Google 애널리틱스를 사용합니다.',
      facts: [
        ['기록하는 것', '게임 방문, 레이스를 시작하고 끝낸 것과 순위, YouTube로 했는지 내 동영상으로 했는지, 언어, 기기와 브라우저 종류, 대략적인 지역, 들어온 사이트나 링크.'],
        ['기록하지 않는 것', '어떤 영상인지(제목, 링크, 파일 이름), 검색어, 공유한 화면, 이름, 이메일 주소. 유럽에서 방문하시면 위 스위치를 켜지 않는 한 아무것도 기록하지 않습니다.'],
        ['보관', '방문별 기록은 Google이 최대 14개월 보관합니다. 쿠키로 이 브라우저를 90일 동안 알아봅니다. 스위치는 siriz.github.io의 포트폴리오와 함께 적용됩니다.'],
      ],
    },
  },

  en: {
    lead: 'Real roads become your race track!',
    language: 'Language',
    linkTitle: 'Race a YouTube link', linkLabel: 'YouTube address', linkHere: 'Paste a link here (Ctrl+V)', go: 'RACE!',
    fileTitle: 'Race your own video', fileLabel: 'Choose a video file', fileDrop: 'Choose a file', fileSub: 'Or drop it here. No screen sharing needed.',
    steps: ['Add a video link', 'Allow screen sharing', 'Race in a new window!'],
    why: 'The game reads the road from the shared picture to build the track', safe: 'The picture never leaves this computer',
    length: 'Race length', minutes: (n) => `${n} min`,
    picks: 'Top courses', recent: 'Raced before', found: 'Results',
    searchHere: 'Search YouTube (e.g. Route 66)', searchLabel: 'YouTube search words', search: 'Search',
    keyLabel: 'YouTube Data API key', save: 'Save',
    picksNote: 'Any drive filmed through the windscreen works.', recentNone: 'You have not raced a YouTube video yet.', foundNone: 'No videos found. Try other words.',
    from: (time) => `Continue from ${time}`, best: (n) => `Best ${n}`,
    notYouTube: 'That is not a YouTube video address. Copy youtube.com/watch?v=… or youtu.be/… from the address bar.',
    keyHelp: 'Turn on the [YouTube Data API v3](https://console.cloud.google.com/apis/library/youtube.googleapis.com) in Google Cloud and enter your API key. It is free, and the key is stored only in this browser.',
    searchOpened: 'YouTube search is open in a new tab. Copy the address of a video you like and press Ctrl+V here. To search right here, [add an API key](#key).',
    searching: 'Searching…', changeKey: 'Change the key',
    searchOffline: 'Could not reach YouTube search. Check your internet connection.', searchQuota: 'Today’s searches are used up. Try again tomorrow, or paste a link.', searchKey: 'The API key does not work. Check the key and that the YouTube Data API v3 is turned on.', searchFailed: (n) => `YouTube search failed (${n}).`,
    searchWords: 'driving POV 4K',
    levels: ['', 'Easy', 'Normal', 'Hard'],
    roads: { highway: 'Motorway', city: 'City expressway', leftside: 'Motorway · left-hand', country: 'Country road', coast: 'Coast road', mountain: 'Mountain road', night: 'Night drive' },
    presets: {
      '2t1i5LYoZXo': 'Korean motorway 4K', NmWQeaYHkPY: 'Seoul to Busan, motorway without talk or music', '1iWhIGnckuo': 'Haeundae to Ulsan motorway 4K', rAQmUsC3Z8E: 'Seoul Olympic-daero and Yeouido on a clear day 4K', R5MThLiCDyo: 'Seoul riverside and Lotte Tower on a clear day 4K', 'jn_eiyZBBGo': 'Chuo Expressway, Japan 4K',
      'W-cRiMKTpWw': 'Scenic road from Ulsan to Haeundae 4K', WtuHuanJ7lQ: 'Jeju Island coast loop, route 1132', cHTEuEBw_wk: 'California Highway 1, the cliffs of Big Sur 4K', t8eqQpuczIc: 'Gangneung over the old Daegwallyeong pass', pz6pdnYNa9Q: 'Stelvio Pass in the Italian Alps, complete 4K', '0_WRkKJzY2E': 'Seoul Olympic-daero at night 4K',
    },
    controls: 'Controls', mine: 'Your kart',
    key: { steer: 'Steer', drift: 'Drift', boost: 'Boost', item: 'Item', brake: 'Brake', pause: 'Pause', keys: 'Hide keys', ai: 'AI view', sound: 'Sound', full: 'Full screen' },
    tip: { steer: 'Grab coins, dodge obstacles', drift: 'Hold with an arrow in bends, release to speed up', boost: 'Coins fill the bars, then fire one', item: 'Use what the ? box gave you', brake: 'Slow down' },
    needChrome: 'Racing YouTube videos needs the latest Chrome or Edge on a computer. Your own video files work in other browsers too.',
    toMenu: 'Menu', begin: 'Start', loadingVideo: 'Loading the video…', ready: 'Ready',
    chooseStart: 'Drag the player’s bar to choose where to start.',
    allow: 'Allow', allowTitle: 'Press “Allow”', allowText: 'Then the game can see the road ahead. Leave tab audio on too.', dialogTab: 'Share this tab?', dialogAudio: 'Tab audio',
    otherShared: 'Something else was shared. Press Start again and choose this tab.', notShared: 'Sharing was not allowed. Press Start again and choose “Allow”.',
    openTitle: 'Now open the game window', openText: 'This tab plays the video, so keep it open.', openGame: 'Open the game',
    popupBlocked: 'The browser blocked the new window. Allow pop-ups at the right end of the address bar, then press again.',
    racingTitle: 'Racing in the game window', racingText: 'Keep this tab open. If an ad appears, you can skip it here.', showGame: 'Show the game', stop: 'Stop',
    playerLoad: 'Could not load the YouTube player. Check your internet connection or ad blocker.', playerSlow: 'The YouTube player did not get ready. Try again in a moment.', playerError: (n) => `YouTube error ${n}`,
    player: { 2: 'The video address is not valid.', 5: 'The YouTube player could not play this video. Choose another one.', 100: 'This video was deleted or is private.', 101: 'The uploader does not let this video play outside YouTube. Choose another one.', 153: 'YouTube could not identify this page. Check that the address starts with https:// or http://localhost and that no tracking blocker gets in the way.' },
    alone: 'This window opens when you choose a YouTube video in the menu.',
    prepare: 'Getting ready', loadModels: 'Loading karts and track…', almost: 'Almost there…',
    load: { engine: 'Loading the AI…', model: 'Loading the lane model…', gpu: 'Preparing GPU mode…', cpu: 'Preparing CPU mode…', shader: 'Preparing GPU shaders…', fallback: 'No GPU available, using the CPU…' },
    reading: 'Reading the road', readingText: 'Measuring camera angle and speed.', readingAhead: 'Measuring the road ahead.', soon: 'Starting soon', soonText: 'We go as soon as the car in the video moves.',
    readTips: ['This takes a few seconds.', 'It takes longer while the car or the picture stands still.', 'You can also press V and click the point where the road vanishes.'],
    waiting: 'Waiting for the video', waitingText: 'Reading starts when the YouTube video plays.', waitingAd: 'If an ad appears, you can skip it in the YouTube tab.', waitingLong: 'If this takes long, check that the video is playing in the YouTube tab.',
    buffering: 'YouTube is loading the video', shareEnded: 'Tab sharing has ended. Go back to the menu and start again.', failed: 'Cannot go on',
    fileBad: 'This video file cannot be opened. Use an MP4 (H.264) or WebM file.', fileShort: 'The video is too short. Choose a drive longer than 30 seconds.', noCodec: 'This browser lacks the codec (WebCodecs) needed to hold the video for a moment.',
    paused: 'Paused', resume: 'Resume', soundOff: 'Sound off', soundOn: 'Sound on', pointSet: 'Vanishing point set by hand',
    place: (n) => [['th', 'st', 'nd', 'rd'][n] ?? 'th', n], placeSay: (n) => `Up to ${n}${['', 'st', 'nd', 'rd'][n] ?? 'th'}!`, combo: 'combo', score: (x) => `score ×${x}`, points: (n) => `${n} pts`,
    start: 'GO!', light: 'Red light', startsIn: (n) => `Go in ${n}!`, charge: 'Tap Shift for a rocket start',
    bendAhead: (m, left) => `${left ? 'Left' : 'Right'} in ${m} m`, bendNow: 'Drift now!', bendGood: 'Drift points!', bend: 'Drift zone', bendSharp: 'Sharp bend, drift zone',
    items: { turbo: 'Turbo', magnet: 'Magnet', shield: 'Shield', rocket: 'Rocket' }, itemGot: (item) => `${item}! Press Z`,
    rivals: { bolt: 'Bolt', acorn: 'Acorn', mint: 'Mint', plum: 'Plum', peach: 'Peach' }, me: 'YOU',
    spark: ['', 'Blue sparks', 'Orange sparks!', 'Violet sparks!!'], drifted: ['', 'Drift boost', 'Good drift!', 'Perfect drift!'],
    rocketStart: 'Rocket start!', boost: 'Boost!', pad: 'Boost pad', empty: 'Not enough boost', line: 'Full coin row! +50', gem: 'Gem! +5 coins',
    pass: 'Passed a real car!', passOver: 'Jumped a real car!', near: 'Close call!!', nearOver: 'Stunt jump!', crash: 'CRASH!', lost: (n) => `${n} coins lost`, shielded: 'Shield saved you!', smash: 'Smashed through!', rocketHit: (name) => `${name} hit!`,
    missionDone: (text) => `Mission done: ${text} +500`, warp: 'A new road!', finish: 'FINISH!', done: 'Done',
    mission: { coin: (n) => `Collect ${n} coins`, pass: (n) => `Pass ${n} real cars`, near: (n) => `${n} close calls with real cars`, drift: (n) => `${n} drifts with orange sparks`, clean: (n) => `No crash for ${n} seconds`, line: (n) => `Complete ${n} coin rows` },
    next: 'Race on', recordNew: 'New record!', recordBefore: (n) => `New record! (was ${n})`, recordFirst: 'First record on this video!', recordIs: (n) => `Record ${n}`,
    stat: { coins: 'Coins', passed: 'Real cars passed', near: 'Close calls', combo: 'Best combo', crashes: 'Crashes' },
    ai: (o) => [`AI ${o.backend ?? 'off'} ${o.modelMs} ms, ${o.modelHz}/s · motion ${o.motionMs} ms, ${o.motionHz}/s · screen ${o.fps} fps`, o.cam ? `vanishing point x ${o.cam.x} horizon ${o.cam.y} · camera height ${o.cam.h} m · ${o.cuts} scene cuts` : `calibrating ${o.progress}%`, `road known ahead ${o.lead === null ? 'to the end' : `${o.lead} s`} · speed in the video ${o.speed} km/h${o.cars === null ? '' : ` · ${o.cars} real cars`}`],
    privacy: {
      label: 'Privacy', close: 'Close', allow: 'Record visits from this browser', google: 'How Google uses this data',
      why: 'To learn how much the game is played and to improve it, this site uses Google Analytics.',
      facts: [
        ['Recorded', 'Your visit, races started and finished and your place, whether you raced a YouTube video or your own file, the language, your kind of device and browser, your approximate location, and the site or link that brought you here.'],
        ['Not recorded', 'Which video it was (title, link or file name), search words, the shared picture, your name, your e-mail address. Visits from Europe are not recorded at all, unless you turn on the switch above.'],
        ['Kept', 'Google keeps the record of each visit for up to 14 months. A cookie recognises this browser for 90 days. The switch also counts for the portfolio at siriz.github.io.'],
      ],
    },
  },

  ja: {
    lead: '本物の道路がレースコースになる！',
    language: '言語',
    linkTitle: 'YouTubeリンクで走る', linkLabel: 'YouTubeのアドレス', linkHere: 'ここにリンクを貼り付け (Ctrl+V)', go: '走る！',
    fileTitle: '自分の動画で走る', fileLabel: '動画ファイルを選ぶ', fileDrop: 'ファイルを選ぶ', fileSub: 'ドラッグ＆ドロップもOK。画面共有は不要です。',
    steps: ['動画リンクを入れる', '画面共有を許可', '新しい窓でレース！'],
    why: '共有した画面から道路を読み取り、コースを作ります', safe: '画面がこのPCの外に出ることはありません',
    length: 'レースの長さ', minutes: (n) => `${n}分`,
    picks: 'おすすめコース', recent: '走ったコース', found: '検索結果',
    searchHere: 'YouTubeで探す (例: 箱根 車載)', searchLabel: 'YouTubeの検索語', search: '探す',
    keyLabel: 'YouTube Data APIキー', save: '保存',
    picksNote: 'フロントガラス越しに撮ったドライブ動画なら、何でも走れます。', recentNone: 'まだYouTube動画で走っていません。', foundNone: '動画が見つかりません。別の言葉で探してください。',
    from: (time) => `${time}から続き`, best: (n) => `ベスト ${n}点`,
    notYouTube: 'YouTube動画のアドレスではありません。アドレスバーから youtube.com/watch?v=… か youtu.be/… をコピーしてください。',
    keyHelp: 'Google Cloudで[YouTube Data API v3](https://console.cloud.google.com/apis/library/youtube.googleapis.com)を有効にして作ったAPIキーを入れてください。無料で、キーはこのブラウザにだけ保存されます。',
    searchOpened: 'YouTubeの検索を新しいタブで開きました。気に入った動画のアドレスをコピーして、この画面で Ctrl+V を押してください。ここで直接検索するには[APIキーを入れてください](#key)。',
    searching: '検索中…', changeKey: 'キーを変える',
    searchOffline: 'YouTubeの検索サーバーに接続できませんでした。インターネット接続を確認してください。', searchQuota: '今日の検索回数を使い切りました。明日また試すか、リンクを直接貼り付けてください。', searchKey: 'APIキーが正しくありません。キーと、YouTube Data API v3が有効かを確認してください。', searchFailed: (n) => `YouTubeの検索に失敗しました (${n})。`,
    searchWords: '車載動画 ドライブ 4K',
    levels: ['', 'かんたん', 'ふつう', 'むずかしい'],
    roads: { highway: '高速道路', city: '都市高速', leftside: '高速道路・左側通行', country: '地方道', coast: '海岸道路', mountain: '峠道', night: '夜道' },
    presets: {
      '2t1i5LYoZXo': '韓国の高速道路 4K', NmWQeaYHkPY: 'ソウルから釜山へ、会話も音楽もない高速道路', '1iWhIGnckuo': '海雲台から蔚山への高速道路 4K', rAQmUsC3Z8E: '晴れた日のソウル オリンピック大路と汝矣島 4K', R5MThLiCDyo: '晴れた日のソウル 江辺北路とロッテタワー 4K', 'jn_eiyZBBGo': '中央自動車道 4K',
      'W-cRiMKTpWw': '蔚山から海雲台への景色のよい地方道 4K', WtuHuanJ7lQ: '済州島1132号線 海岸一周道路', cHTEuEBw_wk: 'カリフォルニア1号線 ビッグサーの断崖 4K', t8eqQpuczIc: '江陵から大関嶺の旧道を越えて', pz6pdnYNa9Q: 'イタリアアルプス ステルヴィオ峠 全区間 4K', '0_WRkKJzY2E': 'ソウル オリンピック大路の夜景ドライブ 4K',
    },
    controls: '操作方法', mine: '自分のカート',
    key: { steer: 'ハンドル', drift: 'ドリフト', boost: 'ブースト', item: 'アイテム', brake: 'ブレーキ', pause: 'ポーズ', keys: '操作キーを隠す', ai: 'AIの画面', sound: '音', full: '全画面' },
    tip: { steer: 'コインを集め、障害物をよける', drift: 'カーブで矢印と一緒に。離すと加速', boost: 'コインでゲージをためて発動', item: '「？」の箱で取ったアイテムを使う', brake: '減速する' },
    needChrome: 'YouTube動画で走るには、PC版ChromeかEdgeの最新版が必要です。自分の動画ファイルなら他のブラウザでも走れます。',
    toMenu: 'メニュー', begin: 'スタート', loadingVideo: '動画を読み込み中…', ready: '準備OK',
    chooseStart: '再生バーで出発する場所を選べます。',
    allow: '許可', allowTitle: '「許可」を押してください', allowText: 'ゲームが前の道を見られるようになります。タブの音声もオンのままで。', dialogTab: 'タブを共有？', dialogAudio: 'タブの音声',
    otherShared: '別の画面が共有されました。もう一度押して、このタブを選んでください。', notShared: '共有が許可されませんでした。もう一度スタートを押して「許可」を選んでください。',
    openTitle: 'ゲームの窓を開いてください', openText: 'このタブは動画を再生するので、閉じないでください。', openGame: 'ゲームを開く',
    popupBlocked: 'ブラウザが新しい窓をブロックしました。アドレスバー右側の表示からポップアップを許可して、もう一度押してください。',
    racingTitle: 'ゲームの窓でレース中', racingText: 'このタブを閉じないでください。広告はここでスキップできます。', showGame: 'ゲームを見る', stop: 'やめる',
    playerLoad: 'YouTubeプレーヤーを読み込めませんでした。インターネット接続か広告ブロッカーを確認してください。', playerSlow: 'YouTubeプレーヤーの準備ができませんでした。少し待ってからもう一度試してください。', playerError: (n) => `YouTubeエラー ${n}`,
    player: { 2: '動画のアドレスが正しくありません。', 5: 'YouTubeプレーヤーでこの動画を再生できませんでした。別の動画を選んでください。', 100: '削除されたか、非公開の動画です。', 101: '投稿者がYouTube以外での再生を許可していない動画です。別の動画を選んでください。', 153: 'YouTubeがこのページを確認できませんでした。アドレスが https:// か http://localhost で始まるか、追跡ブロックの拡張機能が妨げていないかを確認してください。' },
    alone: 'この窓は、メニューでYouTube動画を選ぶと開きます。',
    prepare: '準備中', loadModels: 'カートとコースを読み込み中…', almost: 'もうすぐです…',
    load: { engine: 'AIを読み込み中…', model: '車線モデルを読み込み中…', gpu: 'GPUモードを準備中…', cpu: 'CPUモードを準備中…', shader: 'GPUシェーダーを準備中…', fallback: 'GPUが使えないため、CPUで準備します…' },
    reading: '道を読み取り中', readingText: 'カメラの角度と速度を測っています。', readingAhead: '前の道を先に測っています。', soon: 'まもなくスタート', soonText: '動画の車が動いたら、すぐに出発します。',
    readTips: ['数秒で終わります。', '車が止まっている間は、少し長くかかります。', 'Vキーを押して、道が遠くで消える点をクリックすれば手動でも合わせられます。'],
    waiting: '動画を待っています', waitingText: 'YouTube動画が始まると、道を読み取ります。', waitingAd: '広告はYouTubeのタブでスキップできます。', waitingLong: '時間がかかるときは、YouTubeのタブで動画が再生中か確認してください。',
    buffering: 'YouTubeが動画を読み込んでいます', shareEnded: 'タブの共有が終わりました。メニューに戻って、もう一度始めてください。', failed: '続けられません',
    fileBad: 'この動画ファイルは開けません。MP4(H.264)かWebMを使ってください。', fileShort: '動画が短すぎます。30秒より長いドライブ動画を選んでください。', noCodec: 'このブラウザには、動画を一時的にためるコーデック(WebCodecs)がありません。',
    paused: 'ポーズ', resume: 'レースに戻る', soundOff: '音オフ', soundOn: '音オン', pointSet: '消失点を手動で合わせました',
    place: (n) => ['位', n], placeSay: (n) => `${n}位に上がった！`, combo: 'コンボ', score: (x) => `得点 ×${x}`, points: (n) => `${n}点`,
    start: 'スタート！', light: '信号待ち', startsIn: (n) => `あと${n}秒！`, charge: 'Shift連打でロケットスタート',
    bendAhead: (m, left) => `${m}m先 ${left ? '左' : '右'}カーブ`, bendNow: '今ドリフト！', bendGood: 'ドリフト得点！', bend: 'ドリフト区間', bendSharp: '急カーブ ドリフト区間',
    items: { turbo: 'ターボ', magnet: 'マグネット', shield: 'シールド', rocket: 'ロケット' }, itemGot: (item) => `${item}！ Zで使う`,
    rivals: { bolt: 'イナズマ', acorn: 'ドングリ', mint: 'ミント', plum: 'プラム', peach: 'モモ' }, me: '自分',
    spark: ['', '青い火花', 'オレンジの火花！', '紫の火花！！'], drifted: ['', 'ドリフト加速', 'ナイスドリフト！', '完璧なドリフト！'],
    rocketStart: 'ロケットスタート！', boost: 'ブースト！', pad: '加速パネル', empty: 'ブースト不足', line: 'コイン列コンプリート！ +50', gem: 'ジェム！ コイン+5',
    pass: '本物の車を追い越した！', passOver: '本物の車を跳び越えた！', near: 'ギリギリ追い越し！！', nearOver: '大ジャンプ！', crash: 'ドカン！', lost: (n) => `コイン -${n}`, shielded: 'シールドで防いだ！', smash: '突き破った！', rocketHit: (name) => `${name}に命中！`,
    missionDone: (text) => `ミッション達成: ${text} +500`, warp: '新しい道へ！', finish: 'ゴール！', done: '達成',
    mission: { coin: (n) => `コインを${n}枚集める`, pass: (n) => `本物の車を${n}台追い越す`, near: (n) => `本物の車をギリギリで${n}回かわす`, drift: (n) => `オレンジの火花でドリフト${n}回`, clean: (n) => `${n}秒間ぶつからない`, line: (n) => `コイン列を${n}本集めきる` },
    next: '続けてもう1レース', recordNew: 'この動画の最高記録！', recordBefore: (n) => `この動画の最高記録！ (前回 ${n}点)`, recordFirst: 'この動画の初記録！', recordIs: (n) => `最高記録 ${n}点`,
    stat: { coins: 'コイン', passed: '追い越した車', near: 'ギリギリ', combo: '最高コンボ', crashes: '衝突' },
    ai: (o) => [`AI ${o.backend ?? 'オフ'} ${o.modelMs}ms、毎秒${o.modelHz}回 · 動き ${o.motionMs}ms、毎秒${o.motionHz}回 · 画面 ${o.fps}fps`, o.cam ? `消失点 x ${o.cam.x} 地平線 ${o.cam.y} · カメラの高さ ${o.cam.h}m · 場面転換 ${o.cuts}回` : `自動調整中 ${o.progress}%`, `先に読んだ道 ${o.lead === null ? '最後まで' : `${o.lead}秒`} · 動画の速度 ${o.speed}km/h${o.cars === null ? '' : ` · 本物の車 ${o.cars}台`}`],
    privacy: {
      label: 'プライバシー', close: '閉じる', allow: 'このブラウザからの訪問を記録する', google: 'Googleによるデータの使用',
      why: 'ゲームがどれくらい遊ばれているかを知り、改善するために、Google アナリティクスを使っています。',
      facts: [
        ['記録すること', 'ゲームへの訪問、レースの開始と完走と順位、YouTubeか自分の動画か、言語、端末とブラウザの種類、おおよその地域、訪問元のサイトやリンク。'],
        ['記録しないこと', 'どの動画か（タイトル、リンク、ファイル名）、検索語、共有した画面、お名前、メールアドレス。ヨーロッパからの訪問は、上のスイッチを入れない限り、何も記録しません。'],
        ['保存', '訪問ごとの記録は、Googleが最長14カ月保存します。Cookieにより、このブラウザを90日間識別します。スイッチは siriz.github.io のポートフォリオにも適用されます。'],
      ],
    },
  },
};

const known = (l) => { const base = l?.toLowerCase().split('-')[0]; return Object.hasOwn(TEXT, base ?? '') ? base : null; };

function firstChoice() {
  if (!globalThis.document) return 'en'; // tests outside a browser
  let stored = null;
  try { stored = localStorage.getItem(STORED); } catch { /* no storage */ }
  for (const l of [new URLSearchParams(location.search).get('lang'), stored, ...(navigator.languages ?? [navigator.language])]) if (known(l)) return known(l);
  return 'en';
}

let current = firstChoice();
if (globalThis.document) document.documentElement.lang = current;

export const lang = () => current;

/** The player's own choice: kept for the next visit. */
export function setLang(l) {
  current = known(l) ?? 'en';
  document.documentElement.lang = current;
  localStorage.setItem(STORED, current);
  const url = new URL(location.href);
  if (url.searchParams.has('lang')) { // the choice counts from now on, not the address
    url.searchParams.delete('lang');
    history.replaceState(null, '', url);
  }
}

/** t('key'), t('group.key') or t('key', values…): the text in the current language, lists as lists. */
export function t(key, ...values) {
  const v = key.split('.').reduce((o, k) => o?.[k], TEXT[current]);
  if (v === undefined) return key;
  return typeof v === 'function' ? v(...values) : v;
}

/** 12345 → "12,345" */
export const number = (n) => Math.floor(n).toLocaleString(current);

/** All languages, for tools and tests. */
export const ALL = TEXT;
