/**
 * 이랑쿱 포털 · 구글시트 연동 스크립트 (설립준비 관리 포함)
 * ---------------------------------------------------------------
 * 1) 이랑쿱_포털_DB 스프레드시트를 엽니다.
 * 2) 확장 프로그램 → Apps Script → 이 코드를 통째로 붙여넣고 저장합니다.
 * 3) 편집기에서 setupSheets() 를 한 번 실행하면 필요한 탭이 모두 자동으로 만들어집니다.
 *    (시트 화면의 [이랑쿱] 메뉴 → 설립준비 탭 만들기 로도 실행할 수 있습니다.)
 * 4) 배포 → 새 배포 → 유형: 웹앱
 *    - 설명: 이랑쿱 포털 API
 *    - 다음 사용자로 실행: 나
 *    - 액세스할 수 있는 사용자: 모든 사용자
 *    → 배포 → 웹앱 URL(.../exec) 복사 → 포털 ⚙️ 설정에 붙여넣기
 * 5) 코드를 고친 뒤에는 배포 → 배포 관리 → 수정 → 버전: 새 버전 → 배포.
 *
 * 포털이 쓰는 동작
 *   GET  ?action=ping                 연결 확인
 *   GET  ?action=all                  전체 데이터(공개 포털 + 설립준비)
 *   GET  ?action=all&callback=fn      위와 같지만 JSONP(스크립트 태그) 형태
 *
 *   POST {"type":"wish", ...}         원하는 것 남기기(같은 의견은 공감 +1)
 *   POST {"type":"vote", id}          원하는 것 공감 +1
 *   POST {"type":"apply", ...}        강좌 신청(정원이 차면 자동으로 대기)
 *   POST {"type":"review", ...}       수강 후기 남기기
 *
 *   POST {"type":"coop.save", table, row}      설립현황/현안/정관조항/조합원/역할/기여활동 저장(없으면 추가)
 *   POST {"type":"coop.delete", table, id}     기여활동 등 행 삭제
 *   POST {"type":"coop.issueComment", ...}     현안 의견
 *   POST {"type":"coop.issueVote", ...}        현안 투표(같은 사람은 선택 변경)
 *   POST {"type":"coop.issueDecision", ...}    현안 결정 확정
 *   POST {"type":"coop.proposal", ...}         정관 수정제안
 *   POST {"type":"coop.proposalStatus", ...}   수정제안 채택/보류/반려(채택 시 원문 반영)
 *   POST {"type":"coop.roleAssign", ...}       맡을 일 담당자 지정
 */

var CONFIG = {
  members: 152,        // 전체 조합원 수 (참여율 계산에 사용)
  lastWeekRate: 82,    // 지난주 참여율(%) — 대시보드 비교값
  timezone: 'Asia/Seoul',
  tabs: {
    wish: '원하는것',
    course: '강좌목록',
    apply: '강좌신청',
    news: '주간뉴스',
    review: '수강후기'
  },
  // 공개 포털에서 자주 쓰는 5개 탭의 머리글
  heads: {
    '원하는것': ['id', '접수시각', '이름', '연락처', '분야', '한줄의견', '공감수', '상태'],
    '강좌목록': ['id', '강좌명', '분야', '상태', '정원', '신청인원', '강사', '일정', '소개', '대표노출'],
    '강좌신청': ['접수시각', '강좌ID', '강좌명', '신청구분', '이름', '연락처', '메모'],
    '주간뉴스': ['주차', '분야', '태그', '제목', '힌트', '링크'],
    '수강후기': ['접수시각', '강좌명', '후기', '이름']
  }
};

/* 설립준비 관리 탭 정의: 탭 이름 + 열(머리글) + 포털 JSON 키 */
var SCHEMA = {
  milestone: {
    tab: '설립현황',
    cols: ['id', '단계', '기한', '상태', '진행률', '메모', '갱신일']
  },
  issue: {
    tab: '설립현안',
    cols: ['id', '제목', '내용', '상태', '제안자', '등록일', '선택지', '결정내용', '결정일', '결정자']
  },
  issueComment: {
    tab: '현안의견',
    cols: ['id', '현안ID', '작성자', '작성일', '의견']
  },
  issueVote: {
    tab: '현안투표',
    cols: ['id', '현안ID', '조합원', '선택지', '시각']
  },
  article: {
    tab: '정관조항',
    cols: ['id', '장', '조번호', '제목', '본문', '쟁점', '확정', '갱신일']
  },
  proposal: {
    tab: '정관수정제안',
    cols: ['id', '조항ID', '제안자', '제안일', '수정문구', '제안사유', '상태']
  },
  memberRow: {
    tab: '조합원현황',
    cols: ['id', '이름', '설립동의', '약정좌수', '약정금액', '납입상태', '납입금액', '납입일', '비고']
  },
  role: {
    tab: '역할맡기',
    cols: ['id', '분야', '할일', '필요인원', '담당자', '갱신일']
  },
  contribution: {
    tab: '기여활동',
    cols: ['id', '기여자', '날짜', '분류', '활동내용', '인정상태']
  }
};

