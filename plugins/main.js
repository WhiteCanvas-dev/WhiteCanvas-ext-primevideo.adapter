// Prime Video Adapter — Prime Video の作品ページから作品の情報を取り、web-bookmark のブックマークに書く（T194）
//
// netflix.adapter と同じ形。取り方: 作品ページの HTML を読み、
//   1. <script type="application/ld+json"> の Movie / TVSeries
//   2. 無ければ og:title / og:description、作品名は <h1 data-automation-id="title"> も見る
// の順で拾う。どの項目も「取れたら書く」。
// ※ Amazon はアプリからの取得をボット対策で断ることがある（2026-11-14 に試した ID は 404 で未確認）。
//   断られた（確認の画面・503 など）ときは何も書かずにログだけ出す。ページの中身の形もすべて未確認（推測）

var PV_ICON = '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">'
  + '<rect width="24" height="24" rx="4" fill="#00A8E1"/>'
  + '<path d="M9.5 7.5v9l7-4.5z" fill="#fff"/>'
  + '</svg>';

// バッジの名前。site: の値もこれと同じ文字列にする（検索の候補はバッジの名前から作るため。T188）
var SITE_NAME = 'Prime Video';
var EXT_ID = 'primevideo.adapter';
var LOG = '[primevideo.adapter] ';

// ブックマークの名前（ページの og:title・<title>）から外すサイトの飾り。本体が最初に当たったものの括弧の中を名前にする。
// 「Prime Video: <作品名>」（primevideo.com）・「Amazon.co.jp: <作品名>を観る | Prime Video」（amazon.co.jp）と、
// 英語の「Watch <作品名> | Prime Video」の形（ほかの形は未確認。当たらなければそのまま）
var TITLE_PATTERNS = [
  '^(?:Amazon\\.[a-z.]+:\\s*)?(.+?)\\s*を観る\\s*[|｜]\\s*Prime Video$',
  '^(?:Amazon\\.[a-z.]+:\\s*)?Watch\\s+(.+?)\\s*[|｜]\\s*Prime Video$',
  '^Prime Video:\\s*(.+)$',
  '^(?:Amazon\\.[a-z.]+:\\s*)?(.+?)\\s*[|｜]\\s*Prime Video$',
];

app.hooks.register('app-started', function () {
  // バッジはパスの一部まで含めて登録する（バッジは URL に pattern を含むかで決まる。amazon.co.jp 全体に付けない）
  app.webBookmark.registerSite({ pattern: 'primevideo.com', name: SITE_NAME, svgIcon: PV_ICON, titlePatterns: TITLE_PATTERNS });
  app.webBookmark.registerSite({ pattern: 'amazon.co.jp/gp/video/', name: SITE_NAME, svgIcon: PV_ICON, titlePatterns: TITLE_PATTERNS });
  app.webBookmark.registerSite({ pattern: 'amazon.com/gp/video/', name: SITE_NAME, svgIcon: PV_ICON, titlePatterns: TITLE_PATTERNS });
});

