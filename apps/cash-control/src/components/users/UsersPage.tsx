"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useMockSession } from "@/components/session/MockSessionContext";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { ModalShell } from "@/components/shared/ModalShell";
import { useNotification } from "@/components/shared/NotificationProvider";
import { PageHeader } from "@/components/shared/PageHeader";
import { UserAvatar } from "@/components/shared/UserAvatar";
import { IconBadge, KpiStatCard, SurfaceCard } from "@/components/system";
import {
  AlertTriangle,
  Crown,
  KeyRound,
  Mail,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  UserCheck,
  UserMinus,
  Users,
} from "@/components/system/icons";
import { Badge } from "@/components/ui/badge";
import { v2Client } from "@/lib/api-v2/client";
import type { BusinessMemberItem, OwnerSessionInfo } from "@/lib/api-v2/types";
import { formatDateTime } from "@/lib/formatters";

type MemberFilter = "all" | "admins" | "cashiers" | "active" | "suspended";

type MemberFormState = {
  fullName: string;
  role: "manager" | "cashier";
  pin: string;
  internalNotes: string;
  enableWebAccess: boolean;
  webEmail: string;
  webPassword: string;
};

const EMPTY_FORM: MemberFormState = {
  fullName: "",
  role: "cashier",
  pin: "",
  internalNotes: "",
  enableWebAccess: false,
  webEmail: "",
  webPassword: "",
};

function getRoleLabel(role: BusinessMemberItem["role"]): string {
  if (role === "owner") return "Dueño titular";
  if (role === "manager") return "Co-Dueño / Administrador";
  return "Cajero";
}

