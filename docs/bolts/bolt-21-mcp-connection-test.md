# Bolt 21: ChatGPT 接続確認用のテスト MCP サーバー

## Scope
`docs/requirements-mcp-test.md`（Issue #73）に基づき、ChatGPT から自作の MCP サーバーへ接続できるかを確かめるための Worker を作る。認証・保存は行わない。

## Design Notes
- **別の Worker にする (`workers/mcp-test/`)**: 確認が終わったら Worker とフォルダを消せるように、本アプリの `wrangler.jsonc` とは分ける。
- **MCP の処理は公式 SDK に任せる**: `@modelcontextprotocol/server` の `createMcpHandler` を使う。リクエストごとにサーバーを作り、新旧両方の版のクライアントに同じツールを返す。
- **ツールの定義 (`server.ts`)** と **HTTP の入口 (`index.ts`)** を分ける。入口はパスの判定とサイズ上限だけを持つ。
- **検証は本アプリと共通**: 受け取った値を JSON に戻して `parseAndValidateJson` に渡す。型の範囲だけを入力スキーマで示し、番号の範囲や空欄の判定は既存の検証に任せて、エラー文言を1か所にまとめる。
- **依存パッケージ**: SDK と `zod` は `devDependencies` に入れる。Worker には wrangler がまとめて組み込み、本アプリのバンドルには含まれない。

## Requirements & Acceptance Criteria
`docs/requirements-mcp-test.md` §5 のとおり。

## TDD Plan
`workers/mcp-test/index.test.ts`: 公式の MCP クライアントを、通信だけ Worker の `fetch` に差し替えてつなぐ。

1. 新旧両方の版で接続し、ツールの一覧と読み取り・書き込みの宣言を確かめる。
2. `ping` が接続できたことを返す。
3. `add_quiz_test` が正しい問題を受け付け、保存していないことを伝える。
4. 空のタイトル、問題なし、空欄の選択肢、範囲外の正解番号に、直し方の分かるエラーを返す。
5. `/mcp` 以外は 404、大きすぎるリクエストは 413 を返す。
