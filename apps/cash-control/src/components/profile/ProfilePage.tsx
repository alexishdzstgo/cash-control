"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useMockSession } from "@/components/session/MockSessionContext";
import { ModalSection, ModalShell } from "@/components/shared/ModalShell";
import { PageHeader } from "@/components/shared/PageHeader";
import { SuccessDialog } from "@/components/shared/SuccessDialog";
import { UserAvatar } from "@/components/shared/UserAvatar";
import { IconBadge, SurfaceCard } from "@/components/system";
import type { SystemIcon, SystemTone } from "@/components/system/IconBadge";
import {
  AlertTriangle,
  Check,
  Clock3,
  Database,
  KeyRound,
  Lock,
  Mail,
  Pencil,
  Settings2,
  ShieldCheck,
  UserRound,
} from "@/components/system/icons";
import { v2Client } from "@/lib/api-v2/client";
import type { BusinessMemberItem, OwnerSessionInfo } from "@/lib/api-v2/types";
import { areSameAvatar, generateAvatarOptions } from "@/lib/avatar";
import { getUserRoleLabel } from "@/lib/users";
import type { ProfilePreferences } from "@/types/profile";
import type { UserAccount, UserAvatar as UserAvatarModel } from "@/types/user";
import { initialProfilePreferences } from "./profileMockData";

const PROFILE_PREFS_STORAGE_PREFIX = "cash_control_profile_prefs_";

type CredentialsForm = {
  currentPassword: string;
  newEmail: string;
  newPassword: string;
  confirmPassword: string;
  newPin: string;
};

const emptyCredentialsForm: CredentialsForm = {
  currentPassword: "",
  newEmail: "",
  newPassword: "",
  confirmPassword: "",
  newPin: "",
};

const pendingAuthItems = [
  "Autenticación en dos pasos",
  "Sesiones activas",
  "Dispositivos autorizados",
] as const;

