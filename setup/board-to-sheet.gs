/**
 * 데일리홈케어 고객 게시판 ↔ 구글 스프레드시트
 *  - 홈페이지(board.html)에서 쓴 글이 '게시판' 시트에 한 줄로 저장되고, 공개된 글이 홈페이지 목록에 보입니다.
 *  - 견적 문의(quote-form-to-sheet.gs)와는 다른 스프레드시트·다른 웹 앱으로 따로 둡니다.
 *
 * 설치 순서
 *  1) 구글 스프레드시트를 새로 만든다 (이름 예: 데일리홈케어 고객게시판)
 *  2) [확장 프로그램] → [Apps Script] 를 열고, 기존 내용을 지운 뒤 이 파일 전체를 붙여 넣고 저장
 *  3) 함수 목록에서 setupBoard 를 골라 [실행] → 권한 승인 → '게시판' 시트와 테스트 메일 확인
 *  4) [배포] → [새 배포] → 유형 "웹 앱" (실행 계정 : 나 / 액세스 권한 : 모든 사용자) → [배포]
 *  5) "웹 앱 URL" (https://script.google.com/macros/s/…/exec) 을 board.html 의 data-api="BOARD_ENDPOINT_HERE" 자리에 넣는다
 *  코드를 고친 뒤에는 [배포] → [배포 관리] → 연필 → 버전 "새 버전" 으로 다시 배포해야 반영됩니다.
 *
 * 시트에서 관리하는 법
 *  - 숨기기 : '공개' 체크를 끄면 홈페이지에서 바로 사라집니다(기록은 남음). 다시 켜면 다시 보입니다.
 *  - 지우기 : 줄을 통째로 삭제하면 완전히 사라집니다.
 *  - 답변   : '답변' 칸에 적으면 그 글 아래에 '데일리홈케어 답변'으로 보이고, 답변일시가 자동으로 찍힙니다.
 *  - 인터넷 주소가 들어간 글은 '공개' 가 꺼진 채로 들어옵니다('관리 메모' 확인). 괜찮으면 체크를 켜 주세요.
 *  - '비밀번호(암호화)' 칸은 고객 비밀번호를 되돌릴 수 없게 바꾼 값입니다. 고치거나 지우지 마세요.
 */
const SHEET_NAME = '게시판';
const NOTIFY_EMAIL = 'jwe9787@naver.com';   // 새 글 알림을 받을 주소 (비우면 메일 안 보냄)
const REPLY_NAME = '데일리홈케어';
const TYPES = ['후기', '불만', '문의', '기타'];
const LIST_LIMIT = 300;                      // 홈페이지에 보여 줄 최근 글 수

const HEADERS = ['번호', '작성일시', '종류', '이름', '제목', '내용', '공개', '답변', '답변일시',
                 '수정일시', '관리 메모', '비밀번호(암호화·수정 금지)'];
const C = { id: 1, date: 2, type: 3, name: 4, title: 5, body: 6, open: 7, reply: 8, replyAt: 9,
            editedAt: 10, memo: 11, pw: 12 };

const LINK_RE = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|kr|co|io|me|ly|xyz|shop|site|top|info|biz|link|app)\b|open\.kakao|t\.me\/)/i;

/* ---------- 홈페이지 → 목록 읽기 ---------- */
function doGet(e) {
  try {
    const sheet = getSheet_();
    const rows = sheet.getLastRow() > 1 ? sheet.getRange(2, 1, sheet.getLastRow() - 1, HEADERS.length).getValues() : [];
    const posts = [];
    for (let i = rows.length - 1; i >= 0 && posts.length < LIST_LIMIT; i--) {
      const r = rows[i];
      if (r[C.open - 1] !== true || !r[C.id - 1]) continue;
      posts.push({
        id: Number(r[C.id - 1]),
        date: fmt_(r[C.date - 1]),
        type: String(r[C.type - 1] || '기타'),
        name: mask_(unq_(r[C.name - 1])),
        title: mask_(unq_(r[C.title - 1])),
        body: mask_(unq_(r[C.body - 1])),
        edited: !!r[C.editedAt - 1],
        reply: unq_(r[C.reply - 1]),
        replyDate: r[C.reply - 1] ? fmt_(r[C.replyAt - 1]) : ''
      });
    }
    return json_({ ok: true, replyName: REPLY_NAME, posts: posts });
  } catch (err) {
    return json_({ ok: false, error: '목록을 읽지 못했습니다.' });
  }
}