/* 설립준비 초기 샘플 데이터 (coop_seed.json 에서 생성: python3 build_seed.py) */
/*<<COOP_SEED>>*/
var COOP_SEED = {
"설립현황": [
[
"M01",
"설립동의자 모집 (목표 30명)",
"2026-12-05",
"doing",
37,
"현재 11명 동의 · 법정 최소 5명 충족",
"2026-12-03T09:10:00"
],
[
"M02",
"정관 확정",
"2026-12-08",
"doing",
55,
"22개 조항 중 12개 확정 · 쟁점 4건",
"2026-12-03T09:10:00"
],
[
"M03",
"창립총회",
"2026-12-09",
"doing",
35,
"12/9(수) 19:00 마주센터 3층 A룸 · 의사록 준비",
"2026-12-01T21:25:00"
],
[
"M04",
"출자금 납입",
"2026-12-15",
"doing",
73,
"약정 118만 원 중 86만 원 납입",
"2026-12-03T09:10:00"
],
[
"M05",
"설립신고 (광명시)",
"2026-12-19",
"todo",
10,
"정관·창립총회 의사록·출자금 증빙 준비",
"2026-12-02T10:00:00"
],
[
"M06",
"사업자등록·법인계좌 개설",
"2026-12-24",
"todo",
0,
"설립신고 수리 후 진행",
"2026-11-30T10:00:00"
],
[
"M07",
"2027년 1월 강좌 개설",
"2027-01-05",
"todo",
0,
"AI교육·꽃공예·시니어 3개 강좌 우선",
"2026-11-30T10:00:00"
]
],
"설립현안": [
[
"I01",
"정관 제7조, 준조합원 조항을 둘까요?",
"조합원이 아닌 수강생·자원활동가를 준조합원으로 둘지 정하는 조항입니다. 두면 참여 폭이 넓어지지만 의사결정 구조가 흐려질 수 있습니다.",
"의견수렴",
"한지영",
"2026-12-01T20:10:00",
"찬성 · 두자|반대 · 두지 말자",
"",
"",
""
],
[
"I02",
"출자금 1좌, 1만 원으로 할까요 5만 원으로 할까요?",
"설립 초기 운영자금과 조합원 부담 사이에서 정해야 합니다. 1좌 금액은 정관 제9조에 들어갑니다.",
"의견수렴",
"채준배",
"2026-11-29T18:30:00",
"1좌 1만 원|1좌 5만 원",
"",
"",
""
],
[
"I03",
"창립총회 일시·장소 확정",
"12월 9일 창립총회를 어디서, 몇 시에 열지 정합니다. 정관 의결과 임원 선출이 안건입니다.",
"결정완료",
"채준배",
"2026-11-27T10:00:00",
"12/9(수) 19:00 마주센터|12/10(목) 19:00 온라인",
"12월 9일(수) 19:00, 마주센터 3층 A룸. 총회 후 30분간 조합원 소개 시간을 둔다.",
"2026-12-01T21:20:00",
"채준배"
],
[
"I04",
"설립신고 주사무소를 광명시로 둘까요?",
"주사무소 소재지는 설립신고 관할과 사업구역에 영향을 줍니다. 광명시와 서울 임차안을 비교합니다.",
"논의중",
"김미경",
"2026-12-02T14:20:00",
"광명시|서울(임차)",
"",
"",
""
],
[
"I05",
"조합원 가입비 3만 원 책정",
"가입비를 출자금과 별도로 받을지 정합니다. 설립 비용(등록면허세·인쇄·총회)에 씁니다.",
"결정완료",
"홍기석",
"2026-11-25T09:10:00",
"3만 원|받지 않음",
"가입비 3만 원, 출자금과 별도로 받는다. 설립 비용으로 사용하고 남은 금액은 사업 준비비로 넘긴다.",
"2026-11-28T20:40:00",
"채준배"
],
[
"I06",
"2027년 1월 첫 강좌, 몇 개로 시작할까요?",
"설립 직후 첫 강좌를 3개(AI교육·꽃공예·시니어)로 열지, AI교육 1개만 시범 운영할지 정합니다.",
"의견수렴",
"정말순",
"2026-12-02T19:10:00",
"3개 동시 개설|AI교육 1개만",
"",
"",
""
]
],
"현안의견": [
[
"IC01",
"I01",
"박영자",
"2026-12-02T09:12:00",
"수강생 중에 자원봉사까지 해 주시는 분이 있어요. 준조합원으로 두면 좋겠습니다."
],
[
"IC02",
"I01",
"윤태식",
"2026-12-02T11:40:00",
"준조합원이 늘면 총회 의결이 복잡해질 수 있어 상한을 정했으면 합니다."
],
[
"IC03",
"I02",
"최성호",
"2026-11-30T08:55:00",
"5만 원이면 초기 운영자금이 두 배가 됩니다. 대신 가입 문턱이 높아질 수 있어요."
],
[
"IC04",
"I02",
"김미경",
"2026-11-30T12:20:00",
"1만 원으로 시작하고, 나중에 총회에서 올리는 편이 부담이 적습니다."
],
[
"IC05",
"I02",
"홍기석",
"2026-12-01T09:05:00",
"좌수는 여러 개 낼 수 있으니 1좌는 낮게 두고, 많이 내고 싶은 분은 여러 좌로 하면 됩니다."
],
[
"IC06",
"I03",
"박영자",
"2026-11-27T15:30:00",
"평일 저녁이면 직장 다니는 조합원도 올 수 있습니다."
],
[
"IC07",
"I03",
"서지현",
"2026-11-28T09:10:00",
"마주센터는 주차가 어려우니 대중교통 안내를 함께 공지하면 좋겠습니다."
],
[
"IC08",
"I04",
"이정숙",
"2026-12-02T16:40:00",
"조합원 대부분이 광명에 있어 광명시가 맞는 것 같습니다. 사무실은 공유공간을 단기 임차하면 됩니다."
],
[
"IC09",
"I05",
"오순남",
"2026-11-26T10:05:00",
"3만 원이면 부담이 크지 않고, 설립 비용을 조합원이 함께 나누는 의미도 있습니다."
],
[
"IC10",
"I06",
"최성호",
"2026-12-03T08:30:00",
"3개를 열어야 조합원이 각자 맡은 일을 바로 해볼 수 있습니다."
]
],
"현안투표": [
[
"VI01_김미경",
"I01",
"김미경",
"찬성 · 두자",
"2026-12-01T20:10:00"
],
[
"VI01_최성호",
"I01",
"최성호",
"찬성 · 두자",
"2026-12-01T20:10:00"
],
[
"VI01_이정숙",
"I01",
"이정숙",
"찬성 · 두자",
"2026-12-01T20:10:00"
],
[
"VI01_오순남",
"I01",
"오순남",
"찬성 · 두자",
"2026-12-01T20:10:00"
],
[
"VI01_서지현",
"I01",
"서지현",
"찬성 · 두자",
"2026-12-01T20:10:00"
],
[
"VI01_윤태식",
"I01",
"윤태식",
"반대 · 두지 말자",
"2026-12-01T20:10:00"
],
[
"VI01_홍기석",
"I01",
"홍기석",
"반대 · 두지 말자",
"2026-12-01T20:10:00"
],
[
"VI02_김미경",
"I02",
"김미경",
"1좌 1만 원",
"2026-11-29T18:30:00"
],
[
"VI02_이정숙",
"I02",
"이정숙",
"1좌 1만 원",
"2026-11-29T18:30:00"
],
[
"VI02_박영자",
"I02",
"박영자",
"1좌 1만 원",
"2026-11-29T18:30:00"
],
[
"VI02_정말순",
"I02",
"정말순",
"1좌 1만 원",
"2026-11-29T18:30:00"
],
[
"VI02_오순남",
"I02",
"오순남",
"1좌 1만 원",
"2026-11-29T18:30:00"
],
[
"VI02_배수연",
"I02",
"배수연",
"1좌 1만 원",
"2026-11-29T18:30:00"
],
[
"VI02_최성호",
"I02",
"최성호",
"1좌 5만 원",
"2026-11-29T18:30:00"
],
[
"VI02_홍기석",
"I02",
"홍기석",
"1좌 5만 원",
"2026-11-29T18:30:00"
],
[
"VI02_윤태식",
"I02",
"윤태식",
"1좌 5만 원",
"2026-11-29T18:30:00"
],
[
"VI02_채준배",
"I02",
"채준배",
"1좌 5만 원",
"2026-11-29T18:30:00"
],
[
"VI03_김미경",
"I03",
"김미경",
"12/9(수) 19:00 마주센터",
"2026-11-27T10:00:00"
],
[
"VI03_이정숙",
"I03",
"이정숙",
"12/9(수) 19:00 마주센터",
"2026-11-27T10:00:00"
],
[
"VI04_김미경",
"I04",
"김미경",
"광명시",
"2026-12-02T14:20:00"
],
[
"VI04_이정숙",
"I04",
"이정숙",
"광명시",
"2026-12-02T14:20:00"
],
[
"VI04_서지현",
"I04",
"서지현",
"광명시",
"2026-12-02T14:20:00"
],
[
"VI05_김미경",
"I05",
"김미경",
"3만 원",
"2026-11-25T09:10:00"
],
[
"VI05_홍기석",
"I05",
"홍기석",
"3만 원",
"2026-11-25T09:10:00"
],
[
"VI05_오순남",
"I05",
"오순남",
"3만 원",
"2026-11-25T09:10:00"
],
[
"VI06_최성호",
"I06",
"최성호",
"3개 동시 개설",
"2026-12-02T19:10:00"
],
[
"VI06_오순남",
"I06",
"오순남",
"3개 동시 개설",
"2026-12-02T19:10:00"
],
[
"VI06_정말순",
"I06",
"정말순",
"3개 동시 개설",
"2026-12-02T19:10:00"
],
[
"VI06_배수연",
"I06",
"배수연",
"3개 동시 개설",
"2026-12-02T19:10:00"
],
[
"VI06_이정숙",
"I06",
"이정숙",
"AI교육 1개만",
"2026-12-02T19:10:00"
],
[
"VI06_윤태식",
"I06",
"윤태식",
"AI교육 1개만",
"2026-12-02T19:10:00"
]
],
"정관조항": [
[
"A01",
"제1장 총칙",
"제1조",
"목적",
"이 조합은 AI교육, 꽃공예, 신중년·시니어 교육 등 생활 밀착형 교육 사업을 조합원과 지역 주민이 함께 만들어, 조합원의 자립과 지역 공동체의 지속가능한 삶에 이바지함을 목적으로 한다.",
"N",
"Y",
"2026-11-28T21:05:00"
],
[
"A02",
"제1장 총칙",
"제2조",
"명칭과 사무소",
"이 조합은 이랑협동조합이라 하고, 주사무소를 경기도 광명시에 둔다. 필요하면 지부나 출장소를 둘 수 있다.",
"N",
"Y",
"2026-11-26T10:00:00"
],
[
"A03",
"제1장 총칙",
"제3조",
"사업구역",
"사업구역은 광명시와 인접 시·군으로 한다. 온라인 강좌와 콘텐츠 사업은 지역 제한을 두지 않는다.",
"N",
"N",
"2026-11-30T10:00:00"
],
[
"A04",
"제2장 조합원",
"제4조",
"조합원의 자격",
"이 조합의 목적에 찬성하고 출자 1좌 이상을 가진 사람은 조합원이 된다. 법인은 조합원이 될 수 없다.",
"N",
"Y",
"2026-11-26T10:00:00"
],
[
"A05",
"제2장 조합원",
"제5조",
"가입",
"조합원이 되려는 사람은 가입신청서를 내고 이사회의 승인을 받는다. 가입비는 3만 원으로 하며 출자금과 별도로 낸다.",
"N",
"Y",
"2026-11-28T20:40:00"
],
[
"A06",
"제2장 조합원",
"제6조",
"권리와 의무",
"조합원은 총회에서 1인 1표의 의결권을 가지며, 출자금 납입·사업 참여·정관 준수의 의무를 진다.",
"N",
"Y",
"2026-11-26T10:00:00"
],
[
"A07",
"제2장 조합원",
"제7조",
"준조합원",
"이 조합은 조합원이 아닌 사람 중 조합 사업에 참여하는 사람을 준조합원으로 둘 수 있다. 준조합원의 범위와 권리는 이사회가 정한다.",
"Y",
"N",
"2026-12-01T20:10:00"
],
[
"A08",
"제2장 조합원",
"제8조",
"탈퇴와 제명",
"조합원은 30일 전에 알리고 탈퇴할 수 있다. 정관 위반 등으로 총회 의결을 거쳐 제명할 수 있다.",
"N",
"Y",
"2026-11-26T10:00:00"
],
[
"A09",
"제3장 출자·경비",
"제9조",
"출자 1좌의 금액",
"1좌의 금액은 1만 원으로 한다.",
"Y",
"N",
"2026-11-29T18:30:00"
],
[
"A10",
"제3장 출자·경비",
"제10조",
"출자금 납입과 지분",
"조합원은 가입할 때 약정한 출자금을 2026년 12월 15일까지 납입한다. 지분은 납입한 출자금에 비례한다.",
"N",
"N",
"2026-12-01T09:00:00"
],
[
"A11",
"제3장 출자·경비",
"제11조",
"경비의 부담",
"조합의 경비는 사업 수입과 총회 결의로 정한 부담금으로 충당한다.",
"N",
"N",
"2026-11-30T10:00:00"
],
[
"A12",
"제4장 기관",
"제12조",
"총회",
"정기총회는 매년 1회 이사회가 소집한다. 총회는 이 조합의 최고 의결기관으로, 조합원 과반수 출석으로 열고 출석 조합원 과반수 찬성으로 의결한다.",
"N",
"Y",
"2026-11-26T10:00:00"
],
[
"A13",
"제4장 기관",
"제13조",
"임시총회",
"조합원 3분의 1 이상 또는 감사가 요구하면 이사회는 20일 안에 임시총회를 소집한다.",
"N",
"Y",
"2026-11-26T10:00:00"
],
[
"A14",
"제4장 기관",
"제14조",
"이사회",
"이사회는 이사장 1명과 이사 5명 이상으로 구성하고, 조합 사업의 집행과 예산안을 다룬다. 이사의 임기는 3년으로 하며 연임할 수 있다.",
"Y",
"N",
"2026-12-02T18:40:00"
],
[
"A15",
"제4장 기관",
"제15조",
"감사",
"감사 1명을 두고 총회에서 선출한다. 감사는 회계와 업무 집행을 감사해 총회에 보고한다.",
"N",
"N",
"2026-11-30T10:00:00"
],
[
"A16",
"제5장 사업",
"제16조",
"사업의 종류",
"이 조합은 다음 사업을 한다. ① 교육·강좌 사업 ② 강사 양성과 커리큘럼 개발 ③ 지역 공동체 교육 협력 ④ 교육 콘텐츠·교재 개발 ⑤ 조합원 복리와 지역 일자리 사업",
"N",
"Y",
"2026-11-26T10:00:00"
],
[
"A17",
"제5장 사업",
"제17조",
"교육사업의 운영",
"강좌는 조합원의 수요 조사를 바탕으로 개설하고, 수강료는 이사회가 정한다. 이익의 일부는 강사 양성 기금으로 적립한다.",
"N",
"N",
"2026-11-30T10:00:00"
],
[
"A18",
"제5장 사업",
"제18조",
"잉여금의 배분",
"잉여금의 10퍼센트 이상은 법정 적립금으로 두고, 나머지는 사업 재투자와 조합원 배당으로 배분한다. 배당은 납입 출자금의 10퍼센트를 넘지 않는다.",
"Y",
"N",
"2026-12-02T10:20:00"
],
[
"A19",
"제6장 회계",
"제19조",
"회계연도",
"회계연도는 매년 1월 1일부터 12월 31일까지로 한다. 다만 설립 첫해는 설립일부터 12월 31일까지로 한다.",
"N",
"Y",
"2026-11-26T10:00:00"
],
[
"A20",
"제6장 회계",
"제20조",
"결산과 감사",
"조합은 회계연도가 끝난 뒤 3개월 안에 결산서를 만들어 감사의 감사를 받고 정기총회에 보고한다.",
"N",
"N",
"2026-11-30T10:00:00"
],
[
"A21",
"제7장 정관 변경·해산",
"제21조",
"정관의 변경",
"정관 변경은 총회에서 조합원 과반수 출석과 출석 조합원 3분의 2 이상 찬성으로 의결한다.",
"N",
"Y",
"2026-11-26T10:00:00"
],
[
"A22",
"제7장 정관 변경·해산",
"제22조",
"해산",
"해산은 총회에서 조합원 3분의 2 이상 찬성으로 의결한다. 남은 재산은 정관이 정한 목적에 맞게 처분한다.",
"N",
"Y",
"2026-11-26T10:00:00"
]
],
"정관수정제안": [
[
"P04",
"A01",
"김미경",
"2026-11-28T21:05:00",
"이 조합은 AI교육, 꽃공예, 신중년·시니어 교육 등 생활 밀착형 교육 사업을 조합원과 지역 주민이 함께 만들어, 조합원의 자립과 지역 공동체의 지속가능한 삶에 이바지함을 목적으로 한다.",
"‘꽃공예’를 사업 목적에 분명히 넣어 강좌 범위를 흔들리지 않게 하자는 의견입니다.",
"채택"
],
[
"P01",
"A07",
"한지영",
"2026-12-01T20:12:00",
"이 조합은 조합원이 아닌 사람 중 조합 사업에 참여하는 사람을 준조합원으로 둘 수 있다. 준조합원은 조합원 총수의 2분의 1을 넘지 못하며 총회 의결권은 갖지 않는다. 범위와 회비는 이사회가 정한다.",
"준조합원이 늘면 의사결정이 흐려질 수 있어 상한과 의결권을 명확히 하자는 의견입니다.",
"제안"
],
[
"P02",
"A09",
"최성호",
"2026-12-02T09:30:00",
"1좌의 금액은 5만 원으로 하고, 조합원은 1좌 이상 출자한다.",
"출자금 총액이 커져 설립 초기 운영자금이 안정됩니다.",
"제안"
],
[
"P03",
"A14",
"채준배",
"2026-12-02T18:40:00",
"이사회는 이사장 1명과 이사 3명으로 시작하고, 사업이 늘어나면 총회 결의로 이사를 늘린다. 이사의 임기는 3년으로 하며 연임할 수 있다.",
"설립 첫해에는 소수로 빠르게 움직이는 편이 좋습니다.",
"제안"
]
],
"조합원현황": [
[
"MB01",
"김미경",
"Y",
10,
100000,
"완납",
100000,
"2026-11-20",
""
],
[
"MB02",
"이정숙",
"Y",
10,
100000,
"완납",
100000,
"2026-11-21",
""
],
[
"MB03",
"박영자",
"Y",
5,
50000,
"일부납입",
30000,
"2026-11-25",
"12월 10일까지 잔액 납입 예정"
],
[
"MB04",
"최성호",
"Y",
20,
200000,
"완납",
200000,
"2026-11-22",
""
],
[
"MB05",
"정말순",
"Y",
10,
100000,
"미납",
0,
"",
"창립총회 때 납입 예정"
],
[
"MB06",
"한지영",
"Y",
5,
50000,
"일부납입",
20000,
"2026-11-28",
""
],
[
"MB07",
"오순남",
"Y",
5,
50000,
"완납",
50000,
"2026-11-27",
""
],
[
"MB08",
"윤태식",
"Y",
10,
100000,
"미납",
0,
"",
"출자 좌수 재검토 중"
],
[
"MB09",
"배수연",
"N",
3,
30000,
"일부납입",
10000,
"2026-11-30",
"설립동의서 12월 5일 제출 예정"
],
[
"MB10",
"홍기석",
"Y",
10,
100000,
"완납",
100000,
"2026-11-26",
""
],
[
"MB11",
"채준배",
"Y",
20,
200000,
"완납",
200000,
"2026-11-15",
"발기인"
],
[
"MB12",
"서지현",
"Y",
5,
50000,
"완납",
50000,
"2026-12-01",
""
],
[
"MB13",
"문경수",
"N",
5,
50000,
"미납",
0,
"",
"설립동의서 미제출"
]
],
"역할맡기": [
[
"R01",
"행정·설립신고",
"설립신고 서류 준비",
2,
"김미경",
"2026-11-28T10:00:00"
],
[
"R02",
"행정·설립신고",
"관할 시청 신고 접수·대응",
1,
"채준배",
"2026-11-28T10:00:00"
],
[
"R03",
"회계·재무",
"출자금 수납·장부 관리",
2,
"홍기석",
"2026-12-01T10:00:00"
],
[
"R04",
"회계·재무",
"결산·감사 자료 준비",
1,
"",
"2026-11-30T10:00:00"
],
[
"R05",
"교육·콘텐츠",
"AI교육 커리큘럼 설계",
2,
"최성호,윤태식",
"2026-12-02T10:00:00"
],
[
"R06",
"교육·콘텐츠",
"꽃공예 강좌 기획",
2,
"오순남",
"2026-12-02T10:00:00"
],
[
"R07",
"교육·콘텐츠",
"신중년·시니어 강좌 기획",
2,
"정말순",
"2026-12-02T10:00:00"
],
[
"R08",
"홍보·조합원모집",
"포스터·SNS 홍보",
1,
"이정숙",
"2026-11-30T10:00:00"
],
[
"R09",
"홍보·조합원모집",
"설명회·모집 상담",
3,
"김미경,서지현",
"2026-12-01T10:00:00"
],
[
"R10",
"총회·행사 지원",
"창립총회 진행·접수",
3,
"박영자,배수연",
"2026-12-02T10:00:00"
],
[
"R11",
"총회·행사 지원",
"다과·현장 정리",
2,
"배수연",
"2026-12-02T10:00:00"
]
],
"기여활동": [
[
"CT01",
"채준배",
"2026-12-02",
"정관",
"정관 초안 22개 조항 검토·정리",
"인정"
],
[
"CT02",
"김미경",
"2026-12-01",
"조합원 모집",
"지인 3명 가입 상담, 동의서 1건 접수",
"인정"
],
[
"CT03",
"이정숙",
"2026-11-30",
"홍보",
"창립총회 포스터 시안 작성",
"인정"
],
[
"CT04",
"최성호",
"2026-11-29",
"행정",
"설립신고 서류 목록 정리",
"확인중"
],
[
"CT05",
"정말순",
"2026-11-28",
"행사",
"창립총회 장소 답사·예약",
"인정"
],
[
"CT06",
"박영자",
"2026-11-27",
"교육",
"AI 강좌 커리큘럼 회의 참여",
"확인중"
],
[
"CT07",
"서지현",
"2026-11-26",
"회계",
"출자금 입금 내역 대조",
"인정"
]
]
};
/*<</COOP_SEED>>*/

