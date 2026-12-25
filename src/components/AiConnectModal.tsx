import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, ExternalLink, Link2, RefreshCw, Unlink, X } from 'lucide-react';
import {
  AI_CONNECT_GUIDES,
  formatOAuthGrantName,
  resolveMcpServerUrl,
  type AiConnectProvider,
} from '../domain/aiConnect';
import type { OAuthGrant } from '../domain/types';
import { copyTextToClipboard } from '../lib/clipboard';
import { useBackdropClose } from '../lib/useBackdropClose';
import { useTransientFlag } from '../lib/useTransientFlag';
import type { AuthRepository } from '../repositories/types';

interface AiConnectModalProps {
  isOpen: boolean;
  onClose: () => void;
  authRepository: AuthRepository;
}

const PROVIDERS: AiConnectProvider[] = ['chatgpt', 'claude'];
const UNSUPPORTED_MESSAGE = 'この環境では、ChatGPT・Claude との連携管理に対応していません。';

export function AiConnectModal({ isOpen, onClose, authRepository }: AiConnectModalProps) {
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

  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const loadRequestIdRef = useRef(0);

  const isSupported = Boolean(authRepository.listOAuthGrants && authRepository.revokeOAuthGrant);
  const isBusy = revokingId !== null;

  const handleSafeClose = useCallback(() => {
    if (isBusy) return;
    onClose();
  }, [isBusy, onClose]);

  const backdropProps = useBackdropClose(handleSafeClose);

  const loadGrants = useCallback(async () => {
    if (!authRepository.listOAuthGrants) return;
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
    if (!isOpen) return;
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
  }, [isOpen, isSupported, loadGrants, clearCopiedUrl]);

  useEffect(() => {
    if (isOpen) {
      if (!wasOpenRef.current) {
        previousFocusRef.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
        wasOpenRef.current = true;
      }
      closeButtonRef.current?.focus();
    } else if (wasOpenRef.current) {
      wasOpenRef.current = false;
      previousFocusRef.current?.focus();
      previousFocusRef.current = null;
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isBusy) return;
        if (confirmRevokeId !== null) {
          setConfirmRevokeId(null);
          return;
        }
        onClose();
        return;
      }

      if (e.key === 'Tab' && dialogRef.current) {
        const focusable = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isBusy, confirmRevokeId, onClose]);

  if (!isOpen) return null;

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
    if (!authRepository.revokeOAuthGrant || isBusy) return;
    setActionError(null);
    setNotice(null);
    setRevokingId(grant.clientId);
    try {
      await authRepository.revokeOAuthGrant(grant.clientId);
      setGrants((prev) => prev.filter((item) => item.clientId !== grant.clientId));
      setConfirmRevokeId(null);
      setNotice(`${formatOAuthGrantName(grant.clientName)} の連携を解除しました。`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '連携を解除できませんでした。');
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4"
      {...backdropProps}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-connect-modal-title"
        className="w-full max-w-2xl bg-white rounded-2xl shadow-xl border border-slate-200 max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Link2 className="w-5 h-5 text-indigo-600 shrink-0" />
            <h2 id="ai-connect-modal-title" className="text-lg font-bold text-slate-900 truncate">
              AI連携（ChatGPT・Claude）
            </h2>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            disabled={isBusy}
            onClick={handleSafeClose}
            aria-label="閉じる"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-6 overflow-y-auto">
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            ChatGPT や Claude に Quiz Studio を登録すると、会話の中で作った問題集をそのまま保存できます。プロンプトをコピーして貼り付ける方法も引き続き使えます。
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
                連携アプリに許可されるのは「問題集の閲覧と追加」だけです。既存の問題集の変更・削除、共有、学習履歴の閲覧・変更はできません。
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
                  const grantedLabel = new Date(grant.grantedAt).toLocaleDateString('ja-JP');

                  return (
                    <li
                      key={grant.clientId}
                      className="rounded-xl border border-slate-200 p-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {displayName}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">許可日: {grantedLabel}</p>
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
      </div>
    </div>
  );
}