/* ---------- 홈페이지 → 쓰기 · 비밀번호 확인 · 수정 · 삭제 ---------- */
function doPost(e) {
  const p = (e && e.parameter) || {};
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return json_({ ok: false, error: '잠시 뒤 다시 시도해 주세요.' });
  try {
    if (p.action === 'create') return create_(p);
    if (p.action === 'check' || p.action === 'edit' || p.action === 'delete') return own_(p);
    return json_({ ok: false, error: '알 수 없는 요청입니다.' });
  } catch (err) {
    return json_({ ok: false, error: '처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요.' });
  } finally {
    lock.releaseLock();
  }
}

function create_(p) {
  if (p.website) return json_({ ok: true, id: 0 });                          // 자동 입력 봇은 조용히 무시
  const t = Number(p.t);
  if (!t || Date.now() - t < 3000) return json_({ ok: false, error: '조금 뒤에 다시 눌러 주세요.' });
  const bad = check_(p, true);
  if (bad) return json_({ ok: false, error: bad });
  if (p.agree !== '동의') return json_({ ok: false, error: '개인정보 수집·이용에 동의해 주세요.' });

  const cache = CacheService.getScriptCache();
  const burst = Number(cache.get('burst') || 0);
  if (burst >= 6) return json_({ ok: false, error: '지금 글이 많이 올라오고 있습니다. 1분 뒤 다시 시도해 주세요.' });
  cache.put('burst', String(burst + 1), 60);
  const dupKey = 'dup_' + digest_(clean_(p.body, 2000)).slice(0, 40);
  if (cache.get(dupKey)) return json_({ ok: false, error: '같은 내용의 글이 방금 등록되었습니다.' });

  const sheet = getSheet_();
  const id = nextId_(sheet);
  const title = clean_(p.title, 60), body = clean_(p.body, 2000), name = clean_(p.name, 12);
  const hasLink = hasLink_(title + ' ' + body + ' ' + name);
  const salt = Utilities.getUuid();
  sheet.appendRow([id, new Date(), p.type, safe_(name), safe_(title), safe_(body), !hasLink, '', '', '',
                   hasLink ? '인터넷 주소 포함 — 확인 후 공개 체크' : '', 'v1$' + salt + '$' + hashPw_(p.pw, salt)]);
  sheet.getRange(sheet.getLastRow(), C.open).insertCheckboxes().setValue(!hasLink);   // 공개 = 체크칸
  cache.put(dupKey, '1', 600);

  notify_(id, p.type, name, title, body, hasLink);
  return json_({ ok: true, id: id, pending: hasLink });
}