/* ----------------------------- 웹앱 진입점 ----------------------------- */

function doGet(e) {
  var action = (e && e.parameter && e.parameter.action) || 'all';
  if (action === 'ping') {
    return out_({ ok: true, service: 'irangcoop', version: 2, time: nowStr_() }, e);
  }
  return out_(readAll_(), e);
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    lock.waitLock(15000);
    var res;
    if (body.type === 'wish') res = addWish_(body);
    else if (body.type === 'vote') res = addVote_(body);
    else if (body.type === 'apply') res = addApply_(body);
    else if (body.type === 'review') res = addReview_(body);
    else if (body.type === 'coop.save') res = coopSave_(body);
    else if (body.type === 'coop.delete') res = coopDelete_(body);
    else if (body.type === 'coop.issueComment') res = coopIssueComment_(body);
    else if (body.type === 'coop.issueVote') res = coopIssueVote_(body);
    else if (body.type === 'coop.issueDecision') res = coopIssueDecision_(body);
    else if (body.type === 'coop.proposal') res = coopProposal_(body);
    else if (body.type === 'coop.proposalStatus') res = coopProposalStatus_(body);
    else if (body.type === 'coop.roleAssign') res = coopRoleAssign_(body);
    else res = { ok: false, error: 'unknown_type' };
    return out_(res, e);
  } catch (err) {
    return out_({ ok: false, error: String(err) }, e);
  } finally {
    try { lock.releaseLock(); } catch (ignore) {}
  }
}

