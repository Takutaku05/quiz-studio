export const XLSX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export type QuizUploadSourceType = 'csv' | 'xlsx' | 'json';

/**
 * - `xls`: 旧形式の Excel。読み込まずにエラーにする。
 * - `unknown`: 拡張子が無く、MIME タイプからも分からない。中身を見て決める。
 * - `unsupported`: 対応していない拡張子。
 */
export type QuizFileFormat = QuizUploadSourceType | 'xls' | 'unknown' | 'unsupported';

function normalizeFileName(file: File): string {
  return file.name.trim().toLowerCase();
}

function hasJsonMimeType(file: File): boolean {
  return file.type === 'application/json' || file.type === 'text/json';
}

/**
 * 読み込み方を決める。`.xlsx` の MIME タイプは、`.xls` を除いて拡張子より優先する。
 * それ以外の MIME タイプは、拡張子が無いときだけ使う。
 */
export function detectQuizFileFormat(file: File): QuizFileFormat {
  const name = normalizeFileName(file);
  if (name.endsWith('.xls')) return 'xls';
  if (name.endsWith('.xlsx') || file.type === XLSX_MIME_TYPE) return 'xlsx';
  if (name.endsWith('.json')) return 'json';
  if (name.endsWith('.csv')) return 'csv';
  if (/\.[a-z0-9]+$/.test(name)) return 'unsupported';
  if (hasJsonMimeType(file)) return 'json';
  if (file.type === 'text/csv' || file.type === 'text/plain') return 'csv';
  return 'unknown';
}

/**
 * 拡張子か MIME タイプのどちらかが JSON を示すか。中身を読む前の表示に使う。
 * 拡張子を優先しないため、`detectQuizFileFormat` の結果とは異なることがある。
 */
export function looksLikeJsonFile(file: File): boolean {
  return normalizeFileName(file).endsWith('.json') || hasJsonMimeType(file);
}

/** 中身を読まずにエラーにするファイルの、結果に付ける形式。 */
export function guessQuizFileSourceType(file: File): QuizUploadSourceType {
  const format = detectQuizFileFormat(file);
  if (format === 'xls' || format === 'xlsx') return 'xlsx';
  return looksLikeJsonFile(file) ? 'json' : 'csv';
}

/** 中身の先頭が `.xlsx`（ZIP 形式）のものか。 */
export function hasXlsxSignature(buffer: ArrayBuffer): boolean {
  const bytes = new Uint8Array(buffer.slice(0, 4));
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  );
}

export function stripQuizFileExtension(filename: string): string {
  return filename.replace(/\.(csv|xlsx|xls|json)$/i, '');
}
