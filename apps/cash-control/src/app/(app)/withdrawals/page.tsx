import { ParticipationGuard } from "@/components/participation/ParticipationGuard";
import { WithdrawalPage } from "@/components/withdrawals/WithdrawalPage";

export default function WithdrawalsRoute() {
  return (
    <ParticipationGuard>
      <WithdrawalPage />
    </ParticipationGuard>
  );
}