/* ------------------------------ 데이터 읽기 ------------------------------ */

function readAll_() {
  var wishes = readRows_(CONFIG.tabs.wish).map(function (r) {
    return {
      id: String(r['id'] || ''),
      at: fmt_(r['접수시각']),
      name: String(r['이름'] || ''),
      contact: String(r['연락처'] || ''),
      field: String(r['분야'] || '기타'),
      text: String(r['한줄의견'] || ''),
      votes: Number(r['공감수'] || 0),
      status: String(r['상태'] || '검토 대기')
    };
  });

  var courses = readRows_(CONFIG.tabs.course).map(function (r) {
    return {
      id: String(r['id'] || ''),
      title: String(r['강좌명'] || ''),
      field: String(r['분야'] || '기타'),
      status: String(r['상태'] || '모집중'),
      cap: Number(r['정원'] || 0),
      enrolled: Number(r['신청인원'] || 0),
      teacher: String(r['강사'] || ''),
      schedule: String(r['일정'] || ''),
      desc: String(r['소개'] || ''),
      featured: String(r['대표노출'] || '').toUpperCase() === 'Y'
    };
  });

  var applications = readRows_(CONFIG.tabs.apply).map(function (r) {
    return {
      at: fmt_(r['접수시각']),
      courseId: String(r['강좌ID'] || ''),
      courseName: String(r['강좌명'] || ''),
      type: String(r['신청구분'] || '신청'),
      name: String(r['이름'] || ''),
      contact: String(r['연락처'] || ''),
      memo: String(r['메모'] || '')
    };
  });

  var news = readRows_(CONFIG.tabs.news).map(function (r) {
    return {
      week: String(r['주차'] || ''),
      field: String(r['분야'] || '기타'),
      tag: String(r['태그'] || ''),
      title: String(r['제목'] || ''),
      hint: String(r['힌트'] || ''),
      link: String(r['링크'] || '')
    };
  });

  var reviews = readRows_(CONFIG.tabs.review).map(function (r) {
    return {
      at: fmt_(r['접수시각']),
      course: String(r['강좌명'] || ''),
      text: String(r['후기'] || ''),
      name: String(r['이름'] || '조합원')
    };
  });

  return {
    ok: true,
    meta: { members: CONFIG.members, lastWeekRate: CONFIG.lastWeekRate },
    wishes: wishes,
    courses: courses,
    applications: applications,
    news: news,
    reviews: reviews,
    coop: readCoop_(),
    serverTime: nowStr_()
  };
}

