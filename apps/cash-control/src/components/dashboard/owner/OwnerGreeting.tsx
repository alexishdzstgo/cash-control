"use client";

import { useMockSession } from "@/components/session/MockSessionContext";
import { PageHeader } from "@/components/shared/PageHeader";

function getFirstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? fullName;
}

export function OwnerGreeting() {
  const { authenticatedUser } = useMockSession();
  const now = new Date();
  const hour = now.getHours();

  const greeting =
    hour < 12 ? "Buenos días" : hour < 19 ? "Buenas tardes" : "Buenas noches";

  const firstName = authenticatedUser
    ? getFirstName(authenticatedUser.userName)
    : "";

  return (
    <PageHeader
      title={`${greeting}, ${firstName}`}
      description="Este es el estado actual de tu negocio."
      className="mb-0"
    />
  );
}
