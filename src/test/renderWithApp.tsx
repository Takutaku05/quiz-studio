import type { ReactNode } from 'react';
import { render, type RenderResult } from '@testing-library/react';
import { MemoryRouter, Route, Routes, type MemoryRouterProps } from 'react-router-dom';
import { AppProvider } from '../context/AppContext';
import type { AuthRepository, QuizRepository, StudyRepository } from '../repositories/types';
import { createTestRepositories } from './repositories';

interface RenderWithAppOptions {
  /** 省略したリポジトリは、空の localStorage 版になる。 */
  repositories?: {
    authRepository?: AuthRepository;
    quizRepository?: QuizRepository;
    studyRepository?: StudyRepository;
  };
  initialEntries?: MemoryRouterProps['initialEntries'];
}

/** `AppProvider` と `MemoryRouter` で包んで描画する。 */
export function renderWithApp(
  ui: ReactNode,
  { repositories, initialEntries = ['/'] }: RenderWithAppOptions = {},
): RenderResult {
  return render(
    <AppProvider {...createTestRepositories()} {...repositories}>
      <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
    </AppProvider>,
  );
}

/**
 * パスと画面の対応を渡して描画する。検証しない遷移先は `<div>Login Screen</div>` のような目印にする。
 *
 * @example
 * renderRoutes(
 *   { '/': <DashboardPage />, '/login': <div>Login Screen</div> },
 *   { repositories },
 * );
 */
export function renderRoutes(
  routes: Record<string, ReactNode>,
  options?: RenderWithAppOptions,
): RenderResult {
  return renderWithApp(
    <Routes>
      {Object.entries(routes).map(([path, element]) => (
        <Route key={path} path={path} element={element} />
      ))}
    </Routes>,
    options,
  );
}
