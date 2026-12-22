import React from 'react';
import { Menu } from 'lucide-react';

interface AppShellSkeletonProps {
  appIconSrc: string;
}

export const AppShellSkeleton: React.FC<AppShellSkeletonProps> = ({ appIconSrc }) => (
  <div className="min-h-screen overflow-x-hidden bg-gray-50 dark:bg-gray-950 text-gray-900 dark:text-gray-100">
    <header className="sticky top-0 z-30 border-b border-gray-200 dark:border-gray-800 bg-white/95 dark:bg-gray-900/95 backdrop-blur-md px-4 py-2.5 sm:px-6 lg:px-8">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-4">
        <div className="flex items-center gap-2 shrink-0">
          <button disabled className="md:hidden p-1.5 -ml-1.5 rounded-md text-gray-400" aria-label="Menu loading">
            <Menu className="h-5 w-5" />
          </button>
          <img src={appIconSrc} alt="TrueSpend Logo" className="h-8 w-8 opacity-50" />
          <span className="text-lg font-bold tracking-tight text-gray-400">TrueSpend</span>
        </div>
        <div className="hidden sm:flex items-center gap-4">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-8 w-20 rounded bg-gray-200 dark:bg-gray-800 animate-pulse" />
          ))}
        </div>
      </div>
    </header>
    <main className="mx-auto min-w-0 max-w-7xl p-3 sm:p-6 lg:p-8">
      <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-32 rounded-xl bg-gray-200 dark:bg-gray-800 animate-pulse" />
          ))}
        </div>
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2 h-96 rounded-xl bg-gray-200 dark:bg-gray-800 animate-pulse" />
          <div className="h-96 rounded-xl bg-gray-200 dark:bg-gray-800 animate-pulse" />
        </div>
      </div>
    </main>
  </div>
);
