# Bolt 07: Passkey (WebAuthn) Login & Management

## Scope
Supabase Auth のネイティブパスキー機能（WebAuthn / `@supabase/supabase-js` v2.119.0）を利用し、ログイン画面でのパスワードレス認証（`signInWithPasskey`）と、ログイン後ダッシュボードでのパスキー登録・一覧表示・名称変更・削除モーダル（`PasskeySettingsModal`）を実装する。

## Feasibility & Design Notes
- **Supabase Auth 対応状況**:
  - `@supabase/supabase-js` v2.119.0（`@supabase/auth-js`）は `auth.signInWithPasskey()`、`auth.registerPasskey()`、`auth.passkey.{list,update,delete}` をネイティブサポートしている（`experimental.passkey` フラグはデフォルト有効）。
  - Supabase Hosted の Free プランを含む標準 Auth 機能として利用可能（Beta 機能）。
- **重要な仕様上の制約**:
  - **新規アカウント作成単体には非対応**: Supabase Auth の `registerPasskey()` は「メール確認済み・非匿名の既存ログイン済みセッション」を必須とする。そのため、ユーザーはまずメールアドレス＋パスワードまたは Google OAuth でログインしたうえでダッシュボードからパスキーを登録し、次回以降に `/login` からパスキー単体（Discoverable Credential）でログインする導線とする。
  - **120文字制限 & 名称設定**: `registerPasskey()` 自体は `friendlyName` 引数を取らないため、登録成功後にユーザーが名称を入力している場合は `passkey.update({ passkeyId, friendlyName })` を続けて呼び出す（文字数上限 120 文字を事前検証）。
  - **ブラウザ / オリジン制約**: WebAuthn（`window.PublicKeyCredential` / `navigator.credentials`）は HTTPS（または `localhost`）でのみ動作する。
- **メール欄の入力候補からのログイン（Conditional UI、Issue #10）**:
  - ログイン画面を開いている間、裏で `signInWithPasskey({ options: { mediation: 'conditional', signal } })` を実行して、利用者が入力候補からパスキーを選ぶのを待つ。
  - 待機は利用者が始めた操作ではないため、`AuthRepository.waitForPasskeyAutofill(signal)` は失敗を例外にせず `null` を返す。
  - `signal` を自分で渡すと SDK は前の待機を止めないため、パスキーのボタンを押したときなどは、先に画面側で中断する（WebAuthn の要求は同時に1つしか出せない）。
  - 待機の途中で認証のチャレンジが期限切れ（既定 5 分）になると、その後に選んだパスキーは `webauthn_challenge_expired` で失敗する。期限切れのチャレンジがサーバーから削除された後は `webauthn_challenge_not_found` になる。どちらの場合も、もう一度呼び出して待機し直す。この 2 つは利用者がパスキーを選んだ後の検証でだけ返るため、短い間隔で繰り返すことはない。ほかの失敗では、失敗を繰り返さないように待機し直さない。
  - 認証サーバーへの送信後は中断できない。中断後に成功したときは、呼び出しの結果は使わず、SDK の認証状態の通知（`onAuthStateChange`）だけで画面を切り替える（セッションと画面のユーザーがずれないようにするため）。検証の応答を待つ間に別のアカウントでログインし、その後に応答が届いた場合は、SDK がパスキー側のセッションを保存して通知するため、セッションも画面もパスキー側のアカウントになる。
- **初回ログイン時の登録案内（Issue #34）**:
  - `registerPasskey()` がメール確認済みのセッションを必要とするため、新規登録の直後ではなく、ログイン後のダッシュボードで案内する。
  - 判定は `usePasskeyPrompt`（`src/lib/usePasskeyPrompt.ts`）、案内済みの記録は `src/lib/passkeyPrompt.ts`、表示は `PasskeyPromptModal` に分ける。
  - 記録は `localStorage` の `quiz-studio:passkey-prompt-done:<ユーザー ID>`。表示した時点ではなく、モーダルを閉じた時点で保存する。表示した時点で保存すると、StrictMode の二重マウントや、表示直後の再読み込みで、見ていない人まで案内済みになるため。
  - `localStorage` に保存できないときに、クイズから戻るたびに表示されないよう、メモリにも記録する。
  - 登録済みのパスキーがあると分かったときも記録し、ダッシュボードを開くたびに一覧を取得しないようにする。そのため、後ですべて削除しても、そのブラウザでは案内しない。
  - 利用者が開いたものではないため、開いたときのフォーカスはボタンではなくダイアログ自体に置く（押しかけの Enter で登録や見送りが確定しないようにするため）。
- **外部設定要件（手動設定が必要）**:
  - Supabase Dashboard の `Authentication -> Passkeys` を有効化し、以下を設定する：
    - **Relying Party Display Name**: `Quiz Studio`
    - **Relying Party ID**: `quiz-studio.takutakus.com`（ローカル検証時は `localhost`）
    - **Relying Party Origins**: `https://quiz-studio.takutakus.com`

