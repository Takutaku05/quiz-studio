# Bolt 19: 複数正解の問題（複数選択）

## Scope
Issue #48 に基づき、1問に2つ以上の正解を設定し、解答時に複数の選択肢を選べるようにする。取り込み・DB・解答画面・採点・途中再開・共有のすべてで、正解1つの前提をなくす。

対象外: 部分点、選択肢を5つ以上に増やすこと、記述式・並べ替えなど他の出題形式、学習記録の自動リトライ（Issue #45）。

## Design Notes
- **ドメインモデル**: `ParsedQuestion.answer: AnswerNumber` を `correctAnswers: AnswerNumber[]`（昇順・重複なし・1件以上）に置き換える。CSV / Excel / JSON の列名は `answer` のまま。`QuizSession.answers` は `Record<string, AnswerNumber[]>` にする。
- **取り込み (`src/domain/csvParser.ts`)**: `parseAnswerNumbers(raw)` が `1` / `1,3` / `3, 1` を昇順の配列にし、形式の誤り・番号の重複を区別して返す。JSON の配列は `1,3` の文字列にそろえてから、CSV / Excel と同じ `validateQuestionRows` で検証する。
  - CSV で `1,3` を囲み忘れると列がずれ、`answer=1`・`explanation=3` として取り込めてしまう。`answer` と次の列がどちらも `1〜4` の1文字で、ヘッダーより列が多い行はエラーにする（`answer` が最後の列なら、余ったセルを見る）。解説のセルごと省かれて列が余らない行や、ヘッダーに余分な列がある場合は、正しい行と区別できないため検出しない。
- **採点 (`src/domain/quizEngine.ts`)**: `isCorrectSelection(selected, correctAnswers)` が集合の完全一致で判定する。画面・リザルト・「間違えた問題だけ解く」はすべてこの関数を使う。リザルトの項目は `selectedTexts` / `correctTexts`（配列、表示順）を持ち、`selectedTexts` が空ならスキップとする。
- **解答画面 (`src/pages/QuizPlayPage.tsx`、進行の状態は `src/lib/useQuizProgress.ts`)**: 確定前の選択を `draftSelection`、確定済みの解答を `answers` に分ける。記録・途中保存は `confirmAnswer` の1か所に集める。
  - 正解1つ × 一問一答: 押した瞬間に確定（従来どおり）。
  - 正解1つ × テスト: 押すと `draftSelection` を置き換え、「次へ」で確定（従来どおり）。
  - 複数正解 × 一問一答: 押すたびに選択 / 解除し、「回答する」で確定。
  - 複数正解 × テスト: 押すたびに選択 / 解除し、「次へ」で確定。
  - 指定の個数に達するまで確定ボタンは非活性。達したら、選んでいない選択肢を非活性にする。
  - 選択状態は `aria-pressed` とチェックボックスのアイコンで示す（色だけに頼らない）。
- **途中データ (`src/domain/quizSession.ts`)**: `normalizeSessionAnswers(raw)` が旧形式の数値1つを配列にし、不正な値を捨てる。Supabase 版・LocalStorage 版とも、読み込み時に通す。
- **DB (`supabase/migrations/20261222000000_add_multiple_correct_answers.sql`)**:
  - `questions.correct_answers smallint[] not null` を追加し、既存行は `array[answer]` で埋める。check 制約で「1〜4・昇順・重複なし・先頭が `answer` と一致」を保証する。
  - `answer` 列は残す（先頭の正解番号）。適用からデプロイまでの間も、旧バージョンの画面は `answer` の読み取りと `answer` だけの登録で動く。
  - `create_quiz_with_questions` は `correctAnswers` を優先し、無ければ `answer` を使う。`import_shared_quiz` は `correct_answers` もコピーする。RLS と実行権限は変えない。
- **LocalStorage**: `answer` だけを持つ保存済みの問題は、読み込み時に `correctAnswers: [answer]` にそろえる。
- **Excel テンプレート**: `1,3` が数値へ変換されないよう、`answer` 列は入力用の空行（200行）も含めて文字列書式（`@`）にする。

## Requirements & Acceptance Criteria
1. CSV / Excel / JSON / テキスト貼り付けで、複数正解の問題を取り込める。
2. 範囲外の番号、番号の重複、空欄の選択肢の指定、`13` のような区切りなしの値は、行番号つきのエラーになる。
3. 両モードで、選択・解除・確定ができる。
4. 選択肢をシャッフルしても正しく採点される。
5. 結果画面に、自分の回答と正解がすべて表示される。
6. 正誤の記録、苦手復習、「間違えた問題だけ解く」が複数正解の問題でも動く。
7. 途中再開で複数の選択が復元され、変更前に保存された途中データも再開できる。
8. URL / QR コードで共有した問題集でも、複数正解が引き継がれる。
9. テンプレートと AI 用プロンプトに、複数正解の書き方が載っている。
10. 正解が1つの既存の問題集は、データも操作も今までどおり使える。

## TDD Plan
1. `src/domain/csvParser.test.ts` / `jsonParser.test.ts` / `xlsxParser.test.ts`: `1,3`・`[1, 3]` の取り込み、エラーの行番号、囲み忘れの検出、数値に変換されたセル。
2. `src/domain/quizEngine.test.ts`: 完全一致の採点（不足・過剰・順不同）、シャッフル後の判定、リザルトの全選択肢表示、誤答抽出。
3. `src/domain/quizSession.test.ts`: 複数正解のスナップショット復元、旧形式の解答の変換。
4. `src/repositories/*.test.ts`: `correct_answers` の変換、旧形式の問題・途中データの読み込み、共有インポート。
5. `src/pages/QuizPlayPage.multi.test.tsx`: 両モードの選択・解除・確定、記録のタイミング、自動スクロール、スキップ、途中再開、リザルト。
6. `src/domain/csvTemplate.test.ts` / `xlsxTemplate.test.ts` / `chatgptPrompt.test.ts`: 複数正解の例と文字列書式。
