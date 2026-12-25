# テストの進め方

> 最終更新: 2026-12-25（Issue #50・#45・#73・#75・#88 を反映）

Quiz Studio のテストの書き方をまとめる。設計の経緯は [Bolt 20](bolts/bolt-20-test-foundation.md) を参照。

## 1. コマンド

| コマンド | 用途 |
| --- | --- |
| `npm run test:watch` | 開発中に使う。変更に関係するテストだけを自動で実行する |
| `npm test` | 全件を1回実行する |
| `npm run test:coverage` | 全件を実行し、カバレッジを測る。しきい値を下回ると失敗する（CI と同じ） |
| `npx vitest run src/lib/clipboard.test.ts` | 1ファイルだけ実行する |

`npm run test:coverage` の後に `coverage/index.html` を開くと、実行されなかった行を確認できる。

## 2. テスト駆動での進め方

1. **失敗するテストを書く**: 受け入れ条件を1つ選び、期待する動作をテストにする。実行して、想定した理由で失敗することを確かめる。
2. **通す**: テストが通る最小限のコードを書く。
3. **整える**: テストが通ったまま、重複や名前を直す。
4. 次の条件に進む。最後に `npm run test:coverage` と `npm run build` を通す。

状況ごとの注意:

- **バグ修正**: 先に、バグを再現して失敗するテストを書く。
- **リファクタリング**: 先に、今の動作を確かめるテストがそろっているか確認し、足りなければ追加する。作業中は期待値を変えない。
- **既存の動作に後からテストを足すとき**: 書いた時点で成功するため、検証できているとは限らない。対象のコードを一時的に壊し、テストが失敗することを確かめてから戻す。

## 3. 何をどこに書くか

テストは対象と同じフォルダに `<対象>.test.ts(x)` で置く。1つの画面のテストが長くなったら `QuizPlayPage.study.test.tsx` のように観点で分ける。

| 対象 | 書くこと |
| --- | --- |
| `src/domain/` | 入力と出力。境界値とエラーを網羅する。判定・変換はなるべくここに置く |
| `src/lib/` | 関数はそのまま、フックは `renderHook` で確かめる |
| `src/repositories/` | localStorage 版は保存した結果。Supabase 版は、クライアントを差し替えて、送る条件・返り値の変換・エラー文言 |
| `src/components/` | props による表示の出し分けと、操作したときのコールバック |
| `src/context/` | 認証状態の移り変わり |
| `src/pages/` | 利用者の操作の流れ。リポジトリは localStorage 版をそのまま使う |
| `supabase/tests/` | 全マイグレーションを適用した PGlite（npm で入る PostgreSQL）での、RLS の動作。`runAs` でログイン中のユーザーや連携アプリとして SQL を実行する。Node の環境で動かす |
| `workers/` | Worker の `fetch` に送ったリクエストへの応答。ファイルの先頭に `// @vitest-environment node` を書き、ブラウザではなく Node の環境で動かす |

書き方:

- 要素は、利用者に見えるもの（`getByRole`・`getByLabelText`・`getByText`）で探す。
- 非同期の表示は `findBy...` か `waitFor` で待つ。通信の後に表示されるものを `getBy...` で探すと、ときどき失敗するテストになる。
- 2秒後に消える表示などは、フックや関数の単位で `vi.useFakeTimers()` を使って確かめる。
- `vi.stubGlobal`・`vi.useFakeTimers`、`console` やモジュールへの `vi.spyOn` は、`afterEach` か `try` / `finally` で元に戻す（途中で失敗しても、次のテストに影響させないため）。テストごとに作るリポジトリへの `vi.spyOn` は戻さなくてよい。
- `localStorage` と描画した画面は、`src/test/setup.ts` がテストごとに片付ける。

## 4. 共通ヘルパー（`src/test/`）

画面テストの準備は、次のヘルパーで書く。`AppProvider` や `MemoryRouter` をテストに直接書かない。

| ヘルパー | 用途 |
| --- | --- |
| `buildQuestion(overrides)` | 2択の問題データ（問題文 `Q1`、選択肢 `A` / `B`、正解 1）。確かめたい項目だけを上書きする |
| `createTestRepositories(overrides)` | 認証・問題集・学習記録の localStorage 版をまとめて作る |
| `signUpUser(repositories, email?)` | ユーザーを登録してログイン中にする（パスワードは `TEST_PASSWORD`） |
| `seedQuiz(repositories, userId, { title, questions })` | 問題集を保存する。省略すると1問の問題集になる |
| `renderRoutes(routes, { repositories, initialEntries })` | パスと画面の対応を渡して描画する。`initialEntries` の既定は `['/']` |
| `renderWithApp(ui, { repositories, initialEntries })` | `<AppRoutes />` など、任意の要素を描画する |
| `EmittingAuthRepository` | `emit(user)` で認証状態の変化を通知する。Google ログインからの復帰や、別のタブでのログアウトの再現に使う。`signIn` / `signOut` には連動しない |

### 基本の形

```tsx
it('shows the saved quiz', async () => {
  const repositories = createTestRepositories();
  const owner = await signUpUser(repositories);
  await seedQuiz(repositories, owner.id, {
    title: '地理',
    questions: [buildQuestion({ question: '日本の首都は？', choice1: '東京', choice2: '大阪' })],
  });

  renderRoutes(
    { '/': <DashboardPage />, '/login': <div>Login Screen</div> },
    { repositories },
  );

  expect(await screen.findByRole('heading', { name: '地理' })).toBeInTheDocument();
});
```

### 失敗を再現する

作ったリポジトリのメソッドを `vi.spyOn` で置き換える。

```tsx
vi.spyOn(repositories.quizRepository, 'create').mockRejectedValue(new Error('通信に失敗しました'));
```

学習記録の保存は、失敗すると時間をおいて自動で再試行する。プレイ画面で保存の失敗を確かめるときは、待ち時間なしの列に差し替える（`QuizPlayPage.saveRetry.test.tsx` を参照）。

```tsx
vi.mock('../lib/studyWriteQueue', async () => {
  const { WriteQueue } = await import('../lib/writeQueue');
  return { studyWriteQueue: new WriteQueue({ retryDelaysMs: [0, 0], timeoutMs: 15_000 }) };
});
```

### 認証状態の変化を通知する

```tsx
const authRepository = new EmittingAuthRepository(); // ログイン中から始めるときはユーザーを渡す
const repositories = createTestRepositories({ authRepository });
renderWithApp(<AppRoutes />, { repositories, initialEntries: ['/login'] });

authRepository.emit({ id: 'u1', email: 'a@example.com', createdAt: '2026-01-01T00:00:00Z' });
```

## 5. カバレッジ

- 対象は `src/` と `workers/` の、テスト・`src/test/`・型だけのファイル・`main.tsx` を除いたもの。設定としきい値は `vite.config.ts` の `test.coverage` にある。
- しきい値は全体の値で、実測値を少し下回るように決めている。カバレッジが上がったら引き上げてよい。下げるときは、理由を PR に書く。
- カバレッジは抜けを見つけるための目安で、行が実行されたことしか分からない。数字を上げるためだけのテストは書かない。
- 次のものは単体・結合テストの対象外。変更したときは手動で確かめる。
  - `supabase/migrations/` の SQL（RLS・DB 関数）。ただし、連携アプリの権限と `update_quiz` は `supabase/tests/` で確かめる
  - 実ブラウザでの見た目、Google ログイン、パスキー