/** 작성자 본인 확인이 필요한 요청 : check(비밀번호만 확인) · edit · delete */
function own_(p) {
  const id = Number(p.id);
  if (!id || !p.pw) return json_({ ok: false, error: '비밀번호를 입력해 주세요.' });
  const cache = CacheService.getScriptCache();
  const failKey = 'fail_' + id;
  const fails = Number(cache.get(failKey) || 0);
  if (fails >= 5) return json_({ ok: false, error: '비밀번호를 여러 번 틀려 10분 동안 잠겼습니다.' });

  const sheet = getSheet_();
  const row = findRow_(sheet, id);
  if (!row) return json_({ ok: false, error: '글을 찾을 수 없습니다.' });
  const vals = sheet.getRange(row, 1, 1, HEADERS.length).getValues()[0];
  if (vals[C.open - 1] !== true) return json_({ ok: false, error: '글을 찾을 수 없습니다.' });
  if (!verifyPw_(String(p.pw), String(vals[C.pw - 1]))) {
    cache.put(failKey, String(fails + 1), 600);
    return json_({ ok: false, error: '비밀번호가 맞지 않습니다.' });
  }
  cache.remove(failKey);

  if (p.action === 'check') {
    return json_({ ok: true, post: { type: vals[C.type - 1], title: unq_(vals[C.title - 1]), body: unq_(vals[C.body - 1]) } });
  }
  if (p.action === 'delete') {
    sheet.deleteRow(row);
    return json_({ ok: true });
  }
  const bad = check_(p, false);
  if (bad) return json_({ ok: false, error: bad });
  const title = clean_(p.title, 60), body = clean_(p.body, 2000);
  const hasLink = hasLink_(title + ' ' + body);
  sheet.getRange(row, C.type, 1, 4).setValues([[p.type, vals[C.name - 1], safe_(title), safe_(body)]]);
  sheet.getRange(row, C.editedAt).setValue(new Date());
  if (hasLink) {
    sheet.getRange(row, C.open).setValue(false);
    sheet.getRange(row, C.memo).setValue('수정 글에 인터넷 주소 포함 — 확인 후 공개 체크');
  }
  return json_({ ok: true, pending: hasLink });
}

/* ---------- 시트에서 '답변' 을 적으면 답변일시 자동 기록 (단순 트리거, 따로 설정 필요 없음) ---------- */
function onEdit(e) {
  if (!e || !e.range) return;
  const sh = e.range.getSheet();
  if (sh.getName() !== SHEET_NAME || e.range.getRow() < 2) return;
  if (e.range.getColumn() <= C.reply && e.range.getLastColumn() >= C.reply) {
    for (let r = e.range.getRow(); r <= e.range.getLastRow(); r++) {
      const v = sh.getRange(r, C.reply).getValue();
      sh.getRange(r, C.replyAt).setValue(v ? new Date() : '');
    }
  }
}

/* ---------- 처음 한 번 편집기에서 실행 ---------- */
function setupBoard() {
  const sheet = getSheet_();
  sheet.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold').setBackground('#111F44').setFontColor('#FFFFFF');
  sheet.getRange('B:B').setNumberFormat('yyyy-mm-dd hh:mm');
  sheet.getRange('I:J').setNumberFormat('yyyy-mm-dd hh:mm');
  sheet.setColumnWidth(C.title, 220);
  sheet.setColumnWidth(C.body, 360);
  sheet.setColumnWidth(C.reply, 300);
  sheet.setColumnWidth(C.memo, 220);
  pepper_();
  if (NOTIFY_EMAIL) {
    MailApp.sendEmail(NOTIFY_EMAIL, '[고객 게시판] 연결 테스트',
      '고객 게시판 연결 테스트 메일입니다. 이 메일이 보이면 알림 설정이 끝난 것입니다.\n\n시트 열기 : ' +
      SpreadsheetApp.getActiveSpreadsheet().getUrl());
  }
  Logger.log('완료: 게시판 시트 준비 → 이제 [배포] → [새 배포] 를 진행하세요.');
}

/* ---------- 도움 함수 ---------- */
function getSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) sheet = ss.insertSheet(SHEET_NAME);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADERS);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

/** 입력 점검 : 문제가 있으면 안내 문장, 없으면 '' */
function check_(p, isNew) {
  if (TYPES.indexOf(p.type) < 0) return '글 종류를 골라 주세요.';
  if (isNew) {
    const n = clean_(p.name, 99);
    if (n.length < 1 || n.length > 12) return '이름(닉네임)은 1~12자로 적어 주세요.';
    const pw = String(p.pw || '');
    if (pw.length < 4 || pw.length > 20) return '비밀번호는 4~20자로 적어 주세요.';
  }
  const t = clean_(p.title, 999), b = clean_(p.body, 9999);
  if (t.length < 2 || t.length > 60) return '제목은 2~60자로 적어 주세요.';
  if (b.length < 5 || b.length > 2000) return '내용은 5~2,000자로 적어 주세요.';
  return '';
}