## Requirements & Acceptance Criteria
1. **ドメイン型 & 認証リポジトリ (`PasskeyCredential` / `AuthRepository`)**
   - `PasskeyCredential`: `{ id: string, friendlyName: string | null, createdAt: string, lastUsedAt: string | null }`。
   - `isPasskeySupported()`: ブラウザの WebAuthn サポート有無を返す（`LocalAuthRepository` は `false`）。
   - `signInWithPasskey()`: Discoverable Credential によるパスキーログインを実行して `User` を返す。未サポートブラウザやキャンセル・期限切れ・未登録エラーを分かりやすい日本語メッセージに変換する。
   - `registerPasskey(friendlyName?)`: ログイン中ユーザーのパスキーを登録する（任意で名称設定も反映）。
   - `listPasskeys()` / `updatePasskeyName(passkeyId, friendlyName)` / `deletePasskey(passkeyId)`: パスキー一覧取得、名称変更（空欄・120文字超を拒否）、削除を提供する。
   - `LocalAuthRepository` ではパスキー操作時に `'パスキー認証はSupabase連携時のみ利用できます。'` を throw する。
2. **ログイン画面 (`/login`)**
   - サインインモード（`signin`）に「パスキーでログイン」ボタンと「ログイン後にダッシュボードのパスキー設定から登録できます」案内を表示する。
   - 認証成功時は `/` へ遷移し、失敗時は `role="alert"` に日本語エラーを表示する。
   - メール欄の入力候補からのログイン（Issue #10）:
     - `isConditionalMediationAvailable()` が `true` のブラウザで、サインインモードを表示している間だけ待機する。`LocalAuthRepository` と非対応ブラウザでは待機しない。
     - メール欄の `autoComplete` は、サインインモードでは `email webauthn`、サインアップモードでは `email` にする。
     - 待機中も、入力欄とすべてのログインボタンを通常どおり使える。
     - 画面を離れたとき、サインアップモードへ切り替えたとき、パスワード・Google・「パスキーでログイン」ボタンでログインを始めたときに中断する。
     - 始めたログインが失敗して画面に残ったとき、サインインモードに戻ったとき、bfcache から復元されたときは、待機し直す。
     - 中断・期限切れ・失敗ではエラーを表示せず、表示中のエラーも消さない。
     - 成功時は、ボタンでのログインと同じ遷移先（共有リンク経由なら `/share/<token>`）へ移動する。
3. **ダッシュボード (`/`) & `PasskeySettingsModal`**
   - ヘッダーに「パスキー設定」ボタンを追加し、クリックで `PasskeySettingsModal` を開く。
   - 登録済みパスキー一覧、新規パスキー登録（任意ラベル入力付き）、名称変更、2段階確認付き削除を提供する。
   - WebAuthn 非対応ブラウザまたは LocalStorage モード時は非対応の案内を表示し、登録ボタンを無効化する。
4. **初回ログイン時の登録案内 (`PasskeyPromptModal`、Issue #34)**
   - パスキーに対応していて、登録済みが 0 件で、このブラウザでそのユーザーに未案内のときだけ、ダッシュボードで表示する。`listPasskeys()` に失敗したときは、案内もエラーも表示せず、記録もしない。
   - 「パスキーを登録する」と「あとで設定する」を表示する。閉じると案内済みになり、以後は表示しない。別のユーザーには改めて判断する。
   - 背景クリックでは閉じない（表示直後のタップで、読まないまま案内済みになるのを防ぐため）。登録中は二重に実行せず、Escape でも閉じない。成功したら結果を表示する。失敗したら `role="alert"` に理由を表示し、開いたまま再試行できる。
   - 開いている間はフォーカスをダイアログ内に閉じ込め、閉じたら元の要素に戻す。
   - 判定中にほかのモーダルや削除の確認を開いたときは、そのダッシュボードの表示中は案内しない（記録もしない）。
   - 共有リンク経由では、インポート後のダッシュボードで表示し、インポート結果の通知は閉じた後も残る。

## TDD Plan
1. `src/repositories/supabaseAuthRepository.test.ts`・`supabaseAuthErrors.test.ts` と `src/repositories/localStorageRepositories.test.ts` にパスキー CRUD・ログイン・エラーマッピング（`NotAllowedError`, `ERROR_CEREMONY_ABORTED`, `ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED`, `webauthn_challenge_expired`, WebAuthn 非対応等）のテストを書く。
2. `src/pages/LoginPage.test.tsx` にパスキーログイン成功遷移・失敗表示・サインアップモードでの表示制御テストを書く。
3. `src/components/PasskeySettingsModal.test.tsx` と `src/pages/DashboardPage.test.tsx` に一覧表示・登録・名称変更・確認付き削除・非対応時表示のテストを書く。
4. メール欄の入力候補（Issue #10）: `supabaseAuthRepository.test.ts` に対応判定・中断・期限切れでの再待機・失敗時の `null`、`AppContext.test.tsx` に既存エラーの保持と中断後の成功、`LoginPage.test.tsx` に待機の開始・中断・再開と遷移のテストを書く。
5. 初回ログイン時の登録案内（Issue #34）: `passkeyPrompt.test.ts` に記録と保存の失敗、`usePasskeyPrompt.test.tsx` に表示条件・割り込み・ユーザーの切り替え・StrictMode、`PasskeyPromptModal.test.tsx` に登録・失敗と再試行・処理中・フォーカス、`DashboardPage.test.tsx` と `App.test.tsx` に画面の流れのテストを書く。
6. 型・リポジトリ・コンテキスト・UI コンポーネントを実装し、全テストとビルドを通す。
