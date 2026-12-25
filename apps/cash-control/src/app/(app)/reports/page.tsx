import { OwnerOnlyGuard } from "@/components/guards/OwnerOnlyGuard";
import { ReportsPage } from "@/components/reports/ReportsPage";

export default function ReportsRoute() {
  return (
    <OwnerOnlyGuard>
      <ReportsPage />
    </OwnerOnlyGuard>
  );
}
