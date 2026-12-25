# 要件定義書：学習履歴・苦手復習 & 途中再開機能

> 最終更新: 2026-12-25（Issue #88 を反映：問題集の編集と、成績・中断状態の関係。§3.5）
>
> 2026-12-25（Issue #45 を反映：保存に失敗したときの自動再試行、同じ解答を二重に数えない仕組み、警告を消す条件、1回の送信を待つ時間の上限。§3.1・§3.5・§4.1）
>
> 2026-12-22（Issue #48 を反映：正解が複数ある問題の記録タイミングと、途中データ `answers` の形式。§3.1・§3.3・§4.2）
>
> 2026-12-21（Issue #46 を反映：ダッシュボードの苦手問題数を DB 側で問題集ごとに集計して取得する。§3.4・§4.3）
>
> 2026-11-18（レビューでの決定事項を反映：正答率は全回答の累積、中断セッションは確認なしで上書き、ダッシュボードの全体正答率は表示しない、RLSでの所有者チェック、保存失敗時の扱い、スコープ外の明記）

## 1. 目的・ゴール
既存の「CSV Quiz Studio」に対して、ユーザーの学習効率を高める以下の2機能を追加する。

1. **正誤記録・苦手復習機能**：1問回答するごとに正解・不正解をDBへ記録し、**「直近で間違えた問題」**や**「正答率60%以下の問題」**に絞って復習できるようにする。
2. **途中中断・再開（レジューム）機能**：問題集の途中で離脱した場合でも、次回アクセス時に中断した箇所からそのまま再開できるようにする。

---

## 2. アーキテクチャ・データ整合性設計

> [!IMPORTANT]
> **「1回目を途中でやめて、2回目を最初から全部やった場合」の挙動と整合性**
>
> **「① 問題ごとの累積成績（`question_stats`）」** と **「② 進行中セッション状態（`quiz_sessions`）」** の2テーブル（LocalStorageでは2ストア）に分離して1問ごとに保存します。

```mermaid
sequenceDiagram
    actor User as ユーザー
    participant UI as クイズプレイ画面
    participant Stats as ① question_stats (累積成績)
    participant Session as ② quiz_sessions (中断状態)

    Note over User,Session: 【1回目】全10問中、3問目まで解いて中断
    loop 1〜3問目の回答確定ごと
        User->>UI: 回答確定（一問一答: 選択時 / テスト: 次へ押下時）
        UI->>Stats: 回答数+1, 正解数+(0 or 1), 直近正誤を更新
        UI->>Session: current_index, answers を上書き保存
    end

    Note over User,Session: 【2回目】再び問題集を開く
    alt パターンA：「続きから再開（4/10問目〜）」を選択
        User->>UI: 「続きから再開」をクリック
        UI->>Session: 保存済みの出題順・回答マップ・index=3 を復元
        loop 4〜10問目の回答確定ごと
            UI->>Stats: 4〜10問目のみ成績を加算（1〜3問目は二重計上されない）
            UI->>Session: 進捗を更新
        end
        UI->>Session: 10問完走時に進行中セッションを削除
    else パターンB：「新しく最初からスタート」を選択
        User->>UI: 設定を選んで「スタート」をクリック
        UI->>Session: 進行中セッションを新規作成（確認なしで上書きリセット）
        Note right of Stats: 1回目で解いた1〜3問目の成績はそのまま残り、<br/>2回目の回答は「2回目の挑戦」として自然に加算される
    end
```

---

## 3. 機能要件詳細

### 3.1 1問ごとの正誤記録・進捗保存仕様
- **一問一答モード (`one_by_one`)**：
  - 選択肢をクリックしてその問題の正誤が確定したタイミングで、即時DBへ保存する：
    1. `question_stats`：対象問題の `attempts_count` を `+1`、正解なら `correct_count` を `+1`、`last_is_correct` を更新。
    2. `quiz_sessions`：現在の `answers` マップおよび次に進むべきインデックス（`current_index`）を更新。
- **テストモード (`test`)**：
  - 画面上は従来通り全問終了後まで正誤・解説を隠すが、ユーザーが選択肢を選んで **「次へ（または結果を見る）」を押したタイミング** で1問ごとに裏で `question_stats` と `quiz_sessions` を即時保存する。
- **正解が複数ある問題（Issue #48）**：
  - 選択肢を押しただけでは保存せず、解答を確定したとき（一問一答は「回答する」、テストは「次へ / 結果を見る」）に1回だけ保存する。
  - 選んだ番号が正解とすべて一致したときだけ正解として加算する（部分点はなし）。苦手復習・「間違えた問題だけ解く」もこの正誤に従う。
