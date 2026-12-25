import { BalancesPage } from "@/components/balances/BalancesPage";
import { OwnerOnlyGuard } from "@/components/guards/OwnerOnlyGuard";

export default function BalancesRoute() {
  return (
    <OwnerOnlyGuard>
      <BalancesPage />
    </OwnerOnlyGuard>
  );
}
