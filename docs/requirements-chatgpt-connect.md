# 要件定義書：ChatGPT・Claude 連携（ログイン連携・権限・問題集の保存）

> 最終更新: 2026-12-25（Issue #75・#76・#80・#77・#84 を反映）

## 1. 目的・ゴール
ChatGPT や Claude が作った問題集を、利用者本人の問題集として Quiz Studio に直接追加できるようにする。次の段階で作る。

1. 許可画面と権限の制限（Issue #75）
2. 問題集を保存する MCP サーバー（Issue #76）
3. 許可画面の Claude 対応と登録手順の整備（Issue #80）
4. 登録手順の案内と、連携の解除（Issue #77）

ChatGPT から自作の MCP サーバーに接続できることは、Issue #73 で確認した（`docs/requirements-mcp-test.md`）。

## 2. スコープ

### 2.1 対象
- ChatGPT・Claude からの連携を許可・拒否する画面（`/oauth/consent`）
- 連携アプリのトークンでできる操作を制限する、DB のアクセス制御
- ChatGPT・Claude から問題集を保存する MCP サーバー
- ダッシュボードの「AIで問題集を作る」モーダル内の「ChatGPT・Claude 連携」タブ（ChatGPT・Claude への登録手順と MCP サーバー URL の案内、連携中アプリの一覧表示と解除）（Issue #77・#84）

### 2.2 対象外
- ChatGPT・Claude からの問題集の一覧表示・変更・削除
- ChatGPT のプラグイン一覧への公開（審査）
- Claude Code との連携（戻り先が利用者のパソコン内の `localhost` になり、ほかのアプリと見分けられないため）
- ChatGPT・Claude 以外のアプリとの連携

## 3. 仕様

### 3.1 連携の流れ
Supabase Auth の OAuth 2.1 サーバー機能（ベータ）を使う。

1. ChatGPT または Claude が Supabase にアプリとして自動登録し、利用者のブラウザを Supabase の認可 URL へ送る。
2. Supabase が `/oauth/consent?authorization_id=...` を開く。
3. 未ログインなら `/login?redirect=...` へ送り、ログイン後に許可画面へ戻す。戻り先の扱いは要件定義書 2.2 と同じ。
4. 利用者が許可または拒否を選ぶと、連携元のアプリ（ChatGPT または Claude）へ戻る。

### 3.2 許可画面（`/oauth/consent`）
- **表示する内容**
  - 連携先は戻り先 URL から判定し、「ChatGPT」または「Claude」と表示する。アプリが登録時に名乗った名前は誰でも自由に付けられるため、表示しない。
  - 連携するアカウント（ログイン中のメールアドレス）。
  - 許可すること: 自分の問題集を見る、問題集を追加する、名前・メールアドレスを見る。
  - できないこと: 問題集の変更・削除、共有、学習履歴の閲覧・変更。
  - 自分で連携元のアプリ（ChatGPT / Claude）から始めた覚えが無ければ拒否するように促す文。
- **操作**: 「許可する」「許可しない」。処理中はどちらも押せない。失敗したら理由を表示し、もう一度選べる。
- **許可済みのとき**: 同じ連携を以前に許可していれば、Supabase が自動で許可する。画面では選ばせずに連携元のアプリへ戻す。
- **許可対象外の要求**: 戻り先が次のいずれかに一致しなければ「ChatGPT・Claude 以外のアプリからの要求のため、許可できません」と表示し、許可ボタンを出さない。戻り先へも移動しない。
  - ChatGPT:
    - `https://chatgpt.com/connector_platform_oauth_redirect`
    - `https://chatgpt.com/connector/oauth/<ID>`
  - Claude:
    - `https://claude.ai/api/mcp/auth_callback`
- **連携元のアプリからブラウザの「戻る」で戻ったとき**: 「連携の手続きは終わりました」と、ダッシュボードへのリンクを表示する。
- **エラー**: `authorization_id` が無い、期限切れ、処理済みのときは「連携の受付が見つからないか、期限が切れています」と表示し、ChatGPT や Claude からやり直すように案内する。`localStorage` 動作時は、連携に対応していないことを表示する。