export function ProfilePage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    authenticatedUser,
    getActiveParticipation,
    getUserAvatar,
    isCurrentUserResponsible,
    updateUserAvatar,
  } = useMockSession();
  const chooseAvatarButtonRef = useRef<HTMLButtonElement>(null);
  const [ownerWebSession, setOwnerWebSession] =
    useState<OwnerSessionInfo | null>(null);
  const [memberRecord, setMemberRecord] = useState<BusinessMemberItem | null>(
    null,
  );
  const [isPasswordFormOpen, setIsPasswordFormOpen] = useState(false);
  const [credentialsForm, setCredentialsForm] =
    useState<CredentialsForm>(emptyCredentialsForm);
  const [credentialsError, setCredentialsError] = useState<string | null>(null);
  const [isSavingCredentials, setIsSavingCredentials] = useState(false);
  const [preferences, setPreferences] = useState<ProfilePreferences>(
    initialProfilePreferences,
  );
  const [preferencesDraft, setPreferencesDraft] = useState<ProfilePreferences>(
    initialProfilePreferences,
  );
  const [isEditingPreferences, setIsEditingPreferences] = useState(false);
  const [isAvatarDialogOpen, setIsAvatarDialogOpen] = useState(false);
  const [avatarDraft, setAvatarDraft] = useState<UserAvatarModel>({
    type: "initials",
  });
  const [successTitle, setSuccessTitle] = useState<string>("Acción registrada");
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      v2Client.getOwnerSession(),
      v2Client.getBusinessMembers(),
    ]).then(([sessionRes, membersRes]) => {
      if (cancelled) return;
      if (sessionRes.ok && sessionRes.data) {
        setOwnerWebSession(sessionRes.data);
      }
      if (
        membersRes.ok &&
        Array.isArray(membersRes.data) &&
        authenticatedUser
      ) {
        const matched = membersRes.data.find(
          (m: BusinessMemberItem) => m.id === authenticatedUser.userId,
        );
        setMemberRecord(matched ?? null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [authenticatedUser]);

  useEffect(() => {
    if (!authenticatedUser || typeof window === "undefined") return;
    try {
      const saved = window.localStorage.getItem(
        `${PROFILE_PREFS_STORAGE_PREFIX}${authenticatedUser.userId}`,
      );
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<ProfilePreferences>;
        setPreferences((current) => ({ ...current, ...parsed }));
      }
    } catch {
      // Ignorar preferencia local mal formada
    }
  }, [authenticatedUser]);

  useEffect(() => {
    if (!authenticatedUser) {
      router.replace("/workstation");
    }
  }, [authenticatedUser, router]);

  useEffect(() => {
    const section = searchParams.get("section");
    if (section === "security") {
      setIsPasswordFormOpen(true);
    }
    if (section === "preferences") {
      setPreferencesDraft(preferences);
      setIsEditingPreferences(true);
    }
  }, [searchParams, preferences]);

  if (!authenticatedUser) {
    return null;
  }

  const profile = buildProfileView(
    authenticatedUser,
    memberRecord,
    ownerWebSession?.email,
  );
  const authenticatedUserId = authenticatedUser.userId;
  const activeParticipation = getActiveParticipation(authenticatedUser.userId);
  const isResponsible = isCurrentUserResponsible();
  const currentAvatar = getUserAvatar(authenticatedUserId);
  const avatarOptions = generateAvatarOptions({
    userId: authenticatedUserId,
  });

  function openAvatarDialog() {
    setAvatarDraft(currentAvatar ?? { type: "initials" });
    setIsAvatarDialogOpen(true);
  }

  function closeAvatarDialog() {
    setIsAvatarDialogOpen(false);
    chooseAvatarButtonRef.current?.focus();
  }

  function saveAvatar() {
    updateUserAvatar(authenticatedUserId, avatarDraft);
    setIsAvatarDialogOpen(false);
    chooseAvatarButtonRef.current?.focus();
    setSuccessTitle("Avatar actualizado correctamente.");
    setSuccessMessage(
      "Este cambio se conservará permanentemente cuando el sistema esté conectado a la base de datos.",
    );
  }

  const canEditWebCredentials = Boolean(
    ownerWebSession &&
      authenticatedUser.systemRole === "owner" &&
      (!ownerWebSession.memberId ||
        ownerWebSession.memberId === authenticatedUser.userId),
  );

  async function saveCredentials() {
    setCredentialsError(null);
    const { currentPassword, newEmail, newPassword, confirmPassword, newPin } =
      credentialsForm;

    if (!currentPassword) {
      setCredentialsError(
        "Ingresa tu contraseña actual para confirmar los cambios.",
      );
      return;
    }

    const trimmedEmail = newEmail.trim();
    const emailChanged =
      trimmedEmail !== "" &&
      trimmedEmail.toLowerCase() !==
        (ownerWebSession?.email ?? "").toLowerCase();
    const trimmedPin = newPin.trim();

    if (!emailChanged && !newPassword && !trimmedPin) {
      setCredentialsError(
        "Ingresa un nuevo correo, una nueva contraseña o un nuevo PIN de 4 dígitos.",
      );
      return;
    }

    if (newPassword && newPassword.length < 6) {
      setCredentialsError(
        "La nueva contraseña debe tener al menos 6 caracteres.",
      );
      return;
    }

    if (newPassword && newPassword !== confirmPassword) {
      setCredentialsError("La confirmación de contraseña no coincide.");
      return;
    }

    if (trimmedPin && !/^\d{4}$/.test(trimmedPin)) {
      setCredentialsError("El PIN debe tener exactamente 4 dígitos numéricos.");
      return;
    }

    setIsSavingCredentials(true);
    try {
      const res = await v2Client.updateOwnCredentials({
        currentPassword,
        newEmail: emailChanged ? trimmedEmail : undefined,
        newPassword: newPassword || undefined,
        newPin: trimmedPin || undefined,
      });

      if (!res.ok) {
        setCredentialsError(
          res.message || "No se pudieron actualizar tus credenciales.",
        );
        return;
      }

      if (res.data.email) {
        setOwnerWebSession((prev) =>
          prev ? { ...prev, email: res.data.email } : prev,
        );
      }

      setCredentialsForm(emptyCredentialsForm);
      setIsPasswordFormOpen(false);
      setSuccessTitle("Credenciales actualizadas");
      setSuccessMessage(
        "Tus datos de acceso se guardaron de forma segura en la base de datos.",
      );
    } catch (err) {
      setCredentialsError(
        err instanceof Error
          ? err.message
          : "Error inesperado al guardar credenciales.",
      );
    } finally {
      setIsSavingCredentials(false);
    }
  }

  function savePreferences() {
    setPreferences(preferencesDraft);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(
          `${PROFILE_PREFS_STORAGE_PREFIX}${authenticatedUserId}`,
          JSON.stringify(preferencesDraft),
        );
      } catch {
        // Ignorar cuota de almacenamiento local
      }
    }
    setIsEditingPreferences(false);
    setSuccessTitle("Preferencias guardadas");
    setSuccessMessage(
      "Tus preferencias personales se guardaron correctamente.",
    );
  }

  return (
    <>
      <PageHeader
        title="Mi perfil"
        description="Consulta la información de tu cuenta y personaliza tus preferencias."
      />

      <div className="grid gap-6 xl:grid-cols-2">
        <div className="space-y-6">
          <ProfileCard
            title="Información personal"
            description="Datos visibles de la cuenta autenticada."
            icon={UserRound}
            iconTone="blue"
            action={
              <button
                ref={chooseAvatarButtonRef}
                type="button"
                className="btn-secondary"
                onClick={openAvatarDialog}
              >
                <Pencil className="h-4 w-4" />
                Elegir avatar
              </button>
            }
          >
            <div className="flex items-start gap-4">
              <UserAvatar
                name={profile.displayName}
                avatar={currentAvatar}
                size="lg"
              />
              <div className="min-w-0">
                <h2 className="text-lg font-bold text-slate-950 dark:text-white">
                  {profile.displayName}
                </h2>
                <p className="font-mono text-sm text-slate-500 dark:text-slate-400">
                  {profile.username}
                </p>
              </div>
            </div>
            <ProfileRows
              rows={[
                ["Rol", getUserRoleLabel(profile.systemRole)],
                ["Estado", profile.statusLabel],
                ["Fecha de alta", profile.createdAtLabel],
              ]}
            />
          </ProfileCard>

          <ProfileCard
            title="Estado"
            description="Información derivada de la participación actual."
            icon={ShieldCheck}
            iconTone="mint"
          >
            <ProfileRows
              rows={[
                ["Participación", activeParticipation ? "Activa" : "Inactiva"],
                ["Responsable actual", isResponsible ? "Sí" : "No"],
                ["Turno", activeParticipation ? "Turno actual" : "Sin turno"],
              ]}
            />
          </ProfileCard>

          <ProfileCard
            title="Actividad"
            description="Estado de actividad disponible en la sesión actual."
            icon={Clock3}
            iconTone="violet"
          >
            {activeParticipation ? (
              <div className="cc-panel-inset rounded-xl px-3.5 py-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                  <Clock3 className="h-4 w-4 text-blue-600 dark:text-sky-400" />
                  Participación iniciada
                </div>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  Inicio registrado a las {activeParticipation.startedAt}.
                </p>
              </div>
            ) : (
              <p className="cc-panel-inset rounded-xl border-dashed px-3.5 py-3 text-sm text-slate-500 dark:text-slate-400">
                Sin participación activa en este momento.
              </p>
            )}
          </ProfileCard>
        </div>

        <div className="space-y-6">
          <ProfileCard
            title="Seguridad y credenciales"
            description={
              canEditWebCredentials
                ? "Actualiza tu correo electrónico, contraseña de acceso y PIN de 4 dígitos."
                : "Los empleados de mostrador operan con PIN de 4 dígitos (gestionado por el dueño en Usuarios)."
            }
            icon={KeyRound}
            iconTone="amber"
            action={
              canEditWebCredentials ? (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    setCredentialsError(null);
                    setCredentialsForm({
                      ...emptyCredentialsForm,
                      newEmail: ownerWebSession?.email ?? "",
                    });
                    setIsPasswordFormOpen((current) => !current);
                  }}
                >
                  <KeyRound className="h-4 w-4" />
                  {isPasswordFormOpen ? "Cancelar" : "Editar credenciales"}
                </button>
              ) : undefined
            }
          >
            <ProfileRows
              rows={[
                [
                  "Correo de acceso",
                  canEditWebCredentials
                    ? (ownerWebSession?.email ?? "No asignado")
                    : "Solo acceso con PIN",
                ],
                [
                  "Contraseña",
                  canEditWebCredentials ? "••••••••" : "No aplica",
                ],
                ["PIN de estación", "4 dígitos configurados"],
              ]}
            />
            {canEditWebCredentials && isPasswordFormOpen && (
              <div className="cc-panel-inset mt-4 space-y-4 rounded-xl p-4">
                {credentialsError && (
                  <div
                    role="alert"
                    className="cc-panel-inset flex items-start gap-2.5 rounded-xl border-rose-200 px-3.5 py-2.5 text-xs font-semibold text-rose-800 dark:border-rose-500/40 dark:text-rose-300"
                  >
                    <IconBadge icon={AlertTriangle} tone="rose" size="xs" />
                    <span>{credentialsError}</span>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="profile-new-email"
                    className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-slate-700 dark:text-slate-200"
                  >
                    <Mail className="h-3.5 w-3.5 text-slate-400" />
                    <span>Correo electrónico</span>
                  </label>
                  <input
                    id="profile-new-email"
                    type="email"
                    value={credentialsForm.newEmail}
                    onChange={(e) =>
                      setCredentialsForm((current) => ({
                        ...current,
                        newEmail: e.target.value,
                      }))
                    }
                    className="field-input"
                    placeholder="correo@negocio.com"
                  />
                </div>

                <PasswordField
                  label="Nueva contraseña (opcional, mín. 6 caracteres)"
                  value={credentialsForm.newPassword}
                  onChange={(newPassword) =>
                    setCredentialsForm((current) => ({
                      ...current,
                      newPassword,
                    }))
                  }
                />
                {credentialsForm.newPassword && (
                  <PasswordField
                    label="Confirmar nueva contraseña"
                    value={credentialsForm.confirmPassword}
                    onChange={(confirmPassword) =>
                      setCredentialsForm((current) => ({
                        ...current,
                        confirmPassword,
                      }))
                    }
                  />
                )}

                <div>
                  <label
                    htmlFor="profile-new-pin"
                    className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-slate-700 dark:text-slate-200"
                  >
                    <ShieldCheck className="h-3.5 w-3.5 text-slate-400" />
                    <span>Nuevo PIN de 4 dígitos (opcional)</span>
                  </label>
                  <input
                    id="profile-new-pin"
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    value={credentialsForm.newPin}
                    onChange={(e) =>
                      setCredentialsForm((current) => ({
                        ...current,
                        newPin: e.target.value.replace(/\D/g, "").slice(0, 4),
                      }))
                    }
                    className="field-input font-mono"
                    placeholder="Déjalo vacío para conservar el actual"
                  />
                </div>

                <div className="border-t border-slate-200 pt-3 dark:border-slate-700">
                  <PasswordField
                    label="Contraseña actual (obligatoria para confirmar)"
                    value={credentialsForm.currentPassword}
                    onChange={(currentPassword) =>
                      setCredentialsForm((current) => ({
                        ...current,
                        currentPassword,
                      }))
                    }
                  />
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={isSavingCredentials}
                    onClick={() => setIsPasswordFormOpen(false)}
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={isSavingCredentials}
                    onClick={() => void saveCredentials()}
                  >
                    {isSavingCredentials ? "Guardando..." : "Guardar cambios"}
                  </button>
                </div>
              </div>
            )}
          </ProfileCard>

          <ProfileCard
            title="Preferencias"
            description="Cambios para la experiencia del usuario actual."
            icon={Settings2}
            iconTone="blue"
            action={
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  setPreferencesDraft(preferences);
                  setIsEditingPreferences(true);
                }}
              >
                <Pencil className="h-4 w-4" />
                Editar
              </button>
            }
          >
            {isEditingPreferences ? (
              <PreferencesForm
                draft={preferencesDraft}
                onChange={setPreferencesDraft}
                onSave={savePreferences}
                onCancel={() => setIsEditingPreferences(false)}
              />
            ) : (
              <ProfileRows rows={buildPreferenceRows(preferences)} />
            )}
          </ProfileCard>

          <ProfileCard
            title="Información de cuenta"
            description="Datos no editables asociados a la cuenta actual."
            icon={Database}
            iconTone="neutral"
          >
            <ProfileRows
              rows={[
                ["Cuenta creada", profile.createdAtLabel],
                ["Último acceso", profile.lastLoginLabel],
                ["Versión del sistema", "Cash-Control V2"],
                [
                  "Entorno",
                  process.env.NODE_ENV === "production"
                    ? "Producción"
                    : "Desarrollo",
                ],
                ["Rol", getUserRoleLabel(profile.systemRole)],
              ]}
            />
          </ProfileCard>

          <ProfileCard
            title="Próximamente"
            description="Funciones reservadas para autenticación avanzada."
            icon={Lock}
            iconTone="neutral"
          >
            <div className="space-y-3">
              {pendingAuthItems.map((item) => (
                <div
                  key={item}
                  className="cc-panel-inset flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5"
                >
                  <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
                    {item}
                  </span>
                  <span className="text-right text-sm text-slate-500 dark:text-slate-400">
                    Próxima versión
                  </span>
                </div>
              ))}
            </div>
          </ProfileCard>
        </div>
      </div>

      <AvatarPickerDialog
        isOpen={isAvatarDialogOpen}
        name={profile.displayName}
        currentAvatar={currentAvatar}
        selectedAvatar={avatarDraft}
        options={avatarOptions}
        onSelect={setAvatarDraft}
        onClose={closeAvatarDialog}
        onSave={saveAvatar}
      />

      <SuccessDialog
        isOpen={successMessage !== null}
        title={successTitle}
        description={successMessage ?? ""}
        onClose={() => setSuccessMessage(null)}
      />
    </>
  );
}

