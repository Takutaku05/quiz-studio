export type AnswerNumber = 1 | 2 | 3 | 4;

export interface ParsedQuestion {
  question: string;
  choice1: string;
  choice2: string;
  choice3: string | null;
  choice4: string | null;
  /** 正解の選択肢番号（昇順・重複なし・1件以上）。2件以上なら複数選択問題 */
  correctAnswers: AnswerNumber[];
  explanation: string | null;
}

export interface Question extends ParsedQuestion {
  id: string;
  quizId: string;
  orderIndex: number;
}

export interface Quiz {
  id: string;
  userId: string;
  title: string;
  createdAt: string;
  /** 編集するたびに1つ増える。古い内容をもとにした編集で上書きしないために使う */
  version: number;
  questions: Question[];
}

/** 保存済みの問題集への変更。変えた問題だけを持つ（docs/requirements-quiz-edit.md）。 */
export interface QuizUpdate {
  /** 編集のもとにした `Quiz.version` */
  expectedVersion: number;
  /** 省略すると変えない */
  title?: string;
  updated: Array<ParsedQuestion & { id: string }>;
  /** 末尾に追加する問題 */
  added: ParsedQuestion[];
  deletedIds: string[];
}

/** ダッシュボード一覧用の問題集の要約（問題本文を含まない）。 */
export interface QuizSummary {
  id: string;
  userId: string;
  title: string;
  createdAt: string;
  questionCount: number;
}

export interface User {
  id: string;
  email: string;
  createdAt: string;
}

export interface PasskeyCredential {
  id: string;
  friendlyName: string | null;
  createdAt: string;
  lastUsedAt: string | null;
}

/** 外部アプリからの連携の要求。以前に許可した連携は、確認なしで許可済みになる。 */
export type OAuthAuthorization =
  | { status: 'pending'; redirectUri: string }
  | { status: 'approved'; redirectUrl: string };

export type OAuthDecision = 'approve' | 'deny';

/** 連携を許可した外部アプリ（OAuth グラント）。 */
export interface OAuthGrant {
  clientId: string;
  clientName: string;
  grantedAt: string;
}

export type QuizMode = 'one_by_one' | 'test';

export interface QuizShare {
  id: string;
  quizId: string;
  token: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SharedQuizSummary {
  title: string;
  questionCount: number;
}

export type ImportSharedQuizStatus = 'imported' | 'already_imported' | 'own_quiz';

export interface ImportSharedQuizResult {
  quizId: string;
  title: string;
  questionCount: number;
  status: ImportSharedQuizStatus;
}

export type ReviewFilter = 'all' | 'recent_wrong' | 'low_accuracy' | 'retry_wrong';

export interface QuestionStat {
  quizId: string;
  questionId: string;
  attemptsCount: number;
  correctCount: number;
  lastIsCorrect: boolean;
  lastAnsweredAt: string;
}

/** 問題集ごとの回答済み問題数と苦手（正答率60%以下）の問題数。 */
export interface QuizWeakSummary {
  quizId: string;
  answeredCount: number;
  weakCount: number;
}

export interface QuizSession {
  quizId: string;
  mode: QuizMode;
  targetFilter: ReviewFilter;
  shuffleQuestions: boolean;
  shuffleChoices: boolean;
  /** 出題順の問題ID */
  questionIds: string[];
  /** 問題IDごとの表示順の選択肢番号（originalNumber） */
  choicesOrder: Record<string, AnswerNumber[]>;
  /** 問題IDごとの、確定した解答（選んだ選択肢番号）。スキップした問題は含まない */
  answers: Record<string, AnswerNumber[]>;
  /** 次に出題する位置（= 回答済みの問題数） */
  currentIndex: number;
  updatedAt: string;
}

export type SaveQuizSessionInput = Omit<QuizSession, 'updatedAt'>;