function readCoop_() {
  var issuesRaw = readRows_(SCHEMA.issue.tab);
  var comments = readRows_(SCHEMA.issueComment.tab);
  var votes = readRows_(SCHEMA.issueVote.tab);
  var proposalsRaw = readRows_(SCHEMA.proposal.tab);

  var milestones = readRows_(SCHEMA.milestone.tab).map(function (r) {
    return {
      id: s_(r['id']),
      name: s_(r['단계']),
      due: s_(r['기한']),
      status: s_(r['상태']) || 'todo',
      pct: Number(r['진행률'] || 0),
      note: s_(r['메모']),
      updatedAt: fmt_(r['갱신일'])
    };
  });

  var issues = issuesRaw.map(function (r) {
    var id = s_(r['id']);
    return {
      id: id,
      title: s_(r['제목']),
      body: s_(r['내용']),
      status: s_(r['상태']) || '논의중',
      by: s_(r['제안자']),
      at: fmt_(r['등록일']),
      options: s_(r['선택지']).split('|').filter(function (x) { return x.trim() !== ''; }),
      decision: s_(r['결정내용']),
      decidedAt: fmt_(r['결정일']),
      decidedBy: s_(r['결정자']),
      comments: comments.filter(function (c) { return s_(c['현안ID']) === id; }).map(function (c) {
        return { id: s_(c['id']), by: s_(c['작성자']), at: fmt_(c['작성일']), text: s_(c['의견']) };
      }),
      votes: votes.filter(function (v) { return s_(v['현안ID']) === id; }).map(function (v) {
        return { by: s_(v['조합원']), option: s_(v['선택지']) };
      })
    };
  });

  var articles = readRows_(SCHEMA.article.tab).map(function (r) {
    var id = s_(r['id']);
    return {
      id: id,
      chapter: s_(r['장']),
      no: s_(r['조번호']),
      title: s_(r['제목']),
      body: s_(r['본문']),
      contested: s_(r['쟁점']).toUpperCase() === 'Y',
      confirmed: s_(r['확정']).toUpperCase() === 'Y',
      updatedAt: fmt_(r['갱신일']),
      proposals: proposalsRaw.filter(function (p) { return s_(p['조항ID']) === id; }).map(function (p) {
        return {
          id: s_(p['id']),
          by: s_(p['제안자']),
          at: fmt_(p['제안일']),
          text: s_(p['수정문구']),
          reason: s_(p['제안사유']),
          status: s_(p['상태']) || '제안'
        };
      })
    };
  });

  var members = readRows_(SCHEMA.memberRow.tab).map(function (r) {
    return {
      id: s_(r['id']),
      name: s_(r['이름']),
      agree: s_(r['설립동의']).toUpperCase() === 'Y',
      shares: Number(r['약정좌수'] || 0),
      amount: Number(r['약정금액'] || 0),
      paid: s_(r['납입상태']) || '미납',
      paidAmount: Number(r['납입금액'] || 0),
      paidAt: fmt_(r['납입일']),
      note: s_(r['비고'])
    };
  });

  var roles = readRows_(SCHEMA.role.tab).map(function (r) {
    var names = s_(r['담당자']).split(',').map(function (x) { return x.trim(); }).filter(function (x) { return x !== ''; });
    return {
      id: s_(r['id']),
      area: s_(r['분야']),
      task: s_(r['할일']),
      need: Number(r['필요인원'] || 1),
      assignees: names,
      updatedAt: fmt_(r['갱신일'])
    };
  });

  var contributions = readRows_(SCHEMA.contribution.tab).map(function (r) {
    return {
      id: s_(r['id']),
      by: s_(r['기여자']),
      date: s_(r['날짜']),
      category: s_(r['분류']),
      content: s_(r['활동내용']),
      status: s_(r['인정상태']) || '확인중'
    };
  });

  return {
    milestones: milestones,
    issues: issues,
    articles: articles,
    members: members,
    roles: roles,
    contributions: contributions
  };
}

