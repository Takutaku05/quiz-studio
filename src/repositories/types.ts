import type {
  ImportSharedQuizResult,
  OAuthAuthorization,
  OAuthDecision,
  OAuthGrant,
  ParsedQuestion,
  PasskeyCredential,
  QuestionStat,
  Quiz,
  QuizSession,
  QuizShare,
  QuizSummary,
  QuizUpdate,
  QuizWeakSummary,
  SaveQuizSessionInput,
  SharedQuizSummary,
  User,
} from '../domain/types';

export interface CreateQuizInput {
  title: string;
  questions: ParsedQuestion[];
}

export interface AuthRepository {
  getCurrentUser(): Promise<User | null>;
  signUp(email: string, password: string, redirectPath?: string): Promise<User>;
  signIn(email: string, password: string): Promise<User>;
  signInWithGoogle(redirectPath?: string): Promise<void>;
  signOut(): Promise<void>;
  onAuthStateChange?(callback: (user: User | null) => void): () => void;
  isPasskeySupported?(): boolean;
  signInWithPasskey?(): Promise<User>;
  /**
   * メール欄の入力候補（Conditional UI）からパスキーが選ばれるのを待ち、ログインしたユーザーを返す。
   * 裏で動く処理なので、非対応・中断・失敗では例外を投げずに null を返す。
   */
  waitForPasskeyAutofill?(signal: AbortSignal): Promise<User | null>;
  registerPasskey?(friendlyName?: string): Promise<PasskeyCredential>;
  listPasskeys?(): Promise<PasskeyCredential[]>;
  updatePasskeyName?(passkeyId: string, friendlyName: string): Promise<PasskeyCredential>;
  deletePasskey?(passkeyId: string): Promise<void>;
  /** 外部アプリ（ChatGPT・Claude）からの連携の要求を取得する。許可済みなら、この時点で処理が完了する。 */
  getOAuthAuthorization?(authorizationId: string): Promise<OAuthAuthorization>;
  /** 連携を許可または拒否し、連携元のアプリへ戻る URL を返す。 */
  decideOAuthAuthorization?(authorizationId: string, decision: OAuthDecision): Promise<string>;
  /** 連携中の外部アプリ一覧を返す。 */
  listOAuthGrants?(): Promise<OAuthGrant[]>;
  /** 指定した外部アプリとの連携を解除する。 */
  revokeOAuthGrant?(clientId: string): Promise<void>;
}

export interface QuizRepository {
  /** 一覧表示用。問題本文は取得せず、問題数だけを返す（作成日の新しい順） */
  listSummariesByUser(userId: string): Promise<QuizSummary[]>;
  getById(quizId: string, userId: string): Promise<Quiz | null>;
  create(userId: string, input: CreateQuizInput): Promise<Quiz>;
  /**
   * 変更をまとめて保存し、新しい版番号を返す。1つでも保存できなければ何も変えない。
   * 版番号の不一致など、利用者が対処できる失敗では `QuizUpdateError` を投げる。
   */
  update(quizId: string, userId: string, update: QuizUpdate): Promise<number>;
  delete(quizId: string, userId: string): Promise<boolean>;
  getShare?(quizId: string, userId: string): Promise<QuizShare | null>;
  enableShare?(quizId: string, userId: string): Promise<QuizShare>;
  disableShare?(quizId: string, userId: string): Promise<QuizShare>;
  regenerateShare?(quizId: string, userId: string): Promise<QuizShare>;
  getSharedQuizSummary?(token: string): Promise<SharedQuizSummary | null>;
  importByShareToken?(token: string, userId: string): Promise<ImportSharedQuizResult>;
}

export interface RecordAnswerInput {
  quizId: string;
  questionId: string;
  isCorrect: boolean;
  /**
   * 解答ごとに付ける UUID。同じ ID の解答は、再送されても1回だけ数える。省略すると毎回数える。
   */
  answerId?: string;
}

/** 保存系のメソッドの `signal` を中断すると、通信をやめて失敗にする。localStorage 版はすぐ終わるため使わない。 */
export interface StudyRepository {
  recordAnswer(userId: string, input: RecordAnswerInput, signal?: AbortSignal): Promise<void>;
  /** その問題集の本人の成績を返す */
  listStats(userId: string, quizId: string): Promise<QuestionStat[]>;
  /**
   * 本人の成績を問題集ごとに集計して返す（回答済みの問題がある問題集のみ）。
   * Supabase 版は DB 関数がログイン中のユーザー（auth.uid()）で集計するため userId を使わない。
   */
  listWeakSummaries(userId: string): Promise<QuizWeakSummary[]>;
  getSession(userId: string, quizId: string): Promise<QuizSession | null>;
  listSessions(userId: string): Promise<QuizSession[]>;
  /** (userId, quizId) ごとに1件。既存のセッションは確認なしで上書きする */
  saveSession(userId: string, session: SaveQuizSessionInput, signal?: AbortSignal): Promise<void>;
  deleteSession(userId: string, quizId: string, signal?: AbortSignal): Promise<void>;
}
