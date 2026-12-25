import { describe, expect, it } from 'vitest';
import {
  detectQuizFileFormat,
  guessQuizFileSourceType,
  hasXlsxSignature,
  looksLikeJsonFile,
  stripQuizFileExtension,
  XLSX_MIME_TYPE,
} from './quizFileFormat';

const JSON_TYPE = 'application/json';

describe('quizFileFormat', () => {
  // The three answers differ on purpose where the name and the type disagree.
  it.each([
    // name, type, format, source type guess, looks like JSON
    ['quiz.csv', 'text/csv', 'csv', 'csv', false],
    ['quiz.csv', 'application/vnd.ms-excel', 'csv', 'csv', false],
    ['quiz.csv', JSON_TYPE, 'csv', 'json', true],
    ['quiz.csv', XLSX_MIME_TYPE, 'xlsx', 'xlsx', false],
    ['quiz.xlsx', '', 'xlsx', 'xlsx', false],
    ['quiz.xlsx', JSON_TYPE, 'xlsx', 'xlsx', true],
    ['quiz.xls', '', 'xls', 'xlsx', false],
    ['quiz.xls', XLSX_MIME_TYPE, 'xls', 'xlsx', false],
    ['quiz.json', '', 'json', 'json', true],
    ['quiz.json', 'text/csv', 'json', 'json', true],
    ['quiz.json', XLSX_MIME_TYPE, 'xlsx', 'xlsx', true],
    ['quiz.txt', 'text/plain', 'unsupported', 'csv', false],
    ['quiz.txt', 'text/json', 'unsupported', 'json', true],
    ['quiz', JSON_TYPE, 'json', 'json', true],
    ['quiz', 'text/json', 'json', 'json', true],
    ['quiz', 'text/csv', 'csv', 'csv', false],
    ['quiz', 'text/plain', 'csv', 'csv', false],
    ['quiz', XLSX_MIME_TYPE, 'xlsx', 'xlsx', false],
    ['quiz', '', 'unknown', 'csv', false],
    ['第1.5章', '', 'unknown', 'csv', false],
    [' QUIZ.JSON ', '', 'json', 'json', true],
  ])('classifies "%s" (type: "%s")', (name, type, format, sourceType, isJson) => {
    const file = new File([], name, { type });

    expect(detectQuizFileFormat(file)).toBe(format);
    expect(guessQuizFileSourceType(file)).toBe(sourceType);
    expect(looksLikeJsonFile(file)).toBe(isJson);
  });

  it('recognizes the leading bytes of an .xlsx (ZIP) file', () => {
    const bytes = (...values: number[]) => new Uint8Array(values).buffer;

    expect(hasXlsxSignature(bytes(0x50, 0x4b, 0x03, 0x04, 0x14))).toBe(true);
    expect(hasXlsxSignature(bytes(0x50, 0x4b, 0x03, 0x05))).toBe(false);
    expect(hasXlsxSignature(bytes(0x50, 0x4b, 0x03))).toBe(false);
    expect(hasXlsxSignature(bytes())).toBe(false);
  });

  it.each([
    ['地理.csv', '地理'],
    ['地理.XLSX', '地理'],
    ['地理.xls', '地理'],
    ['地理.v2.json', '地理.v2'],
    ['地理.txt', '地理.txt'],
    ['地理', '地理'],
  ])('strips the extension of "%s"', (filename, expected) => {
    expect(stripQuizFileExtension(filename)).toBe(expected);
  });
});