/* ------------------------------ 공개 포털 쓰기 ------------------------------ */

function addWish_(body) {
  var text = String(body.text || '').trim();
  if (!text) return { ok: false, error: 'empty_text' };
  var name = String(body.name || '').trim() || '익명 조합원';
  var contact = String(body.contact || '').trim();
  var field = String(body.field || '기타').trim();
  var sh = tab_(CONFIG.tabs.wish);
  var rows = readRows_(CONFIG.tabs.wish);
  var key = normalize_(text);

  for (var i = 0; i < rows.length; i++) {
    if (normalize_(rows[i]['한줄의견']) === key) {
      var rowIndex = i + 2; // 머리글 1행 + 1-based
      var votes = Number(rows[i]['공감수'] || 0) + 1;
      sh.getRange(rowIndex, 7).setValue(votes);
      return { ok: true, action: 'merged', id: String(rows[i]['id'] || ''), votes: votes };
    }
  }

  var id = nextId_('W', rows.length);
  sh.appendRow([id, nowStr_(), name, contact, field, text, 1, '신규']);
  return { ok: true, action: 'added', id: id, votes: 1 };
}

function addVote_(body) {
  var id = String(body.id || '');
  var rows = readRows_(CONFIG.tabs.wish);
  var sh = tab_(CONFIG.tabs.wish);
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i]['id'] || '') === id) {
      var votes = Number(rows[i]['공감수'] || 0) + 1;
      sh.getRange(i + 2, 7).setValue(votes);
      return { ok: true, id: id, votes: votes };
    }
  }
  return { ok: false, error: 'not_found', id: id };
}

