// feeds.json に書かれたRSS/Atomを取得し、site/data/news.json にまとめて保存します。
// 外部ライブラリなし（Node.js 20以上）で動きます。
import { readFile, writeFile, mkdir } from "node:fs/promises";

const config = JSON.parse(await readFile(new URL("../feeds.json", import.meta.url), "utf8"));
const MAX = config.maxItemsPerFeed ?? 20;
// これより古い記事は出さない（日数）。カテゴリやフィードに maxAgeDays を書けば個別に変えられる
const MAX_AGE_DAYS = config.maxAgeDays ?? 7;

const decode = (s = "") =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");

const stripTags = (s = "") => decode(decode(s).replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();

const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
  return m ? m[1] : "";
};

const imageOf = (block) => {
  const m =
    block.match(/<media:(?:content|thumbnail)[^>]*url="([^"]+)"/i) ||
    block.match(/<enclosure[^>]*type="image[^"]*"[^>]*url="([^"]+)"/i) ||
    block.match(/<enclosure[^>]*url="([^"]+)"[^>]*type="image/i) ||
    decode(block).match(/<img[^>]*src="([^"]+)"/i);
  return m ? decode(m[1]) : null;
};

export function parseFeed(xml) {
  const items = [];
  const rss = xml.match(/<item[\s>][\s\S]*?<\/item>/gi);
  if (rss) {
    for (const b of rss) {
      items.push({
        title: stripTags(tag(b, "title")),
        link: stripTags(tag(b, "link")) || stripTags(tag(b, "guid")),
        date: stripTags(tag(b, "pubDate")) || stripTags(tag(b, "dc:date")),
        summary: stripTags(tag(b, "description")).slice(0, 120),
        image: imageOf(b),
      });
    }
    return items;
  }
  for (const b of xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || []) {
    const link =
      (b.match(/<link[^>]*rel="alternate"[^>]*href="([^"]+)"/i) || b.match(/<link[^>]*href="([^"]+)"/i) || [])[1];
    items.push({
      title: stripTags(tag(b, "title")),
      link: link ? decode(link) : "",
      date: stripTags(tag(b, "published")) || stripTags(tag(b, "updated")),
      summary: stripTags(tag(b, "summary") || tag(b, "content")).slice(0, 120),
      image: imageOf(b),
    });
  }
  return items;
}