- **枠内表示の禁止**: 他サイトの枠内に表示させ、気付かないうちに押させる手口を防ぐため、アプリ全体で `frame-ancestors 'none'` と `X-Frame-Options: DENY` を返す（`public/_headers`）。

自動登録は誰でも使えるため、戻り先の確認が、偽のアプリに許可を渡さないための主な対策になる。

### 3.3 連携アプリの権限
連携アプリのトークンは `authenticated` ロールで、`auth.uid()` は本人の ID になる。Supabase では独自の権限範囲（スコープ）を指定できず、何もしなければ本人と同じ操作ができてしまう。通常のログインのトークンには無い `client_id` を使って見分け、RLS の制限ポリシー（`as restrictive`）で操作を絞る。

| 対象 | 連携アプリ | 本人（アプリの画面） |
| --- | --- | --- |
| 問題集（`quizzes` / `questions`）の閲覧 | できる（本人のものだけ） | 変更なし |
| 新しい問題集の追加 | できる | 変更なし |
| 既存の問題集の変更・削除、問題の追加 | できない | 変更なし |
| `quiz_shares` / `quiz_share_imports` | できない | 変更なし |
| `question_stats` / `quiz_sessions` | できない | 変更なし |
| メールアドレス・パスワード・パスキーの変更 | できない（Supabase Auth が拒否する） | 変更なし |

- 判定は DB 関数 `is_oauth_client()` にまとめる。
- 問題（`questions`）は、問題集を作るのと同じトランザクションの中でだけ追加できる。そのため、連携アプリは `create_quiz_with_questions` で問題集と問題を一度に作る。
- `import_shared_quiz` は RLS を通らない関数（`security definer`）なので、`quiz_share_imports` への書き込みをトリガーで拒否する。拒否すると、コピーの作成も取り消される。
- **テーブルを追加するときは、連携アプリに許可するかを決め、許可しないなら制限ポリシーを付ける。** 制限ポリシーが無いテーブルがあると、自動テストが失敗する。RLS を通らないビューや `security definer` の関数を増やしたときも失敗するので、連携アプリから使えてよいかを確かめる。

### 3.4 MCP サーバー
- **構成**: 本アプリとは別の Cloudflare Worker（`quiz-studio-mcp`）。コードは `workers/mcp/` に置き、`https://quiz-studio-mcp.takutakus.com/mcp` で公開する。リクエストごとに処理が完結し、セッションや状態を持たない。
- **ツール**: `add_quiz`（書き込み）の1つ。`title` と `questions` を受け取り、本人の新しい問題集として保存して、問題集の URL を返す。
  - `questions` の各要素は `question`、`choice1`、`choice2`、`choice3?`、`choice4?`、`answer`、`explanation?`。`answer` は正解番号の配列（`[1]`、`[1, 3]`）とする。
  - 検証は本アプリと共通（要件定義書 3.1.4）。不正なら何も保存せず、「2問目: 選択肢2(choice2)が必須です。」のように何問目をどう直すかを返す。
  - 保存に失敗したときは、保存できなかったことを伝え、同じ問題集が無いことを確かめてからやり直すように案内する（保存できたのに応答だけが届かなかった場合に、二重に保存しないため）。DB のエラーの詳細は返さず、サーバーのログに残す。
  - 同じ内容で2回呼ばれると、2つの問題集ができる。
