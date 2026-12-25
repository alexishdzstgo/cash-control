import { AppSessionGuard } from "@/components/guards/AppSessionGuard";
import { AppShell } from "@/components/layout/AppShell";

export default function ApplicationLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AppSessionGuard>
      <AppShell>{children}</AppShell>
    </AppSessionGuard>
  );
}
