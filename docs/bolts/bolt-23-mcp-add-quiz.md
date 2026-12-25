# Bolt 23: ChatGPT から問題集を保存する MCP サーバー

## Scope
`docs/requirements-chatgpt-connect.md` §3.4（Issue #76）に基づき、ChatGPT が作った問題集を本人の問題集として保存する Worker を作る。接続確認用のサーバー（Bolt 21）を置き換える。

## Design Notes
- **`workers/mcp-test/` を `workers/mcp/` に置き換える**: 入口・検証・テストの形はそのまま使い、認証と保存を足す。
- **認証 (`auth.ts`)**: 公式 SDK の `requireBearerAuth` に、Supabase のトークンを確かめる関数を渡す。署名の検証は `jose`、公開鍵は Supabase の JWKS から取得して使い回す。トークンの誤りは 401、確認そのものの失敗は 500 と分ける。
- **ログイン先の案内**: `/.well-known/oauth-protected-resource` で、このサーバーの URL と Supabase Auth の URL を返す。
- **保存は本アプリのリポジトリを使う**: `SupabaseQuizRepository` に、受け取ったトークンを付けたクライアントを渡す。入力チェックと、問題集・問題を一度に作る DB 関数の呼び出しが共通になる。保存した後に読み直さない `insert` を使う（読み直しだけが失敗すると、保存済みなのに再実行され、二重になるため）。
- **設定**: Supabase の URL と公開鍵は `.env.local` から渡す（開発は `--env-file`、デプロイは `--secrets-file`）。

## Requirements & Acceptance Criteria
`docs/requirements-chatgpt-connect.md` §4 の 6〜8。

## TDD Plan
`workers/mcp/index.test.ts`: テスト用の鍵で署名したトークンと、Supabase の応答だけを差し替えた通信を使い、公式の MCP クライアントで Worker の `fetch` を呼ぶ。

1. 新旧両方の版で `add_quiz` を呼び、本人のトークンで保存され、URL が返る。
2. 不正な問題データでは、保存の通信が発生せず、直し方が返る。
3. 保存の失敗では、DB のエラーの詳細を返さない。
4. トークンが無い、期限切れ、別の鍵・発行元・`aud`、`client_id` なしのときは 401 と案内を返す。公開鍵を取得できないときは 500 を返す。
5. ログイン先の案内、404、413。
