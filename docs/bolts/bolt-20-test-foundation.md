# Bolt 20: テスト駆動開発の土台

## Scope
Issue #50 に基づき、今後の開発をテスト駆動で進められるように、テストの共通ヘルパー・カバレッジ計測・書き方のルールを整え、まだ検証されていない処理にテストを追加する。この後のリファクタリング（Issue #51）で動作が変わっていないことを確かめる土台にもなる。

対象外: アプリ本体（`src/` のテスト以外）の動作変更・リファクタリング、`supabase/migrations/` の SQL（RLS・DB 関数）を実際の DB で動かすテスト、実ブラウザでの E2E テスト。

## Design Notes
- **共通ヘルパー (`src/test/`)**: 画面テストの準備を3つに分ける。使い方は [docs/testing.md](../testing.md) に書く。
  - `fixtures.ts`: 問題データ。`buildQuestion(overrides)` は、そのまま保存できる2択の問題を返す。テストでは確かめたい項目だけを上書きする。
  - `repositories.ts`: `createTestRepositories(overrides)` が認証・問題集・学習記録の localStorage 版をまとめて作り、`signUpUser` / `seedQuiz` がユーザーと問題集を用意する。`EmittingAuthRepository` は `onAuthStateChange` の通知をテストから送る。
  - `renderWithApp.tsx`: `AppProvider` + `MemoryRouter` の描画。`renderRoutes` はパスと画面の対応を受け取り、`renderWithApp` は任意の要素を描画する。
- **本物に近い準備を優先する**: 画面テストは localStorage 版のリポジトリをそのまま使い、失敗や通信の順番を再現するときだけ、必要なメソッドを `vi.spyOn` で差し替える。
- **カバレッジ (`vite.config.ts`)**: `@vitest/coverage-v8` で測る。対象は `src/` のうち、テスト・`src/test/`・型だけのファイル・起動処理（`main.tsx`）を除いたもの。テストから一度も読み込まれないファイルも 0% として数える。
- **しきい値**: 行・文・関数・分岐の4つを全体で設定する。導入時の実測値（行 95.1%、分岐 88.2%、関数 94.7%）を1ポイントほど下回る値にし、テストの無いコードが増えると失敗するようにする。
- **CI**: `npm test` の代わりに `npm run test:coverage` を実行する。テストの失敗と、しきい値の不足のどちらでも CI が失敗する。

## Requirements & Acceptance Criteria
1. 画面テスト（`App` / `DashboardPage` / `LoginPage` / `QuizPlayPage` 3件 / `ShareImportPage`）の準備が共通ヘルパーにまとまっている。既存テストの期待値は変えない。
2. 次の処理にテストがある。
   - Supabase 版の `signIn` / `signOut` / `getCurrentUser` と、問題集の `delete`
   - ダッシュボードのログアウト、ファイルのドラッグ＆ドロップ、保存・共有に失敗したときの表示
   - `AppContext`、`clipboard`、`useQuizPasteState`、`useTransientFlag`、`QuizImportShared`、`ResumeSessionCard`、`ReviewFilterSelector`
3. `npm run test:coverage` でカバレッジを計測でき、しきい値を下回ると CI が失敗する。
4. テスト駆動での進め方・テストの置き場所・ヘルパーの使い方が `docs/testing.md` にある。
5. `npm test` と `npm run build` が成功する。

## TDD Plan
既存の動作を後から検証するテストは、書いた時点で成功してしまう。検証対象のコードを一時的に壊して、テストが失敗することを確かめてから元に戻す。

1. `src/repositories/supabaseAuthRepository.test.ts`・`supabaseAuthErrors.test.ts`・`supabaseQuizRepository.test.ts`: 入力の正規化、エラー文言の変換、セッションなし、本人の条件つき削除、不正な ID。
2. `src/context/AppContext.test.tsx`: 起動時のユーザー復元と失敗、通知の優先、同じユーザーの再通知、認証操作、エラーの消去、Provider の外での利用。
3. `src/lib/clipboard.test.ts` / `useTransientFlag.test.ts` / `useQuizPasteState.test.ts`: 成功・非対応・空・拒否、時間経過での解除、貼り付けの解析とタイトルの提案。
4. `src/components/QuizImportShared.test.tsx` / `ResumeSessionCard.test.tsx` / `ReviewFilterSelector.test.tsx`: 表示の出し分けと操作。
5. `src/components/CsvUploadModal.test.tsx` / `ShareQuizModal.test.tsx` / `src/pages/DashboardPage.test.tsx`: ドラッグ＆ドロップ、保存・共有の失敗、ログアウト。