- **完走時の処理**：
  - 最終問題まで回答しリザルト画面（`phase === 'result'`）に遷移した時点で、その問題集の進行中セッション（`quiz_sessions`）を削除する。
  - そのため、リザルト画面の「もう一度解く」「間違えた問題だけ解く」から始めても、上書きされる中断セッションは存在しない。
- **保存失敗時の処理**：
  - 通信エラー等で `question_stats` / `quiz_sessions` の保存に失敗しても、プレイは止めずにそのまま続行する。
  - 画面上には「学習記録を保存できませんでした」程度の控えめな警告を表示するにとどめ、確認ダイアログやエラー画面は出さない。
- **自動再試行（Issue #45）**：
  - 成績の記録・途中経過の保存・途中経過の削除に失敗したら、0.5 秒後と、さらに 1.5 秒後に自動で再試行する（最初の1回と合わせて最大3回）。再試行で成功すれば警告は出さない。3回とも失敗したら警告を表示し、その解答の成績は記録されないものとする。
  - 未ログイン・権限なし・入力不正など、再試行しても結果が変わらないエラー（HTTP 4xx。ただし 408 と 429 は除く）は再試行せず、すぐに警告を表示する。
  - 1回の送信は15秒まで待つ。それを超えたら通信を中断し、失敗として再試行する。応答が返らない1件のために、後の保存（画面を開き直した後の保存を含む）が止まらないようにするため。
    - 15秒は、遅い回線での正常な保存を失敗にしない長さとして決めた。1,000問の途中経過（約130KB）を上り 100kbps で送ると約10秒かかる。DB の1回の処理の上限（Supabase の既定で8秒）よりも長い。
    - 応答がまったく返らない場合、警告が出るのは最長で約47秒後（15秒 × 3回 + 待ち時間）になる。
  - 保存できたのに応答だけが届かなかった場合に再試行しても解答回数が二重に数えられないように、解答ごとに ID を付けて送り、同じ ID の解答は1回だけ数える（§4.1）。以前は二重加算を避けるために再試行をしていなかった。
  - 途中経過は、同じ問題集の保存・削除を1件ずつ順番に行う。待っている間に新しい保存（または削除）が来たら、内容が古い方は送らず、再試行もしない。古い内容が新しい内容を上書きせず、通信が切れている間に待ちが積み重なることもない。ただし、時間切れで中断した保存が既に送信済みだった場合、サーバー側の処理は止められない。その処理が次の保存や削除より後に行われると、途中経過が前の内容に戻る、または完走した問題集に中断カードが出ることがある（成績の回数は解答 ID で守られる）。
  - 同じ問題への解答は、前の解答の記録（再試行を含む）が終わってから次を記録する。別の問題の記録は待たせない。
  - 画面を離れても、再試行は最後まで続ける（ページを閉じる・再読み込みすると中止される）。
- **警告を消す条件（Issue #45）**：
  - 警告の表示中に、失敗した操作より後の操作（次の解答、完走など）で行った保存が成功したら、警告を自動で消す。同じ解答の「成績」と「途中経過」のように、同じ操作で始めた保存の片方だけが成功しても消さない。失敗した操作より前に始めた保存が遅れて成功しても消さない。
  - 警告が消えても、保存できなかった解答の成績は抜けたままになる（途中経過は次の保存で補われる）。
  - 問題集の切り替え、学習の開始・再開・やり直しで警告は消える。それより前に始めた保存の結果は、新しい学習の警告に影響しない。

### 3.2 復習フィルター（出題対象の絞り込み）
クイズ開始画面（`/quiz/:quizId` の Setup フェーズ）に「出題対象」セクションを追加し、各条件の該当問題数をバッジ表示する（該当が0問の選択肢は非活性化する）。

| 出題対象フィルター | 判定ロジック |
| --- | --- |
| **すべての問題**（デフォルト） | 問題集内の全問題を出題 |
| **直近で間違えた問題** | 回答履歴があり、かつ `last_is_correct === false` の問題 |
| **正答率60%以下の問題** | 1回以上回答しており（`attempts_count >= 1`）、かつ `(correct_count / attempts_count) * 100 <= 60` の問題 |

- **正答率は全回答の累積**で計算する（直近N回などの期間による区切りは設けない）。最近の状態は「直近で間違えた問題」フィルターで拾う役割分担とする。
- **一度も回答していない問題**は、「直近で間違えた問題」「正答率60%以下の問題」のどちらの対象にもならない。「未回答の問題」フィルターは設けない。
- また、リザルト画面の「間違えた問題だけ解く」から再挑戦を開始した場合も、対象問題リストで新しい `quiz_sessions` を開始し、1問ごとに成績・中断状態を保存する。
- 選んだ出題対象（すべて / 直近で間違えた / 正答率60%以下 / 間違えた問題だけ解く）はセッションに保存し、再開カードの表示に使う（4.2の `target_filter`）。

