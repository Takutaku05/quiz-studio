import Papa from 'papaparse';
import type { AnswerNumber, ParsedQuestion } from './types';

export const REQUIRED_CSV_HEADERS = [
  'question',
  'choice1',
  'choice2',
  'choice3',
  'choice4',
  'answer',
  'explanation',
] as const;

export interface CsvValidationError {
  row: number;
  field?: string;
  message: string;
}

export interface CsvParseResult {
  ok: boolean;
  questions: ParsedQuestion[];
  errors: CsvValidationError[];
}

export function decodeCsvBuffer(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder('shift_jis').decode(bytes);
  }
  return text.replace(/^\uFEFF/, '');
}

export function readFileAsArrayBuffer(file: File): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === 'function') {
    return file.arrayBuffer();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(reader.result);
      } else {
        reject(new Error('ファイルの読み込みに失敗しました。'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('ファイルの読み込みに失敗しました。'));
    reader.readAsArrayBuffer(file);
  });
}

export async function parseCsvFile(file: File): Promise<CsvParseResult> {
  const buffer = await readFileAsArrayBuffer(file);
  const csvText = decodeCsvBuffer(buffer);
  return parseAndValidateCsv(csvText);
}

type RawCsvRow = Record<string, string | undefined>;

/** Extra cells beyond the header row, collected by Papa Parse under this key. */
type PapaCsvRow = RawCsvRow & { __parsed_extra?: string[] };

const ANSWER_FORMAT_MESSAGE =
  '正解番号(answer)は半角数字の 1〜4 で指定してください（正解が複数ある場合は 1,3 のように半角カンマで区切ります）。';
const UNQUOTED_ANSWERS_MESSAGE =
  '正解番号(answer)に複数の番号を書くときは、"1,3" のようにダブルクォートで囲んでください。';

type AnswerParseResult =
  | { ok: true; numbers: AnswerNumber[] }
  | { ok: false; message: string };

/** `1` や `1,3` を昇順の正解番号にする。カンマの前後の空白は無視する。 */
function parseAnswerNumbers(raw: string): AnswerParseResult {
  if (!raw) {
    return { ok: false, message: '正解番号(answer)が必須です。' };
  }
  const parts = raw.split(',').map((part) => part.trim());
  if (!parts.every((part) => /^[1-4]$/.test(part))) {
    return { ok: false, message: ANSWER_FORMAT_MESSAGE };
  }
  const numbers = parts.map((part) => Number(part) as AnswerNumber).sort((a, b) => a - b);
  const duplicate = numbers.find((num, index) => num === numbers[index + 1]);
  if (duplicate !== undefined) {
    return { ok: false, message: `正解番号(answer)に同じ番号(${duplicate})が重複しています。` };
  }
  return { ok: true, numbers };
}

export interface RawQuestionRowEntry {
  rowNumber: number;
  data: RawCsvRow;
}