function AvatarPickerDialog({
  isOpen,
  name,
  currentAvatar,
  selectedAvatar,
  options,
  onSelect,
  onClose,
  onSave,
}: {
  isOpen: boolean;
  name: string;
  currentAvatar: UserAvatarModel | undefined;
  selectedAvatar: UserAvatarModel;
  options: UserAvatarModel[];
  onSelect: (avatar: UserAvatarModel) => void;
  onClose: () => void;
  onSave: () => void;
}) {
  useEffect(() => {
    if (!isOpen) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const initialsAvatar: UserAvatarModel = { type: "initials" };

  return (
    <ModalShell
      title="Elige tu avatar"
      description="Selecciona una imagen para identificar tu cuenta dentro del sistema."
      onClose={onClose}
      closeLabel="Cerrar selector de avatar"
      maxWidth="xl"
      zIndex="high"
      labelledById="avatar-dialog-title"
      footer={
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Volver
          </button>
          <button type="button" className="btn-primary" onClick={onSave}>
            Guardar avatar
          </button>
        </div>
      }
    >
      <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
        <ModalSection>
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            Vista previa
          </p>
          <div className="mt-4 flex justify-center">
            <UserAvatar
              name={name}
              avatar={selectedAvatar}
              size="xl"
              className="ring-4 ring-white dark:ring-slate-800"
            />
          </div>
          <p className="mt-4 text-center text-sm font-medium text-slate-700 dark:text-slate-300">
            {areSameAvatar(selectedAvatar, currentAvatar)
              ? "Avatar actual"
              : "Nueva selección"}
          </p>
        </ModalSection>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          <AvatarOptionButton
            label="Usar iniciales como avatar"
            name={name}
            avatar={initialsAvatar}
            selected={areSameAvatar(selectedAvatar, initialsAvatar)}
            onSelect={() => onSelect(initialsAvatar)}
          />
          {options.map((avatar, index) => (
            <AvatarOptionButton
              key={avatar.type === "generated" ? avatar.seed : "initials"}
              label={`Seleccionar avatar ${index + 1}`}
              name={name}
              avatar={avatar}
              selected={areSameAvatar(selectedAvatar, avatar)}
              onSelect={() => onSelect(avatar)}
            />
          ))}
        </div>
      </div>
    </ModalShell>
  );
}

function AvatarOptionButton({
  label,
  name,
  avatar,
  selected,
  onSelect,
}: {
  label: string;
  name: string;
  avatar: UserAvatarModel;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={selected}
      onClick={onSelect}
      className={`group rounded-xl border p-3 text-center transition focus:outline-none focus:ring-2 focus:ring-blue-500 ${
        selected
          ? "border-blue-500 bg-blue-50/80 ring-2 ring-blue-500/20 dark:border-blue-500 dark:bg-blue-500/15"
          : "cc-panel-inset hover:border-slate-300 dark:hover:border-slate-600"
      }`}
    >
      <div className="flex justify-center">
        <UserAvatar name={name} avatar={avatar} size="lg" />
      </div>
      <div className="mt-2 flex min-h-5 items-center justify-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
        {selected && (
          <Check className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400" />
        )}
        <span>{selected ? "Seleccionado" : "Elegir"}</span>
      </div>
    </button>
  );
}

function ProfileCard({
  title,
  description,
  icon,
  iconTone = "blue",
  action,
  children,
}: {
  title: string;
  description: string;
  icon?: SystemIcon;
  iconTone?: SystemTone;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <SurfaceCard
      title={title}
      subtitle={description}
      icon={icon}
      iconTone={iconTone}
      action={action}
    >
      <div className="space-y-3">{children}</div>
    </SurfaceCard>
  );
}

function ProfileRows({ rows }: { rows: Array<[string, string]> }) {
  return (
    <div className="grid gap-3">
      {rows.map(([label, value]) => (
        <div
          key={label}
          className="cc-panel-inset flex flex-col gap-1 rounded-xl px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between"
        >
          <span className="text-sm text-slate-500 dark:text-slate-400">
            {label}
          </span>
          <span className="break-words text-sm font-semibold text-slate-900 dark:text-white sm:text-right">
            {value}
          </span>
        </div>
      ))}
    </div>
  );
}

function PasswordField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block">
      <span className="mb-2 block text-sm font-semibold text-slate-700 dark:text-slate-200">
        {label}
      </span>
      <input
        type="password"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="field-input"
      />
    </label>
  );
}

