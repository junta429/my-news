"use strict";
const $ = (s) => document.querySelector(s);
const K = { saved: "mynews:saved", tab: "mynews:tab", seen: "mynews:seen" };
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const esc = (s = "") => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const ICONS = {
  home: '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>',
  carp: '<circle cx="12" cy="12" r="8.5"/><path d="M7.2 6.6c2.2 2.6 2.2 8.2 0 10.8M16.8 6.6c-2.2 2.6-2.2 8.2 0 10.8"/>',
  general: '<rect x="4" y="5" width="16" height="14" rx="2.5"/><path d="M8 9h8M8 12.5h8M8 16h5"/>',
  tech: '<rect x="5" y="5" width="14" height="14" rx="3"/><path d="M9 2.5v2.5M15 2.5v2.5M9 19v2.5M15 19v2.5M2.5 9h2.5M2.5 15h2.5M19 9h2.5M19 15h2.5"/>',
  saved: '<path d="M12 3.8l2.5 5.1 5.6.8-4 3.9.9 5.6-5-2.6-5 2.6.9-5.6-4-3.9 5.6-.8z"/>',
  other: '<circle cx="12" cy="12" r="8.5"/>',
};
const svg = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k] || ICONS.other}</svg>`;
const STAR = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 3.8l2.5 5.1 5.6.8-4 3.9.9 5.6-5-2.6-5 2.6.9-5.6-4-3.9 5.6-.8z"/></svg>';
const HERO = { carp: ["C", "広島東洋カープの最新情報"], general: ["新", "国内外の主要ニュース"], tech: ["IT", "テクノロジー・IT系ニュース"], saved: ["★", "あとで読む記事"] };
const kindOf = (id) => (["carp", "general", "tech"].includes(id) ? id : "other");

const S = { data: null, tab: store.get(K.tab, "home"), src: "", q: "", limit: 30, saved: store.get(K.saved, {}), seen: store.get(K.seen, {}) };

const rel = (iso) => {
  if (!iso) return "";
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  if (m < 1) return "たった今";
  if (m < 60) return `${m}分前`;
  if (m < 1440) return `${Math.floor(m / 60)}時間前`;
  if (m < 2880) return "きのう";
  return new Date(iso).toLocaleDateString("ja-JP", { month: "numeric", day: "numeric" });
};
const byDate = (a, b) => (b.date || "").localeCompare(a.date || "");
const cat = (id) => S.data.categories.find((c) => c.id === id);
const withCat = (c) => c.items.map((i) => ({ ...i, cat: c.id, catName: c.name }));
const everything = () => {
  const seen = new Set();
  return S.data.categories.flatMap(withCat).filter((i) => !seen.has(i.link) && seen.add(i.link)).sort(byDate);
};
const match = (i) => !S.q || (i.title + " " + (i.summary || "") + " " + i.source).toLowerCase().includes(S.q);

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.h); toast.h = setTimeout(() => (t.hidden = true), 1800);
}

function newCount(id) {
  const c = cat(id); if (!c) return 0;
  const since = S.seen[id] || 0;
  return c.items.filter((i) => i.date && Date.parse(i.date) > since).length;
}

function renderTabs() {
  const tabs = [{ id: "home", name: "ホーム" }, ...S.data.categories.map((c) => ({ id: c.id, name: c.name })), { id: "saved", name: "保存" }];
  if (!tabs.some((t) => t.id === S.tab)) S.tab = "home";
  $("#tabs").innerHTML = tabs.map((t) => {
    const n = t.id !== S.tab && cat(t.id) && S.seen[t.id] ? newCount(t.id) : 0;
    return `<button data-tab="${esc(t.id)}" ${t.id === S.tab ? 'aria-current="page"' : ""}>${svg(ICONS[t.id] ? t.id : "other")}<span>${esc(t.name)}</span>${n ? `<span class="dot">${n > 99 ? "99+" : n}</span>` : ""}</button>`;
  }).join("");
}

function itemRow(i, showCat) {
  const pill = showCat ? `<span class="pill p-${kindOf(i.cat)}">${esc(i.catName)}</span>` : "";
  return `<div class="it">
    <a href="${esc(i.link)}" target="_blank" rel="noopener">
      <span class="ttl">${esc(i.title)}</span>
      ${i.summary ? `<span class="sum">${esc(i.summary)}</span>` : ""}
      <span class="meta">${pill}<span>${esc(i.source)}</span>${i.date ? `<time datetime="${esc(i.date)}">${rel(i.date)}</time>` : ""}</span>
    </a>
    <div class="side">
      <button class="star" data-star="${esc(i.link)}" aria-pressed="${!!S.saved[i.link]}" aria-label="保存">${STAR}</button>
      ${i.image ? `<img src="${esc(i.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}
    </div>
  </div>`;
}
const list = (items, showCat) => items.length ? `<div class="list">${items.map((i) => itemRow(i, showCat)).join("")}</div>` : "";

