import React from 'react';
import type { NavigatorSchema } from '../../services/api/client';
import type { EditorLanguage } from '../../shared/types';
import {
  MonacoCodeEditor,
  type MonacoEditorHandle,
} from '../editor/MonacoCodeEditor';

export type { MonacoEditorHandle };

interface SqlCodeEditorProps {
  value: string;
  onChange: (nextValue: string) => void;
  onExecute: (selectedOnly?: boolean) => void;
  schemas: NavigatorSchema[];
  darkMode: boolean;
  language?: EditorLanguage;
  minimap?: boolean;
  placeholder?: string;
  onCursorChange?: (pos: { line: number; column: number; selectionLength: number }) => void;
}

export const SqlCodeEditor = React.forwardRef<MonacoEditorHandle, SqlCodeEditorProps>(
  (
    {
      value,
      onChange,
      onExecute,
      schemas,
      darkMode,
      language = 'sql',
      minimap = false,
      placeholder,
      onCursorChange,
    },
    ref,
  ) => {
    return (
      <div className="flex flex-col flex-1 h-full w-full min-h-0">
        <MonacoCodeEditor
          ref={ref}
          value={value}
          onChange={onChange}
          onExecute={(selectedOnly) => onExecute(selectedOnly)}
          language={language}
          schemas={schemas}
          darkMode={darkMode}
          minimap={minimap}
          placeholder={placeholder}
          onCursorChange={onCursorChange}
        />
      </div>
    );
  },
);

SqlCodeEditor.displayName = 'SqlCodeEditor';