export function validateQuestionRows(
  headers: string[],
  entries: RawQuestionRowEntry[],
): CsvParseResult {
  const missingHeaders = REQUIRED_CSV_HEADERS.filter(
    (requiredHeader) => !headers.includes(requiredHeader),
  );

  if (missingHeaders.length > 0) {
    return {
      ok: false,
      questions: [],
      errors: [
        {
          row: 1,
          message: `必須ヘッダーが不足しています: ${missingHeaders.join(', ')}`,
        },
      ],
    };
  }

  if (entries.length === 0) {
    return {
      ok: false,
      questions: [],
      errors: [{ row: 1, message: '問題データが1件もありません。' }],
    };
  }

  const errors: CsvValidationError[] = [];
  const questions: ParsedQuestion[] = [];

  for (const { rowNumber, data: rawRow } of entries) {
    const questionText = (rawRow.question ?? '').trim();
    const choice1 = (rawRow.choice1 ?? '').trim();
    const choice2 = (rawRow.choice2 ?? '').trim();
    const choice3 = (rawRow.choice3 ?? '').trim();
    const choice4 = (rawRow.choice4 ?? '').trim();
    const answerRaw = (rawRow.answer ?? '').trim();
    const explanation = (rawRow.explanation ?? '').trim();

    let rowHasError = false;

    if (!questionText) {
      errors.push({ row: rowNumber, field: 'question', message: '問題文(question)が必須です。' });
      rowHasError = true;
    }
    if (!choice1) {
      errors.push({ row: rowNumber, field: 'choice1', message: '選択肢1(choice1)が必須です。' });
      rowHasError = true;
    }
    if (!choice2) {
      errors.push({ row: rowNumber, field: 'choice2', message: '選択肢2(choice2)が必須です。' });
      rowHasError = true;
    }
    if (!choice3 && choice4) {
      errors.push({
        row: rowNumber,
        field: 'choice3',
        message: '選択肢4を入力する場合は、先に選択肢3を埋めてください。',
      });
      rowHasError = true;
    }

    const parsedAnswer = parseAnswerNumbers(answerRaw);
    if (!parsedAnswer.ok) {
      errors.push({ row: rowNumber, field: 'answer', message: parsedAnswer.message });
      rowHasError = true;
    } else {
      const choicesMap: Record<AnswerNumber, string> = {
        1: choice1,
        2: choice2,
        3: choice3,
        4: choice4,
      };
      for (const answerNum of parsedAnswer.numbers) {
        if (choicesMap[answerNum]) continue;
        errors.push({
          row: rowNumber,
          field: 'answer',
          message: `正解番号(${answerNum})に対応する選択肢${answerNum}が空欄です。`,
        });
        rowHasError = true;
      }

      if (!rowHasError) {
        questions.push({
          question: questionText,
          choice1,
          choice2,
          choice3: choice3 || null,
          choice4: choice4 || null,
          correctAnswers: parsedAnswer.numbers,
          explanation: explanation || null,
        });
      }
    }
  }

  if (errors.length > 0) {
    return {
      ok: false,
      questions: [],
      errors,
    };
  }

  return {
    ok: true,
    questions,
    errors: [],
  };
}

/**
 * `"1,3"` の囲み忘れで列がずれた行を見つける。そのままでは「正解は1、次の列（解説）は3」と
 * 読めてしまい、誤った正解のまま取り込まれるため。
 */
function hasUnquotedAnswers(headers: string[], row: PapaCsvRow): boolean {
  if (!row.__parsed_extra) return false;
  const nextHeader = headers[headers.indexOf('answer') + 1];
  // answer が最後の列なら、ずれた番号はヘッダーの無い余りのセルに入る。
  const nextCell = nextHeader === undefined ? row.__parsed_extra[0] : row[nextHeader];
  const isAnswerNumber = (value: string | undefined) => /^[1-4]$/.test((value ?? '').trim());
  return isAnswerNumber(row.answer) && isAnswerNumber(nextCell);
}

export function parseAndValidateCsv(csvText: string): CsvParseResult {
  const trimmedInput = csvText.replace(/^\uFEFF/, '').trim();
  if (!trimmedInput) {
    return {
      ok: false,
      questions: [],
      errors: [{ row: 1, message: 'CSVファイルが空です。' }],
    };
  }

  const parsed = Papa.parse<PapaCsvRow>(trimmedInput, {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (header) => header.trim(),
  });

  const headers = parsed.meta.fields ?? [];
  const entries: RawQuestionRowEntry[] = parsed.data.map((data, index) => ({
    rowNumber: index + 2, // 1-based row number including header row
    data,
  }));

  const result = validateQuestionRows(headers, entries);
  const unquotedErrors: CsvValidationError[] = parsed.data.flatMap((row, index) =>
    hasUnquotedAnswers(headers, row)
      ? [{ row: index + 2, field: 'answer', message: UNQUOTED_ANSWERS_MESSAGE }]
      : [],
  );
  if (unquotedErrors.length === 0) return result;

  return {
    ok: false,
    questions: [],
    errors: [...result.errors, ...unquotedErrors].sort((a, b) => a.row - b.row),
  };
}
