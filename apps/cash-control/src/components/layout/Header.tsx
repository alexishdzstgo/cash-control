"use client";

import { UserParticipationMenu } from "@/components/participation/UserParticipationMenu";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { GlobalFinancialStatus } from "./GlobalFinancialStatus";

export function Header() {
  return (
    <header className="cc-header-glass @container/header flex h-16 shrink-0 items-center justify-between gap-3 px-4 sm:px-6">
      <div className="min-w-0 flex-1">
        <GlobalFinancialStatus />
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <ThemeToggle variant="header" />
        <UserParticipationMenu />
      </div>
    </header>
  );
}
