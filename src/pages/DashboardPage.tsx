import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, BookOpen, RefreshCw } from 'lucide-react';
import { AiConnectModal } from '../components/AiConnectModal';
import { AiQuizCreationModal } from '../components/AiQuizCreationModal';
import { CsvUploadModal } from '../components/CsvUploadModal';
import { InstallAppBanner } from '../components/InstallAppBanner';
import { PasskeyPromptModal } from '../components/PasskeyPromptModal';
import { PasskeySettingsModal } from '../components/PasskeySettingsModal';
import { ShareQuizModal } from '../components/ShareQuizModal';
import { CreateQuizActions } from '../components/dashboard/CreateQuizActions';
import { DashboardHeader } from '../components/dashboard/DashboardHeader';
import { ActionErrorNotice, ImportNotice } from '../components/dashboard/DashboardNotices';
import { QuizCard } from '../components/dashboard/QuizCard';
import { useApp } from '../context/AppContext';
import { downloadCsvTemplate } from '../domain/csvTemplate';
import type { ImportSharedQuizResult, ParsedQuestion, QuizSummary } from '../domain/types';
import { downloadXlsxTemplate } from '../domain/xlsxTemplate';
import { usePasskeyPrompt } from '../lib/usePasskeyPrompt';
import { useQuizDeletion } from '../lib/useQuizDeletion';
import { useQuizList } from '../lib/useQuizList';

