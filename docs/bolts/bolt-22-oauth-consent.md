# Bolt 22: ChatGPT 連携の許可画面と権限の制限

## Scope
`docs/requirements-chatgpt-connect.md`（Issue #75）に基づき、連携の許可画面（`/oauth/consent`）と、連携アプリの操作を絞る RLS を追加する。

## Design Notes
- **戻り先の判定は純粋関数 (`src/domain/oauthConsent.ts`)**: `isChatGptRedirectUrl(url)`。オリジンの完全一致とパスの形で判定する。
- **リポジトリ (`AuthRepository`)**: `getOAuthAuthorization(id)` と `decideOAuthAuthorization(id, decision)`。SDK の自動リダイレクトは使わず（`skipBrowserRedirect: true`）、移動先を画面で確かめてから移動する。`localStorage` 版には用意しない。
- **画面 (`src/pages/OAuthConsentPage.tsx`)**: 許可済みの要求は、取得した時点で処理が終わる。`StrictMode` の二重実行や認証の再通知で取得を繰り返さないよう、ユーザーと要求の組ごとに1回だけ取得する。
- **外部への移動 (`src/lib/externalRedirect.ts`)**: `window.location.assign` を包み、テストで差し替えられるようにする。
- **枠内表示の禁止 (`public/_headers`)**: Cloudflare Workers の Static Assets が、このファイルのヘッダーを応答に付ける。
- **RLS**: 既存の許可ポリシーは変えず、制限ポリシーを足す。両方を満たす操作だけが通るため、既存の「本人のみ」の条件は弱まらない。
- **DB のテスト (`supabase/tests/`)**: PGlite（npm で入る PostgreSQL）に全マイグレーションを適用し、本人と連携アプリのトークンで実際に操作する。Supabase が用意する `auth` スキーマとロールは、テスト用に最小限だけ作る。

## Requirements & Acceptance Criteria
`docs/requirements-chatgpt-connect.md` §4 のとおり。

## TDD Plan
1. `supabase/tests/oauthClientAccess.test.ts`: 連携アプリの閲覧・追加と、拒否する操作。本人の操作が変わらないこと。すべてのテーブルに制限ポリシーがあること。
2. `src/domain/oauthConsent.test.ts`: 正しい戻り先と、似せたドメイン・別のパス・`http`・不正な URL。
3. `src/repositories/supabaseAuthRepository.test.ts`: 応答の変換、自動リダイレクトの無効化、エラー文言。
4. `src/pages/OAuthConsentPage.test.tsx`: 表示、許可・拒否、許可済み、ChatGPT 以外、エラー、未ログイン、二重取得の防止。
5. `src/App.test.tsx`: 未ログインで開き、ログイン後に許可画面へ戻る。
