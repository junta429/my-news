# マイニュース

自分だけのニュースアプリです。好きなニュースサイトのRSSを集めて、1つのページで読めます。

- 広島カープ専用タブ（Googleニュース＋Yahoo!スポーツからカープ関連だけを抽出）
- カテゴリ別タブ（すべて／カテゴリ／★保存済み）
- キーワード検索・配信元での絞り込み
- ★で記事を保存（このブラウザ内に保存されます）
- ダークモード対応・スマホ対応
- GitHub Actions（`fetch-news.yml`）がニュースを取得して news-data ブランチに保存。アプリの更新ボタンから呼ばれるほか、1時間ごとにも動く（GitHub の都合で間引かれることがある）

## ニュースの追加・変更

`feeds.json` を編集するだけです。カテゴリを増やしたり、RSSのURLを追加・削除できます。

```json
{
  "id": "economy",
  "name": "経済",
  "feeds": [
    { "name": "NHK 経済", "url": "https://www3.nhk.or.jp/rss/news/cat5.xml" }
  ]
}
```

フィードに `"include": ["カープ"]` のようにキーワードを書くと、そのキーワードを含む記事だけを表示します（スポーツ全般のRSSからカープの記事だけ拾う、など）。

編集して `main` に push すると、数分でサイトに反映されます。

## 手元で動かす

Node.js 20 以上が必要です。

```sh
node scripts/fetch-news.mjs      # site/data/news.json を作成
npx serve site                    # http://localhost:3000 で表示
```

## 仕組み

| ファイル | 役割 |
| --- | --- |
| `feeds.json` | 読みたいニュースの一覧 |
| `scripts/fetch-news.mjs` | RSS/Atom を取得して `site/data/news.json` にまとめる |
| `site/` | 画面（HTML/CSS/JavaScript） |
| `.github/workflows/fetch-news.yml` | ニュースの取得（更新ボタン・1時間ごと） |
| `.github/workflows/deploy.yml` | main を更新したときの GitHub Pages への公開 |
