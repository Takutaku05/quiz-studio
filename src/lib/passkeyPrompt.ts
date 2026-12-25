/** パスキー登録の案内を済ませたかどうかの記録（Issue #34）。ブラウザごと・ユーザーごとに持つ。 */

const STORAGE_KEY_PREFIX = 'quiz-studio:passkey-prompt-done:';

/** `localStorage` に保存できなかったユーザー。クイズから戻るたびに案内が出るのを防ぐ。 */
const rememberedInMemory = new Set<string>();

export function isPasskeyPromptDone(userId: string): boolean {
  if (rememberedInMemory.has(userId)) return true;
  try {
    return localStorage.getItem(STORAGE_KEY_PREFIX + userId) !== null;
  } catch {
    return false;
  }
}

export function rememberPasskeyPromptDone(userId: string): void {
  try {
    localStorage.setItem(STORAGE_KEY_PREFIX + userId, new Date().toISOString());
  } catch {
    rememberedInMemory.add(userId);
  }
}
