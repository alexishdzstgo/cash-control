"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ModalShell } from "@/components/shared/ModalShell";
import { useNotification } from "@/components/shared/NotificationProvider";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Crown,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Landmark,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Moon,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sun,
  UserCheck,
  Users,
  XCircle,
} from "@/components/system/icons";
import { useTheme } from "@/components/theme/ThemeProvider";

interface SuperadminSession {
  email: string;
  role: "superadmin";
  expiresAt: string;
}

interface SuperadminBusiness {
  id: string;
  commercialName: string;
  legalName: string;
  status: "active" | "suspended" | "inactive";
  ownerUserId: string;
  ownerMemberId: string | null;
  ownerName: string;
  ownerEmail: string;
  activeMembersCount: number;
  totalMembersCount: number;
  activeBanksCount: number;
  operationsCount: number;
  hasOpenShift: boolean;
  lastShiftAt: string | null;
  createdAt: string;
}

interface ProvisionedSummary {
  businessId: string;
  commercialName: string;
  ownerName: string;
  ownerEmail: string;
  seededDefaultCommissions?: boolean;
}

const STATUS_META: Record<
  SuperadminBusiness["status"],
  { label: string; className: string }
> = {
  active: {
    label: "Activo",
    className:
      "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-300",
  },
  suspended: {
    label: "Suspendido",
    className:
      "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/35 dark:bg-amber-500/15 dark:text-amber-300",
  },
  inactive: {
    label: "Inactivo",
    className:
      "border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300",
  },
};