function greeting() {
  const h = new Date().getHours();
  const [ic, hi] = h < 5 ? ["🌙", "こんばんは"] : h < 11 ? ["☀️", "おはようございます"] : h < 17 ? ["🌤", "こんにちは"] : ["🌙", "こんばんは"];
  const carp = cat("carp");
  const today = carp ? carp.items.filter((i) => i.date && Date.now() - Date.parse(i.date) < 864e5).length : 0;
  const sub = carp ? (today ? `きょうのカープの記事は <b class="num">${today}</b> 件です` : "きょうのカープの記事はまだありません") : "最新のニュースをお届けします";
  return `<div class="card greet"><span class="greet-ic">${ic}</span><div><strong>${hi}</strong><span class="muted">${sub}</span></div></div>`;
}

function pickup() {
  const c = cat("carp"); if (!c || !c.items.length) return "";
  const top = c.items.slice(0, 5);
  return `<section class="sec">
    <div class="sec-h"><h2><span class="tag t-carp"></span>カープ ピックアップ</h2><button class="linkbtn" data-tab="carp">すべて見る ›</button></div>
    <div class="carousel" id="carousel">${top.map((i) => `<a class="slide" href="${esc(i.link)}" target="_blank" rel="noopener">
      ${i.image ? `<img src="${esc(i.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}
      <strong>${esc(i.title)}</strong>
      <span class="meta"><span>${esc(i.source)}</span>${i.date ? `<time>${rel(i.date)}</time>` : ""}</span></a>`).join("")}</div>
    <div class="cdots" id="cdots">${top.map((_, n) => `<i class="${n ? "" : "on"}"></i>`).join("")}</div>
  </section>`;
}

function viewHome() {
  if (S.q) {
    const hits = everything().filter(match);
    return `<p class="muted">「${esc(S.q)}」の記事 <b class="num">${hits.length}</b> 件</p>${list(hits.slice(0, S.limit), true) || '<div class="card empty">見つかりませんでした</div>'}${moreBtn(hits.length)}`;
  }
  const secs = S.data.categories.map((c) => {
    const items = withCat(c).slice(c.id === "carp" ? 5 : 0).slice(0, 4);
    if (!items.length) return "";
    return `<section class="sec"><div class="sec-h"><h2><span class="tag t-${kindOf(c.id)}"></span>${esc(c.name)}</h2><button class="linkbtn" data-tab="${esc(c.id)}">もっと見る ›</button></div>${list(items, false)}</section>`;
  }).join("");
  return greeting() + pickup() + secs;
}

function hero(id, name, n) {
  const [ic, sub] = HERO[id] || [name.slice(0, 1), ""];
  return `<div class="hero"><span class="hero-ic ic-${id === "saved" ? "saved" : kindOf(id)}">${esc(ic)}</span><div><strong>${esc(name)}</strong><span class="muted">${esc(sub)}${sub ? "・" : ""}<b class="num">${n}</b> 件</span></div></div>`;
}
const moreBtn = (total) => total > S.limit ? `<button class="btn more" data-more>もっと読み込む（あと <span class="num">${total - S.limit}</span> 件）</button>` : "";

function viewCategory(c) {
  const all = withCat(c);
  const sources = [...new Set(all.map((i) => i.source))];
  if (S.src && !sources.includes(S.src)) S.src = "";
  const items = all.filter((i) => (!S.src || i.source === S.src) && match(i));
  const seg = sources.length > 1 ? `<div class="seg" role="tablist">${["", ...sources].map((s) => {
    const n = s ? all.filter((i) => i.source === s).length : all.length;
    return `<button role="tab" data-src="${esc(s)}" aria-selected="${S.src === s}">${s ? esc(s.replace(/^Googleニュース「(.+)」$/, "Google「$1」")) : "すべて"}<span class="c">${n}</span></button>`;
  }).join("")}</div>` : "";
  return hero(c.id, c.name, items.length) + seg +
    (list(items.slice(0, S.limit), false) || `<div class="card empty">${S.q ? "見つかりませんでした" : "まだ記事がありません"}</div>`) + moreBtn(items.length);
}

function viewSaved() {
  const items = Object.values(S.saved).sort(byDate).filter(match);
  return hero("saved", "保存した記事", items.length) +
    (list(items, true) || '<div class="card empty">★を押した記事がここにたまります</div>');
}

function render() {
  if (!S.data) return;
  renderTabs();
  const c = cat(S.tab);
  const errs = (S.data.errors || []).length ? `<div class="banner">一部の配信元から取得できませんでした：${S.data.errors.map((e) => esc(e.feed)).join("、")}</div>` : "";
  const body = S.tab === "home" ? viewHome() : S.tab === "saved" ? viewSaved() : c ? viewCategory(c) : "";
  $("#app").innerHTML = `<div class="view">${S.tab === "home" ? errs : ""}${body}</div><p class="foot">ニュースは各配信元のRSSから1時間ごとに自動で集めています</p>`;
  const car = $("#carousel");
  if (car) car.addEventListener("scroll", () => {
    const n = Math.round(car.scrollLeft / (car.firstElementChild.offsetWidth + 12));
    document.querySelectorAll("#cdots i").forEach((d, k) => d.classList.toggle("on", k === n));
  }, { passive: true });
}

function go(tab) {
  if (cat(S.tab)) { S.seen[S.tab] = Date.now(); store.set(K.seen, S.seen); }
  S.tab = tab; S.src = ""; S.limit = 30; store.set(K.tab, tab);
  if (cat(tab)) { S.seen[tab] = Date.now(); store.set(K.seen, S.seen); }
  render(); $("#scroller").scrollTop = 0;
}

document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-tab],[data-star],[data-src],[data-more]");
  if (!t) return;
  if (t.dataset.tab !== undefined) return go(t.dataset.tab);
  if (t.dataset.src !== undefined) { S.src = t.dataset.src; S.limit = 30; return render(); }
  if (t.dataset.more !== undefined) { S.limit += 30; return render(); }
  const link = t.dataset.star;
  if (S.saved[link]) { delete S.saved[link]; toast("保存をやめました"); }
  else {
    const it = everything().find((i) => i.link === link);
    if (it) { S.saved[link] = it; toast("★ 保存しました"); }
  }
  store.set(K.saved, S.saved);
  if (S.tab === "saved") render(); else t.setAttribute("aria-pressed", !!S.saved[link]);
});

$("#searchBtn").addEventListener("click", () => {
  const bar = $("#searchbar"), open = bar.hidden;
  bar.hidden = !open; $("#searchBtn").setAttribute("aria-expanded", open);
  if (open) $("#search").focus(); else if (S.q) { $("#search").value = ""; S.q = ""; render(); }
});
$("#search").addEventListener("input", (e) => { S.q = e.target.value.trim().toLowerCase(); S.limit = 30; render(); });

async function load() {
  try {
    const res = await fetch(`data/news.json?t=${Date.now()}`);
    if (!res.ok) throw new Error(res.status);
    S.data = await res.json();
    document.title = $("#app-title").textContent = S.data.title || "マイニュース";
    const d = new Date(S.data.updatedAt);
    $("#updated").innerHTML = `<span class="num">${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}</span> 更新`;
    $("#updated").title = d.toLocaleString("ja-JP");
    // はじめて開いたときは、いまを「見た」ことにしてバッジが一気に出ないようにする
    for (const c of S.data.categories) if (!S.seen[c.id]) S.seen[c.id] = Date.now();
    store.set(K.seen, S.seen);
    render();
  } catch {
    $("#app").innerHTML = '<div class="view"><div class="card empty">ニュースを読み込めませんでした。少し待ってから開き直してください。</div></div>';
  }
}
load();
