import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, ExternalLink, RefreshCw, Unlink } from 'lucide-react';
import {
  AI_CONNECT_GUIDES,
  formatOAuthGrantName,
  resolveMcpServerUrl,
  type AiConnectProvider,
} from '../domain/aiConnect';
import type { OAuthGrant } from '../domain/types';
import { copyTextToClipboard } from '../lib/clipboard';
import { useTransientFlag } from '../lib/useTransientFlag';
import type { AuthRepository } from '../repositories/types';

interface AiConnectPanelProps {
  isActive: boolean;
  authRepository?: AuthRepository;
  onBusyChange?: (busy: boolean) => void;
}

const PROVIDERS: AiConnectProvider[] = ['chatgpt', 'claude'];
const UNSUPPORTED_MESSAGE = 'この環境では、ChatGPT・Claude との連携管理に対応していません。';

function formatGrantedDate(isoString: string): string | null {
  const date = new Date(isoString);
  return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString('ja-JP');
}

export function AiConnectPanel({ isActive, authRepository, onBusyChange }: AiConnectPanelProps) {
  const mcpServerUrl = resolveMcpServerUrl(import.meta.env.VITE_MCP_SERVER_URL);
  const [provider, setProvider] = useState<AiConnectProvider>('chatgpt');
  const [copiedUrl, triggerCopiedUrl, clearCopiedUrl] = useTransientFlag(2000);
  const [copyFallbackNotice, setCopyFallbackNotice] = useState<string | null>(null);

  const [grants, setGrants] = useState<OAuthGrant[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadRequestIdRef = useRef(0);

  const isSupported = Boolean(authRepository?.listOAuthGrants && authRepository?.revokeOAuthGrant);
  const isBusy = revokingId !== null;

  useEffect(() => {
    return () => onBusyChange?.(false);
  }, [onBusyChange]);

  const loadGrants = useCallback(async () => {
    if (!authRepository?.listOAuthGrants) return;
    const requestId = ++loadRequestIdRef.current;
    setLoading(true);
    setLoadError(null);
    try {
      const list = await authRepository.listOAuthGrants();
      if (loadRequestIdRef.current !== requestId) return;
      setGrants(list);
    } catch (err) {
      if (loadRequestIdRef.current !== requestId) return;
      setLoadError(
        err instanceof Error ? err.message : '連携中のアプリを取得できませんでした。',
      );
    } finally {
      if (loadRequestIdRef.current === requestId) {
        setLoading(false);
      }
    }
  }, [authRepository]);

  useEffect(() => {
    if (!isActive) return;
    clearCopiedUrl();
    setCopyFallbackNotice(null);
    setConfirmRevokeId(null);
    setActionError(null);
    setNotice(null);
    if (!isSupported) {
      setGrants([]);
      setLoadError(null);
      setLoading(false);
      return;
    }
    void loadGrants();
    return () => {
      loadRequestIdRef.current += 1;
    };
  }, [isActive, isSupported, loadGrants, clearCopiedUrl]);

  useEffect(() => {
    if (!isActive || confirmRevokeId === null) return;
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isBusy) {
        e.stopImmediatePropagation();
        setConfirmRevokeId(null);
      }
    };
    window.addEventListener('keydown', handleEscape, true);
    return () => window.removeEventListener('keydown', handleEscape, true);
  }, [isActive, confirmRevokeId, isBusy]);

  const activeGuide = AI_CONNECT_GUIDES[provider];

  const handleCopyUrl = async () => {
    const ok = await copyTextToClipboard(mcpServerUrl);
    if (ok) {
      setCopyFallbackNotice(null);
      triggerCopiedUrl();
      return;
    }
    setCopyFallbackNotice('自動コピーできませんでした。URL欄を選択して手動でコピーしてください。');
  };

  const handleRevoke = async (grant: OAuthGrant) => {
    if (!authRepository?.revokeOAuthGrant || isBusy) return;
    setActionError(null);
    setNotice(null);
    setRevokingId(grant.clientId);
    onBusyChange?.(true);
    try {
      await authRepository.revokeOAuthGrant(grant.clientId);
      setGrants((prev) => prev.filter((item) => item.clientId !== grant.clientId));
      setConfirmRevokeId(null);
      setNotice(`${formatOAuthGrantName(grant.clientName)} の連携を解除しました。`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '連携を解除できませんでした。');
    } finally {
      setRevokingId(null);
      onBusyChange?.(false);
    }
  };

  return (
    <div className="space-y-6">
      <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
        ChatGPT や Claude に Quiz Studio を登録すると、会話の中で作った問題集をそのまま保存できます。
      </p>

      <section aria-labelledby="mcp-url-heading" className="space-y-2">
        <label
          id="mcp-url-heading"
          htmlFor="mcp-server-url-input"
          className="block text-sm font-semibold text-slate-800"
        >
          MCP サーバー URL
        </label>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            id="mcp-server-url-input"
            type="text"
            readOnly
            value={mcpServerUrl}
            onFocus={(e) => e.currentTarget.select()}
            className="flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs sm:text-sm font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          <button
            type="button"
            onClick={() => {
              void handleCopyUrl();
            }}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer shrink-0"
          >
            {copiedUrl ? (
              <>
                <Check className="w-4 h-4" />
                <span>コピーしました</span>
              </>
            ) : (
              <>
                <Copy className="w-4 h-4" />
                <span>URLをコピー</span>
              </>
            )}
          </button>
        </div>
        {copyFallbackNotice && (
          <p role="status" className="text-xs text-amber-800">
            {copyFallbackNotice}
          </p>
        )}
      </section>

      <section aria-labelledby="ai-connect-guide-heading" className="space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h3 id="ai-connect-guide-heading" className="text-sm font-semibold text-slate-800">
            登録手順（Web 版）
          </h3>
          <div
            role="tablist"
            aria-label="連携先の切り替え"
            className="inline-flex rounded-xl bg-slate-100 p-1"
          >
            {PROVIDERS.map((id) => {
              const selected = provider === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  id={`ai-connect-tab-${id}`}
                  aria-selected={selected}
                  aria-controls={`ai-connect-panel-${id}`}
                  onClick={() => setProvider(id)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    selected
                      ? 'bg-white text-indigo-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {AI_CONNECT_GUIDES[id].label}
                </button>
              );
            })}
          </div>
        </div>

        <div
          role="tabpanel"
          id={`ai-connect-panel-${activeGuide.id}`}
          aria-labelledby={`ai-connect-tab-${activeGuide.id}`}
          className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3"
        >
          <ol className="list-decimal list-inside space-y-2 text-xs sm:text-sm text-slate-700 leading-relaxed">
            {activeGuide.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>

          <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
            <a
              href={activeGuide.settingsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-indigo-700 hover:text-indigo-800 underline underline-offset-2"
            >
              <span>{activeGuide.settingsLabel}</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>

          <p className="text-xs text-slate-500 pt-2 border-t border-slate-200">
            連携アプリに許可されるのは「問題集の閲覧・追加・編集」だけです。「薬理の問題集の3問目の解説を直して」のように頼むと、保存済みの問題も直せます（問題の削除を含みます。削除した問題の学習履歴も消えます）。問題集ごとの削除、共有、学習履歴の閲覧・変更はできません。
          </p>
        </div>
      </section>

      <section aria-labelledby="connected-apps-heading" className="space-y-3">
        <h3 id="connected-apps-heading" className="text-sm font-semibold text-slate-800">
          連携中のアプリ
        </h3>

        {notice && (
          <div
            role="status"
            className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-sm text-emerald-800"
          >
            {notice}
          </div>
        )}

        {actionError && (
          <div
            role="alert"
            className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-sm text-rose-700"
          >
            {actionError}
          </div>
        )}

        {!isSupported ? (
          <div
            role="status"
            className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-sm text-amber-800"
          >
            {UNSUPPORTED_MESSAGE}
          </div>
        ) : loading ? (
          <p className="text-sm text-slate-500 py-4 text-center">読み込み中...</p>
        ) : loadError ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-4 text-center space-y-3">
            <p role="alert" className="text-sm text-rose-700">
              {loadError}
            </p>
            <button
              type="button"
              onClick={() => {
                void loadGrants();
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>再読み込み</span>
            </button>
          </div>
        ) : grants.length === 0 ? (
          <p className="text-sm text-slate-500 py-4 text-center border border-dashed border-slate-200 rounded-xl">
            連携中のアプリはありません
          </p>
        ) : (
          <ul className="space-y-2.5">
            {grants.map((grant) => {
              const isConfirming = confirmRevokeId === grant.clientId;
              const isRevoking = revokingId === grant.clientId;
              const displayName = formatOAuthGrantName(grant.clientName);
              const grantedLabel = formatGrantedDate(grant.grantedAt);

              return (
                <li
                  key={grant.clientId}
                  className="rounded-xl border border-slate-200 p-3.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 truncate">{displayName}</p>
                    {grantedLabel && (
                      <p className="text-xs text-slate-500 mt-0.5">許可日: {grantedLabel}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {isConfirming ? (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            void handleRevoke(grant);
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer disabled:cursor-not-allowed"
                        >
                          {isRevoking ? '解除中...' : '解除を確定'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmRevokeId(null)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-600 hover:bg-slate-100 disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
                        >
                          戻る
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setActionError(null);
                          setConfirmRevokeId(grant.clientId);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-600 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
                      >
                        <Unlink className="w-3.5 h-3.5" />
                        <span>解除</span>
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
