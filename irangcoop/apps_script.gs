/**
 * 이랑쿱 포털 · 구글시트 연동 스크립트
 * ---------------------------------------------------------------
 * 1) 이랑쿱_포털_DB 스프레드시트를 엽니다.
 * 2) 확장 프로그램 → Apps Script → 이 코드를 통째로 붙여넣고 저장합니다.
 * 3) 배포 → 새 배포 → 유형: 웹앱
 *    - 설명: 이랑쿱 포털 API
 *    - 다음 사용자로 실행: 나
 *    - 액세스할 수 있는 사용자: 모든 사용자
 *    → 배포 → 웹앱 URL(.../exec) 복사 → 포털 하단 ⚙️ 설정에 붙여넣기
 * 4) 코드를 고친 뒤에는 배포 → 배포 관리 → 수정 → 버전: 새 버전 → 배포.
 *
 * 포털이 쓰는 동작
 *   GET  ?action=ping                 연결 확인
 *   GET  ?action=all                  전체 데이터(원하는 것/강좌/신청/뉴스/후기)
 *   GET  ?action=all&callback=fn      위와 같지만 JSONP(스크립트 태그) 형태
 *   POST {"type":"wish", ...}         원하는 것 남기기(같은 의견은 공감 +1)
 *   POST {"type":"vote", id}          원하는 것 공감 +1
 *   POST {"type":"apply", ...}        강좌 신청(정원이 차면 자동으로 대기)
 *   POST {"type":"review", ...}       수강 후기 남기기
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
  }
};

/* ----------------------------- 웹앱 진입점 ----------------------------- */

function doGet(e) {
  var action = (e && e.parameter && e.parameter.action) || 'all';
  if (action === 'ping') {
    return out_({ ok: true, service: 'irangcoop', time: nowStr_() }, e);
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
    serverTime: nowStr_()
  };
}

/* ------------------------------ 쓰기 동작 ------------------------------ */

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

/* ------------------------------ 도우미 ------------------------------ */

function tab_(name) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    var heads = {
      '원하는것': ['id', '접수시각', '이름', '연락처', '분야', '한줄의견', '공감수', '상태'],
      '강좌목록': ['id', '강좌명', '분야', '상태', '정원', '신청인원', '강사', '일정', '소개', '대표노출'],
      '강좌신청': ['접수시각', '강좌ID', '강좌명', '신청구분', '이름', '연락처', '메모'],
      '주간뉴스': ['주차', '분야', '태그', '제목', '힌트', '링크'],
      '수강후기': ['접수시각', '강좌명', '후기', '이름']
    }[name];
    if (heads) sh.appendRow(heads);
  }
  return sh;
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

/* 시트 편집 화면에 메뉴를 붙여 둡니다(처음 한 번 실행 권한 승인 필요). */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('이랑쿱')
    .addItem('탭·머리글 점검', 'setupTabs_')
    .addItem('웹앱 주소 확인', 'showWebAppUrl_')
    .addToUi();
}

function setupTabs_() {
  Object.keys(CONFIG.tabs).forEach(function (k) { tab_(CONFIG.tabs[k]); });
  SpreadsheetApp.getUi().alert('탭과 머리글을 확인했습니다.');
}

function showWebAppUrl_() {
  SpreadsheetApp.getUi().alert('배포 → 배포 관리에서 웹앱 URL(.../exec)을 확인할 수 있습니다.');
}
