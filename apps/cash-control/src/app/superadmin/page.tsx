import type { Metadata } from "next";
import { SuperadminPage } from "@/components/superadmin/SuperadminPage";

export const metadata: Metadata = {
  title: "Consola de Superadministrador",
  description:
    "Administración privada de negocios y dueños titulares de Cash-Control.",
};

export default function SuperadminRoutePage() {
  return <SuperadminPage />;
}
