const $ = (s) => document.querySelector(s);
const SAVED_KEY = "mynews:saved";
const TAB_KEY = "mynews:tab";

const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

let data = null;
let saved = store.get(SAVED_KEY, {});
let current = store.get(TAB_KEY, "all");

const rel = (iso) => {
  if (!iso) return "";
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  if (m < 1) return "たった今";
  if (m < 60) return `${m}分前`;
  if (m < 60 * 24) return `${Math.floor(m / 60)}時間前`;
  return new Date(iso).toLocaleDateString("ja-JP", { month: "short", day: "numeric" });
};

function allItems() {
  if (current === "saved") return Object.values(saved).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  const cats = current === "all" ? data.categories : data.categories.filter((c) => c.id === current);
  const seen = new Set();
  return cats.flatMap((c) => c.items)
    .filter((i) => !seen.has(i.link) && seen.add(i.link))
    .sort((a, b) => (b.date || "").localeCompare(a.date || ""));
}

function renderTabs() {
  const tabs = [{ id: "all", name: "すべて" }, ...data.categories, { id: "saved", name: "★ 保存済み" }];
  if (!tabs.some((t) => t.id === current)) current = "all";
  $("#tabs").replaceChildren(...tabs.map((t) => {
    const b = document.createElement("button");
    b.textContent = t.name;
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", t.id === current);
    b.onclick = () => { current = t.id; store.set(TAB_KEY, current); renderTabs(); renderList(); };
    return b;
  }));
}

function renderSources() {
  const sel = $("#source");
  const keep = sel.value;
  const names = [...new Set(data.categories.flatMap((c) => c.items.map((i) => i.source)))];
  sel.replaceChildren(new Option("すべての配信元", ""), ...names.map((n) => new Option(n, n)));
  sel.value = names.includes(keep) ? keep : "";
}

function renderList() {
  const q = $("#search").value.trim().toLowerCase();
  const src = $("#source").value;
  const items = allItems().filter((i) =>
    (!src || i.source === src) &&
    (!q || (i.title + " " + (i.summary || "")).toLowerCase().includes(q)));

  $("#status").textContent = items.length ? `${items.length}件` :
    current === "saved" ? "★を押した記事がここに保存されます。" : "該当する記事がありません。";

  $("#list").replaceChildren(...items.map((i) => {
    const li = document.createElement("li");
    li.className = "item";
    const body = document.createElement("div");
    const a = Object.assign(document.createElement("a"), { className: "title", href: i.link, target: "_blank", rel: "noopener", textContent: i.title });
    body.append(a);
    if (i.summary) body.append(Object.assign(document.createElement("p"), { className: "summary", textContent: i.summary }));
    const meta = Object.assign(document.createElement("div"), { className: "meta" });
    meta.append(Object.assign(document.createElement("span"), { textContent: i.source }));
    if (i.date) meta.append(Object.assign(document.createElement("time"), { dateTime: i.date, textContent: rel(i.date) }));
    body.append(meta);

    const side = Object.assign(document.createElement("div"), { className: "side" });
    const star = Object.assign(document.createElement("button"), { className: "star", textContent: "★", title: "保存" });
    star.setAttribute("aria-pressed", !!saved[i.link]);
    star.onclick = () => {
      if (saved[i.link]) delete saved[i.link]; else saved[i.link] = i;
      store.set(SAVED_KEY, saved);
      current === "saved" ? renderList() : star.setAttribute("aria-pressed", !!saved[i.link]);
    };
    side.append(star);
    if (i.image) {
      const img = Object.assign(document.createElement("img"), { src: i.image, alt: "", loading: "lazy", referrerPolicy: "no-referrer" });
      img.onerror = () => img.remove();
      side.append(img);
    }
    li.append(body, side);
    return li;
  }));
}

async function load() {
  try {
    const res = await fetch(`data/news.json?t=${Date.now()}`);
    data = await res.json();
    document.title = $("#app-title").textContent = data.title || "マイニュース";
    $("#updated").textContent = `更新: ${new Date(data.updatedAt).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}`;
    renderTabs(); renderSources(); renderList();
  } catch (e) {
    $("#status").textContent = "ニュースを読み込めませんでした。少し待ってから再読み込みしてください。";
  }
}

$("#search").addEventListener("input", renderList);
$("#source").addEventListener("change", renderList);
load();