// primevideo.com/detail/<ID>・primevideo.com/region/fe/detail/<ID>・primevideo.com/-/ja/detail/<ID>
// amazon.co.jp/gp/video/detail/<ASIN>・amazon.com/gp/video/detail/<ASIN>
// （amazon.co.jp/dp/<ASIN> は動画以外の商品と見分けられないので、今は対象にしない。未決）
var TITLE_URLS = [
  /primevideo\.com\/(?:[^?#]*\/)?detail\/([A-Za-z0-9]+)/i,
  /amazon\.(?:co\.jp|com)\/gp\/video\/detail\/([A-Za-z0-9]+)/i,
];

function titleId(url) {
  for (var i = 0; i < TITLE_URLS.length; i++) {
    var m = TITLE_URLS[i].exec(url || '');
    if (m) return m[1];
  }
  return null;
}

// 情報はいつも primevideo.com の作品ページから取る（登録する URL は入れたまま）。
// amazon.co.jp/gp/video/detail/<ID> と primevideo.com/detail/<ID> は同じ ID で同じ作品のページが出る
// （2026-11-30 に B0CVH1Q79S・0FHL0AZHR4L20TMB858BFICD66 の両方で確かめた）。大きさ・時間はほぼ同じだが、
// primevideo.com のほうには og:image があり、amazon.co.jp で出る確認の画面も、こちらでは見ていない
function detailUrl(id) {
  var lang = 'ja';
  try { lang = app.i18n.locale() || 'ja'; } catch (_) {}
  return 'https://www.primevideo.com/-/' + (lang === 'ja' ? 'ja' : 'en') + '/detail/' + id;
}

// ボット対策の確認の画面（推測。Amazon の確認の画面に出る文字列）
function isBlockedPage(html) {
  return /validateCaptcha|api-services-support@amazon\.com|Type the characters you see/i.test(html);
}

// ── ページを読む ─────────────────────────────────────────────

// app.http.get は User-Agent が WhiteCanvas/0.1 固定で言語も選べないので、app.net.fetch でブラウザと同じ
// 見出しを付ける。言語はアプリの表示言語に合わせる（作品名・あらすじの言語が変わる。地域は URL の地域のまま）
function fetchPage(url) {
  var lang = 'ja';
  try { lang = app.i18n.locale() || 'ja'; } catch (_) {}
  var res = app.net.fetch(url, {
    method: 'GET',
    timeoutMs: 15000,
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Accept': 'text/html,application/xhtml+xml',
      'Accept-Language': lang === 'ja' ? 'ja,en;q=0.8' : 'en,ja;q=0.5',
    },
  });
  var body = res.body || '';
  // 確認の画面は 503 で返ることがあるので、状態の番号より先に中身を見る
  if (isBlockedPage(body) || res.status === 429 || res.status === 503) {
    console.error(LOG + 'blocked by bot check: status ' + res.status + ' ' + url);
    return { blocked: true };
  }
  if (!res.ok) {
    console.error(LOG + 'page fetch failed: status ' + res.status + ' ' + url);
    return { failed: true, status: res.status };
  }
  return { html: body };
}

// 作品のページを読む。まず primevideo.com、読めなければ（確認の画面ではなく 404 など）入れた URL。
// 登録の画面でサムネイルを尋ねられた直後に登録の処理が同じページを読むので、読めたページは少しの間使い回す
var PAGE_REUSE_MS = 60 * 1000;
var lastPage = null; // { id, at, page }

function loadPage(url) {
  var id = titleId(url);
  if (!id) return { failed: true };
  var now = Date.now();
  if (lastPage && lastPage.id === id && now - lastPage.at < PAGE_REUSE_MS) return lastPage.page;
  var primary = detailUrl(id);
  var page = fetchPage(primary);
  if (page.failed && url !== primary) page = fetchPage(url);
  if (page.html) lastPage = { id: id, at: now, page: page };
  return page;
}

// 作品の絵。og:image（primevideo.com にある）、無ければ上部の大きな絵（amazon.co.jp。data-testid="base-image" の最初のもの）
function pageImage(html) {
  var og = metaContent(html, 'og:image');
  if (og) return og;
  var m = /<img\s[^>]*data-testid=["']base-image["'][^>]*>/i.exec(html);
  if (!m) return null;
  var src = /\ssrc=["']([^"']+)["']/i.exec(m[0]);
  return src ? decodeEntities(src[1]) : null;
}

// 断られたら、しばらくは頼まない（下の「頼む回数を抑える」）
function markBlocked() {
  var next = Date.now() + COOLDOWN_MS;
  app.storage.set(STORAGE_BLOCKED_UNTIL, String(next));
  return next;
}

function decodeEntities(s) {
  return String(s)
    .replace(/&#x([0-9a-f]+);/gi, function (_, h) { return String.fromCharCode(parseInt(h, 16)); })
    .replace(/&#(\d+);/g, function (_, d) { return String.fromCharCode(parseInt(d, 10)); })
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

// 見えない文字（U+FEFF・ゼロ幅の文字・向きの制御文字）を外して、空白をまとめる
function cleanText(s) {
  if (s === null || s === undefined) return '';
  return String(s)
    .replace(/[﻿​-‏⁠‪-‮⁦-⁩]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// 概要のように段落を持つ文は改行を残す（行ごとに cleanText を通し、空行は 1 つまで）。
// 右パネルは改行どおりに出すので、潰すと元のページより読みにくくなる
function cleanLines(s) {
  if (s === null || s === undefined) return '';
  return String(s).split(/\r\n?|\n/).map(cleanText).join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// og:title は「Amazon.co.jp: <作品名>を観る | Prime Video」「Watch <作品名> | Prime Video」などの形（推測）。
// 作品名だけにする。形が合わなければそのまま返す
function cleanOgTitle(s) {
  var t = cleanText(s);
  t = t.replace(/^Amazon\.(?:co\.jp|com)\s*[:：]\s*/i, '').replace(/^Prime Video\s*[:：]\s*/i, '');
  t = t.replace(/\s*[|｜]\s*(?:Prime Video|Amazon).*$/i, '');
  var m = /^(.*?)\s*を観る$/.exec(t);
  if (m) return m[1];
  m = /^Watch\s+(.+)$/i.exec(t);
  if (m) return m[1];
  return t;
}

function metaContent(html, prop) {
  // まず <meta …> を 1 つずつ切り出し、その中で property / name と content を見る。
  // content は開いた引用符と同じ引用符で閉じる（英語のあらすじの ' で値が切れないように）。
  // タグの外へは探しに行かないので、大きなページでも 1 回なめるだけで済む
  var tagRe = /<meta\s[^>]*>/gi;
  var keyRe = new RegExp('\\s(?:property|name)=(?:"' + prop + '"|\'' + prop + '\')', 'i');
  var t;
  while ((t = tagRe.exec(html)) !== null) {
    if (!keyRe.test(t[0])) continue;
    var c = /\scontent=(?:"([^"]*)"|'([^']*)')/i.exec(t[0]);
    if (c) return decodeEntities(c[1] !== undefined ? c[1] : c[2]);
  }
  return null;
}

// JSON-LD のうち作品（Movie / TVSeries など）のものを返す。@graph や配列の中も見る
function findWorkLd(html) {
  var re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  var m;
  while ((m = re.exec(html)) !== null) {
    var data;
    try { data = JSON.parse(m[1]); } catch (_) { continue; }
    var list = Array.isArray(data) ? data : (data && data['@graph'] ? data['@graph'] : [data]);
    for (var i = 0; i < list.length; i++) {
      var t = list[i] && list[i]['@type'];
      if (Array.isArray(t)) t = t[0];
      if (/^(Movie|TVSeries|TVSeason|CreativeWork)$/.test(String(t || ''))) return list[i];
    }
  }
  return null;
}

// "Person" の配列・1 つ・文字列のどれでも名前の一覧にする
function names(v) {
  if (!v) return [];
  if (!Array.isArray(v)) v = [v];
  var out = [];
  for (var i = 0; i < v.length; i++) {
    var n = typeof v[i] === 'string' ? v[i] : (v[i] && v[i].name);
    n = cleanText(n);
    if (n && out.indexOf(n) < 0) out.push(n);
  }
  return out;
}

function joinList(v) {
  if (Array.isArray(v)) return v.map(cleanText).filter(Boolean).join(', ');
  return cleanText(v);
}

// ページから作品の情報を集める。取れなかった項目は入れない
function parseWork(html) {
  var info = {};
  var ld = findWorkLd(html);
  if (ld) {
    if (ld.name) info.title = cleanText(decodeEntities(ld.name));
    if (ld.description) info.description = cleanLines(decodeEntities(ld.description));
    var date = ld.dateCreated || ld.datePublished || ld.startDate;
    var y = /(\d{4})/.exec(String(date || ''));
    if (y) info.year = y[1];
    if (ld.contentRating) info.rating = cleanText(ld.contentRating);
    if (ld.genre) info.genre = joinList(ld.genre);
    var cast = names(ld.actors || ld.actor);
    if (cast.length) info.cast = cast.join(', ');
    var director = names(ld.director);
    if (director.length) info.director = director.join(', ');
    var creator = names(ld.creator);
    if (creator.length) info.creator = creator.join(', ');
    if (ld.numberOfSeasons) info.seasons = String(ld.numberOfSeasons);
  }
  if (!info.title) {
    var h1 = /<h1[^>]+data-automation-id=["']title["'][^>]*>([\s\S]*?)<\/h1>/i.exec(html);
    if (h1) info.title = cleanText(decodeEntities(h1[1].replace(/<[^>]+>/g, '')));
  }
  if (!info.title) {
    var og = metaContent(html, 'og:title');
    if (og) info.title = cleanOgTitle(og);
  }
  if (!info.description) {
    var od = metaContent(html, 'og:description') || metaContent(html, 'description');
    if (od) info.description = cleanLines(od);
  }
  // primevideo.com・amazon.co.jp の作品ページには JSON-LD も og:title も無い（2026-11-30 に確かめた）。
  // 残りは画面の部品から拾う。目印は言語で変わらないもの（data-automation-id・検索へのリンクの ref_）にする
  if (!info.year) {
    var yb = badgeText(html, 'release-year-badge');
    if (yb && /^\d{4}$/.test(yb)) info.year = yb;
  }
  // 区分の印は話ごとにも出るが、最初のものが作品の上部の分
  if (!info.rating) info.rating = badgeText(html, 'rating-badge');
  if (!info.genre) info.genre = refLinks(html, 'atv_dp_pd_gen').join(', ');
  if (!info.cast) info.cast = refLinks(html, 'atv_dp_pd_actors').join(', ');
  if (!info.director) info.director = refLinks(html, 'atv_dp_pd_dir').join(', ');
  return info;
}

// data-automation-id がちょうどこの値の要素の文字（imdb-rating-badge などを拾わないよう、値は完全に一致させる）
function badgeText(html, id) {
  var re = new RegExp('<[a-z]+[^>]*\\sdata-automation-id=["\']' + id + '["\'][^>]*>([^<]*)<', 'i');
  var m = re.exec(html);
  return m ? cleanText(decodeEntities(m[1])) : '';
}

// 出演・監督・ジャンルは検索へのリンクで、href の ref_ が種類を表す（atv_dp_pd_actors など）。
// 上部と詳細の欄の両方に出るので、ページの順のまま重なりを除く
function refLinks(html, ref) {
  var re = new RegExp('<a[^>]+ref_=' + ref + '["\'][^>]*>([\\s\\S]*?)</a>', 'gi');
  var out = [];
  var m;
  while ((m = re.exec(html)) !== null) {
    var n = cleanText(decodeEntities(m[1].replace(/<[^>]+>/g, '')));
    if (n && out.indexOf(n) < 0) out.push(n);
  }
  return out;
}

// ── 書く ─────────────────────────────────────────────────────

var DETAIL_KEYS = ['title', 'year', 'rating', 'genre', 'cast', 'director', 'creator', 'seasons', 'description'];

// ── 頼む回数を抑える ─────────────────────────────────────────
// Amazon はアプリからの取得を確認の画面で断ることがある。断られたあとに続けて頼むと長く断られやすい（推測）ので、
// 断られたら COOLDOWN_MS の間は自動では取りに行かない。終わる時刻は app.storage に置き、起動し直しても守る。
// 自動の取得（登録・右クリックの「メタデータを再取得」。何件も選んで送れる）は AUTO_WINDOW_MS に AUTO_LIMIT 件まで。
// 右パネルのボタンは利用者が 1 件ずつ押すものなので、どちらにも数えない
var COOLDOWN_MS = 15 * 60 * 1000;
var AUTO_LIMIT = 10;
var AUTO_WINDOW_MS = 5 * 60 * 1000;
var STORAGE_BLOCKED_UNTIL = 'blocked_until';
var autoFetchTimes = [];

function blockedUntil() {
  var v = Number(app.storage.get(STORAGE_BLOCKED_UNTIL) || 0);
  return isFinite(v) ? v : 0;
}

// 自動の取得をしてよいか。よければ回数に数える
function takeAutoSlot(now) {
  autoFetchTimes = autoFetchTimes.filter(function (t) { return now - t < AUTO_WINDOW_MS; });
  if (autoFetchTimes.length >= AUTO_LIMIT) return false;
  autoFetchTimes.push(now);
  return true;
}

// 作品の情報を取って書く。登録のとき・右クリックの「メタデータを再取得」・右パネルのボタンから同じ処理を呼ぶ（T191）。
// manual は右パネルのボタンから。戻り値は、断られた（か、断られた直後で頼まなかった）とき false
function fetchDetails(mediaId, url, manual) {
  app.metadata.set(mediaId, '_web_content_type', 'video');
  app.metadata.set(mediaId, 'site', SITE_NAME);
  writeRefreshButton(mediaId);

  var now = Date.now();
  if (!manual) {
    var until = blockedUntil();
    if (now < until) {
      writeNotice(mediaId, 'cooldown', until);
      return false;
    }
    if (!takeAutoSlot(now)) {
      writeNotice(mediaId, 'busy');
      return true;
    }
  }

  var page;
  try {
    page = loadPage(url);
  } catch (e) {
    console.error(LOG + 'page fetch error: ' + e);
    writeNotice(mediaId, 'failed');
    return true;
  }
  if (page.blocked) {
    writeNotice(mediaId, 'blocked', markBlocked());
    return false;
  }
  if (page.failed) {
    writeNotice(mediaId, 'failed', page.status);
    return true;
  }

  var info = parseWork(page.html);
  // 取り直しで消えた項目は消す（作品の情報が取れたときだけ。ページが読めなかったときは前の値を残す）
  var gotAny = false;
  for (var k in info) { if (info[k]) { gotAny = true; break; } }
  if (!gotAny) {
    console.error(LOG + 'no work info found in page: ' + url);
    writeNotice(mediaId, 'noinfo');
    return true;
  }
  app.metadata.remove(mediaId, 'notice');
  for (var i = 0; i < DETAIL_KEYS.length; i++) {
    var key = DETAIL_KEYS[i];
    if (info[key]) app.metadata.set(mediaId, key, info[key]);
    else app.metadata.remove(mediaId, key);
  }

  // 作品名・出演・あらすじで検索できるようにする
  try {
    var parts = [info.title, info.cast, info.director, info.creator, info.genre, info.description].filter(Boolean);
    if (parts.length) app.extSearchText.add(mediaId, parts.join(' '));
  } catch (e) {
    console.error(LOG + 'extSearchText error: ' + e);
  }
  return true;
}

// 取れなかったときの知らせを右パネルの自分の欄に出す（取れたら消す）。ボタンと同じく保存する HTML なので
// 日英の両方を入れ、panel.css が表示言語で片方を隠す。arg は時刻（cooldown / blocked）か状態の番号（failed）
function hhmm(ms) {
  var d = new Date(ms);
  var p = function (n) { return (n < 10 ? '0' : '') + n; };
  return p(d.getHours()) + ':' + p(d.getMinutes());
}

function noticeText(kind, arg) {
  switch (kind) {
    case 'blocked':
      return ['Prime Video に自動の取得を断られました。' + hhmm(arg) + ' を過ぎてから「情報を取り直す」を押してください。',
        'Prime Video refused the automatic request. Press "Refresh info" after ' + hhmm(arg) + '.'];
    case 'cooldown':
      return ['Prime Video に断られた直後なので、取りに行きませんでした。' + hhmm(arg) + ' を過ぎてから「情報を取り直す」を押してください。',
        'Skipped because Prime Video refused a request a moment ago. Press "Refresh info" after ' + hhmm(arg) + '.'];
    case 'busy':
      return ['続けて頼みすぎないよう、取りに行きませんでした。少し時間をおいて「情報を取り直す」を押してください。',
        'Skipped to avoid sending too many requests in a row. Wait a little, then press "Refresh info".'];
    case 'noinfo':
      return ['ページに作品の情報が見つかりませんでした。',
        'No title information was found on the page.'];
    default:
      return ['作品の情報を取れませんでした' + (arg ? '（' + arg + '）' : '') + '。時間をおいて「情報を取り直す」を押してください。',
        'Could not get the title information' + (arg ? ' (' + arg + ')' : '') + '. Try "Refresh info" later.'];
  }
}

function writeNotice(mediaId, kind, arg) {
  var t = noticeText(kind, arg);
  var html = '<div class="pv-notice" role="status">'
    + '<span class="pv-notice__ja">' + t[0] + '</span><span class="pv-notice__en">' + t[1] + '</span></div>';
  app.metadata.set(mediaId, 'notice', html, { isHtml: true });
}

// 右パネルの自分の欄に「情報を取り直す」のボタンを置く。保存する HTML なので文言は日英の両方を入れ、
// panel.css が表示言語（<html lang>）に合わせて片方を隠す。押すと preview-action が来る（T191）
var REFRESH_BUTTON = '<button type="button" class="pv-refresh" data-action="refresh">'
  + '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
  + '<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>'
  + '<span class="pv-refresh__ja">情報を取り直す</span><span class="pv-refresh__en">Refresh info</span></button>';

function writeRefreshButton(mediaId) {
  app.metadata.set(mediaId, 'refresh', REFRESH_BUTTON, { isHtml: true });
}

// ── Hook ─────────────────────────────────────────────────────

// og:image の無いページ（amazon.co.jp の作品ページ）のサムネイル。登録の画面と、本体の取り直し
// （右クリックの「メタデータを再取得」）が尋ねる。断られた直後は頼まない
app.hooks.register('web-bookmark:thumbnail-fallback', function (payload) {
  var url = payload && payload.sourceUrl;
  if (!titleId(url)) return null;
  if (Date.now() < blockedUntil()) return null;
  var page;
  try {
    page = loadPage(url);
  } catch (e) {
    console.error(LOG + 'thumbnail fetch error: ' + e);
    return null;
  }
  if (page.blocked) { markBlocked(); return null; }
  var img = page.html ? pageImage(page.html) : null;
  return img ? { candidates: [img] } : null;
});

app.hooks.register('web-bookmark:registered', function (payload) {
  if (!titleId(payload.sourceUrl)) return;
  fetchDetails(payload.mediaId, payload.sourceUrl);
});

// 右クリック「メタデータを再取得」（web-bookmark が Web ブックマークに出す）。タイトル・サムネイルは web-bookmark が
// 取り直すので、ここでは自分の情報だけ。Web ブックマークの media-indexed はこれでしか来ない（スキャンは対象にしない）
app.hooks.register('media-indexed', function (payload) {
  if (payload.mediaType !== 'web_bookmark') return;
  var item = app.media.get(payload.mediaId);
  if (!item || !titleId(item.source_url)) return;
  fetchDetails(payload.mediaId, item.source_url);
});

// 右パネルのボタン。右クリックと同じく、タイトル・サムネイルも取り直す
app.hooks.register('preview-action', function (payload) {
  if (payload.extensionId !== EXT_ID || payload.action !== 'refresh' || !payload.mediaId) return;
  var item = app.media.get(payload.mediaId);
  if (!item || !titleId(item.source_url)) return;
  // 断られたときは、タイトル・サムネイルの取り直しでさらに頼まない
  if (!fetchDetails(payload.mediaId, item.source_url, true)) return;
  // 絵の URL は読んだばかりのページから渡す（本体に Hook で尋ねさせると、このスレッドが空くまで待たされる）
  var img = null;
  try {
    var page = loadPage(item.source_url);
    if (page.html) img = pageImage(page.html);
  } catch (_) {}
  try {
    app.webBookmark.refetchMeta(payload.mediaId, img ? { thumbnailUrl: img } : undefined);
  } catch (e) {
    console.error(LOG + 'refetchMeta error: ' + e);
  }
});