- **認証**: すべてのリクエストに、Supabase Auth が連携アプリに発行したトークンを求める。
  - 署名（Supabase の公開鍵）、発行元、`aud`（`authenticated`）、期限を確かめる。通常のログインのトークン（`client_id` が無いもの）は受け付けない。
  - MCP の認可仕様は、サーバー専用の `aud` を持つトークンだけを受け付け、上流にそのまま渡さないことを求めている。Supabase のトークンの `aud` は共通の `authenticated` なので、この点は満たさない。同じトークンで Supabase を直接呼んでもできることは同じで、3.3 の制限と許可画面の戻り先の確認で守れるため、Supabase の MCP 向けの案内と同じ構成にする。
  - トークンが無い・無効・期限切れのときは 401 を返し、`WWW-Authenticate` ヘッダーでログイン先の情報（`/.well-known/oauth-protected-resource`）を案内する。ChatGPT はこれを見て再ログインを促す。
  - Supabase の公開鍵を取得できないなど、確認そのものができないときは 500 を返す（再ログインでは直らないため、401 にしない）。
- **保存**: 受け取ったトークンのまま Supabase に保存する。サーバーは特別な権限の鍵を持たないため、できる操作は 3.3 の制限の範囲に収まる。
- **制限**: `/mcp` と `/.well-known/oauth-protected-resource`（`/mcp` 付きも）以外は 404、1 MiB を超えるリクエストは 413 を返す。問題の内容はログに出さない。
- **接続先の設定**: Supabase の URL と公開鍵は、本アプリと同じ `.env.local` から渡し、リポジトリには書かない。`.env.local` の変数はすべて Worker に送られるため、`VITE_SUPABASE_URL` と `VITE_SUPABASE_PUBLISHABLE_KEY` 以外（特に `service_role` キー）を書かない。

#### ChatGPT への登録（Web 版）
1. <https://chatgpt.com/plugins> の「＋」から「Add custom MCP server」を選ぶ。
2. 名前と、Server URL（上の URL を `/mcp` まで）を入れ、認証は「OAuth」を選ぶ。
3. 「Create as a plugin」を押してインストールし、Quiz Studio にログインして許可する。
4. 新しい会話で `@` からプラグインを選び、「日本の首都についての3択問題を2問作って、Quiz Studio に追加して」のように頼む。

#### Claude への登録（Web 版）
1. <https://claude.ai/settings/connectors>（設定 → コネクタ / Settings → Connectors）を開き、「カスタムコネクタを追加」（Add custom connector）を選ぶ。
2. 名前（例: `Quiz Studio`）と、Remote MCP server URL（`https://quiz-studio-mcp.takutakus.com/mcp`）を入力して追加する（詳細設定の OAuth Client ID / Client Secret は空欄のままにする）。
3. 追加したコネクタの「接続」（Connect）を押し、Quiz Studio にログインして許可する。
4. 新しい会話でコネクタを有効にし、「日本の首都についての3択問題を2問作って、Quiz Studio に追加して」のように頼む。

### 3.5 アプリ内での手順案内と連携の解除（Issue #77・#84）
ダッシュボードの「AIで問題集を作る」ボタンを押すとモーダルが開き、「ChatGPT・Claude 連携」タブ（初期表示）と「プロンプトをコピー」タブを切り替えられる。従来の「プロンプトをコピーして貼り付ける」導線は「プロンプトをコピー」タブにそのまま残す。

- **MCP サーバー URL の表示とコピー**
  - デフォルトは `https://quiz-studio-mcp.takutakus.com/mcp`（環境変数 `VITE_MCP_SERVER_URL` に有効な `https://` URL が設定されていればそちらを優先する）。
  - 「URLをコピー」ボタンでクリップボードへコピーでき、成功時は一時的に「コピーしました」を表示する。クリップボードへ書き込めない環境では手動コピーを案内する。
- **登録手順の案内（ChatGPT / Claude タブ切替）**
  - タブで「ChatGPT」「Claude」を切り替え、それぞれの登録手順（§3.4 の Web 版手順と同等）と設定ページへの外部リンク（`target="_blank" rel="noopener noreferrer"`）を表示する。
  - 連携アプリに許可される操作（問題集の閲覧・追加のみ）と禁止される操作（変更・削除・共有・学習履歴）もあわせて案内する。