function nextId_(sheet) {
  const props = PropertiesService.getScriptProperties();
  let seq = Number(props.getProperty('SEQ') || 0);
  if (!seq && sheet.getLastRow() > 1) {
    const ids = sheet.getRange(2, C.id, sheet.getLastRow() - 1, 1).getValues().map(function (r) { return Number(r[0]) || 0; });
    seq = Math.max.apply(null, ids);
  }
  seq += 1;
  props.setProperty('SEQ', String(seq));
  return seq;
}

function findRow_(sheet, id) {
  if (sheet.getLastRow() < 2) return 0;
  const ids = sheet.getRange(2, C.id, sheet.getLastRow() - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (Number(ids[i][0]) === id) return i + 2;
  return 0;
}

/** 비밀번호 : 글마다 다른 salt + 스크립트에만 있는 pepper 로 여러 번 해시 (원래 글자로 되돌릴 수 없음) */
function hashPw_(pw, salt) {
  let h = pepper_() + '|' + salt + '|' + String(pw);
  for (let i = 0; i < 300; i++) h = digest_(h + '|' + salt);
  return h;
}
function verifyPw_(pw, stored) {
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'v1') return false;
  return hashPw_(pw, parts[1]) === parts[2];
}
function pepper_() {
  const props = PropertiesService.getScriptProperties();
  let v = props.getProperty('PEPPER');
  if (!v) { v = Utilities.getUuid() + Utilities.getUuid(); props.setProperty('PEPPER', v); }
  return v;
}
function digest_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}

/** 인터넷 주소가 있는지 (이메일 주소는 화면에서 가리므로 링크로 보지 않음) */
function hasLink_(s) {
  return LINK_RE.test(String(s).replace(/[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/g, ' '));
}

/** 공백 정리 + 길이 자르기 (줄바꿈은 최대 2줄 연속까지) */
function clean_(v, max) {
  return String(v == null ? '' : v).replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
}
/** 시트에서 수식으로 실행될 수 있는 입력(=, +, -, @ 로 시작)은 글자로만 저장 */
function safe_(v) { return /^[=+\-@]/.test(v) ? "'" + v : v; }
function unq_(v) { v = v == null ? '' : String(v); return /^'[=+\-@]/.test(v) ? v.slice(1) : v; }

/** 홈페이지에 보일 때 휴대폰 번호·이메일은 가림 (시트 원본은 그대로) */
function mask_(s) {
  return String(s)
    .replace(/(01[016789])[\s.\-]?(\d{3,4})[\s.\-]?(\d{4})/g, '$1-****-****')
    .replace(/([A-Za-z0-9._%+\-]{1,2})[A-Za-z0-9._%+\-]*@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/g, '$1***@***');
}
function fmt_(d) {
  return d instanceof Date ? Utilities.formatDate(d, 'Asia/Seoul', 'yyyy.MM.dd') : '';
}

function notify_(id, type, name, title, body, hasLink) {
  if (!NOTIFY_EMAIL) return;
  try {
    MailApp.sendEmail(NOTIFY_EMAIL,
      '[고객 게시판] ' + type + ' · ' + title + (hasLink ? ' (확인 대기)' : ''),
      '번호 : ' + id + '\n종류 : ' + type + '\n이름 : ' + name + '\n제목 : ' + title + '\n\n' + body +
      (hasLink ? '\n\n※ 인터넷 주소가 들어 있어 공개되지 않았습니다. 괜찮으면 시트에서 공개 체크를 켜 주세요.' : '') +
      '\n\n게시판 : https://dailyhomecare.co.kr/board#post-' + id +
      '\n시트 열기 : ' + SpreadsheetApp.getActiveSpreadsheet().getUrl());
  } catch (err) {
    getSheet_().getRange(getSheet_().getLastRow(), C.memo).setValue('메일 알림 실패');
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