export function DashboardPage() {
  const { user, authRepository, quizRepository, studyRepository, signOut } = useApp();
  const location = useLocation();
  const navigate = useNavigate();
  const userId = user?.id;

  const { quizzes, sessionsByQuiz, weakByQuiz, loading, loadFailed, loadQuizzes } = useQuizList({
    userId,
    quizRepository,
    studyRepository,
  });
  const [isAiCreationOpen, setIsAiCreationOpen] = useState(false);
  const [isAiConnectOpen, setIsAiConnectOpen] = useState(false);
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [isPasskeyOpen, setIsPasskeyOpen] = useState(false);
  const [sharingQuiz, setSharingQuiz] = useState<QuizSummary | null>(null);
  const [downloadingXlsx, setDownloadingXlsx] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const { confirmingQuizId, deleting, requestDelete, cancelDelete, confirmDelete } =
    useQuizDeletion({
      userId,
      quizRepository,
      onDeleted: loadQuizzes,
      onErrorChange: setActionError,
    });
  const { isPromptOpen, closePrompt } = usePasskeyPrompt({
    userId,
    authRepository,
    isInteracting:
      isAiCreationOpen ||
      isAiConnectOpen ||
      isUploadOpen ||
      isPasskeyOpen ||
      sharingQuiz !== null ||
      confirmingQuizId !== null,
  });
  const [importNotice, setImportNotice] = useState<ImportSharedQuizResult | null>(() => {
    const state = location.state as { importNotice?: ImportSharedQuizResult } | null;
    return state?.importNotice ?? null;
  });

  useEffect(() => {
    const state = location.state as { importNotice?: ImportSharedQuizResult } | null;
    if (state?.importNotice) {
      setImportNotice(state.importNotice);
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.pathname, location.state, navigate]);

  const handleUploadSave = async (title: string, questions: ParsedQuestion[]) => {
    if (!userId) return;
    await quizRepository.create(userId, { title, questions });
    await loadQuizzes();
  };

  const handleSignOut = async () => {
    setActionError(null);
    try {
      await signOut();
    } catch {
      setActionError('ログアウトできませんでした。通信環境を確認して、もう一度お試しください。');
      return;
    }
    navigate('/login', { replace: true });
  };

  const handleDownloadXlsxTemplate = async () => {
    if (downloadingXlsx) return;
    setDownloadingXlsx(true);
    setActionError(null);
    try {
      await downloadXlsxTemplate();
    } catch {
      setActionError('テンプレートExcelの生成に失敗しました。');
    } finally {
      setDownloadingXlsx(false);
    }
  };

  const createQuizActions = {
    downloadingXlsx,
    onCreateWithAi: () => setIsAiCreationOpen(true),
    onUpload: () => setIsUploadOpen(true),
    onDownloadXlsx: handleDownloadXlsxTemplate,
    onDownloadCsv: downloadCsvTemplate,
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <DashboardHeader
        email={user?.email}
        onOpenAiConnect={() => setIsAiConnectOpen(true)}
        onOpenPasskeySettings={() => setIsPasskeyOpen(true)}
        onSignOut={handleSignOut}
      />

      <main className="max-w-4xl mx-auto px-4 py-6 sm:py-8">
        <InstallAppBanner />

        {actionError && (
          <ActionErrorNotice message={actionError} onClose={() => setActionError(null)} />
        )}

        {importNotice && (
          <ImportNotice result={importNotice} onClose={() => setImportNotice(null)} />
        )}

        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900">マイ問題集</h1>
            <p className="text-sm text-slate-500 mt-0.5">
              CSV・Excel（.xlsx）・JSON や ChatGPT の出力テキストを登録して反復学習を始めましょう
            </p>
          </div>
          <CreateQuizActions variant="header" {...createQuizActions} />
        </div>

        {loading ? (
          <div className="text-center py-12 text-slate-500 text-sm">読み込み中...</div>
        ) : loadFailed ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 sm:p-12 text-center">
            <AlertCircle className="w-10 h-10 text-rose-400 mx-auto mb-3" />
            <div role="alert">
              <p className="text-slate-700 font-medium">問題集を読み込めませんでした</p>
              <p className="text-sm text-slate-500 mt-1">
                通信環境を確認して、「再読み込み」を押してください。
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                void loadQuizzes();
              }}
              className="mt-5 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>再読み込み</span>
            </button>
          </div>
        ) : quizzes.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 sm:p-12 text-center">
            <BookOpen className="w-10 h-10 text-slate-300 mx-auto mb-3" />
            <p className="text-slate-700 font-medium">まだ問題集がありません</p>
            <p className="text-sm text-slate-500 mt-1 mb-5">
              「AIで問題集を作る」から ChatGPT で問題を作成して貼り付けるか、テンプレート（Excel / CSV）で作成したファイルをアップロードしてください。
            </p>
            <CreateQuizActions variant="emptyState" {...createQuizActions} />
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {quizzes.map((quiz) => (
              <QuizCard
                key={quiz.id}
                quiz={quiz}
                session={sessionsByQuiz.get(quiz.id) ?? null}
                weakSummary={weakByQuiz.get(quiz.id) ?? null}
                isConfirmingDelete={confirmingQuizId === quiz.id}
                deleting={deleting}
                onShare={() => setSharingQuiz(quiz)}
                onRequestDelete={() => requestDelete(quiz.id)}
                onConfirmDelete={() => confirmDelete(quiz.id)}
                onCancelDelete={cancelDelete}
              />
            ))}
          </div>
        )}
      </main>

      <AiConnectModal
        isOpen={isAiConnectOpen}
        onClose={() => setIsAiConnectOpen(false)}
        authRepository={authRepository}
      />
      <AiQuizCreationModal
        isOpen={isAiCreationOpen}
        onClose={() => setIsAiCreationOpen(false)}
        onSave={handleUploadSave}
      />
      <CsvUploadModal
        isOpen={isUploadOpen}
        onClose={() => setIsUploadOpen(false)}
        onSave={handleUploadSave}
      />
      <PasskeySettingsModal
        isOpen={isPasskeyOpen}
        onClose={() => setIsPasskeyOpen(false)}
        authRepository={authRepository}
      />
      <ShareQuizModal
        quiz={sharingQuiz}
        userId={user?.id ?? ''}
        quizRepository={quizRepository}
        onClose={() => setSharingQuiz(null)}
      />
      {isPromptOpen && (
        <PasskeyPromptModal key={userId} authRepository={authRepository} onClose={closePrompt} />
      )}
    </div>
  );
}
