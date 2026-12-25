"use client";

import { ActivityFeed } from "@/components/dashboard/ActivityFeed";
import { CurrentStatusCard } from "@/components/dashboard/CurrentStatusCard";
import { AuditSummary } from "./AuditSummary";
import { OwnerGreeting } from "./OwnerGreeting";
import { OwnerQuickActions } from "./OwnerQuickActions";
import { OwnerShiftOverview } from "./OwnerShiftOverview";
import { ProfitSummary } from "./ProfitSummary";

export function OwnerControlCenter() {
  return (
    <div className="space-y-6">
      <OwnerGreeting />

      <CurrentStatusCard />

      <OwnerQuickActions />

      <div className="grid min-w-0 gap-6 lg:grid-cols-2">
        <ProfitSummary />
        <div className="flex min-w-0 flex-col gap-6">
          <OwnerShiftOverview />
          <AuditSummary />
        </div>
      </div>

      <ActivityFeed />
    </div>
  );
}
