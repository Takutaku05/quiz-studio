# Bolt 25: 問題集の編集（画面・MCP）

## Scope
`docs/requirements-quiz-edit.md`（Issue #88）に基づき、保存済みの問題集のタイトル・問題を、画面と MCP の両方から編集できるようにする。

## Design Notes
- **検討した方式**:
  - 問題集全体を送り直す: 作りは単純だが、問題 ID が変わると成績が消え、AI が関係ない問題まで書き換えるおそれがある。
  - `quizzes` / `questions` の更新・削除を RLS で許可する: 連携アプリのトークンで表を直接操作でき、版番号の確認や「1問以上残す」を迂回できる。
  - **差分だけを受け取る DB 関数 `update_quiz` に限る（採用）**: 権限を広げる範囲が関数1つで済み、画面と MCP で同じ処理を使える。
- **差分の組み立ては純粋関数（`src/domain/quizEdit.ts`）**: 画面の入力欄の内容と、MCP の部分的な修正を、同じ `QuizUpdate` に変換する。検証は既存の `validateQuestionRows` に任せる。
- **並び順**: 削除した番号は詰めない（`order_index` は並び順にしか使わない）。追加した問題は最大値の次から番号を付ける。
- **エラー**: DB 関数が `PT4xx` で返したものだけを `QuizUpdateError` とし、利用者と AI に文言を見せる。
- **利用者の ID**: MCP サーバーは、検証済みトークンの `sub` で一覧・取得を絞る。

## TDD Plan
1. `supabase/tests/quizUpdate.test.ts`: 修正・追加・削除、成績の保持と削除、版の不一致、他人の問題集、最後の1問、途中で失敗したときの取り消し、連携アプリからの編集。
2. `src/domain/quizEdit.test.ts`: 変更なし・変えた問題だけの差分、検証エラーの対応付け、MCP の部分修正。
3. `src/repositories/*.test.ts`: `update_quiz` に渡す値、エラーの区別、localStorage 版の同じ動作。
4. `src/pages/QuizEditPage.test.tsx`: 編集・追加・削除・取り消し・エラー・版の不一致・破棄の確認。
5. `workers/mcp/index.test.ts`: 3つのツールの宣言・応答・エラー。
