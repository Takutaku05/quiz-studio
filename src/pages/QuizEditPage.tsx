import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { QuizEditForm } from '../components/quizEdit/QuizEditForm';
import { QuizLoadFailedCard, QuizNotFoundCard } from '../components/quizPlay/QuizLoadCards';
import { useApp } from '../context/AppContext';
import type { Quiz, QuizUpdate } from '../domain/types';

type LoadState =
  | { phase: 'loading' }
  | { phase: 'failed' }
  | { phase: 'notFound' }
  | { phase: 'loaded'; quiz: Quiz; userId: string };

/** 保存済みの問題集のタイトルと問題を直す画面（docs/requirements-quiz-edit.md）。 */
export function QuizEditPage() {
  const { quizId } = useParams<{ quizId: string }>();
  const { user, quizRepository } = useApp();
  const navigate = useNavigate();
  const userId = user?.id;
  const [state, setState] = useState<LoadState>({ phase: 'loading' });
  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    if (!userId || !quizId) return;
    let active = true;
    setState({ phase: 'loading' });
    quizRepository.getById(quizId, userId).then(
      (quiz) => {
        if (active) setState(quiz ? { phase: 'loaded', quiz, userId } : { phase: 'notFound' });
      },
      () => {
        if (active) setState({ phase: 'failed' });
      },
    );
    return () => {
      active = false;
    };
  }, [quizId, quizRepository, reloadCount, userId]);

  const reload = useCallback(() => setReloadCount((prev) => prev + 1), []);
  const backToDashboard = () => navigate('/');

  if (state.phase === 'loaded') {
    const { quiz } = state;
    return (
      <QuizEditForm
        quiz={quiz}
        onSave={async (update: QuizUpdate) => {
          await quizRepository.update(quiz.id, state.userId, update);
        }}
        onLeave={backToDashboard}
        onReload={reload}
      />
    );
  }
  if (state.phase === 'loading') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-500 text-sm">
        読み込み中...
      </div>
    );
  }
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4">
      {state.phase === 'failed' ? (
        <QuizLoadFailedCard onReload={reload} onBackToDashboard={backToDashboard} />
      ) : (
        <QuizNotFoundCard onBackToDashboard={backToDashboard} />
      )}
    </div>
  );
}
