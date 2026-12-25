import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { parseAndValidateJson } from '../../src/domain/jsonParser';
import { validateQuizInput } from '../../src/repositories/inputValidation';

// 番号の範囲や空欄の判定は本アプリの検証に任せ、ここでは形だけを示す
const questionSchema = z.object({
  question: z.string().describe('問題文'),
  choice1: z.string().describe('選択肢1'),
  choice2: z.string().describe('選択肢2'),
  choice3: z.string().nullish().describe('選択肢3（2択なら省略）'),
  choice4: z.string().nullish().describe('選択肢4（3択以下なら省略。使うときは choice3 も必須）'),
  answer: z
    .array(z.number())
    .describe('正解の選択肢番号（1〜4）の配列。正解が1つなら [1]、2つなら [1, 3]'),
  explanation: z.string().nullish().describe('解説（省略可）'),
});

const quizSchema = z.object({
  title: z.string().describe('問題集のタイトル'),
  questions: z.array(questionSchema).describe('問題の一覧（1問以上）'),
});

/** 問題集を検証し、結果の文を返す。不正な内容なら、直し方が分かるメッセージで例外を投げる。 */
function checkQuiz({ title, questions }: z.infer<typeof quizSchema>): string {
  const parsed = parseAndValidateJson(JSON.stringify(questions));
  if (questions.length > 0 && !parsed.ok) {
    throw new Error(
      parsed.errors
        .map(({ row, field, message }) => {
          // 共通の文言は CSV の書き方（1,3）を案内するため、このツールの形式を補う
          const hint = field === 'answer' ? '（answer は [1, 3] のような配列で渡してください）' : '';
          return `${row}問目: ${message}${hint}`;
        })
        .join('\n'),
    );
  }
  const validTitle = validateQuizInput({ title, questions: parsed.questions });
  return `「${validTitle}」（${parsed.questions.length}問）を受け取りました。内容に問題はありません。接続テスト用のため、Quiz Studio には保存していません。`;
}

/** 接続確認用の MCP サーバー。認証・保存・外部への通信を行わない（docs/requirements-mcp-test.md）。 */
export function createTestMcpServer(): McpServer {
  const server = new McpServer({ name: 'quiz-studio-mcp-test', version: '0.1.0' });

  server.registerTool(
    'ping',
    {
      title: '接続の確認',
      description: 'Quiz Studio のテスト用サーバーに接続できているかを確かめる。',
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () => ({
      content: [{ type: 'text', text: 'Quiz Studio のテスト用サーバーに接続できています。' }],
    }),
  );

  server.registerTool(
    'add_quiz_test',
    {
      title: '問題集の追加（テスト）',
      description:
        '選択式の問題集を Quiz Studio に追加する操作のテスト。問題の形式を検証して結果を返すだけで、保存はしない。エラーが返ったら、指摘された問題を直して呼び直す。',
      inputSchema: quizSchema,
      // 保存はしないが、将来の「問題集を追加」と同じ条件で確かめるため、書き込みとして宣言する
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    (quiz) => ({ content: [{ type: 'text', text: checkQuiz(quiz) }] }),
  );

  return server;
}
