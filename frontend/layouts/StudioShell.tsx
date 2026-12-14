import React from 'react';

export interface StudioShellProps {
  darkMode: boolean;
  children: React.ReactNode;
}

export function StudioShell({ darkMode, children }: StudioShellProps) {
  return (
    <div
      className={`flex h-screen w-screen overflow-hidden ${
        darkMode ? 'dark bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900'
      }`}
    >
      {children}
    </div>
  );
}
