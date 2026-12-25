# Bolt 24: Claude 連携への対応（許可画面・登録手順）

## Scope
`docs/requirements-chatgpt-connect.md`（Issue #80）に基づき、許可画面（`/oauth/consent`）で Claude（`https://claude.ai/api/mcp/auth_callback`）からの要求も許可できるようにし、連携先名（「ChatGPT」または「Claude」）を正しく表示する。また、Claude への登録手順を文書に追加する。

## Design Notes
- **連携先の判定は純粋関数 (`src/domain/oauthConsent.ts`)**: `isChatGptRedirectUrl(url)` を `identifyOAuthClient(url): 'ChatGPT' | 'Claude' | null` に拡張する。オリジンとパスの完全一致（ChatGPT の `/connector/oauth/<ID>` は正規表現）で判定し、`http`・別ホスト・別パス・`localhost`（Claude Code 等）は `null` とする。
- **許可画面 (`src/pages/OAuthConsentPage.tsx`)**:
  - 取得した要求の戻り先から `clientName`（`'ChatGPT' | 'Claude'`）を判定して state に保持する。
  - 見出し・注意文・移動中表示・完了表示（「戻る」復帰時）に判定した連携先名を表示する。
  - 許可・拒否の応答で返る `redirectUrl` も、元の要求と同じ連携先であることを確認してから移動する。
  - 対象外のアプリの場合は「ChatGPT・Claude 以外のアプリからの要求のため、許可できません」と表示し、許可ボタンを出さない。
- **エラー文言 (`src/repositories/supabaseAuthErrors.ts`)**: 受付が見つからない・期限切れ時の案内を「ChatGPT や Claude から連携をやり直してください。」に更新する。
- **MCP サーバー・RLS**: 既存の `workers/mcp/` と `restrict_oauth_clients` マイグレーションは連携アプリ共通で動作するため変更不要。

## Requirements & Acceptance Criteria
`docs/requirements-chatgpt-connect.md` §4 および Issue #80 の受け入れ条件のとおり。

## TDD Plan
1. `src/domain/oauthConsent.test.ts`: ChatGPT と Claude（`https://claude.ai/api/mcp/auth_callback`、クエリ付き）をそれぞれの名前で返し、偽ドメイン・`http`・別パス・末尾スラッシュ・`localhost`・不正な URL は `null` を返すこと。
2. `src/pages/OAuthConsentPage.test.tsx`: ChatGPT・Claude のそれぞれで正しい連携先名が表示され、許可・拒否・許可済み・「戻る」復帰が動くこと。対象外のアプリや、許可後に別の連携先 URL が返った場合は拒否されること。
