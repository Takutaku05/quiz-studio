import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { User } from '../domain/types';
import {
  LocalAuthRepository,
  LocalQuizRepository,
} from '../repositories/localStorageRepositories';
import {
  clearAuthRedirectErrorParams,
  readAuthRedirectError,
} from '../repositories/authRedirectError';
import { SupabaseAuthRepository } from '../repositories/supabaseAuthRepository';
import { SupabaseQuizRepository } from '../repositories/supabaseQuizRepository';
import { LocalStudyRepository } from '../repositories/localStudyRepository';
import { SupabaseStudyRepository } from '../repositories/supabaseStudyRepository';
import type { AuthRepository, QuizRepository, StudyRepository } from '../repositories/types';
import { supabase } from '../lib/supabaseClient';

function createDefaultAuthRepository(): AuthRepository {
  return supabase ? new SupabaseAuthRepository(supabase) : new LocalAuthRepository();
}

function createDefaultQuizRepository(): QuizRepository {
  return supabase ? new SupabaseQuizRepository(supabase) : new LocalQuizRepository();
}

function createDefaultStudyRepository(): StudyRepository {
  return supabase ? new SupabaseStudyRepository(supabase) : new LocalStudyRepository();
}

interface AppContextValue {
  user: User | null;
  authLoading: boolean;
  authError: string | null;
  clearAuthError: () => void;
  authRepository: AuthRepository;
  quizRepository: QuizRepository;
  studyRepository: StudyRepository;
  signIn: (email: string, password: string) => Promise<User>;
  signUp: (email: string, password: string, redirectPath?: string) => Promise<User>;
  signInWithGoogle: (redirectPath?: string) => Promise<void>;
  signInWithPasskey: () => Promise<User>;
  /** 入力候補からのパスキー選択を裏で待つ。ログインしなかったとき（中断・失敗・非対応）は null。 */
  waitForPasskeyAutofill: (signal: AbortSignal) => Promise<User | null>;
  signOut: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

interface AppProviderProps {
  children: ReactNode;
  authRepository?: AuthRepository;
  quizRepository?: QuizRepository;
  studyRepository?: StudyRepository;
}

function isSameUser(a: User | null, b: User | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.id === b.id && a.email === b.email && a.createdAt === b.createdAt;
}

export function AppProvider({
  children,
  authRepository: customAuthRepo,
  quizRepository: customQuizRepo,
  studyRepository: customStudyRepo,
}: AppProviderProps) {
  const authRepository = useMemo(
    () => customAuthRepo ?? createDefaultAuthRepository(),
    [customAuthRepo],
  );
  const quizRepository = useMemo(
    () => customQuizRepo ?? createDefaultQuizRepository(),
    [customQuizRepo],
  );
  const studyRepository = useMemo(
    () => customStudyRepo ?? createDefaultStudyRepository(),
    [customStudyRepo],
  );

  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(() => readAuthRedirectError());

  const setStableUser = useCallback((nextUser: User | null) => {
    setUser((prev) => (isSameUser(prev, nextUser) ? prev : nextUser));
  }, []);

  useEffect(() => {
    clearAuthRedirectErrorParams();
  }, []);

  useEffect(() => {
    let active = true;
    let resolvedByListener = false;

    const unsubscribe = authRepository.onAuthStateChange?.((nextUser) => {
      if (!active) return;
      resolvedByListener = true;
      setStableUser(nextUser);
      setAuthLoading(false);
    });

    authRepository
      .getCurrentUser()
      .then((currentUser) => {
        if (active && !resolvedByListener) {
          setStableUser(currentUser);
          setAuthLoading(false);
        }
      })
      .catch(() => {
        if (active && !resolvedByListener) {
          setStableUser(null);
          setAuthLoading(false);
        }
      });

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [authRepository, setStableUser]);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  const signIn = useCallback(
    async (email: string, password: string) => {
      setAuthError(null);
      const signedIn = await authRepository.signIn(email, password);
      setStableUser(signedIn);
      return signedIn;
    },
    [authRepository, setStableUser],
  );

  const signUp = useCallback(
    async (email: string, password: string, redirectPath?: string) => {
      setAuthError(null);
      const created = await authRepository.signUp(email, password, redirectPath);
      setStableUser(created);
      return created;
    },
    [authRepository, setStableUser],
  );

  const signInWithGoogle = useCallback(
    async (redirectPath?: string) => {
      setAuthError(null);
      await authRepository.signInWithGoogle(redirectPath);
    },
    [authRepository],
  );

  const signInWithPasskey = useCallback(async () => {
    setAuthError(null);
    if (!authRepository.signInWithPasskey) {
      throw new Error('パスキー認証はこの認証設定では利用できません。');
    }
    const signedIn = await authRepository.signInWithPasskey();
    setStableUser(signedIn);
    return signedIn;
  }, [authRepository, setStableUser]);

  const waitForPasskeyAutofill = useCallback(
    async (signal: AbortSignal) => {
      const signedIn = (await authRepository.waitForPasskeyAutofill?.(signal)) ?? null;
      if (!signedIn) return null;
      setAuthError(null);
      // 中断より先に認証サーバーへ送信されていると、中断後に成功することがある。
      // そのときのセッションは SDK が保存し、認証状態の変化として通知する。ここで結果も反映すると、
      // 後から保存された別のログインのセッションと画面のユーザーがずれうるため、通知だけに従う。
      if (signal.aborted) return null;
      setStableUser(signedIn);
      return signedIn;
    },
    [authRepository, setStableUser],
  );

  const signOut = useCallback(async () => {
    setAuthError(null);
    await authRepository.signOut();
    setUser(null);
  }, [authRepository]);

  const value = useMemo<AppContextValue>(
    () => ({
      user,
      authLoading,
      authError,
      clearAuthError,
      authRepository,
      quizRepository,
      studyRepository,
      signIn,
      signUp,
      signInWithGoogle,
      signInWithPasskey,
      waitForPasskeyAutofill,
      signOut,
    }),
    [
      user,
      authLoading,
      authError,
      clearAuthError,
      authRepository,
      quizRepository,
      studyRepository,
      signIn,
      signUp,
      signInWithGoogle,
      signInWithPasskey,
      waitForPasskeyAutofill,
      signOut,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used within AppProvider');
  }
  return ctx;
}
