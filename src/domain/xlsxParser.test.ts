import { describe, expect, it } from 'vitest';
import writeXlsxFile, { type Sheet, type SheetData } from 'write-excel-file/universal';
import { readFileAsArrayBuffer } from './csvParser';
import {
  MAX_UPLOAD_FILE_SIZE_BYTES,
  parseQuizUploadFile,
  parseXlsxBuffer,
  parseXlsxSheetData,
  XLSX_MIME_TYPE,
} from './xlsxParser';

async function buildXlsxFile(
  sheets: Sheet<Blob>[],
  filename = 'quiz.xlsx',
  mimeType = '',
): Promise<File> {
  const blob = await writeXlsxFile(sheets).toBlob();
  return new File([blob], filename, { type: mimeType });
}

describe('xlsxParser', () => {
  it('parses numeric, boolean, and Date cells accurately from .xlsx', async () => {
    const data: SheetData = [
      ['question', 'choice1', 'choice2', 'choice3', 'choice4', 'answer', 'explanation'],
      ['0と1のどちら？', 0, 1, null, null, 2, '数値セルのテスト'],
      ['真偽値のテスト', true, false, null, null, 1, null],
      ['日付セルのテスト', { value: new Date(Date.UTC(2026, 0, 15)), format: 'yyyy-mm-dd' }, '2026-02-01', null, null, 1, null],
    ];
    const file = await buildXlsxFile([{ sheet: 'Quiz', data }], 'types.xlsx');

    const result = await parseQuizUploadFile(file);
    expect(result.ok).toBe(true);
    expect(result.sourceType).toBe('xlsx');
    expect(result.questions).toEqual([
      {
        question: '0と1のどちら？',
        choice1: '0',
        choice2: '1',
        choice3: null,
        choice4: null,
        correctAnswers: [2],
        explanation: '数値セルのテスト',
      },
      {
        question: '真偽値のテスト',
        choice1: 'TRUE',
        choice2: 'FALSE',
        choice3: null,
        choice4: null,
        correctAnswers: [1],
        explanation: null,
      },
      {
        question: '日付セルのテスト',
        choice1: '2026-01-15',
        choice2: '2026-02-01',
        choice3: null,
        choice4: null,
        correctAnswers: [1],
        explanation: null,
      },
    ]);
  });

  it('reads comma-separated answers from text cells and rejects values a spreadsheet turned into numbers', async () => {
    const header = ['question', 'choice1', 'choice2', 'choice3', 'choice4', 'answer', 'explanation'];
    const valid = await parseQuizUploadFile(
      await buildXlsxFile([
        { sheet: 'Quiz', data: [header, ['Q1', 'A', 'B', 'C', 'D', '1,3', null], ['Q2', 'A', 'B', 'C', 'D', '2', null]] },
      ]),
    );
    expect(valid.errors).toEqual([]);
    expect(valid.questions.map((q) => q.correctAnswers)).toEqual([[1, 3], [2]]);

    // "1,3" typed into a General cell may become 13 (thousands separator) or 1.3 (decimal comma).
    const converted = await parseQuizUploadFile(
      await buildXlsxFile([
        { sheet: 'Quiz', data: [header, ['Q1', 'A', 'B', 'C', 'D', 13, null], ['Q2', 'A', 'B', 'C', 'D', 1.3, null]] },
      ]),
    );
    expect(converted.ok).toBe(false);
    expect(converted.errors.map((e) => [e.row, e.field])).toEqual([[2, 'answer'], [3, 'answer']]);
  });

  it('skips completely blank rows while preserving exact 1-based Excel row numbers for errors', async () => {
    const data: SheetData = [
      ['question', 'choice1', 'choice2', 'choice3', 'choice4', 'answer', 'explanation'],
      ['Q1', 'A', 'B', null, null, 1, null],
      [null, null, null, null, null, null, null], // row 3 blank
      ['Q2', 'A', 'B', null, null, 3, null], // row 4 invalid: answer=3 with empty choice3
    ];
    const file = await buildXlsxFile([{ sheet: 'Sheet1', data }], 'blank-row.xlsx');
    const buffer = await readFileAsArrayBuffer(file);
    const result = await parseXlsxBuffer(buffer);

    expect(result.ok).toBe(false);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].row).toBe(4);
    expect(result.errors[0].message).toContain('選択肢3が空欄です');
  });

  it('auto-selects the first valid quiz sheet in a multi-sheet workbook and retains all sheets', async () => {
    const coverSheet: SheetData = [['説明', 'メモ'], ['表紙シート', '問題ではありません']];
    const chapter1Sheet: SheetData = [
      ['question', 'choice1', 'choice2', 'choice3', 'choice4', 'answer', 'explanation'],
      ['第1章Q1', 'A', 'B', null, null, 1, null],
    ];
    const chapter2Sheet: SheetData = [
      ['question', 'choice1', 'choice2', 'choice3', 'choice4', 'answer', 'explanation'],
      ['第2章Q1', 'X', 'Y', 'Z', null, 2, null],
      ['第2章Q2', 'P', 'Q', null, null, 1, null],
    ];

    const file = await buildXlsxFile([
      { sheet: '表紙', data: coverSheet },
      { sheet: '第1章', data: chapter1Sheet },
      { sheet: '第2章', data: chapter2Sheet },
    ]);

    const result = await parseQuizUploadFile(file);
    expect(result.ok).toBe(true);
    expect(result.selectedSheetName).toBe('第1章');
    expect(result.questions).toHaveLength(1);
    expect(result.sheets).toHaveLength(3);
    expect(result.sheets[0].result.ok).toBe(false);
    expect(result.sheets[2].result.ok).toBe(true);
    expect(result.sheets[2].result.questions).toHaveLength(2);
  });

  it('reports empty sheet and missing headers accurately', () => {
    const emptyResult = parseXlsxSheetData([]);
    expect(emptyResult.ok).toBe(false);
    expect(emptyResult.errors[0].message).toContain('シートが空です');

    const headerOnlyResult = parseXlsxSheetData([
      ['question', 'choice1', 'choice2', 'choice3', 'choice4', 'answer', 'explanation'],
    ]);
    expect(headerOnlyResult.ok).toBe(false);
    expect(headerOnlyResult.errors[0].message).toContain('問題データが1件もありません');

    const missingHeaderResult = parseXlsxSheetData([
      ['question', 'choice1', 'choice2'],
      ['Q1', 'A', 'B'],
    ]);
    expect(missingHeaderResult.ok).toBe(false);
    expect(missingHeaderResult.errors[0].message).toContain('choice3');
  });

  it('handles .csv with Windows Excel MIME type, rejects .xls, unsupported extensions, and corrupt .xlsx', async () => {
    const csv = 'question,choice1,choice2,choice3,choice4,answer,explanation\nQ1,A,B,,,1,';
    const windowsCsvFile = new File([csv], 'win.csv', {
      type: 'application/vnd.ms-excel',
    });
    const csvResult = await parseQuizUploadFile(windowsCsvFile);
    expect(csvResult.ok).toBe(true);
    expect(csvResult.sourceType).toBe('csv');
    expect(csvResult.questions).toHaveLength(1);

    const xlsFile = new File(['dummy'], 'legacy.xls', {
      type: 'application/vnd.ms-excel',
    });
    const xlsResult = await parseQuizUploadFile(xlsFile);
    expect(xlsResult.ok).toBe(false);
    expect(xlsResult.errors[0].message).toContain('.xls');

    const txtFile = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    const txtResult = await parseQuizUploadFile(txtFile);
    expect(txtResult.ok).toBe(false);
    expect(txtResult.errors[0].message).toContain('.csv');

    const corruptXlsxFile = new File(['not-a-zip-archive'], 'corrupt.xlsx');
    const corruptResult = await parseQuizUploadFile(corruptXlsxFile);
    expect(corruptResult.ok).toBe(false);
    expect(corruptResult.errors[0].message).toContain('.xlsx');
  });

  it('parses .json files (object with title, root array, BOM, empty MIME) and reports invalid .json errors', async () => {
    const objectPayload = JSON.stringify({
      title: 'JSONから取り込んだ問題集',
      questions: [
        {
          question: '日本の首都は？',
          choice1: '東京',
          choice2: '大阪',
          answer: 1,
          explanation: '東京です',
        },
      ],
    });
    const objectFile = new File([objectPayload], 'raw-export.json', { type: '' });
    const objectResult = await parseQuizUploadFile(objectFile);

    expect(objectResult.ok).toBe(true);
    expect(objectResult.sourceType).toBe('json');
    expect(objectResult.suggestedTitle).toBe('JSONから取り込んだ問題集');
    expect(objectResult.sheets).toEqual([]);
    expect(objectResult.selectedSheetName).toBeNull();
    expect(objectResult.questions).toEqual([
      {
        question: '日本の首都は？',
        choice1: '東京',
        choice2: '大阪',
        choice3: null,
        choice4: null,
        correctAnswers: [1],
        explanation: '東京です',
      },
    ]);

    const arrayPayload = `\uFEFF${JSON.stringify([
      { question: '配列Q1', choice1: 'A', choice2: 'B', answer: '2' },
    ])}`;
    const arrayFile = new File([arrayPayload], 'no-ext-json', {
      type: 'application/json',
    });
    const arrayResult = await parseQuizUploadFile(arrayFile);

    expect(arrayResult.ok).toBe(true);
    expect(arrayResult.sourceType).toBe('json');
    expect(arrayResult.suggestedTitle).toBeNull();
    expect(arrayResult.questions[0].correctAnswers).toEqual([2]);

    const brokenJsonFile = new File(['{invalid json'], 'broken.json', {
      type: 'application/json',
    });
    const brokenResult = await parseQuizUploadFile(brokenJsonFile);

    expect(brokenResult.ok).toBe(false);
    expect(brokenResult.sourceType).toBe('json');
    expect(brokenResult.errors[0].message).toContain('JSON');
  });

  it('rejects files larger than MAX_UPLOAD_FILE_SIZE_BYTES before reading contents', async () => {
    const oversizedBytes = new Uint8Array(MAX_UPLOAD_FILE_SIZE_BYTES + 1);
    const largeXlsx = new File([oversizedBytes], 'huge.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });

    const result = await parseQuizUploadFile(largeXlsx);
    expect(result.ok).toBe(false);
    expect(result.sourceType).toBe('xlsx');
    expect(result.errors[0].message).toContain('5MB');
  });
});