function formatDateTime(iso: string | null): string {
  if (!iso) return "Sin actividad";
  try {
    return new Date(iso).toLocaleString("es-MX", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export function SuperadminPage() {
  const { theme, toggleTheme } = useTheme();
  const { showSuccess, showError } = useNotification();

  const [session, setSession] = useState<SuperadminSession | null>(null);
  const [isCheckingSession, setIsCheckingSession] = useState(true);
  const [isConfigured, setIsConfigured] = useState(true);

  // Login form state
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  // Businesses list state
  const [businesses, setBusinesses] = useState<SuperadminBusiness[]>([]);
  const [isLoadingBusinesses, setIsLoadingBusinesses] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "active" | "suspended"
  >("all");

  // Create business modal state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newCommercialName, setNewCommercialName] = useState("");
  const [newLegalName, setNewLegalName] = useState("");
  const [newOwnerName, setNewOwnerName] = useState("");
  const [newOwnerEmail, setNewOwnerEmail] = useState("");
  const [newOwnerPassword, setNewOwnerPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [newOwnerPin, setNewOwnerPin] = useState("");
  const [newWorkstationName, setNewWorkstationName] = useState(
    "Ventanilla Principal",
  );
  const [newCashBoxName, setNewCashBoxName] = useState("Caja 1");
  const [newSeedCommissions, setNewSeedCommissions] = useState(true);
  const [createError, setCreateError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [provisionedResult, setProvisionedResult] =
    useState<ProvisionedSummary | null>(null);

  // Reset credentials modal state
  const [editingBusiness, setEditingBusiness] =
    useState<SuperadminBusiness | null>(null);
  const [editCommercialName, setEditCommercialName] = useState("");
  const [editOwnerName, setEditOwnerName] = useState("");
  const [editOwnerEmail, setEditOwnerEmail] = useState("");
  const [editOwnerPassword, setEditOwnerPassword] = useState("");
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [editOwnerPin, setEditOwnerPin] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Suspend / reactivate confirmation modal
  const [statusTarget, setStatusTarget] = useState<SuperadminBusiness | null>(
    null,
  );
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);

  const loadBusinesses = useCallback(async () => {
    setIsLoadingBusinesses(true);
    try {
      const res = await fetch("/api/v2/superadmin/businesses", {
        cache: "no-store",
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: SuperadminBusiness[];
        message?: string;
      };
      if (res.status === 401) {
        setSession(null);
        return;
      }
      if (!json.ok || !json.data) {
        showError(json.message ?? "No se pudieron cargar los negocios.");
        return;
      }
      setBusinesses(json.data);
    } catch {
      showError("Error de red consultando los negocios.");
    } finally {
      setIsLoadingBusinesses(false);
    }
  }, [showError]);

  const checkSession = useCallback(async () => {
    setIsCheckingSession(true);
    try {
      const res = await fetch("/api/v2/superadmin/auth/session", {
        cache: "no-store",
      });
      const json = (await res.json()) as {
        ok: boolean;
        data: SuperadminSession | null;
        meta?: { configured?: boolean };
      };
      setIsConfigured(json.meta?.configured !== false);
      if (json.ok && json.data) {
        setSession(json.data);
      } else {
        setSession(null);
      }
    } catch {
      setSession(null);
    } finally {
      setIsCheckingSession(false);
    }
  }, []);

  useEffect(() => {
    void checkSession();
  }, [checkSession]);

  useEffect(() => {
    if (session) {
      void loadBusinesses();
    }
  }, [session, loadBusinesses]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoginError(null);
    setIsLoggingIn(true);
    try {
      const res = await fetch("/api/v2/superadmin/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: loginEmail.trim(),
          password: loginPassword,
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: SuperadminSession;
        message?: string;
      };
      if (!res.ok || !json.ok || !json.data) {
        setLoginError(json.message ?? "Credenciales inválidas.");
        return;
      }
      setSession(json.data);
      setLoginPassword("");
      showSuccess("Sesión de superadministrador iniciada.", "Acceso concedido");
    } catch {
      setLoginError("No se pudo conectar con el servidor.");
    } finally {
      setIsLoggingIn(false);
    }
  }

  async function handleLogout() {
    try {
      await fetch("/api/v2/superadmin/auth/logout", { method: "POST" });
    } finally {
      setSession(null);
      setBusinesses([]);
      showSuccess("Sesión de superadministrador cerrada.", "Sesión cerrada");
    }
  }

  function openCreateModal() {
    setNewCommercialName("");
    setNewLegalName("");
    setNewOwnerName("");
    setNewOwnerEmail("");
    setNewOwnerPassword("");
    setShowNewPassword(false);
    setNewOwnerPin("");
    setNewWorkstationName("Ventanilla Principal");
    setNewCashBoxName("Caja 1");
    setNewSeedCommissions(true);
    setCreateError(null);
    setProvisionedResult(null);
    setShowCreateModal(true);
  }

  async function handleCreateBusiness(e: React.FormEvent) {
    e.preventDefault();
    setCreateError(null);

    if (!newCommercialName.trim()) {
      setCreateError("Ingresa el nombre comercial del negocio.");
      return;
    }
    if (!newOwnerName.trim()) {
      setCreateError("Ingresa el nombre del dueño titular.");
      return;
    }
    if (!newOwnerEmail.trim() || !newOwnerEmail.includes("@")) {
      setCreateError("Ingresa un correo electrónico válido.");
      return;
    }
    if (newOwnerPassword.length < 6) {
      setCreateError("La contraseña debe tener al menos 6 caracteres.");
      return;
    }
    if (!/^\d{4}$/.test(newOwnerPin)) {
      setCreateError("El PIN del dueño debe ser de exactamente 4 dígitos.");
      return;
    }

    setIsCreating(true);
    try {
      const res = await fetch("/api/v2/superadmin/businesses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          commercialName: newCommercialName.trim(),
          legalName: newLegalName.trim() || newCommercialName.trim(),
          ownerFullName: newOwnerName.trim(),
          ownerEmail: newOwnerEmail.trim().toLowerCase(),
          ownerPassword: newOwnerPassword,
          ownerPin: newOwnerPin,
          workstationName: newWorkstationName.trim() || "Ventanilla Principal",
          cashBoxName: newCashBoxName.trim() || "Caja 1",
          seedDefaultCommissions: newSeedCommissions,
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: ProvisionedSummary;
        message?: string;
      };
      if (!res.ok || !json.ok || !json.data) {
        setCreateError(json.message ?? "No se pudo crear el negocio.");
        return;
      }
      setProvisionedResult(json.data);
      showSuccess(
        `El negocio ${json.data.commercialName} quedó listo para operar.`,
        "Negocio creado",
      );
      await loadBusinesses();
    } catch {
      setCreateError("Error de red creando el negocio.");
    } finally {
      setIsCreating(false);
    }
  }

  function openEditModal(biz: SuperadminBusiness) {
    setEditingBusiness(biz);
    setEditCommercialName(biz.commercialName);
    setEditOwnerName(biz.ownerName);
    setEditOwnerEmail(biz.ownerEmail === "Sin correo" ? "" : biz.ownerEmail);
    setEditOwnerPassword("");
    setShowEditPassword(false);
    setEditOwnerPin("");
    setEditError(null);
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingBusiness) return;
    setEditError(null);

    if (editOwnerPassword && editOwnerPassword.length < 6) {
      setEditError("La nueva contraseña debe tener al menos 6 caracteres.");
      return;
    }
    if (editOwnerPin && !/^\d{4}$/.test(editOwnerPin)) {
      setEditError("El nuevo PIN debe ser de exactamente 4 dígitos.");
      return;
    }

    setIsSavingEdit(true);
    try {
      const res = await fetch(
        `/api/v2/superadmin/businesses/${editingBusiness.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            commercialName: editCommercialName.trim() || undefined,
            ownerName: editOwnerName.trim() || undefined,
            ownerEmail: editOwnerEmail.trim().toLowerCase() || undefined,
            ownerPassword: editOwnerPassword || undefined,
            ownerPin: editOwnerPin || undefined,
          }),
        },
      );
      const json = (await res.json()) as { ok: boolean; message?: string };
      if (!res.ok || !json.ok) {
        setEditError(json.message ?? "No se pudieron guardar los cambios.");
        return;
      }
      showSuccess(
        `Datos y acceso de ${editCommercialName || editingBusiness.commercialName} actualizados.`,
        "Acceso actualizado",
      );
      setEditingBusiness(null);
      await loadBusinesses();
    } catch {
      setEditError("Error de red al guardar los cambios.");
    } finally {
      setIsSavingEdit(false);
    }
  }

  async function handleConfirmStatusToggle() {
    if (!statusTarget) return;
    const nextStatus =
      statusTarget.status === "active" ? "suspended" : "active";
    setIsUpdatingStatus(true);
    try {
      const res = await fetch(
        `/api/v2/superadmin/businesses/${statusTarget.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: nextStatus }),
        },
      );
      const json = (await res.json()) as { ok: boolean; message?: string };
      if (!res.ok || !json.ok) {
        showError(json.message ?? "No se pudo cambiar el estado del negocio.");
        return;
      }
      showSuccess(
        nextStatus === "suspended"
          ? `${statusTarget.commercialName} fue suspendido.`
          : `${statusTarget.commercialName} fue reactivado.`,
        "Estado actualizado",
      );
      setStatusTarget(null);
      await loadBusinesses();
    } catch {
      showError("Error de red actualizando el estado.");
    } finally {
      setIsUpdatingStatus(false);
    }
  }

  const filteredBusinesses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return businesses.filter((b) => {
      if (statusFilter !== "all" && b.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        b.commercialName.toLowerCase().includes(q) ||
        b.legalName.toLowerCase().includes(q) ||
        b.ownerName.toLowerCase().includes(q) ||
        b.ownerEmail.toLowerCase().includes(q)
      );
    });
  }, [businesses, searchQuery, statusFilter]);

  const stats = useMemo(() => {
    const active = businesses.filter((b) => b.status === "active").length;
    const suspended = businesses.filter((b) => b.status !== "active").length;
    const totalMembers = businesses.reduce(
      (sum, b) => sum + b.activeMembersCount,
      0,
    );
    const openShifts = businesses.filter((b) => b.hasOpenShift).length;
    return {
      total: businesses.length,
      active,
      suspended,
      totalMembers,
      openShifts,
    };
  }, [businesses]);

  if (isCheckingSession) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6 dark:bg-slate-950">
        <div className="cc-surface-card flex items-center gap-3 rounded-2xl px-6 py-4 text-sm font-medium text-slate-600 dark:text-slate-300">
          <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
          Verificando acceso de superadministrador...
        </div>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 py-10 dark:bg-slate-950">
        <div className="w-full max-w-md">
          <div className="mb-6 flex items-center justify-between">
            <Link
              href="/workstation"
              className="inline-flex items-center gap-2 text-xs font-semibold text-slate-500 transition hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Ir a Estación de Trabajo
            </Link>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Cambiar tema"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {theme === "dark" ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>
          </div>

          <div className="cc-surface-card overflow-hidden rounded-2xl">
            <div className="bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 px-6 py-6 text-white">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/20 backdrop-blur-xs">
                  <Crown className="h-5 w-5" />
                </div>
                <div>
                  <h1 className="text-lg font-bold tracking-tight">
                    Superadministrador
                  </h1>
                  <p className="text-xs text-white/85">
                    Gestión de negocios y dueños titulares · Cash-Control
                  </p>
                </div>
              </div>
            </div>

            <form onSubmit={handleLogin} className="space-y-4 p-6">
              {!isConfigured && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-800 dark:border-amber-500/35 dark:bg-amber-500/10 dark:text-amber-300"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    Configura <code>V2_SUPERADMIN_EMAIL</code> y{" "}
                    <code>V2_SUPERADMIN_PASSWORD</code> en las variables de
                    entorno del servidor para habilitar este acceso.
                  </span>
                </div>
              )}

              <div>
                <label
                  htmlFor="superadmin-email"
                  className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  Correo maestro
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="superadmin-email"
                    type="email"
                    autoComplete="username"
                    required
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="admin@tuempresa.com"
                    className="field-input pl-10"
                    disabled={isLoggingIn || !isConfigured}
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="superadmin-password"
                  className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  Contraseña maestra
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="superadmin-password"
                    type={showLoginPassword ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="field-input pl-10 pr-10"
                    disabled={isLoggingIn || !isConfigured}
                  />
                  <button
                    type="button"
                    onClick={() => setShowLoginPassword((prev) => !prev)}
                    aria-label={
                      showLoginPassword
                        ? "Ocultar contraseña"
                        : "Mostrar contraseña"
                    }
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    {showLoginPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              {loginError && (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:border-red-500/35 dark:bg-red-500/10 dark:text-red-300"
                >
                  <XCircle className="h-4 w-4 shrink-0" />
                  <span>{loginError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={isLoggingIn || !isConfigured}
                className="btn-primary flex w-full items-center justify-center gap-2 py-2.5 disabled:opacity-50"
              >
                {isLoggingIn ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Validando acceso...
                  </>
                ) : (
                  <>
                    <ShieldCheck className="h-4 w-4" />
                    Entrar a la consola
                  </>
                )}
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-900/90">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-violet-600 text-white shadow-sm">
              <Crown className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
                Consola de Superadministrador
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {session.email}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/workstation"
              className="btn-secondary inline-flex items-center gap-1.5 text-xs"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Estación
            </Link>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Cambiar tema"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              {theme === "dark" ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="btn-secondary inline-flex items-center gap-1.5 text-xs text-red-600 dark:text-red-400"
            >
              <LogOut className="h-3.5 w-3.5" />
              Salir
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
        {/* KPI Strip */}
        <section className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
          <div className="cc-surface-card rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Negocios registrados
              </p>
              <Building2 className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            </div>
            <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              {stats.total}
            </p>
          </div>

          <div className="cc-surface-card rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Activos / Turno abierto
              </p>
              <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            </div>
            <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              {stats.active}{" "}
              <span className="text-sm font-medium text-slate-400">
                ({stats.openShifts} en turno)
              </span>
            </p>
          </div>

          <div className="cc-surface-card rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Suspendidos
              </p>
              <AlertTriangle className="h-4 w-4 text-amber-500" />
            </div>
            <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              {stats.suspended}
            </p>
          </div>

          <div className="cc-surface-card rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Usuarios activos totales
              </p>
              <Users className="h-4 w-4 text-violet-600 dark:text-violet-400" />
            </div>
            <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              {stats.totalMembers}
            </p>
          </div>
        </section>

        {/* Actions & Filters */}
        <section className="cc-surface-card rounded-2xl p-4 sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Negocios y dueños titulares
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Cada negocio tiene aislamiento total de saldos, bancos, folios y
                usuarios.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void loadBusinesses()}
                disabled={isLoadingBusinesses}
                className="btn-secondary inline-flex items-center gap-1.5 text-xs"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isLoadingBusinesses ? "animate-spin" : ""}`}
                />
                Actualizar
              </button>
              <button
                type="button"
                onClick={openCreateModal}
                className="btn-primary inline-flex items-center gap-1.5 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                Nuevo negocio
              </button>
            </div>
          </div>

          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por negocio, dueño o correo..."
                className="field-input pl-10 text-sm"
              />
            </div>

            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-700/80 dark:bg-slate-900/80">
              {(
                [
                  { id: "all", label: "Todos" },
                  { id: "active", label: "Activos" },
                  { id: "suspended", label: "Suspendidos" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    statusFilter === tab.id
                      ? "bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white"
                      : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Businesses list */}
          <div className="mt-5 space-y-3">
            {isLoadingBusinesses && businesses.length === 0 ? (
              <div className="cc-panel-inset flex items-center justify-center gap-2 rounded-xl py-10 text-sm text-slate-500 dark:text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin" />
                Cargando negocios...
              </div>
            ) : filteredBusinesses.length === 0 ? (
              <div className="cc-panel-inset rounded-xl py-10 text-center">
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                  No se encontraron negocios con ese filtro.
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Crea un negocio nuevo con el botón &ldquo;Nuevo
                  negocio&rdquo;.
                </p>
              </div>
            ) : (
              filteredBusinesses.map((biz) => {
                const badge = STATUS_META[biz.status] ?? STATUS_META.inactive;
                return (
                  <div
                    key={biz.id}
                    className="cc-panel-inset flex flex-col gap-4 rounded-xl p-4 lg:flex-row lg:items-center lg:justify-between"
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                          {biz.commercialName}
                        </h3>
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                        {biz.hasOpenShift && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700 dark:border-blue-500/35 dark:bg-blue-500/15 dark:text-blue-300">
                            Turno abierto
                          </span>
                        )}
                      </div>

                      {biz.legalName !== biz.commercialName && (
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Razón social: {biz.legalName}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                        <span className="inline-flex items-center gap-1.5">
                          <UserCheck className="h-3.5 w-3.5 text-slate-400" />
                          <strong>{biz.ownerName}</strong>
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <Mail className="h-3.5 w-3.5 text-slate-400" />
                          {biz.ownerEmail}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <Users className="h-3 w-3" />
                          {biz.activeMembersCount}/{biz.totalMembersCount}{" "}
                          usuarios
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Landmark className="h-3 w-3" />
                          {biz.activeBanksCount} bancos
                        </span>
                        <span>{biz.operationsCount} operaciones</span>
                        <span>
                          Último turno: {formatDateTime(biz.lastShiftAt)}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openEditModal(biz)}
                        className="btn-secondary inline-flex items-center gap-1.5 text-xs"
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                        Editar / Restablecer acceso
                      </button>
                      <button
                        type="button"
                        onClick={() => setStatusTarget(biz)}
                        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                          biz.status === "active"
                            ? "border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100 dark:border-amber-500/35 dark:bg-amber-500/15 dark:text-amber-300 dark:hover:bg-amber-500/25"
                            : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/25"
                        }`}
                      >
                        {biz.status === "active" ? "Suspender" : "Reactivar"}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </main>

      {/* Modal: Crear nuevo negocio + Dueño titular */}
      {showCreateModal && (
        <ModalShell
          title={
            provisionedResult
              ? "Negocio creado correctamente"
              : "Crear nuevo negocio y dueño titular"
          }
          description={
            provisionedResult
              ? "El negocio ya cuenta con caja física, estación principal y catálogo contable."
              : "Aprovisiona un negocio independiente listo para iniciar sesión en /workstation."
          }
          icon={Building2}
          headerTone={provisionedResult ? "mint" : "blue"}
          maxWidth="lg"
          onClose={() => {
            if (!isCreating) setShowCreateModal(false);
          }}
          footer={
            provisionedResult ? (
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="btn-primary"
                >
                  Entendido
                </button>
              </div>
            ) : (
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  disabled={isCreating}
                  className="btn-secondary"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  form="create-business-form"
                  disabled={isCreating}
                  className="btn-primary inline-flex items-center gap-2"
                >
                  {isCreating ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Creando negocio...
                    </>
                  ) : (
                    <>
                      <Plus className="h-4 w-4" />
                      Crear negocio
                    </>
                  )}
                </button>
              </div>
            )
          }
        >
          {provisionedResult ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 dark:border-emerald-500/35 dark:bg-emerald-500/10">
                <p className="text-sm font-bold text-emerald-900 dark:text-emerald-200">
                  {provisionedResult.commercialName} está listo para operar
                </p>
                <p className="mt-1 text-xs text-emerald-800 dark:text-emerald-300">
                  El dueño titular{" "}
                  <strong>{provisionedResult.ownerName}</strong> ya puede
                  iniciar sesión en <code>/workstation</code> usando el correo{" "}
                  <strong>{provisionedResult.ownerEmail}</strong> y la
                  contraseña que acabas de asignar.
                </p>
              </div>
              <div className="cc-panel-inset rounded-xl p-4 text-xs text-slate-600 dark:text-slate-300">
                <p className="font-semibold text-slate-900 dark:text-white">
                  ¿Qué se creó automáticamente?
                </p>
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  <li>
                    Usuario Dueño titular en <code>auth.users</code> (hash{" "}
                    <code>scrypt</code>) y miembro con PIN de 4 dígitos.
                  </li>
                  <li>
                    Estación de trabajo inicial, <strong>Caja 1</strong> y{" "}
                    <strong>Caja 2</strong> en <code>$0.00</code>.
                  </li>
                  <li>
                    Catálogo contable completo V2 (9 cuentas) y configuración
                    inicial de alertas y comprobantes.
                  </li>
                  {provisionedResult.seededDefaultCommissions && (
                    <li>
                      Tarifario base de comisiones precargado (20 rangos de
                      depósito y 20 de retiro, editables en{" "}
                      <code>/commissions</code>).
                    </li>
                  )}
                </ul>
              </div>
            </div>
          ) : (
            <form
              id="create-business-form"
              onSubmit={handleCreateBusiness}
              className="space-y-4"
            >
              {createError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:border-red-500/35 dark:bg-red-500/10 dark:text-red-300"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{createError}</span>
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="new-commercial-name"
                    className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200"
                  >
                    Nombre comercial del negocio *
                  </label>
                  <input
                    id="new-commercial-name"
                    type="text"
                    required
                    value={newCommercialName}
                    onChange={(e) => setNewCommercialName(e.target.value)}
                    placeholder="Ej. Adonai"
                    className="field-input"
                  />
                </div>
                <div>
                  <label
                    htmlFor="new-legal-name"
                    className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200"
                  >
                    Razón social (opcional)
                  </label>
                  <input
                    id="new-legal-name"
                    type="text"
                    value={newLegalName}
                    onChange={(e) => setNewLegalName(e.target.value)}
                    placeholder="Si queda vacía usa el nombre comercial"
                    className="field-input"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="new-owner-name"
                    className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200"
                  >
                    Nombre del Dueño titular *
                  </label>
                  <input
                    id="new-owner-name"
                    type="text"
                    required
                    value={newOwnerName}
                    onChange={(e) => setNewOwnerName(e.target.value)}
                    placeholder="Ej. Alex García"
                    className="field-input"
                  />
                </div>
                <div>
                  <label
                    htmlFor="new-owner-email"
                    className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200"
                  >
                    Correo de acceso del Dueño *
                  </label>
                  <input
                    id="new-owner-email"
                    type="email"
                    required
                    value={newOwnerEmail}
                    onChange={(e) => setNewOwnerEmail(e.target.value)}
                    placeholder="dueno@adonai.com"
                    className="field-input"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="new-owner-password"
                    className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200"
                  >
                    Contraseña inicial (mín. 6 caracteres) *
                  </label>
                  <div className="relative">
                    <input
                      id="new-owner-password"
                      type={showNewPassword ? "text" : "password"}
                      required
                      minLength={6}
                      value={newOwnerPassword}
                      onChange={(e) => setNewOwnerPassword(e.target.value)}
                      placeholder="Contraseña segura"
                      className="field-input pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((prev) => !prev)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    >
                      {showNewPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>
                <div>
                  <label
                    htmlFor="new-owner-pin"
                    className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200"
                  >
                    PIN de mostrador (4 dígitos) *
                  </label>
                  <input
                    id="new-owner-pin"
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    required
                    value={newOwnerPin}
                    onChange={(e) =>
                      setNewOwnerPin(
                        e.target.value.replace(/\D/g, "").slice(0, 4),
                      )
                    }
                    placeholder="••••"
                    className="field-input font-mono tracking-[0.35em]"
                  />
                </div>
              </div>

              <div className="cc-panel-inset grid gap-4 rounded-xl p-3.5 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="new-ws-name"
                    className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300"
                  >
                    Nombre de estación inicial
                  </label>
                  <input
                    id="new-ws-name"
                    type="text"
                    value={newWorkstationName}
                    onChange={(e) => setNewWorkstationName(e.target.value)}
                    className="field-input text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="new-cash-name"
                    className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300"
                  >
                    Nombre de Caja 1 inicial
                  </label>
                  <input
                    id="new-cash-name"
                    type="text"
                    value={newCashBoxName}
                    onChange={(e) => setNewCashBoxName(e.target.value)}
                    className="field-input text-sm"
                  />
                </div>
              </div>

              <label className="cc-panel-inset flex cursor-pointer items-start gap-3 rounded-xl p-3.5 transition hover:border-blue-300 dark:hover:border-blue-500/40">
                <input
                  type="checkbox"
                  checked={newSeedCommissions}
                  onChange={(e) => setNewSeedCommissions(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 dark:border-slate-600"
                />
                <span className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  <strong className="block font-semibold text-slate-900 dark:text-white">
                    Precargar tarifario base de comisiones (20 depósitos y 20
                    retiros)
                  </strong>
                  Carga automáticamente los rangos comerciales estándar (de $1 a
                  $40,000) editables luego desde el módulo Comisiones.
                </span>
              </label>
            </form>
          )}
        </ModalShell>
      )}

      {/* Modal: Editar negocio / Restablecer acceso del Dueño titular */}
      {editingBusiness && (
        <ModalShell
          title="Editar negocio y acceso del dueño"
          description={editingBusiness.commercialName}
          icon={KeyRound}
          headerTone="violet"
          maxWidth="md"
          onClose={() => {
            if (!isSavingEdit) setEditingBusiness(null);
          }}
          footer={
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingBusiness(null)}
                disabled={isSavingEdit}
                className="btn-secondary"
              >
                Cancelar
              </button>
              <button
                type="submit"
                form="edit-business-form"
                disabled={isSavingEdit}
                className="btn-primary inline-flex items-center gap-2"
              >
                {isSavingEdit ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Guardando...
                  </>
                ) : (
                  "Guardar cambios"
                )}
              </button>
            </div>
          }
        >
          <form
            id="edit-business-form"
            onSubmit={handleSaveEdit}
            className="space-y-4"
          >
            {editError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:border-red-500/35 dark:bg-red-500/10 dark:text-red-300"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{editError}</span>
              </div>
            )}

            <div>
              <label
                htmlFor="edit-commercial-name"
                className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                Nombre comercial
              </label>
              <input
                id="edit-commercial-name"
                type="text"
                required
                value={editCommercialName}
                onChange={(e) => setEditCommercialName(e.target.value)}
                className="field-input"
              />
            </div>

            <div>
              <label
                htmlFor="edit-owner-name"
                className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                Nombre del Dueño titular
              </label>
              <input
                id="edit-owner-name"
                type="text"
                required
                value={editOwnerName}
                onChange={(e) => setEditOwnerName(e.target.value)}
                className="field-input"
              />
            </div>

            <div>
              <label
                htmlFor="edit-owner-email"
                className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                Correo de acceso web
              </label>
              <input
                id="edit-owner-email"
                type="email"
                required
                value={editOwnerEmail}
                onChange={(e) => setEditOwnerEmail(e.target.value)}
                className="field-input"
              />
            </div>

            <div className="cc-panel-inset space-y-3 rounded-xl p-3.5">
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Restablecer credenciales (deja en blanco si no deseas
                cambiarlas)
              </p>

              <div>
                <label
                  htmlFor="edit-owner-password"
                  className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400"
                >
                  Nueva contraseña (mín. 6 caracteres)
                </label>
                <div className="relative">
                  <input
                    id="edit-owner-password"
                    type={showEditPassword ? "text" : "password"}
                    value={editOwnerPassword}
                    onChange={(e) => setEditOwnerPassword(e.target.value)}
                    placeholder="Sin cambio"
                    className="field-input pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowEditPassword((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    {showEditPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="edit-owner-pin"
                  className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400"
                >
                  Nuevo PIN de mostrador (4 dígitos)
                </label>
                <input
                  id="edit-owner-pin"
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  value={editOwnerPin}
                  onChange={(e) =>
                    setEditOwnerPin(
                      e.target.value.replace(/\D/g, "").slice(0, 4),
                    )
                  }
                  placeholder="Sin cambio"
                  className="field-input font-mono tracking-[0.35em]"
                />
              </div>
            </div>
          </form>
        </ModalShell>
      )}

      {/* Modal: Confirmar suspensión / reactivación */}
      {statusTarget && (
        <ModalShell
          title={
            statusTarget.status === "active"
              ? "Suspender negocio"
              : "Reactivar negocio"
          }
          description={statusTarget.commercialName}
          icon={AlertTriangle}
          headerTone={statusTarget.status === "active" ? "amber" : "mint"}
          maxWidth="sm"
          onClose={() => {
            if (!isUpdatingStatus) setStatusTarget(null);
          }}
          footer={
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setStatusTarget(null)}
                disabled={isUpdatingStatus}
                className="btn-secondary"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmStatusToggle()}
                disabled={isUpdatingStatus}
                className="btn-primary inline-flex items-center gap-2"
              >
                {isUpdatingStatus ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Aplicando...
                  </>
                ) : statusTarget.status === "active" ? (
                  "Sí, suspender"
                ) : (
                  "Sí, reactivar"
                )}
              </button>
            </div>
          }
        >
          <div className="cc-panel-inset rounded-xl p-4 text-sm text-slate-600 dark:text-slate-300">
            {statusTarget.status === "active" ? (
              <>
                Al suspender{" "}
                <strong className="text-slate-900 dark:text-white">
                  {statusTarget.commercialName}
                </strong>
                , el dueño titular y sus co-dueños no podrán iniciar sesión ni
                operar hasta que lo reactives. Ningún dato histórico se borra.
              </>
            ) : (
              <>
                Al reactivar{" "}
                <strong className="text-slate-900 dark:text-white">
                  {statusTarget.commercialName}
                </strong>
                , el dueño titular ({statusTarget.ownerEmail}) podrá iniciar
                sesión nuevamente de inmediato.
              </>
            )}
          </div>
        </ModalShell>
      )}
    </div>
  );
}