export function UsersPage() {
  const { getUserAvatar, participants, refreshSessionData } = useMockSession();
  const { showSuccess, showError } = useNotification();

  const [members, setMembers] = useState<BusinessMemberItem[]>([]);
  const [ownerWebSession, setOwnerWebSession] =
    useState<OwnerSessionInfo | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<MemberFilter>("all");

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<BusinessMemberItem | null>(
    null,
  );
  const [form, setForm] = useState<MemberFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [confirmToggle, setConfirmToggle] = useState<{
    member: BusinessMemberItem;
    nextStatus: "active" | "suspended";
  } | null>(null);

  const loadMembers = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const [membersRes, sessionRes] = await Promise.all([
        v2Client.getBusinessMembers({ includeInactive: true }),
        v2Client.getOwnerSession(),
      ]);

      if (!membersRes.ok) {
        setLoadError(
          membersRes.message || "No se pudieron cargar los usuarios.",
        );
        return;
      }

      setMembers(membersRes.data);
      if (sessionRes.ok && sessionRes.data) {
        setOwnerWebSession(sessionRes.data);
      }
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : "Error de conexión al cargar usuarios.",
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);

  const callerIsTitularOwner =
    !ownerWebSession?.memberRole || ownerWebSession.memberRole === "owner";

  const stats = useMemo(() => {
    const total = members.length;
    const admins = members.filter(
      (m) => m.role === "owner" || m.role === "manager",
    ).length;
    const cashiers = members.filter((m) => m.role === "cashier").length;
    const active = members.filter((m) => m.status === "active").length;
    const suspended = total - active;
    return { total, admins, cashiers, active, suspended };
  }, [members]);

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return members.filter((m) => {
      if (filter === "admins" && m.role === "cashier") return false;
      if (filter === "cashiers" && m.role !== "cashier") return false;
      if (filter === "active" && m.status !== "active") return false;
      if (filter === "suspended" && m.status === "active") return false;
      if (q) {
        const hay =
          `${m.fullName} ${m.email ?? ""} ${m.internalNotes ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [members, search, filter]);

  function openCreateModal() {
    setEditingMember(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setIsFormOpen(true);
  }

  function openEditModal(member: BusinessMemberItem) {
    setEditingMember(member);
    setForm({
      fullName: member.fullName,
      role: member.role === "cashier" ? "cashier" : "manager",
      pin: "",
      internalNotes: member.internalNotes ?? "",
      enableWebAccess: Boolean(member.email && member.role === "manager"),
      webEmail: member.email ?? "",
      webPassword: "",
    });
    setFormError(null);
    setIsFormOpen(true);
  }

  async function handleSaveForm() {
    setFormError(null);
    const cleanName = form.fullName.trim();
    const cleanPin = form.pin.trim();
    const cleanEmail = form.webEmail.trim();
    const isEditingOwner = editingMember?.role === "owner";

    if (!cleanName) {
      setFormError("El nombre completo es obligatorio.");
      return;
    }

    if (!editingMember && !/^\d{4}$/.test(cleanPin)) {
      setFormError("El PIN debe tener exactamente 4 dígitos numéricos.");
      return;
    }

    if (editingMember && cleanPin && !/^\d{4}$/.test(cleanPin)) {
      setFormError("El nuevo PIN debe tener exactamente 4 dígitos numéricos.");
      return;
    }

    if (!isEditingOwner && form.role === "manager" && form.enableWebAccess) {
      if (!cleanEmail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail)) {
        setFormError(
          "Ingresa un correo electrónico válido para el acceso web.",
        );
        return;
      }
      const alreadyHadWeb = Boolean(editingMember?.email);
      if (!alreadyHadWeb && form.webPassword.length < 6) {
        setFormError(
          "Define una contraseña inicial de al menos 6 caracteres para el acceso web.",
        );
        return;
      }
      if (form.webPassword && form.webPassword.length < 6) {
        setFormError("La nueva contraseña debe tener al menos 6 caracteres.");
        return;
      }
    }

    setIsSubmitting(true);
    try {
      if (!editingMember) {
        const res = await v2Client.createBusinessMember({
          fullName: cleanName,
          role: form.role,
          pin: cleanPin,
          internalNotes: form.internalNotes.trim() || undefined,
          webEmail:
            form.role === "manager" && form.enableWebAccess
              ? cleanEmail
              : undefined,
          webPassword:
            form.role === "manager" && form.enableWebAccess
              ? form.webPassword
              : undefined,
        });

        if (!res.ok) {
          setFormError(res.message || "No se pudo registrar el usuario.");
          return;
        }
        showSuccess(`Usuario "${cleanName}" registrado correctamente.`);
      } else {
        const res = await v2Client.updateBusinessMember(editingMember.id, {
          fullName: cleanName,
          role: isEditingOwner ? undefined : form.role,
          pin: cleanPin || undefined,
          internalNotes: form.internalNotes.trim(),
          webEmail:
            !isEditingOwner && form.role === "manager" && form.enableWebAccess
              ? cleanEmail
              : undefined,
          webPassword:
            !isEditingOwner &&
            form.role === "manager" &&
            form.enableWebAccess &&
            form.webPassword
              ? form.webPassword
              : undefined,
          removeWebAccess:
            !isEditingOwner &&
            Boolean(editingMember.email) &&
            (form.role === "cashier" || !form.enableWebAccess),
        });

        if (!res.ok) {
          setFormError(res.message || "No se pudo actualizar el usuario.");
          return;
        }
        showSuccess(`Usuario "${cleanName}" actualizado correctamente.`);
      }

      setIsFormOpen(false);
      await Promise.all([loadMembers(), refreshSessionData()]);
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : "Error de conexión con el servidor.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleConfirmStatusToggle() {
    if (!confirmToggle) return;
    const { member, nextStatus } = confirmToggle;
    try {
      const res = await v2Client.updateBusinessMember(member.id, {
        status: nextStatus,
      });
      if (!res.ok) {
        showError(res.message || "No se pudo cambiar el estado del usuario.");
        return;
      }
      showSuccess(
        nextStatus === "active"
          ? `Usuario "${member.fullName}" reactivado.`
          : `Usuario "${member.fullName}" suspendido.`,
      );
      await Promise.all([loadMembers(), refreshSessionData()]);
    } catch (err) {
      showError(
        err instanceof Error
          ? err.message
          : "Error al actualizar estado del usuario.",
      );
    } finally {
      setConfirmToggle(null);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Usuarios"
        description="Administra el personal de tu sucursal, Co-Dueños con acceso a reportes y los PIN de 4 dígitos para operar en mostrador."
        action={
          <button
            type="button"
            onClick={openCreateModal}
            className="btn-primary shadow-sm"
          >
            <Plus className="h-4 w-4" />
            <span>Agregar usuario</span>
          </button>
        }
      />

      {/* TARJETAS RESUMEN */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiStatCard
          label="Total registrados"
          value={String(stats.total)}
          meta="Personal de la sucursal"
          icon={Users}
          tone="blue"
        />
        <KpiStatCard
          label="Dueño y Co-Dueños"
          value={String(stats.admins)}
          meta="Acceso administrativo"
          icon={Crown}
          tone="violet"
        />
        <KpiStatCard
          label="Cajeros"
          value={String(stats.cashiers)}
          meta="Operación con PIN"
          icon={ShieldCheck}
          tone="mint"
        />
        <KpiStatCard
          label="Activos / Suspendidos"
          value={`${stats.active} / ${stats.suspended}`}
          meta={
            stats.suspended > 0
              ? `${stats.suspended} suspendido(s)`
              : "Todos activos"
          }
          metaTone={stats.suspended > 0 ? "amber" : "mint"}
          icon={UserCheck}
          tone="amber"
        />
      </div>

      {/* FILTROS Y BÚSQUEDA */}
      <div className="cc-surface-card flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative w-full lg:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nombre, correo o notas..."
            className="field-input w-full pl-9 text-sm"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { value: "all", label: `Todos (${stats.total})` },
              { value: "admins", label: `Dueño / Co-Dueños (${stats.admins})` },
              { value: "cashiers", label: `Cajeros (${stats.cashiers})` },
              { value: "active", label: `Activos (${stats.active})` },
              { value: "suspended", label: `Suspendidos (${stats.suspended})` },
            ] as const
          ).map((item) => (
            <button
              key={item.value}
              type="button"
              onClick={() => setFilter(item.value)}
              className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                filter === item.value
                  ? "border-blue-600 bg-blue-600 text-white"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700/70"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* ERROR / CARGA / LISTADO */}
      {loadError && (
        <div
          role="alert"
          className="cc-panel-inset flex items-center gap-3 rounded-2xl border-rose-200 p-4 text-sm font-semibold text-rose-800 dark:border-rose-500/40 dark:text-rose-300"
        >
          <IconBadge icon={AlertTriangle} tone="rose" size="xs" />
          <span>{loadError}</span>
        </div>
      )}

      {isLoading ? (
        <div className="cc-surface-card py-14 text-center text-sm text-slate-500 dark:text-slate-400">
          Cargando usuarios de la sucursal...
        </div>
      ) : filteredMembers.length === 0 ? (
        <div className="cc-surface-card border-dashed py-14 text-center text-sm text-slate-500 dark:text-slate-400">
          No se encontraron usuarios con los filtros actuales.
        </div>
      ) : (
        <SurfaceCard
          title="Personal registrado"
          subtitle={`${filteredMembers.length} ${filteredMembers.length === 1 ? "usuario" : "usuarios"}`}
          icon={Users}
          iconTone="blue"
          noPadding
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:border-slate-700/70 dark:bg-slate-900/60 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3">Usuario</th>
                  <th className="px-4 py-3">Rol</th>
                  <th className="px-4 py-3">Acceso</th>
                  <th className="px-4 py-3">Estado</th>
                  <th className="px-4 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700/70">
                {filteredMembers.map((member) => {
                  const isActive = member.status === "active";
                  const isTitular = member.role === "owner";
                  const isCoOwner = member.role === "manager";
                  const activePart = participants.find(
                    (p) => p.userId === member.id && p.status === "active",
                  );
                  const canEdit = !isTitular || callerIsTitularOwner;

                  return (
                    <tr
                      key={member.id}
                      className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/60"
                    >
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-3">
                          <UserAvatar
                            name={member.fullName}
                            avatar={getUserAvatar(member.id)}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <p className="font-bold text-slate-900 dark:text-white">
                              {member.fullName}
                            </p>
                            {member.internalNotes ? (
                              <p className="truncate text-xs text-slate-500 dark:text-slate-400 max-w-xs">
                                {member.internalNotes}
                              </p>
                            ) : member.createdAt ? (
                              <p className="text-[11px] text-slate-400 dark:text-slate-500">
                                Alta: {formatDateTime(member.createdAt)}
                              </p>
                            ) : null}
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge
                            variant={
                              isTitular
                                ? "success"
                                : isCoOwner
                                  ? "info"
                                  : "neutral"
                            }
                          >
                            {isTitular && <Crown className="h-3 w-3" />}
                            {getRoleLabel(member.role)}
                          </Badge>
                          {activePart && (
                            <span className="cc-status-ok cc-status-ok-text rounded-full px-2 py-0.5 text-[10px] font-bold">
                              {activePart.participationType === "responsible"
                                ? "Responsable en turno"
                                : "En turno"}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-slate-300">
                        <div className="space-y-0.5">
                          <div className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-200">
                            <KeyRound className="h-3 w-3 text-slate-400 dark:text-slate-500" />
                            <span>
                              {member.hasPin
                                ? "PIN 4 dígitos activo"
                                : "Sin PIN"}
                            </span>
                          </div>
                          {member.email && (
                            <div className="flex items-center gap-1 text-[11px] text-blue-700 dark:text-sky-400 font-medium">
                              <Mail className="h-3 w-3" />
                              <span>{member.email}</span>
                            </div>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap">
                        {isActive ? (
                          <Badge variant="success">Activo</Badge>
                        ) : (
                          <Badge variant="alert">Suspendido</Badge>
                        )}
                      </td>

                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => openEditModal(member)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-200 transition dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              <span>Editar</span>
                            </button>
                          )}

                          {!isTitular && (
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmToggle({
                                  member,
                                  nextStatus: isActive ? "suspended" : "active",
                                })
                              }
                              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${
                                isActive
                                  ? "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-500/35 dark:bg-amber-500/15 dark:text-amber-300 dark:hover:bg-amber-500/25"
                                  : "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/25"
                              }`}
                            >
                              {isActive ? (
                                <>
                                  <UserMinus className="h-3.5 w-3.5" />
                                  <span>Suspender</span>
                                </>
                              ) : (
                                <>
                                  <UserCheck className="h-3.5 w-3.5" />
                                  <span>Reactivar</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </SurfaceCard>
      )}

      {/* MODAL DE ALTA / EDICIÓN */}
      {isFormOpen && (
        <ModalShell
          title={
            editingMember
              ? `Editar usuario: ${editingMember.fullName}`
              : "Agregar nuevo usuario"
          }
          description={
            editingMember?.role === "owner"
              ? "Para cambiar tu correo o contraseña de acceso web, usa la sección Mi perfil."
              : "Los empleados entran a la estación eligiendo su nombre y su PIN de 4 dígitos."
          }
          onClose={() => {
            if (!isSubmitting) setIsFormOpen(false);
          }}
          maxWidth="md"
          footer={
            <div className="flex justify-end gap-3">
              <button
                type="button"
                className="btn-secondary"
                disabled={isSubmitting}
                onClick={() => setIsFormOpen(false)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={isSubmitting}
                onClick={() => void handleSaveForm()}
              >
                {isSubmitting
                  ? "Guardando..."
                  : editingMember
                    ? "Guardar cambios"
                    : "Registrar usuario"}
              </button>
            </div>
          }
        >
          <div className="space-y-4">
            {formError && (
              <div
                role="alert"
                className="cc-panel-inset flex items-start gap-2.5 rounded-xl border-rose-200 px-3.5 py-2.5 text-xs font-semibold text-rose-800 dark:border-rose-500/40 dark:text-rose-300"
              >
                <IconBadge icon={AlertTriangle} tone="rose" size="xs" />
                <span>{formError}</span>
              </div>
            )}

            <div>
              <label
                htmlFor="member-full-name"
                className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-200"
              >
                Nombre completo
              </label>
              <input
                id="member-full-name"
                type="text"
                value={form.fullName}
                onChange={(e) =>
                  setForm((f) => ({ ...f, fullName: e.target.value }))
                }
                disabled={isSubmitting}
                placeholder="Ej. María Dolores, Cajero Turno Tarde..."
                className="field-input w-full"
                maxLength={80}
              />
            </div>

            {editingMember?.role !== "owner" && (
              <div className="space-y-2">
                <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  Rol y permisos
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() =>
                      setForm((f) => ({
                        ...f,
                        role: "cashier",
                        enableWebAccess: false,
                      }))
                    }
                    className={`rounded-xl border p-3 text-left transition ${
                      form.role === "cashier"
                        ? "border-blue-500 bg-blue-50/70 ring-2 ring-blue-500/20 dark:border-blue-500 dark:bg-blue-500/15"
                        : "cc-panel-inset hover:border-slate-300 dark:hover:border-slate-600"
                    }`}
                  >
                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                      Cajero
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      Solo PIN de 4 dígitos. Opera ventanilla, turnos y corte.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, role: "manager" }))}
                    className={`rounded-xl border p-3 text-left transition ${
                      form.role === "manager"
                        ? "border-blue-500 bg-blue-50/70 ring-2 ring-blue-500/20 dark:border-blue-500 dark:bg-blue-500/15"
                        : "cc-panel-inset hover:border-slate-300 dark:hover:border-slate-600"
                    }`}
                  >
                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                      Co-Dueño / Admin
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      Acceso total a reportes, ganancias, bancos y usuarios.
                    </p>
                  </button>
                </div>
              </div>
            )}

            <div>
              <label
                htmlFor="member-pin"
                className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-200"
              >
                {editingMember
                  ? "Nuevo PIN de 4 dígitos (opcional)"
                  : "PIN de 4 dígitos (obligatorio)"}
              </label>
              <input
                id="member-pin"
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={form.pin}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    pin: e.target.value.replace(/\D/g, "").slice(0, 4),
                  }))
                }
                disabled={isSubmitting}
                placeholder={
                  editingMember
                    ? "Déjalo vacío para conservar el PIN actual"
                    : "Ej. 1234"
                }
                className="field-input w-full font-mono"
              />
            </div>

            {/* Acceso web propio opcional para Co-Dueño / Administrador */}
            {editingMember?.role !== "owner" && form.role === "manager" && (
              <div className="cc-panel-inset space-y-3 rounded-xl border-indigo-200 p-3.5 dark:border-violet-500/35">
                <label className="flex cursor-pointer items-start gap-2.5">
                  <input
                    type="checkbox"
                    checked={form.enableWebAccess}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        enableWebAccess: e.target.checked,
                      }))
                    }
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
                  />
                  <div className="text-xs">
                    <p className="font-bold text-slate-900 dark:text-white">
                      Habilitar inicio de sesión web con correo y contraseña
                    </p>
                    <p className="text-slate-500 dark:text-slate-400">
                      Permite que este Co-Dueño inicie sesión desde su celular o
                      casa para consultar reportes y administrar el negocio.
                    </p>
                  </div>
                </label>

                {form.enableWebAccess && (
                  <div className="space-y-3 pt-1">
                    <div>
                      <label
                        htmlFor="member-web-email"
                        className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-200"
                      >
                        Correo electrónico
                      </label>
                      <input
                        id="member-web-email"
                        type="email"
                        value={form.webEmail}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, webEmail: e.target.value }))
                        }
                        disabled={isSubmitting}
                        placeholder="co-dueno@negocio.com"
                        className="field-input w-full text-sm"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="member-web-password"
                        className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-200"
                      >
                        {editingMember?.email
                          ? "Nueva contraseña (opcional, mín. 6 caracteres)"
                          : "Contraseña inicial (mín. 6 caracteres)"}
                      </label>
                      <input
                        id="member-web-password"
                        type="password"
                        value={form.webPassword}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            webPassword: e.target.value,
                          }))
                        }
                        disabled={isSubmitting}
                        placeholder={
                          editingMember?.email
                            ? "Déjalo vacío para conservar la actual"
                            : "••••••••"
                        }
                        className="field-input w-full text-sm"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            <div>
              <label
                htmlFor="member-notes"
                className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-200"
              >
                Notas internas (opcional)
              </label>
              <textarea
                id="member-notes"
                rows={2}
                value={form.internalNotes}
                onChange={(e) =>
                  setForm((f) => ({ ...f, internalNotes: e.target.value }))
                }
                disabled={isSubmitting}
                placeholder="Ej. Turno vespertino, contacto de emergencia..."
                className="field-input w-full text-sm"
              />
            </div>
          </div>
        </ModalShell>
      )}

      {/* DIÁLOGO DE CONFIRMACIÓN SUSPENDER / REACTIVAR */}
      <ConfirmDialog
        isOpen={confirmToggle !== null}
        title={
          confirmToggle?.nextStatus === "suspended"
            ? "Suspender usuario"
            : "Reactivar usuario"
        }
        description={
          confirmToggle?.nextStatus === "suspended"
            ? `¿Deseas suspender a "${confirmToggle.member.fullName}"? Dejará de poder entrar a la estación con su PIN (y su acceso web quedará bloqueado) hasta que lo reactives.`
            : `¿Deseas reactivar a "${confirmToggle?.member.fullName}" para que vuelva a operar en la sucursal?`
        }
        confirmLabel={
          confirmToggle?.nextStatus === "suspended" ? "Suspender" : "Reactivar"
        }
        cancelLabel="Cancelar"
        onConfirm={() => void handleConfirmStatusToggle()}
        onCancel={() => setConfirmToggle(null)}
      />
    </div>
  );
}
