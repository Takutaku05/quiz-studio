# Bolt 18: ダッシュボードの軽量化（一覧・苦手問題数）

## Scope
Issue #46 に基づき、ダッシュボード（`/`）の読み込みで全問題の本文と全成績をクライアントへ取得していた処理を、一覧表示に必要な軽いデータだけを取得する形に変える。詳細は `docs/requirements-review-and-resume.md` §3.4・§4.3。

対象外: 問題集の検索・フィルタ・ページネーション、1問題集あたり 1,000 問を超える場合のプレイ画面（`getById` / `listStats(userId, quizId)`）のページング。

## Design Notes
- **一覧 (`QuizRepository.listSummariesByUser(userId): Promise<QuizSummary[]>`)**: 旧 `listByUser`（全問題を含む `Quiz[]`）を置き換える。
  - Supabase: `quizzes` を `id, user_id, title, created_at, questions(count)` で取得し、埋め込みの件数を `questionCount` にする。問題本文は取得しない。
  - LocalStorage: 保存済みの問題集から `questions.length` を数えて同じ形にする。
- **苦手問題数 (`StudyRepository.listWeakSummaries(userId): Promise<QuizWeakSummary[]>`)**:
  - Supabase: 新しい DB 関数 `list_quiz_weak_summaries()`（マイグレーション `20261221000000_add_list_quiz_weak_summaries.sql`）を呼ぶ。問題集ごとに1行なので、累計の回答数が 1,000 行を超えても切り捨てられない。
  - LocalStorage: 保存済みの成績を問題集ごとに集計する（判定は `isLowAccuracy` と同じ）。
  - `listStats(userId, quizId)` は `quizId` を必須にし、全問題集分の成績を一度に取得する使い方をなくす。
- **苦手の判定**: `isLowAccuracy` を整数演算（`correctCount * 100 <= 60 * attemptsCount`）に変え、SQL と同じ式にそろえる。
- **表示**: `QuizStudyBadges` は `stats` の代わりに `weakSummary`（`QuizWeakSummary | null`）を受け取る。`answeredCount > 0` のとき `苦手（正答率60%以下）: ◯問` を出す（0問でも表示）。
- **共有モーダル**: `ShareQuizModal` は問題集の `id`・`title`・`questionCount` だけを使う。

## Requirements & Acceptance Criteria
1. ダッシュボードの一覧取得で、問題本文・選択肢・解説を取得しない。
2. 苦手問題数は問題集ごとに集計された値で表示され、全成績行を取得しない。
3. LocalStorage モードでも同じ表示になる。
4. 問題集カード、進行中バッジ、苦手問題数バッジ、共有・削除操作の表示・動作が変わらない。

## TDD Plan
1. `src/domain/studyFilters.test.ts`: `summarizeWeakQuestionsByQuiz` が問題集ごとに回答済み数・苦手数を数える（60% ちょうどを含む、未回答は除く）。
2. `src/repositories/supabaseQuizRepository.test.ts`: `listSummariesByUser` が `questions(count)` で取得し、問題本文の列を select しない。
3. `src/repositories/supabaseStudyRepository.test.ts`: `listWeakSummaries` が `list_quiz_weak_summaries` RPC を呼び、行を変換する。
4. `src/repositories/localStorageRepositories.test.ts` / `localStudyRepository.test.ts`: LocalStorage 版の一覧・集計。
5. `src/components/QuizStudyBadges.test.tsx` / `src/pages/DashboardPage.test.tsx`: `weakSummary` による表示と、ダッシュボードが `listStats` を呼ばないこと。
