# MOA工房 — SiteBuilder 自動公開

MOA工房の公式サイトは、SiteBuilderの編集データ（`site-project.json`）を基に、GitHub ActionsでHTML・サイトマップ・`robots.txt`を生成し、GitHub Pagesへ自動公開しています。

**公開サイト：** https://www.moa-kobo.com/  
**リポジトリ：** `morhirc/moa-kobo-site`

## サイトの更新

1. SiteBuilderで編集し、「編集保存」でJSONを書き出します。
2. リポジトリの `site-project.json` を新しいJSONに置き換えてコミットします。
3. GitHub Actionsの「Site Builder JSON → GitHub Pages」が自動実行され、`build` と `deploy` が成功すると公開が更新されます。

> ファイル名は **`site-project.json`** のままにしてください。別名で追加しても公開データは更新されません。

## 公開の仕組み

- `site-builder.html` の `buildExportFiles()` を利用してHTMLを生成します。別のHTML生成処理は設けていません。
- `scripts/build-site.mjs` がGitHub Actions内のChromiumを使用し、公開ファイルを `dist/` に出力します。
- `.github/workflows/deploy.yml` がGitHub Pagesへの公開を実行します。
- GitHub Pagesの公開元は **GitHub Actions** です。独自ドメインとDNS設定は変更不要です。
- 公開用のHTMLは `dist/` に生成され、リポジトリ直下の既存HTMLを直接上書きしません。

## SiteBuilder本体を更新する場合

新しい機能を公開処理にも反映する場合は、リポジトリの `site-builder.html` の更新が必要になることがあります。`buildExportFiles()` の呼び出し仕様が変わった場合は、`scripts/build-site.mjs` との整合性を確認します。

## ローカルでの確認（任意）

Node.js 22以上、npmが必要です。

```bash
npm install
npx playwright install chromium
npm run build
```

生成結果は `dist/` に出力されます。
