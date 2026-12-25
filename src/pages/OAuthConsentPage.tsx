import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Check, Link2, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  identifyOAuthClient,
  isAuthorizationId,
  type OAuthClientName,
} from '../domain/oauthConsent';
import type { OAuthAuthorization, OAuthDecision } from '../domain/types';
import { redirectToExternal } from '../lib/externalRedirect';
import { OAUTH_REQUEST_EXPIRED_MESSAGE } from '../repositories/supabaseAuthErrors';

const UNSUPPORTED_MESSAGE = 'この環境では、ChatGPT・Claude との連携に対応していません。';
const NOT_ALLOWED_CLIENT_MESSAGE =
  'ChatGPT・Claude 以外のアプリからの要求のため、許可できません。心当たりが無い場合は、この画面を閉じてください。';

const ALLOWED_ACTIONS = [
  '自分の問題集を見る',
  '問題集を追加する',
  '問題集を編集する（問題の削除を含む。削除した問題の学習履歴も消えます）',
  '名前・メールアドレスを見る',
];
const DENIED_ACTIONS = ['問題集ごとの削除', '問題集の共有', '学習履歴の閲覧・変更'];

type ConsentState =
  | { phase: 'loading' }
  | { phase: 'asking'; clientName: OAuthClientName; submitting: boolean; error: string | null }
  | { phase: 'leaving'; clientName: OAuthClientName }
  | { phase: 'finished'; clientName: OAuthClientName }
  | { phase: 'failed'; message: string };

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : '連携の処理に失敗しました。';
}

function ConsentCard({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4 py-8">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-sm border border-slate-200 p-6 sm:p-8">
        {children}
      </div>
    </div>
  );
}

function ConsentProgress({ message }: { message: string }) {
  return (
    <ConsentCard>
      <p role="status" className="text-center text-sm text-slate-500">
        {message}
      </p>
    </ConsentCard>
  );
}

function DashboardLink() {
  return (
    <Link
      to="/"
      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold transition-colors"
    >
      <ArrowLeft className="w-4 h-4" />
      <span>ダッシュボードへ戻る</span>
    </Link>
  );
}

function ConsentFinished({ clientName }: { clientName: OAuthClientName }) {
  return (
    <ConsentCard>
      <div className="text-center space-y-4">
        <h1 className="text-lg font-bold text-slate-900">連携の手続きは終わりました</h1>
        <p className="text-sm text-slate-600">続きは {clientName} で操作してください。</p>
        <DashboardLink />
      </div>
    </ConsentCard>
  );
}

function ConsentFailure({ message }: { message: string }) {
  return (
    <ConsentCard>
      <div className="text-center space-y-4">
        <div className="w-12 h-12 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
          <AlertCircle className="w-6 h-6" />
        </div>
        <h1 className="text-lg font-bold text-slate-900">連携できませんでした</h1>
        <p role="alert" className="text-sm text-slate-600">
          {message}
        </p>
        <DashboardLink />
      </div>
    </ConsentCard>
  );
}

interface ActionListProps {
  title: string;
  actions: string[];
  icon: ReactNode;
}