function addApply_(body) {
  var courseId = String(body.courseId || '');
  var courses = readRows_(CONFIG.tabs.course);
  var shCourse = tab_(CONFIG.tabs.course);
  var course = null, rowIndex = -1;
  for (var i = 0; i < courses.length; i++) {
    if (String(courses[i]['id'] || '') === courseId) { course = courses[i]; rowIndex = i + 2; break; }
  }
  if (!course) return { ok: false, error: 'course_not_found', courseId: courseId };

  var cap = Number(course['정원'] || 0);
  var enrolled = Number(course['신청인원'] || 0);
  var type = (cap > 0 && enrolled >= cap) ? '대기' : '신청';
  if (type === '신청') shCourse.getRange(rowIndex, 6).setValue(enrolled + 1);

  tab_(CONFIG.tabs.apply).appendRow([
    nowStr_(),
    courseId,
    String(course['강좌명'] || body.courseName || ''),
    type,
    String(body.name || '').trim(),
    String(body.contact || '').trim(),
    String(body.memo || '').trim()
  ]);
  return { ok: true, type: type, courseId: courseId, enrolled: type === '신청' ? enrolled + 1 : enrolled, cap: cap };
}

function addReview_(body) {
  var text = String(body.text || '').trim();
  if (!text) return { ok: false, error: 'empty_text' };
  tab_(CONFIG.tabs.review).appendRow([
    nowStr_(),
    String(body.course || '').trim(),
    text,
    String(body.name || '').trim() || '조합원'
  ]);
  return { ok: true };
}

/* ------------------------------ 설립준비 쓰기 ------------------------------ */

function coopSave_(body) {
  var sc = SCHEMA[body.table];
  if (!sc) return { ok: false, error: 'unknown_table', table: body.table };
  var row = body.row || {};
  if (!row.id) return { ok: false, error: 'missing_id' };
  var vals = sc.cols.map(function (c) {
    var v = row[c];
    if (c === '갱신일' || c === '결정일' || c === '등록일' || c === '작성일' || c === '제안일' || c === '시각') {
      return v ? fmtIn_(v) : '';
    }
    return v === undefined || v === null ? '' : v;
  });
  upsertRow_(sc, row.id, vals);
  return { ok: true, table: body.table, id: row.id };
}

function coopDelete_(body) {
  var sc = SCHEMA[body.table];
  if (!sc) return { ok: false, error: 'unknown_table', table: body.table };
  var sh = ensureSheet_(sc);
  var rows = readRows_(sc.tab);
  for (var i = 0; i < rows.length; i++) {
    if (s_(rows[i]['id']) === String(body.id)) {
      sh.deleteRow(i + 2);
      return { ok: true, table: body.table, id: body.id };
    }
  }
  return { ok: false, error: 'not_found', id: body.id };
}

function coopIssueComment_(body) {
  var id = String(body.id || '') || nextId_('IC', readRows_(SCHEMA.issueComment.tab).length);
  var vals = [id, String(body.issueId || ''), String(body.by || '조합원'), nowStr_(), String(body.text || '').trim()];
  if (!vals[4]) return { ok: false, error: 'empty_text' };
  upsertRow_(SCHEMA.issueComment, id, vals);
  return { ok: true, id: id, issueId: vals[1] };
}

function coopIssueVote_(body) {
  var issueId = String(body.issueId || '');
  var by = String(body.by || '').trim() || '조합원';
  var option = String(body.option || '').trim();
  if (!issueId || !option) return { ok: false, error: 'missing' };
  var id = 'V' + issueId + '_' + by;
  upsertRow_(SCHEMA.issueVote, id, [id, issueId, by, option, nowStr_()]);
  return { ok: true, issueId: issueId, by: by, option: option };
}

function coopIssueDecision_(body) {
  var issueId = String(body.issueId || '');
  var text = String(body.text || '').trim();
  if (!issueId || !text) return { ok: false, error: 'missing' };
  var sh = ensureSheet_(SCHEMA.issue);
  var rows = readRows_(SCHEMA.issue.tab);
  var cols = SCHEMA.issue.cols;
  for (var i = 0; i < rows.length; i++) {
    if (s_(rows[i]['id']) === issueId) {
      var r = i + 2;
      sh.getRange(r, cols.indexOf('상태') + 1).setValue('결정완료');
      sh.getRange(r, cols.indexOf('결정내용') + 1).setValue(text);
      sh.getRange(r, cols.indexOf('결정일') + 1).setValue(body.at ? fmtIn_(body.at) : nowStr_());
      sh.getRange(r, cols.indexOf('결정자') + 1).setValue(String(body.by || '관리자'));
      return { ok: true, issueId: issueId };
    }
  }
  return { ok: false, error: 'not_found', issueId: issueId };
}

function coopProposal_(body) {
  var id = String(body.id || '') || nextId_('P', readRows_(SCHEMA.proposal.tab).length);
  var text = String(body.text || '').trim();
  if (!String(body.articleId || '') || !text) return { ok: false, error: 'missing' };
  upsertRow_(SCHEMA.proposal, id, [
    id,
    String(body.articleId),
    String(body.by || '조합원'),
    nowStr_(),
    text,
    String(body.reason || ''),
    '제안'
  ]);
  return { ok: true, id: id, articleId: body.articleId };
}

