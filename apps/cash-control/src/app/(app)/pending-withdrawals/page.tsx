import { ParticipationGuard } from "@/components/participation/ParticipationGuard";
import { PendingWithdrawalsPage } from "@/components/withdrawals/PendingWithdrawalsPage";

export default function PendingWithdrawalsRoute() {
  return (
    <ParticipationGuard>
      <PendingWithdrawalsPage />
    </ParticipationGuard>
  );
}
