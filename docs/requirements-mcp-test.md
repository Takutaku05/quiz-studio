# 要件定義書：ChatGPT 接続確認用のテスト MCP サーバー

> 最終更新: 2026-12-25（Issue #73・#76 を反映）

> **役目を終えた文書**: 確認が済んだため、この Worker は、問題集を保存する MCP サーバー（Issue #76、`docs/requirements-chatgpt-connect.md` §3.4）に置き換える。コードは削除済みで、公開中の Worker は、置き換え先で保存できることを確かめてから §4.4 の手順で削除する。以下は当時の記録として残す。
>
> **結果（2026-12-25）**: ChatGPT の Free / Go プランで登録でき、`ping` と `add_quiz_test` の両方が成功した。Web 版で登録したプラグインは、スマホアプリでも使えた。

## 1. 目的・ゴール
将来、ChatGPT が作った問題集を Quiz Studio に直接追加できるようにしたい。そのためには MCP サーバー（AI が呼び出せる機能を公開するサーバー）とログイン連携が必要になる。

一方、OpenAI のヘルプで自作 MCP サーバーの接続対象と書かれているのは Business / Enterprise / Edu だけで、個人プランで使えるかは記載が無い（2026-12-25 時点）。ログイン連携を作る前に、次の3つを確かめる。

1. 自分の ChatGPT に自作の MCP サーバーを登録できるか。
2. ChatGPT が、書き込み扱いのツールを呼び出せるか。
3. ChatGPT が、Quiz Studio の形式どおりの問題データを渡せるか。

## 2. スコープ

### 2.1 対象
- 本アプリとは別の Cloudflare Worker（`quiz-studio-mcp-test`）で動く、2つのツールを持つ MCP サーバー
- ChatGPT への登録手順と、Worker の削除手順

### 2.2 対象外
- ログイン連携（OAuth）と、問題集の保存
- ChatGPT のプラグイン一覧への公開（審査）
- 本アプリの画面・動作・デプロイ設定の変更

## 3. 仕様

### 3.1 構成
- コードは `workers/mcp-test/` に置く。本アプリの `wrangler.jsonc` と `npm run deploy` には含めず、専用のコマンドでデプロイする。
- URL は `https://quiz-studio-mcp-test.<アカウントのサブドメイン>.workers.dev/mcp`。`/mcp` 以外のパスは 404 を返す。
- リクエストごとに処理が完結し、セッションや状態を持たない。変更通知の購読（`subscriptions/listen`）は受け付けない。
- MCP の 2026-07-28 版と、それより前の版（`initialize` から始まる方式）の両方のクライアントに応答する。

### 3.2 ツール

| ツール | 扱い | 入力 | 結果 |
| --- | --- | --- | --- |
| `ping` | 読み取り（`readOnlyHint: true`） | なし | 接続できたことを伝える文 |
| `add_quiz_test` | 書き込み（`readOnlyHint: false`） | `title`、`questions` | 受け取ったタイトルと問題数。保存していないことも伝える |

- `add_quiz_test` は何も保存しないが、将来の「問題集を追加」と同じ条件で確かめるため、書き込みとして宣言する。
- `questions` の各要素は `question`、`choice1`、`choice2`、`choice3?`、`choice4?`、`answer`、`explanation?`。`answer` は正解番号の配列（`[1]`、`[1, 3]`）とする。
- 問題データは、要件定義書 3.1.4 と同じ検証（`parseAndValidateJson`）を使う。タイトルの必須チェックも本アプリと共通（`validateQuizInput`）。

### 3.3 エラー
- 検証に失敗したら、ツールの結果をエラー（`isError: true`）にし、「2問目: 選択肢2(choice2)が必須です。」のように何問目をどう直すかを返す。ChatGPT が直して呼び直せるようにするため。
- 正解番号のエラーには、`answer` を `[1, 3]` のような配列で渡すことを書き添える（共通の文言は CSV の書き方を案内しているため）。
- 項目の不足や型の違い（`title` が無い、`answer` が配列でないなど）は、MCP の入力検証が項目名つきの英語のエラーを返す。この場合の問題の番号は 0 から数える（1問目は `questions.0`）。
- 1 MiB を超えるリクエストは 413 を返す。

### 3.4 安全性
- 認証が無いため、URL を知っている人は誰でも呼び出せる。そのため、保存・外部への通信・Supabase への接続を行わず、秘密情報も持たない。
- 受け取った問題の内容をログに出さない。

## 4. 使い方

### 4.1 手元で動かす・デプロイする

```bash
npm run mcp-test:dev      # http://localhost:8787/mcp
npm run mcp-test:deploy   # 本番（workers.dev）へデプロイ
```

### 4.2 ChatGPT に登録する（Web 版のみ）
1. <https://chatgpt.com/plugins> を開き、「＋」から「Add custom MCP server」を選ぶ。この項目が無ければ、そのプランや設定では使えない。
2. 名前（例: `Quiz Studio Test`）を入力し、「Server URL」に 3.1 の URL を `/mcp` まで入れる。
3. 認証は「No authentication」を選ぶ。
4. 注意書きのチェックを入れて「Create as a plugin」を押し、作られたプラグインをインストールする。
5. 新しい会話で `@` を入力してこのプラグインを選び、次の順に試す。
   1. 「ping を呼んで」
   2. 「日本の首都についての3択問題を2問作って、add_quiz_test で追加して」

日本語表示では、項目名が異なることがある。

### 4.3 確認の記録
Issue #73 に、プラン名、登録できたか、`ping` と `add_quiz_test` を呼べたか、実行前の確認の有無、Web 版で登録したものをスマホアプリで使えたかを残す。

### 4.4 片付け
確認が終わったら、ChatGPT からプラグインを外し、Worker を削除する。

```bash
npx wrangler delete quiz-studio-mcp-test
```

名前を省くと、本アプリの Worker が対象になる。必ず名前を付ける。

## 5. 受け入れ条件
1. MCP クライアントから接続し、`ping` と `add_quiz_test` を呼び出せる。2026-07-28 版と、それより前の版のどちらでも動く。
2. 不正な問題データには、何問目をどう直すかが分かるエラーを返す。
3. 認証情報を持たず、Supabase に接続しない。
4. 本アプリの動作・デプロイ設定が変わらない。
5. ChatGPT への登録手順と Worker の削除手順が、この文書にある。