function PreferencesForm({
  draft,
  onChange,
  onSave,
  onCancel,
}: {
  draft: ProfilePreferences;
  onChange: (draft: ProfilePreferences) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="cc-panel-inset space-y-4 rounded-xl p-4">
      <TextField
        label="Idioma"
        value={draft.language}
        onChange={(language) => onChange({ ...draft, language })}
      />
      <TextField
        label="Tema"
        value={draft.theme}
        onChange={(theme) => onChange({ ...draft, theme })}
      />
      <TextField
        label="Formato hora"
        value={draft.timeFormat}
        onChange={(timeFormat) => onChange({ ...draft, timeFormat })}
      />
      <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-3 dark:border-slate-700 dark:bg-slate-800/80">
        <input
          type="checkbox"
          checked={draft.animationsEnabled}
          onChange={(event) =>
            onChange({ ...draft, animationsEnabled: event.target.checked })
          }
          className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
        />
        <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">
          Animaciones activadas
        </span>
      </label>
      <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
        <button type="button" className="btn-secondary" onClick={onCancel}>
          Cancelar
        </button>
        <button type="button" className="btn-primary" onClick={onSave}>
          Guardar
        </button>
      </div>
    </div>
  );
}

function TextField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block">
      <span className="mb-2 block text-sm font-semibold text-slate-700 dark:text-slate-200">
        {label}
      </span>
      <input
        type="text"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="field-input"
      />
    </label>
  );
}

function buildPreferenceRows(
  preferences: ProfilePreferences,
): Array<[string, string]> {
  return [
    ["Idioma", preferences.language],
    ["Tema", preferences.theme],
    ["Formato hora", preferences.timeFormat],
    ["Animaciones", preferences.animationsEnabled ? "Activadas" : "Inactivas"],
  ];
}

function buildProfileView(
  authenticatedUser: {
    userId: string;
    userName: string;
    systemRole: UserAccount["systemRole"];
  },
  member: BusinessMemberItem | null,
  ownerEmail?: string,
) {
  return {
    displayName: member?.fullName ?? authenticatedUser.userName,
    username:
      ownerEmail && authenticatedUser.systemRole === "owner"
        ? ownerEmail
        : authenticatedUser.userName,
    systemRole: authenticatedUser.systemRole,
    statusLabel: member
      ? member.status === "active"
        ? "Activo"
        : "Suspendido"
      : "Activo",
    createdAtLabel: member?.createdAt
      ? formatDate(member.createdAt)
      : "Registrado en V2",
    lastLoginLabel: "Sesión activa",
  };
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Fecha no disponible";
  return new Intl.DateTimeFormat("es-MX", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}