describe('parseQuizUploadFile: how the format is chosen', () => {
  const CSV = 'question,choice1,choice2,choice3,choice4,answer,explanation\nCSVの問題,A,B,,,1,';
  const JSON_TEXT = JSON.stringify([{ question: 'JSONの問題', choice1: 'A', choice2: 'B', answer: 1 }]);
  const UNSUPPORTED = '対応しているファイル形式は CSV（.csv）、Excel（.xlsx）、JSON（.json）です。';

  it.each([
    ['quiz.csv', '', CSV, 'csv'],
    [' QUIZ.CSV ', '', CSV, 'csv'],
    ['quiz.csv', 'application/json', CSV, 'csv'],
    ['quiz.json', 'text/csv', JSON_TEXT, 'json'],
    ['quiz', 'application/json', JSON_TEXT, 'json'],
    ['quiz', 'text/json', JSON_TEXT, 'json'],
    ['quiz', 'text/csv', CSV, 'csv'],
    ['quiz', 'text/plain', CSV, 'csv'],
    ['quiz', '', CSV, 'csv'],
    ['第1.5章', '', CSV, 'csv'],
  ])('reads "%s" (type: "%s")', async (name, type, content, sourceType) => {
    const result = await parseQuizUploadFile(new File([content], name, { type }));

    expect(result).toMatchObject({ ok: true, sourceType, sheets: [], selectedSheetName: null });
    expect(result.questions[0].question).toBe(content === CSV ? 'CSVの問題' : 'JSONの問題');
  });

  it.each([
    ['quiz.xlsx', ''],
    ['QUIZ.XLSX', 'application/json'],
    ['quiz.csv', XLSX_MIME_TYPE],
    ['quiz', XLSX_MIME_TYPE],
    ['quiz', ''],
  ])('reads an Excel workbook named "%s" (type: "%s")', async (name, type) => {
    const workbook = await writeXlsxFile([
      {
        sheet: '問題',
        data: [
          ['question', 'choice1', 'choice2', 'choice3', 'choice4', 'answer', 'explanation'],
          ['Excelの問題', 'A', 'B', null, null, 1, null],
        ],
      },
    ]).toBlob();

    const result = await parseQuizUploadFile(new File([workbook], name, { type }));

    expect(result).toMatchObject({ ok: true, sourceType: 'xlsx', selectedSheetName: '問題' });
    expect(result.questions[0].question).toBe('Excelの問題');
  });

  it.each([
    ['quiz.txt', 'text/plain'],
    ['quiz.txt', 'application/json'],
    ['quiz.v2', 'text/csv'],
  ])('rejects "%s" (type: "%s") because of its extension', async (name, type) => {
    const result = await parseQuizUploadFile(new File([CSV], name, { type }));

    expect(result).toMatchObject({ ok: false, sourceType: 'csv' });
    expect(result.errors).toEqual([{ row: 1, message: UNSUPPORTED }]);
  });

  it('rejects .xls even when the type says .xlsx', async () => {
    const file = new File(['dummy'], 'quiz.xls', { type: XLSX_MIME_TYPE });
    const result = await parseQuizUploadFile(file);

    expect(result).toMatchObject({ ok: false, sourceType: 'xlsx' });
    expect(result.errors[0].message).toContain('旧形式の .xls には対応していません。');
  });

  it.each([
    ['quiz.xls', '', 'xlsx'],
    ['quiz.xlsx', 'application/json', 'xlsx'],
    ['quiz', XLSX_MIME_TYPE, 'xlsx'],
    ['quiz.json', '', 'json'],
    ['quiz', 'application/json', 'json'],
    ['quiz.txt', 'text/json', 'json'],
    ['quiz.csv', 'application/json', 'json'],
    ['quiz.csv', 'text/csv', 'csv'],
    ['quiz.txt', 'text/plain', 'csv'],
    ['quiz', '', 'csv'],
  ])('reports an oversized "%s" (type: "%s") as %s', async (name, type, sourceType) => {
    const file = new File([new Uint8Array(MAX_UPLOAD_FILE_SIZE_BYTES + 1)], name, { type });
    const result = await parseQuizUploadFile(file);

    expect(result).toMatchObject({ ok: false, sourceType, suggestedTitle: null });
    expect(result.errors[0].message).toContain('上限 5MB');
  });
});