### 3.3 途中再開（レジューム）仕様
- **保持単位**：ユーザー × 問題集ごとに最大1件の進行中セッションを保持する（通常プレイ・復習プレイを問わず、最後に開始・中断したセッションを上書き保存）。
- **再開UI（クイズ設定画面）**：
  - 対象問題集に進行中セッションが存在する場合、設定画面の最上部に **「中断中のセッションがあります（例：4 / 20 問目から・一問一答モード）」** カードを表示し、**「続きから再開する」** ボタンを配置する。復習プレイの場合は出題対象も併記する（例：`直近で間違えた問題・2 / 8 問目から・テストモード`）。
  - 下部の通常設定から「スタート」を押した場合は、古い中断セッションを破棄して新しいセッションで1問目から開始する。**破棄の確認ダイアログは出さない**（中断カードが見えている状態でスタートを押すこと自体を意思表示とみなす）。
- **シャッフル状態の完全復元**：
  - セッション開始時に確定した `PreparedQuestion[]` の問題ID順序と、各問題の選択肢番号（`originalNumber`）の並び順をセッションに保存することで、シャッフルONでも中断前と全く同じ問題順・選択肢順・採点結果で再開できる。
- **解答の復元**：
  - 確定済みの解答は、選んだ番号の配列（例：`[1, 3]`）で保存・復元する。確定前の選択は保存しない（再開時はその問題を選び直す）。
  - Issue #48 より前に保存された、数値1つの解答（例：`2`）は `[2]` として読み込み、そのまま再開できる。

### 3.4 ダッシュボード・設定画面でのステータス表示
- **ダッシュボード（問題集カード） & クイズ設定画面**：
  - **途中経過バッジ**：進行中セッションがある場合、`進行中 (3 / 20問)` のバッジを表示。
  - **苦手問題数**：回答済み問題がある問題集には、`苦手（正答率60%以下）: ◯問` を表示。
  - 問題集全体の正答率は表示しない。
- **ダッシュボードでの取得方法（Issue #46）**：
  - 苦手問題数は、全問題の成績（`question_stats` の行）をクライアントに取得して数えるのではなく、DB 関数 `list_quiz_weak_summaries()`（§4.3）で **問題集ごとに「回答済みの問題数」と「苦手問題数」を集計した1行ずつ** を受け取って表示する。
  - これにより、累計の回答済み問題数が Supabase（PostgREST）の1回あたりの取得上限（1,000行）を超えても、苦手問題数が切り捨てられない。
  - 「苦手」の判定は §3.2 と同じ（累積正答率 60% 以下。`correct_count * 100 <= 60 * attempts_count`）。
  - クイズ設定画面（プレイ画面）は従来どおり、その問題集の成績（`listStats(userId, quizId)`）を取得する。
  - 進行中バッジ（`listSessions`）と苦手問題数（`list_quiz_weak_summaries`）は別々に取得し、片方の取得に失敗しても、もう片方のバッジと一覧は表示する。

### 3.5 制約・スコープ外
- **編集しても成績は残る**（Issue #88）：問題集の編集（`docs/requirements-quiz-edit.md`）で直した問題の成績は残り、削除した問題の成績だけが消える。出題中の問題の削除や選択肢の数の変更で再開できなくなったセッションは破棄する。
- **再アップロードで成績はリセットされる**：ファイルを再アップロードすると別の問題集として登録され、成績・中断状態は引き継がれない。既存の問題集への上書きアップロードはスコープ外とする。
- **共有で取り込んだコピーは成績を引き継がない**：インポートしたコピーは新しい問題IDを持つため、取り込んだユーザーの成績はゼロから記録される。作成者の成績も共有されない。
- **中断セッションは問題集ごとに1件のみ**：通常プレイと復習プレイの中断状態を別々に保持することはしない。
- **「未回答の問題」フィルター、正答率の期間指定（直近N回）、問題集全体の正答率表示**は今回作らない。
- **オフライン中の保存内容を端末に残して再接続後に送ること、手動の「再保存」ボタン**は作らない（Issue #45）。再試行はページを開いている間だけ行う。

---

## 4. データベース設計（Supabase PostgreSQL & RLS）

既存の `supabase/migrations/` に新規マイグレーションを追加し、またローカル動作・テスト用の `localStorageRepositories` にも同一インターフェースを実装する。