// RSSがない公式サイト向け：ニュース一覧ページのリンク（href が linkMatch に合うもの）から記事を作る
const DATE_RE = /(\d{4})[.\/\-年]\s*(\d{1,2})[.\/\-月]\s*(\d{1,2})日?/;
// 時刻が分からず日付だけのとき：今日の記事は見つけた時刻、前の日の記事は昼12時とする
const jstToday = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const dayToDate = (day) => (day >= jstToday() ? new Date().toISOString() : `${day}T12:00:00+09:00`);
export function parseHtmlList(html, feed) {
  const re = new RegExp(feed.linkMatch);
  const items = [];
  for (const m of html.matchAll(/<a\s[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = decode(m[1]);
    if (!re.test(href)) continue;
    let text = stripTags(m[2]);
    const d = text.match(DATE_RE);
    if (d) text = text.replace(d[0], " ").trim();
    for (const w of feed.stripWords || []) if (text.startsWith(w)) text = text.slice(w.length);
    text = text.replace(/^[\s|｜・:：\-]+/, "").replace(/\s+/g, " ").trim();
    if (text.length < 4) continue;
    // 日時は、datetime 属性 → 見出しの日付 → リンクの中の日付（/2026/12/23/ など）の順に探す
    const dt = m[2].match(/datetime="(\d{4}-\d{2}-\d{2}T[^"]+)"/);
    const ud = d || href.match(/\/(\d{4})\/(\d{2})\/(\d{2})\//);
    const date = dt ? dt[1] : ud ? dayToDate(`${ud[1]}-${ud[2].padStart(2, "0")}-${ud[3].padStart(2, "0")}`) : "";
    items.push({ title: text, link: new URL(href, feed.url).href, date, summary: "", image: null });
  }
  if (!items.length) {
    const hrefs = [...html.matchAll(/href="([^"]+)"/gi)].map((x) => x[1]).filter((h) => !/\.(css|js|png|jpg|svg|ico)(\?|$)/.test(h)).slice(0, 60);
    console.warn(`  ? ${feed.name}: 一致するリンクなし (${html.length} bytes). hrefs: ${hrefs.join(" ")}`);
  }
  return items;
}

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
// 混んでいる(429)・一時的な不調(5xx)は少し待ってやり直す。待ち時間は全体で RETRY_BUDGET_MS まで
const RETRY_BUDGET_MS = 120000;
let retryWaited = 0;
async function getText(feed) {
  for (let k = 0; ; k++) {
    const res = await fetch(feed.url, {
      headers: { "User-Agent": "my-news-app (+https://github.com/)" },
      signal: AbortSignal.timeout(20000),
    });
    if (res.ok) return res.text();
    const ra = Number(res.headers.get("retry-after"));
    const wait = ra > 0 && ra <= 60 ? ra * 1000 : 4000 * 2 ** k;
    if ((res.status === 429 || res.status >= 500) && k < 3 && retryWaited + wait <= RETRY_BUDGET_MS) {
      retryWaited += wait;
      console.warn(`  … ${feed.name}: HTTP ${res.status}、${Math.round(wait / 1000)}秒待ってやり直します`);
      await sleep(wait);
      continue;
    }
    throw new Error(`HTTP ${res.status}`);
  }
}
// Googleニュースは一度にたくさん取りに行くと 429（混雑）を返すので、1件ずつ間をあけて取る
let googleQueue = Promise.resolve();
function getTextPolite(feed) {
  if (!/(^|\.)news\.google\.com$/.test(new URL(feed.url).hostname)) return getText(feed);
  const p = googleQueue.then(() => getText(feed));
  googleQueue = p.catch(() => {}).then(() => sleep(1500));
  return p;
}

// 前回集めたデータ（ワークフローが news-data ブランチから site/data/prev-news.json に置く）。
// 取れなかった配信元は、前回の記事で代わりに表示する（1回の失敗でタブが空にならないように）
let prev = null;
try { prev = JSON.parse(await readFile(new URL("../site/data/prev-news.json", import.meta.url), "utf8")); } catch {}
const prevItemsOf = (catId, feedName) => ((prev?.categories || []).find((c) => c.id === catId)?.items || []).filter((i) => i.source === feedName);

const prevDate = new Map((prev?.categories || []).flatMap((c) => c.items).filter((i) => i.date).map((i) => [i.link, i.date]));
// 「（2024年10月20日）」のように、見出しに昔の日付が付いた写真ページなどを外す（検索では新しい記事として出てくることがある）
const isOldPage = (title) => {
  const m = title.match(/[（(](\d{4})年(\d{1,2})月(\d{1,2})日/);
  return !!m && Date.now() - Date.UTC(+m[1], m[2] - 1, +m[3]) > 60 * 86400000;
};

async function fetchFeed(feed) {
  const xml = await getTextPolite(feed);
  const days = feed.maxAgeDays ?? MAX_AGE_DAYS;
  const cutoff = Date.now() - days * 86400000;
  const all = (feed.type === "html" ? parseHtmlList(xml, feed) : parseFeed(xml))
    .filter((i) => i.title && i.link)
    // "include" を書いたフィードは、そのキーワードを含む記事だけ残す
    .filter((i) => !feed.include?.length || feed.include.some((k) => (i.title + i.summary).includes(k)))
    .filter((i) => !(feed.exclude || []).some((k) => i.title.includes(k)))
    .filter((i) => !isOldPage(i.title) && !(config.excludeEverywhere || []).some((k) => i.title.includes(k)));
  // 時刻のない一覧は、前回見つけたときの日時を使い続ける（更新のたびに新しく見えないように）
  if (feed.type === "html") for (const i of all) { const p = prevDate.get(new URL(i.link).href); if (p) i.date = p; }
  // 件数をしぼる前に古い記事を外す（検索の上位が古い記事だけで埋まらないように）。全部古いときは、止まったフィードとして記録するため残す
  const fresh = all.filter((i) => { const t = Date.parse(i.date); return Number.isNaN(t) || t >= cutoff; });
  const picked = fresh.length ? fresh : all;
  if (feed.sort === "date") picked.sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));
  return picked
    .slice(0, feed.max ?? MAX)
    .map((i) => {
      const t = Date.parse(i.date);
      const head = i.title.replace(/\s/g, "").slice(0, 12);
      const summary = i.summary && !i.summary.replace(/\s/g, "").startsWith(head) ? i.summary : "";
      const o = { title: i.title, link: i.link, date: Number.isNaN(t) ? null : new Date(t).toISOString(), source: feed.name };
      if (summary) o.summary = summary;
      if (i.image) o.image = i.image;
      return o;
    });
}

const out = { title: config.title, updatedAt: new Date().toISOString(), categories: [], errors: [] };
const nowMs = Date.now();
for (const cat of config.categories) {
  const results = await Promise.allSettled(cat.feeds.map(fetchFeed));
  const items = [];
  results.forEach((r, i) => {
    if (r.status === "fulfilled") {
      // 古い記事を落とす。日付のない記事（公式サイトのお知らせ一覧など）は残す
      const feed = cat.feeds[i];
      const days = feed.maxAgeDays ?? cat.maxAgeDays ?? MAX_AGE_DAYS;
      const cutoff = new Date(nowMs - days * 86400000).toISOString();
      const fresh = r.value.filter((x) => !x.date || x.date >= cutoff);
      items.push(...fresh);
      // フィードが止まっている（中身が全部古い）ときは気づけるように記録する
      if (r.value.length && !fresh.length) {
        const newest = r.value.map((x) => x.date).filter(Boolean).sort().pop();
        const msg = `${days}日以内の記事がありません（いちばん新しい記事: ${newest ? newest.slice(0, 10) : "不明"}）`;
        out.errors.push({ feed: feed.name, error: msg });
        console.warn(`✗ ${feed.name}: ${msg}`);
      }
    } else {
      const feed = cat.feeds[i];
      const days = feed.maxAgeDays ?? cat.maxAgeDays ?? MAX_AGE_DAYS;
      const cutoff = new Date(nowMs - days * 86400000).toISOString();
      const kept = prevItemsOf(cat.id, feed.name).filter((x) => !x.date || x.date >= cutoff);
      items.push(...kept);
      const err = { feed: feed.name, error: String(r.reason?.message || r.reason) };
      if (kept.length) err.kept = kept.length;
      out.errors.push(err);
      console.warn(`✗ ${feed.name}: ${err.error}${kept.length ? `（前回の ${kept.length} 件で代用）` : ""}`);
    }
  });
  const seen = new Set();
  const unique = items.filter((i) => !seen.has(i.link) && seen.add(i.link));
  unique.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  out.categories.push({ id: cat.id, name: cat.name, ...(cat.group ? { group: cat.group, groupName: cat.groupName } : {}), items: unique });
  console.log(`✓ ${cat.name}: ${unique.length}件`);
}

// より細かいタブに入る記事は、広いタブから外す（例：スーゼネから大成建設、野球からカープ）
const keyOf = (t) => {
  const k = t.lastIndexOf(" - ");
  const title = k > 0 && t.length - k < 45 ? t.slice(0, k) : t;
  return title.replace(/[（(][^（()）]*[)）]\s*$/, "").replace(/[\s「」『』"“”]/g, "").slice(0, 28);
};
const byId = new Map(out.categories.map((c) => [c.id, c]));
for (const cat of config.categories) {
  const c = byId.get(cat.id);
  if (!c || (!cat.excludeCats && !cat.exclude && !cat.excludeSource)) continue;
  const taken = new Set();
  for (const id of cat.excludeCats || []) for (const i of byId.get(id)?.items || []) { taken.add(i.link); taken.add(keyOf(i.title)); }
  const before = c.items.length;
  c.items = c.items.filter((i) => !taken.has(i.link) && !taken.has(keyOf(i.title)) && !(cat.exclude || []).some((w) => i.title.includes(w)) && !(cat.excludeSource || []).some((w) => i.title.endsWith(` - ${w}`)));
  console.log(`  ${cat.name}: 細かいタブと重なる ${before - c.items.length} 件を除外`);
}

await mkdir(new URL("../site/data/", import.meta.url), { recursive: true });
await writeFile(new URL("../site/data/news.json", import.meta.url), JSON.stringify(out, null, 2));

// Claude上のアプリ用：データベースの1件あたりの上限(256KB)に収まるよう、タブごとに分けて保存
const dbDir = new URL("../site/data/db/", import.meta.url);
await mkdir(dbDir, { recursive: true });
const groups = new Map();
for (const c of out.categories) {
  const key = c.group ? "g-" + c.group : c.id;
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(c);
}
await writeFile(new URL("meta.json", dbDir), JSON.stringify({ title: out.title, updatedAt: out.updatedAt, errors: out.errors, order: [...groups.keys()] }));
for (const [key, categories] of groups) {
  const body = JSON.stringify({ updatedAt: out.updatedAt, categories });
  if (body.length > 250000) console.warn(`! ${key} が大きすぎます (${body.length} bytes)`);
  await writeFile(new URL(`${key}.json`, dbDir), body);
}

// 天気（Open-Meteo、キー不要）：7日分の天気・最高/最低気温・降水確率と、3日分の3時間ごとの予報
try {
  const places = config.weather || [];
  const out2 = { updatedAt: new Date().toISOString(), places: [] };
  // 取れなかった場所は、前回の予報で代わりに表示する
  let prevW = null;
  try { prevW = JSON.parse(await readFile(new URL("../site/data/prev-weather.json", import.meta.url), "utf8")); } catch {}
  for (const p of places) {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&hourly=precipitation_probability,weather_code,temperature_2m&current=temperature_2m,weather_code&timezone=Asia%2FTokyo&forecast_days=7`;
    let w = null, last = null;
    for (let k = 0; k < 4 && !w; k++) {
      try {
        const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        w = await r.json();
      } catch (e) { last = e; await new Promise((ok) => setTimeout(ok, 3000 * (k + 1))); }
    }
    if (!w) { console.warn(`✗ 天気 ${p.name}: ${last && (last.cause?.code || last.message)}`); const old = prevW?.places?.find((x) => x.id === p.id); if (old) out2.places.push(old); continue; }
    const hours = w.hourly.time.map((t, k) => ({ t, code: w.hourly.weather_code[k], pop: w.hourly.precipitation_probability[k], temp: w.hourly.temperature_2m[k] })).filter((h, k) => k % 3 === 0 && k < 72);
    out2.places.push({
      id: p.id, name: p.name,
      now: { temp: w.current.temperature_2m, code: w.current.weather_code },
      days: w.daily.time.map((d, k) => ({ date: d, code: w.daily.weather_code[k], max: w.daily.temperature_2m_max[k], min: w.daily.temperature_2m_min[k], pop: w.daily.precipitation_probability_max[k] })),
      hours,
    });
    console.log(`✓ 天気 ${p.name}`);
  }
  if (out2.places.length) await writeFile(new URL("weather.json", dbDir), JSON.stringify(out2));
} catch (e) { console.warn(`✗ 天気: ${e.message}`); }