- **連携中のアプリ一覧と解除**
  - モーダルを開いたときに Supabase Auth の OAuth グラント一覧（`auth.oauth.listGrants()`）を取得し、アプリ名（空の場合は「連携アプリ」）と許可日を表示する。
  - 各アプリの「解除」ボタンは誤操作防止のため 2 段階確認（「解除を確定」「戻る」）を挟み、確定で `auth.oauth.revokeGrant({ clientId })` を実行して一覧から取り除く。
  - 連携中のアプリが無いときは「連携中のアプリはありません」と表示する。
  - 取得に失敗したときはエラーメッセージと「再読み込み」ボタンを表示する。解除に失敗したときはエラーメッセージを表示し、一覧には残す。
  - `localStorage` 動作時は、連携管理に対応していない旨を表示する（手順と URL の確認はそのまま行える）。
- **操作性・アクセシビリティ**
  - 開いたときにモーダル内へフォーカスを移し、Tab キーのフォーカスをモーダル内に閉じ込め、閉じたときに元のボタンへフォーカスを戻す。
  - Escape キー・背景クリック（押した位置と離した位置の両方が背景のときのみ）で閉じる。解除処理中は閉じない。

### 3.6 本番への反映の順番
権限の制限が無いまま連携を有効にしないように、次の順番で行う。

1. マイグレーションを適用する。
2. 許可画面を含むアプリをデプロイする。
3. Supabase Dashboard の `Authentication -> OAuth Server` で、OAuth サーバーを有効にし、Authorization Path を `/oauth/consent` にする。
   - 許可画面を開くアドレスは `Authentication -> URL Configuration` の Site URL になる。Site URL が公開 URL と違うと、許可画面で「期限が切れています」と表示されることがある。
4. Supabase の JWT の署名鍵が、非対称鍵（ES256 / RS256）になっていることを確かめてから、MCP サーバーをデプロイする（`npm run mcp:deploy`）。従来の HS256 のままだと、すべてのトークンが 401 になる。
5. 手順 3 の画面で Dynamic Client Registration を有効にする（ChatGPT がアプリとして自動登録するため）。
6. ChatGPT から保存できることを確かめたら、接続確認用の Worker を削除する（`npx wrangler delete quiz-studio-mcp-test`）。名前を省くと本アプリが対象になるため、必ず付ける。

手順 3 と 5 は、MCP サーバーのデプロイの前後にまとめて行ってよい。

止めるときは、OAuth サーバーを無効にする。

## 4. 受け入れ条件
1. 許可画面に連携先（「ChatGPT」または「Claude」）・アカウント・許可する内容が表示され、許可・拒否を選ぶと連携元のアプリへ戻る。
2. 未ログインなら、ログイン後に許可画面へ戻る。
3. ChatGPT・Claude 以外の戻り先を持つ要求は許可できず、その URL へ移動もしない。
4. 連携アプリのトークンでは、3.3 の表のとおりにしか操作できない。
5. 通常のログインでの操作は、これまでと変わらない。
6. ChatGPT・Claude から Quiz Studio にログインして連携でき、`add_quiz` で本人の問題集として保存され、URL が返る（ChatGPT は Web 版とスマホアプリの両方で確かめる）。
7. 不正な問題データは保存されず、直し方が返る。
8. 未ログイン・期限切れのときは、再ログインが案内される。
9. ChatGPT・Claude それぞれの登録手順が文書にある。
10. ダッシュボードの「AIで問題集を作る」モーダル（初期表示の「ChatGPT・Claude 連携」タブ）から、ChatGPT・Claude への登録手順と MCP サーバーの URL を確認・コピーできる（Issue #77・#84）。
11. 同タブから連携中のアプリ一覧を確認し、2段階確認のうえで連携を解除できる（Issue #77・#84）。
12. 同モーダルの「プロンプトをコピー」タブから、従来のプロンプトをコピーして貼り付ける方法もそのまま利用できる（Issue #77・#84）。