### 4.1 `public.question_stats` テーブル
```sql
create table public.question_stats (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  quiz_id uuid not null references public.quizzes (id) on delete cascade,
  question_id uuid not null references public.questions (id) on delete cascade,
  attempts_count integer not null default 0 check (attempts_count >= 0),
  correct_count integer not null default 0 check (correct_count >= 0 and correct_count <= attempts_count),
  last_is_correct boolean not null,
  last_answered_at timestamptz not null default now(),
  recent_answer_ids uuid[] not null default '{}', -- 最近数えた解答の ID（新しい順に最大10件。Issue #45）
  primary key (user_id, question_id)
);

create index question_stats_user_quiz_idx on public.question_stats (user_id, quiz_id);
```
- **アトミック更新用RPC（またはUpsert）**：
  - 1問回答時に競合なく加算できるよう、RPC関数 `record_question_answer(p_quiz_id uuid, p_question_id uuid, p_is_correct boolean, p_answer_id uuid default null)` を用意し、`insert ... on conflict (user_id, question_id) do update set attempts_count = question_stats.attempts_count + 1, ...` で1クエリで更新する。
  - RPC は `security invoker` とし、下記のRLSがそのまま適用されるようにする。
- **同じ解答を1回だけ数える（Issue #45）**：
  - `p_answer_id` は解答ごとに画面側で作る UUID で、再試行では同じ値を送る。`recent_answer_ids` に既にある ID なら、何も変更せずに成功として返す。同時に届いた場合も、行ロックの後の最新の値で判定するため1回だけ数える。
  - 保持するのは問題ごとに直近10件。再試行は1分以内に終わるため、その間に同じ問題の別の解答が10件以上挟まらない限り、二重に数えない。
  - `p_answer_id` を省略した呼び出し（この変更より前の画面）は、従来どおり毎回数える。
  - まだ記録されていない古い解答の再試行が、別の端末・タブからの新しい解答の後に届いた場合、回数は正しく数えるが、`last_is_correct` は後から届いた方の正誤になる。
  - LocalStorage 版も同じ条件で判定する。
- **所有者チェック**：`user_id = auth.uid()` だけでは、他ユーザーの問題IDを指定した行を作れてしまう（外部キーの検査にはRLSが効かないため）。INSERT / UPDATE の `with check` で、`quiz_id` の問題集が本人のものであること、かつ `question_id` がその `quiz_id` に属することを確認する。
  ```sql
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.questions qs
      join public.quizzes qz on qz.id = qs.quiz_id
      where qs.id = question_stats.question_id
        and qs.quiz_id = question_stats.quiz_id
        and qz.user_id = (select auth.uid())
    )
  )
  ```

### 4.2 `public.quiz_sessions` テーブル
```sql
create table public.quiz_sessions (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  quiz_id uuid not null references public.quizzes (id) on delete cascade,
  mode text not null check (mode in ('one_by_one', 'test')),
  target_filter text not null default 'all'
    check (target_filter in ('all', 'recent_wrong', 'low_accuracy', 'retry_wrong')),
  shuffle_questions boolean not null default false,
  shuffle_choices boolean not null default false,
  question_ids jsonb not null,       -- string[] (出題順のquestionId配列)
  choices_order jsonb not null,      -- Record<questionId, AnswerNumber[]>
  answers jsonb not null default '{}'::jsonb, -- Record<questionId, AnswerNumber[]>（旧形式の AnswerNumber も読み込める）
  current_index integer not null default 0 check (current_index >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, quiz_id)
);
```
- `target_filter`：`all`＝すべての問題、`recent_wrong`＝直近で間違えた問題、`low_accuracy`＝正答率60%以下、`retry_wrong`＝リザルト画面の「間違えた問題だけ解く」。
- **RLSポリシー**：両テーブルとも `(select auth.uid()) = user_id` の SELECT / INSERT / UPDATE / DELETE ポリシーを設定し、他ユーザーのデータには一切アクセスできないようにする。`quiz_sessions` の INSERT / UPDATE は、加えて `quiz_id` の問題集が本人のものであることを `with check` で確認する（4.1と同じ考え方）。

### 4.3 `public.list_quiz_weak_summaries()` 関数（Issue #46）
ダッシュボードの苦手問題数バッジ用に、呼び出したユーザーの成績を問題集ごとに集計して返す。
```sql
create or replace function public.list_quiz_weak_summaries()
returns table (quiz_id uuid, answered_count integer, weak_count integer)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    s.quiz_id,
    count(*)::integer as answered_count,
    (count(*) filter (where s.correct_count * 100 <= 60 * s.attempts_count))::integer as weak_count
  from public.question_stats s
  where s.user_id = (select auth.uid()) and s.attempts_count >= 1
  group by s.quiz_id;
$$;
```
- 1問題集につき1行（回答済みの問題が1問以上ある問題集のみ）を返す。
- `security invoker` のため `question_stats` の RLS がそのまま適用され、本人の成績しか集計されない。実行権限は `authenticated` のみ。
