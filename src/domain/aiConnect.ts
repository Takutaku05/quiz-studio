export type AiConnectProvider = 'chatgpt' | 'claude';

export interface AiConnectGuide {
  id: AiConnectProvider;
  label: string;
  settingsUrl: string;
  settingsLabel: string;
  steps: string[];
}

export const DEFAULT_MCP_SERVER_URL = 'https://quiz-studio-mcp.takutakus.com/mcp';

/**
 * MCP サーバー URL を返す。環境変数に有効な https URL が指定されていればそちらを使い、
 * 未設定または不正な値なら本番の既定 URL にフォールバックする。
 */
export function resolveMcpServerUrl(envUrl?: string): string {
  const trimmed = envUrl?.trim() ?? '';
  if (!trimmed) return DEFAULT_MCP_SERVER_URL;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return trimmed;
    }
  } catch {
    // Fall back to default URL
  }
  return DEFAULT_MCP_SERVER_URL;
}

/** 連携アプリの表示名を整形する。名前が空の場合は汎用ラベルを返す。 */
export function formatOAuthGrantName(clientName: string | null | undefined): string {
  const trimmed = clientName?.trim() ?? '';
  return trimmed || '連携アプリ';
}

export const AI_CONNECT_GUIDES: Record<AiConnectProvider, AiConnectGuide> = {
  chatgpt: {
    id: 'chatgpt',
    label: 'ChatGPT',
    settingsUrl: 'https://chatgpt.com/plugins',
    settingsLabel: 'ChatGPT のプラグイン設定を開く',
    steps: [
      'ChatGPT のプラグイン設定ページを開き、「＋」から「Add custom MCP server」を選びます。',
      '名前（例: Quiz Studio）と、上の MCP サーバー URL を入力し、認証は「OAuth」を選びます。',
      '「Create as a plugin」を押してインストールし、Quiz Studio にログインして連携を許可します。',
      '新しい会話で「@」からプラグインを選び、「日本の首都についての3択問題を2問作って、Quiz Studio に追加して」のように頼みます。',
    ],
  },
  claude: {
    id: 'claude',
    label: 'Claude',
    settingsUrl: 'https://claude.ai/settings/connectors',
    settingsLabel: 'Claude のコネクタ設定を開く',
    steps: [
      'Claude の「設定 → コネクタ」（Settings → Connectors）を開き、「カスタムコネクタを追加」（Add custom connector）を選びます。',
      '名前（例: Quiz Studio）と、上の MCP サーバー URL を入力して追加します（詳細設定の OAuth Client ID / Client Secret は空欄のままにします）。',
      '追加したコネクタの「接続」（Connect）を押し、Quiz Studio にログインして連携を許可します。',
      '新しい会話でコネクタを有効にし、「日本の首都についての3択問題を2問作って、Quiz Studio に追加して」のように頼みます。',
    ],
  },
};
