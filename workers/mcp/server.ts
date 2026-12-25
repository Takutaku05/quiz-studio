import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { parseAndValidateJson } from '../../src/domain/jsonParser';
import { QUESTION_QUALITY_RULES } from '../../src/domain/questionQualityRules';
import { validateQuizInput } from '../../src/repositories/inputValidation';
import type { CreateQuizInput } from '../../src/repositories/types';

// 番号の範囲や空欄の判定は本アプリの検証に任せ、ここでは形だけを示す
const questionSchema = z.object({
  question: z.string().describe('問題文。資料を見なくても意味が通じるように書く'),
  choice1: z.string().describe('選択肢1'),
  choice2: z.string().describe('選択肢2'),
  choice3: z.string().nullish().describe('選択肢3（2択なら省略）'),
  choice4: z.string().nullish().describe('選択肢4（3択以下なら省略。使うときは choice3 も必須）'),
  answer: z
    .array(z.number())
    .describe('正解の選択肢番号（1〜4）の配列。正解が1つなら [1]、2つなら [1, 3]'),
  explanation: z.string().nullish().describe('解説（正解の根拠と主な誤答の理由を簡潔に書く。省略可）'),
});

const quizSchema = z.object({
  title: z.string().describe('問題集のタイトル'),
  questions: z.array(questionSchema).describe('問題の一覧（1問以上）'),
});

/** 問題集を検証し、保存できる形にする。不正な内容なら、直し方が分かるメッセージで例外を投げる。 */
function parseQuiz({ title, questions }: z.infer<typeof quizSchema>): CreateQuizInput {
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
  return {
    title: validateQuizInput({ title, questions: parsed.questions }),
    questions: parsed.questions,
  };
}

interface QuizStudioServerOptions {
  /** 本人の問題集として保存し、問題集の ID を返す */
  saveQuiz: (quiz: CreateQuizInput) => Promise<string>;
  appUrl: string;
}

/** ChatGPT から問題集を保存する MCP サーバー（docs/requirements-chatgpt-connect.md）。 */
export function createQuizStudioServer({ saveQuiz, appUrl }: QuizStudioServerOptions): McpServer {
  const server = new McpServer({ name: 'quiz-studio', version: '1.0.0' });

  server.registerTool(
    'add_quiz',
    {
      title: '問題集の追加',
      description: `選択式の問題集を、ユーザーの Quiz Studio に新しい問題集として保存し、その URL を返す。1つの問題集につき1回だけ呼ぶ（呼ぶたびに新しい問題集ができる）。問題の誤りを指摘するエラーが返ったら、何も保存されていないので、直して呼び直す。

【問題の作り方（厳守）】
${QUESTION_QUALITY_RULES}`,
      inputSchema: quizSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      // ChatGPT が、このツールにログインが必要だと判断するための宣言
      _meta: { securitySchemes: [{ type: 'oauth2', scopes: ['email'] }] },
    },
    async (input) => {
      const quiz = parseQuiz(input);
      let quizId: string;
      try {
        quizId = await saveQuiz(quiz);
      } catch (error) {
        console.error('Failed to save a quiz', error);
        throw new Error('問題集を保存できませんでした。Quiz Studio に同じ問題集が無いことを確かめてから、もう一度お試しください。');
      }
      const url = new URL(`/quiz/${quizId}`, appUrl).href;
      return {
        content: [
          {
            type: 'text',
            text: `「${quiz.title}」（${quiz.questions.length}問）を Quiz Studio に保存しました。\n${url}`,
          },
        ],
      };
    },
  );

  return server;
}