function coopProposalStatus_(body) {
  var proposalId = String(body.proposalId || '');
  var status = String(body.status || '');
  var rows = readRows_(SCHEMA.proposal.tab);
  var sh = ensureSheet_(SCHEMA.proposal);
  var cols = SCHEMA.proposal.cols;
  for (var i = 0; i < rows.length; i++) {
    if (s_(rows[i]['id']) === proposalId) {
      sh.getRange(i + 2, cols.indexOf('상태') + 1).setValue(status);
      return { ok: true, id: proposalId, status: status };
    }
  }
  return { ok: false, error: 'not_found', id: proposalId };
}

function coopRoleAssign_(body) {
  var roleId = String(body.roleId || '');
  var names = (body.assignees || []).join(',');
  var rows = readRows_(SCHEMA.role.tab);
  var sh = ensureSheet_(SCHEMA.role);
  var cols = SCHEMA.role.cols;
  for (var i = 0; i < rows.length; i++) {
    if (s_(rows[i]['id']) === roleId) {
      sh.getRange(i + 2, cols.indexOf('담당자') + 1).setValue(names);
      sh.getRange(i + 2, cols.indexOf('갱신일') + 1).setValue(nowStr_());
      return { ok: true, id: roleId, assignees: body.assignees || [] };
    }
  }
  return { ok: false, error: 'not_found', id: roleId };
}

/* ------------------------------ 도우미 ------------------------------ */

function s_(v) { return String(v === null || v === undefined ? '' : v).trim(); }

function tab_(name) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    var heads = CONFIG.heads[name];
    if (heads) sh.appendRow(heads);
  }
  return sh;
}

function ensureSheet_(sc) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(sc.tab);
  if (!sh) {
    sh = ss.insertSheet(sc.tab);
  }
  if (sh.getLastRow() === 0) sh.appendRow(sc.cols);
  return sh;
}

function upsertRow_(sc, id, vals) {
  var sh = ensureSheet_(sc);
  var rows = readRows_(sc.tab);
  for (var i = 0; i < rows.length; i++) {
    if (s_(rows[i]['id']) === String(id)) {
      sh.getRange(i + 2, 1, 1, vals.length).setValues([vals]);
      return true;
    }
  }
  sh.appendRow(vals);
  return true;
}

function readRows_(name) {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sh) return [];
  var values = sh.getDataRange().getValues();
  if (values.length < 2) return [];
  var head = values[0].map(function (h) { return String(h).trim(); });
  var out = [];
  for (var i = 1; i < values.length; i++) {
    var row = values[i];
    if (row.join('').trim() === '') continue;
    var obj = {};
    for (var j = 0; j < head.length; j++) obj[head[j]] = row[j];
    out.push(obj);
  }
  return out;
}

function nextId_(prefix, count) {
  return prefix + ('000' + (count + 1)).slice(-3);
}

function normalize_(s) {
  return String(s || '').replace(/\s+/g, '').toLowerCase();
}

function fmt_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, CONFIG.timezone, "yyyy-MM-dd'T'HH:mm:ss");
  return String(v || '');
}

function fmtIn_(v) {
  var d = v instanceof Date ? v : new Date(String(v));
  if (isNaN(d.getTime())) return String(v || '');
  return Utilities.formatDate(d, CONFIG.timezone, "yyyy-MM-dd'T'HH:mm:ss");
}

function nowStr_() {
  return Utilities.formatDate(new Date(), CONFIG.timezone, "yyyy-MM-dd'T'HH:mm:ss");
}

function out_(obj, e) {
  var json = JSON.stringify(obj);
  var cb = e && e.parameter && e.parameter.callback;
  if (cb) {
    return ContentService.createTextOutput(cb + '(' + json + ');')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}

/* ------------------------------ 시트 준비 ------------------------------ */

/**
 * 필요한 탭을 한 번에 만듭니다. 편집기에서 이 함수를 선택해 실행하세요.
 * (이미 있으면 머리글만 확인합니다.)
 */
function setupSheets() {
  Object.keys(CONFIG.heads).forEach(function (name) {
    tab_(name);
  });
  Object.keys(SCHEMA).forEach(function (k) {
    ensureSheet_(SCHEMA[k]);
  });
  var added = seedCoopRows_();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var tabs = Object.keys(CONFIG.heads).concat(Object.keys(SCHEMA).map(function (k) { return SCHEMA[k].tab; }));
  Logger.log('탭 ' + tabs.length + '개 준비 완료: ' + tabs.join(', '));
  Logger.log('샘플 데이터 ' + added + '행 입력');
  Logger.log('스프레드시트: ' + ss.getUrl());
  try {
    SpreadsheetApp.getUi().alert('탭 ' + tabs.length + '개와 샘플 데이터 ' + added + '행을 준비했습니다.\n' + ss.getUrl());
  } catch (ignore) {}
}

/**
 * 비어 있는(머리글만 있는) 탭에만 샘플 데이터를 넣습니다.
 * 이미 내용이 있는 탭은 건드리지 않으므로 여러 번 실행해도 안전합니다.
 */
function seedCoopRows_() {
  var added = 0;
  Object.keys(COOP_SEED || {}).forEach(function (tabName) {
    var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(tabName);
    if (!sh) return;
    var rows = COOP_SEED[tabName] || [];
    if (!rows.length) return;
    if (sh.getLastRow() > 1) return;  // 이미 데이터가 있으면 그대로 둔다
    sh.getRange(2, 1, rows.length, rows[0].length).setValues(rows);
    added += rows.length;
  });
  return added;
}

/* 시트 편집 화면에 메뉴를 붙여 둡니다(처음 한 번 실행 권한 승인 필요). */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('이랑쿱')
    .addItem('탭·머리글 점검(공개 포털)', 'setupTabs_')
    .addItem('설립준비 탭 만들기', 'setupSheets')
    .addItem('웹앱 주소 확인', 'showWebAppUrl_')
    .addToUi();
}

function setupTabs_() {
  Object.keys(CONFIG.heads).forEach(function (name) { tab_(name); });
  SpreadsheetApp.getUi().alert('공개 포털 탭과 머리글을 확인했습니다.');
}

function showWebAppUrl_() {
  SpreadsheetApp.getUi().alert('배포 → 배포 관리에서 웹앱 URL(.../exec)을 확인할 수 있습니다.');
}