function ActionList({ title, actions, icon }: ActionListProps) {
  return (
    <div>
      <h2 className="text-sm font-semibold text-slate-900 mb-2">{title}</h2>
      <ul aria-label={title} className="space-y-1.5 text-sm text-slate-600">
        {actions.map((action) => (
          <li key={action} className="flex items-start gap-2">
            {icon}
            <span>{action}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** ChatGPT・Claude からの連携を許可・拒否する画面（docs/requirements-chatgpt-connect.md）。 */
export function OAuthConsentPage() {
  const { user, authLoading, authRepository } = useApp();
  const [searchParams] = useSearchParams();
  const authorizationId = searchParams.get('authorization_id') ?? '';
  const validId = isAuthorizationId(authorizationId);
  const userId = user?.id ?? null;

  const [state, setState] = useState<ConsentState>({ phase: 'loading' });
  // 許可済みの要求は取得した時点で処理が終わり、2回目の取得は失敗する。StrictMode の二重実行でも
  // 取得が1回で済むように、進行中の取得を使い回す。
  const requestRef = useRef<{ key: string; promise: Promise<OAuthAuthorization> } | null>(null);

  const returnToClient = useCallback((url: string, expectedClient?: OAuthClientName) => {
    const clientName = identifyOAuthClient(url);
    if (!clientName || (expectedClient && clientName !== expectedClient)) {
      setState({ phase: 'failed', message: NOT_ALLOWED_CLIENT_MESSAGE });
      return;
    }
    setState({ phase: 'leaving', clientName });
    redirectToExternal(url);
  }, []);

  useEffect(() => {
    if (!userId || !validId) return;
    if (!authRepository.getOAuthAuthorization) {
      setState({ phase: 'failed', message: UNSUPPORTED_MESSAGE });
      return;
    }

    const key = `${userId}:${authorizationId}`;
    if (requestRef.current?.key !== key) {
      requestRef.current = { key, promise: authRepository.getOAuthAuthorization(authorizationId) };
    }

    let active = true;
    setState({ phase: 'loading' });
    requestRef.current.promise.then(
      (authorization) => {
        if (!active) return;
        if (authorization.status === 'approved') {
          returnToClient(authorization.redirectUrl);
        } else {
          const clientName = identifyOAuthClient(authorization.redirectUri);
          if (clientName) {
            setState({ phase: 'asking', clientName, submitting: false, error: null });
          } else {
            setState({ phase: 'failed', message: NOT_ALLOWED_CLIENT_MESSAGE });
          }
        }
      },
      (error) => {
        if (active) setState({ phase: 'failed', message: toMessage(error) });
      },
    );
    return () => {
      active = false;
    };
  }, [authRepository, authorizationId, returnToClient, userId, validId]);

  // ブラウザの「戻る」で移動前の画面が復元されると、「戻っています」のまま止まってしまう。
  useEffect(() => {
    const handlePageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      setState((prev) =>
        prev.phase === 'leaving' ? { phase: 'finished', clientName: prev.clientName } : prev,
      );
    };
    window.addEventListener('pageshow', handlePageShow);
    return () => window.removeEventListener('pageshow', handlePageShow);
  }, []);

  const decide = async (decision: OAuthDecision) => {
    if (!authRepository.decideOAuthAuthorization || state.phase !== 'asking') return;
    const { clientName } = state;
    const request = requestRef.current;
    setState({ phase: 'asking', clientName, submitting: true, error: null });
    try {
      const url = await authRepository.decideOAuthAuthorization(authorizationId, decision);
      if (requestRef.current === request) returnToClient(url, clientName);
    } catch (error) {
      // 送信中に別のユーザーに切り替わったときは、新しい要求の表示を上書きしない。
      if (requestRef.current === request) {
        setState({ phase: 'asking', clientName, submitting: false, error: toMessage(error) });
      }
    }
  };

  if (!validId) return <ConsentFailure message={OAUTH_REQUEST_EXPIRED_MESSAGE} />;
  if (authLoading) return <ConsentProgress message="読み込み中..." />;
  if (!user) {
    const consentPath = `/oauth/consent?authorization_id=${authorizationId}`;
    return <Navigate to={`/login?redirect=${encodeURIComponent(consentPath)}`} replace />;
  }
  if (state.phase === 'failed') return <ConsentFailure message={state.message} />;
  if (state.phase === 'loading') return <ConsentProgress message="連携の内容を確認しています..." />;
  if (state.phase === 'finished') return <ConsentFinished clientName={state.clientName} />;
  if (state.phase === 'leaving') {
    return <ConsentProgress message={`${state.clientName} に戻っています...`} />;
  }

  return (
    <ConsentCard>
      <div className="text-center mb-6">
        <div className="w-12 h-12 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto mb-3">
          <Link2 className="w-6 h-6" />
        </div>
        <h1 className="text-lg font-bold text-slate-900 text-balance">
          {state.clientName} との連携を許可しますか？
        </h1>
        <p className="mt-2 text-sm text-slate-500">連携するアカウント</p>
        <p className="text-sm font-medium text-slate-900 break-all">{user.email}</p>
      </div>

      <div className="space-y-5 rounded-xl bg-slate-50 border border-slate-200 p-4">
        <ActionList
          title="許可すること"
          actions={ALLOWED_ACTIONS}
          icon={<Check aria-hidden className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />}
        />
        <ActionList
          title="できないこと"
          actions={DENIED_ACTIONS}
          icon={<X aria-hidden className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />}
        />
      </div>

      <p className="mt-4 text-sm text-slate-600">
        自分で {state.clientName} から連携を始めた場合だけ許可してください。
      </p>

      {state.error && (
        <p role="alert" className="mt-4 text-sm text-rose-700">
          {state.error}
        </p>
      )}

      <div className="mt-5 flex flex-col gap-2">
        <button
          type="button"
          disabled={state.submitting}
          onClick={() => decide('approve')}
          className="w-full px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed"
        >
          許可する
        </button>
        <button
          type="button"
          disabled={state.submitting}
          onClick={() => decide('deny')}
          className="w-full px-4 py-2.5 rounded-xl border border-slate-300 hover:bg-slate-50 disabled:opacity-60 text-slate-700 text-sm font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed"
        >
          許可しない
        </button>
      </div>
    </ConsentCard>
  );
}
