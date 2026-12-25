import { useCallback, useRef, useState } from 'react';
import type { CsvValidationError } from '../domain/csvParser';
import {
  looksLikeJsonFile,
  stripQuizFileExtension,
  type QuizUploadSourceType,
} from '../domain/quizFileFormat';
import type { ParsedQuestion } from '../domain/types';
import { parseQuizUploadFile, type ParsedSheetResult } from '../domain/xlsxParser';

interface UseQuizFileStateOptions {
  onSuggestTitle?: (suggestedTitle: string) => void;
  onBeforeParse?: () => void;
}

export type QuizFileState = ReturnType<typeof useQuizFileState>;

export function useQuizFileState({ onSuggestTitle, onBeforeParse }: UseQuizFileStateOptions = {}) {
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileSourceType, setFileSourceType] = useState<QuizUploadSourceType | null>(null);
  const [fileQuestions, setFileQuestions] = useState<ParsedQuestion[]>([]);
  const [fileErrors, setFileErrors] = useState<CsvValidationError[]>([]);
  const [sheets, setSheets] = useState<ParsedSheetResult[]>([]);
  const [selectedSheetName, setSelectedSheetName] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  // Results of an earlier file, or of one from before a reset, must not be applied.
  const parseRequestIdRef = useRef(0);

  const onSuggestTitleRef = useRef(onSuggestTitle);
  onSuggestTitleRef.current = onSuggestTitle;
  const onBeforeParseRef = useRef(onBeforeParse);
  onBeforeParseRef.current = onBeforeParse;

  const processFile = useCallback(async (file: File) => {
    const requestId = ++parseRequestIdRef.current;
    const isJsonFile = looksLikeJsonFile(file);
    const filenameTitle = stripQuizFileExtension(file.name);

    setFileName(file.name);
    setFileSourceType(isJsonFile ? 'json' : null);
    onBeforeParseRef.current?.();
    setParsing(true);
    setFileQuestions([]);
    setFileErrors([]);
    setSheets([]);
    setSelectedSheetName(null);

    // A JSON file may contain its own title, so wait until it has been read.
    if (!isJsonFile) {
      onSuggestTitleRef.current?.(filenameTitle);
    }

    try {
      const result = await parseQuizUploadFile(file);
      if (requestId !== parseRequestIdRef.current) {
        return;
      }

      setParsing(false);
      setFileSourceType(result.sourceType);
      setSheets(result.sheets);
      setSelectedSheetName(result.selectedSheetName);

      if (result.sourceType === 'json') {
        onSuggestTitleRef.current?.(result.suggestedTitle || filenameTitle);
      }

      if (result.ok) {
        setFileQuestions(result.questions);
        setFileErrors([]);
      } else {
        setFileQuestions([]);
        setFileErrors(result.errors);
      }
    } catch (err) {
      if (requestId !== parseRequestIdRef.current) {
        return;
      }
      setParsing(false);
      setFileQuestions([]);
      if (isJsonFile) {
        onSuggestTitleRef.current?.(filenameTitle);
      }
      setFileErrors([
        {
          row: 1,
          message: err instanceof Error ? err.message : 'ファイルの読み込みに失敗しました。',
        },
      ]);
    }
  }, []);

  const selectSheet = (sheetName: string) => {
    const matched = sheets.find((sheet) => sheet.name === sheetName);
    if (!matched) return;
    setSelectedSheetName(matched.name);
    if (matched.result.ok) {
      setFileQuestions(matched.result.questions);
      setFileErrors([]);
    } else {
      setFileQuestions([]);
      setFileErrors(matched.result.errors);
    }
  };

  const resetFileState = useCallback(() => {
    parseRequestIdRef.current += 1;
    setFileName(null);
    setFileSourceType(null);
    setFileQuestions([]);
    setFileErrors([]);
    setSheets([]);
    setSelectedSheetName(null);
    setParsing(false);
    setIsDragging(false);
  }, []);

  return {
    fileName,
    fileSourceType,
    fileQuestions,
    fileErrors,
    sheets,
    selectedSheetName,
    parsing,
    isDragging,
    setIsDragging,
    processFile,
    selectSheet,
    resetFileState,
  };
}
