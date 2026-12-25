"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { useBusinessFunds } from "@/components/business-funds/BusinessFundsContext";
import { TransferResponsibilityModal } from "@/components/participation/TransferResponsibilityModal";
import { useResponsibilityTransfer } from "@/components/participation/useResponsibilityTransfer";
import { useMockSession } from "@/components/session/MockSessionContext";
import { useNotification } from "@/components/shared/NotificationProvider";
import { PageHeader } from "@/components/shared/PageHeader";
import { IconBadge, SurfaceCard, SystemIcons } from "@/components/system";
import type {
  Participant,
  RegisteredUser,
} from "@/components/workstation/types";
import { getShiftActivity, getShiftActivitySummary } from "@/lib/shiftActivity";
import type { ShiftParticipant, ShiftViewModel } from "@/types/shift";
import { ActiveShiftCard } from "./ActiveShiftCard";
import { AddParticipantModal } from "./AddParticipantModal";
import { RemoveParticipantDialog } from "./RemoveParticipantDialog";
import { ShiftActivitySummary } from "./ShiftActivitySummary";
import { ShiftActivityTimeline } from "./ShiftActivityTimeline";
import { useShift } from "./ShiftContext";
import { ShiftDetailsModal } from "./ShiftDetailsModal";
import { ShiftHistory } from "./ShiftHistory";
import { ShiftParticipants } from "./ShiftParticipants";

import { StartShiftModal } from "./StartShiftModal";

/**
 * Maps a systemRole from the workstation types to the shift types.
 */
const systemRoleToShiftRole = (role: string): "owner" | "employee" => {
  if (role === "owner" || role === "employee") {
    return role as "owner" | "employee";
  }
  return "employee";
};

/**
 * Transforms a context Participant (workstation/types) into a ShiftParticipant (types/shift)
 * for rendering in the shift UI.
 */
function participantToShiftParticipant(
  p: Participant,
  getUserAvatar: (userId: string) => ShiftParticipant["avatar"],
  registeredUsers: RegisteredUser[],
): ShiftParticipant {
  return {
    id: p.id,
    userId: p.userId,
    name: p.userName,
    systemRole: systemRoleToShiftRole(
      registeredUsers.find((u) => u.userId === p.userId)?.systemRole ??
        "employee",
    ),
    shiftRole:
      p.participationType === "responsible" ? "shift_responsible" : "operator",
    joinedAt: (() => {
      const now = new Date();
      const [hours, minutes] = p.startedAt.split(":").map(Number);
      now.setHours(hours, minutes, 0, 0);
      return now.toISOString();
    })(),
    status: p.status === "active" ? "active" : "left",
    avatar: getUserAvatar(p.userId),
  };
}

/**
 * Determines which registered users are available to be added as participants.
 * A user is available if they do NOT have an active participation in the context.
 */
function getAvailableUsers(
  contextParticipants: Participant[],
  registeredUsers: RegisteredUser[],
) {
  const activeUserIds = new Set(
    contextParticipants
      .filter((p) => p.status === "active")
      .map((p) => p.userId),
  );
  return registeredUsers
    .filter((u) => !activeUserIds.has(u.userId))
    .map((u) => ({
      userId: u.userId,
      name: u.userName,
      systemRole: systemRoleToShiftRole(u.systemRole),
      avatar: undefined,
    }));
}

export function ShiftsPage() {
  const router = useRouter();
  const useShiftContextPayload = useShift();
  const { showSuccess } = useNotification();
  const { currentShift, shifts, canStartShift } = useShiftContextPayload;

  const { cash, banks, operations, movements } = useBusinessFunds();
  const closedShifts = shifts
    .filter((shift) => shift.status === "closed")
    .reverse()
    .sort(
      (a, b) =>
        (b.closedAt ?? "").localeCompare(a.closedAt ?? "") ||
        b.openedAt.localeCompare(a.openedAt),
    );

  const [isStartModalOpen, setIsStartModalOpen] = useState(false);

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isRemoveDialogOpen, setIsRemoveDialogOpen] = useState(false);
  const [isDetailsModalOpen, setIsDetailsModalOpen] = useState(false);
  const [selectedParticipant, setSelectedParticipant] =
    useState<ShiftParticipant | null>(null);

  const {
    authenticatedUser,
    getUserAvatar,
    participants: contextParticipants,
    addParticipant,
    removeParticipant,
    canAddParticipant,
    canRemoveParticipant,
    isCurrentUserResponsible,
    getContextResponsibleUserId,
    lockSession,
    refreshSessionData,
    registeredUsers,
  } = useMockSession();

  // ── Context-derived values (single source of truth) ──

  const activeContextParticipants = useMemo(
    () => contextParticipants.filter((p) => p.status === "active"),
    [contextParticipants],
  );

  const eligibleTransferUsers = useMemo(
    () =>
      activeContextParticipants
        .filter((p) => p.userId !== authenticatedUser?.userId)
        .map((p) => ({
          userId: p.userId,
          userName: p.userName,
        })),
    [activeContextParticipants, authenticatedUser?.userId],
  );

  const {
    transferSummary,
    showTransferModal,
    selectedTransferUser,
    transferPin,
    transferError,
    endMyParticipation,
    isEnding,
    openTransfer,
    closeTransfer,
    selectUser,
    clearSelectedUser,
    handlePinChange,
    handleEndMyParticipationChange,
    handleTransferConfirm,
  } = useResponsibilityTransfer(
    eligibleTransferUsers,
    async () => {
      await refreshSessionData();
      await useShiftContextPayload.refreshShifts();
    },
    async ({ newResponsible, endedOwnParticipation }) => {
      if (endedOwnParticipation) {
        showSuccess(
          `Turno transferido a ${newResponsible.userName}. Tu participación ha finalizado.`,
        );
        try {
          await fetch("/api/v2/workstation/lock-session", { method: "POST" });
        } catch {}
        lockSession();
        router.push("/workstation");
      } else {
        showSuccess(
          `Turno transferido a ${newResponsible.userName}. Ahora participas como apoyo.`,
        );
      }
    },
  );

  const displayParticipants = useMemo(
    () =>
      activeContextParticipants.map((participant) =>
        participantToShiftParticipant(
          participant,
          getUserAvatar,
          registeredUsers,
        ),
      ),
    [activeContextParticipants, getUserAvatar, registeredUsers],
  );

  const contextResponsibleUserId = getContextResponsibleUserId() ?? "";

  // ── Derived available users (computed from context, no local state) ──

  const availableUsers = useMemo(
    () =>
      getAvailableUsers(contextParticipants, registeredUsers).map((user) => ({
        ...user,
        avatar: getUserAvatar(user.userId),
      })),
    [contextParticipants, getUserAvatar, registeredUsers],
  );

  // ── Derived shift for child components ──

  const derivedShift = useMemo<ShiftViewModel | null>(() => {
    if (!currentShift) return null;

    const hasOpeningSnapshot =
      currentShift.openingBalances.banks.length > 0 ||
      currentShift.openingBalances.cashPhysical > 0;

    const openingBalances = hasOpeningSnapshot
      ? currentShift.openingBalances
      : {
          cashPhysical: cash.physicalBalance,
          cashReserved: cash.reservedOperations.reduce(
            (sum, res) => sum + res.amount,
            0,
          ),
          banks: banks.map((b) => ({
            bankId: b.id,
            bankName: b.bankName,
            balance: b.realBalance,
          })),
        };

    return {
      ...currentShift,
      openingBalances,
      participants: displayParticipants,
      summary: getShiftActivitySummary(currentShift.id, operations, movements),
      activity: getShiftActivity(currentShift, operations, movements),
    };
  }, [currentShift, cash, banks, displayParticipants, operations, movements]);

  // ── Permissions (delegated to domain capabilities) ──

  // ── Handlers ──

  const handleAddParticipant = async (user: {
    userId: string;
    name: string;
    systemRole: "owner" | "employee";
  }) => {
    if (!canAddParticipant()) return;
    addParticipant(user.userId);
    await useShiftContextPayload.refreshShifts();
  };

  const handleRemoveParticipant = async (participantId: string) => {
    const participant = derivedShift?.participants.find(
      (p) => p.id === participantId,
    );
    if (!participant) return;

    if (!canRemoveParticipant(participant.userId)) return;

    const result = removeParticipant(participant.userId);
    if (!result.success) return;

    await useShiftContextPayload.refreshShifts();
    showSuccess(`Se retiró exitosamente a ${participant.name} del turno.`);
  };

  const handleTransferFromCard = (participant: ShiftParticipant) => {
    if (participant.userId !== contextResponsibleUserId) {
      setSelectedParticipant(participant);
      openTransfer(participant.userId);
    }
  };

  if (!derivedShift) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Turno actual"
          description="Consulta el turno activo y el historial de jornadas."
          className="mb-0"
        />
        <SurfaceCard
          title="No hay un turno abierto"
          subtitle="Las operaciones permanecerán bloqueadas hasta iniciar una jornada"
          icon={SystemIcons.shiftClock}
          iconTone="neutral"
        >
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Quien abra el turno asumirá automáticamente la responsabilidad
            titular de la caja.
          </p>
          {canStartShift() ? (
            <button
              type="button"
              className="btn-primary mt-4"
              onClick={() => {
                if (canStartShift()) setIsStartModalOpen(true);
              }}
            >
              <SystemIcons.shiftStart className="h-4 w-4" />
              Iniciar nuevo turno
            </button>
          ) : (
            <div className="cc-panel-inset mt-4 flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm text-slate-500 dark:text-slate-400">
              <IconBadge icon={SystemIcons.warning} tone="amber" size="xs" />
              <span>
                Ya existe un turno en curso o debes identificarte para abrir un
                turno.
              </span>
            </div>
          )}
        </SurfaceCard>
        <ShiftHistory shifts={closedShifts} />
        {isStartModalOpen && (
          <StartShiftModal
            cash={cash}
            banks={banks}
            onClose={() => setIsStartModalOpen(false)}
            onSuccess={() => {
              showSuccess(
                "Turno abierto correctamente. Ahora eres el responsable del turno.",
              );
            }}
          />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Turno actual"
        description="Consulta el turno activo, sus participantes y el historial de jornadas."
        className="mb-0"
      />

      <div className="space-y-6">
        <ActiveShiftCard
          shift={derivedShift}
          onViewDetails={() => setIsDetailsModalOpen(true)}
          onManageParticipants={() => {
            const participantsSection = document.getElementById(
              "participants-section",
            );
            participantsSection?.scrollIntoView({ behavior: "smooth" });
          }}
          onTransferResponsibility={() => {
            if (
              isCurrentUserResponsible() &&
              eligibleTransferUsers.length > 0
            ) {
              openTransfer();
            }
          }}
          canTransferResponsibility={
            isCurrentUserResponsible() && eligibleTransferUsers.length > 0
          }
        />

        <ShiftActivitySummary summary={derivedShift.summary} />

        <div
          id="participants-section"
          className="grid grid-cols-1 gap-6 lg:grid-cols-2"
        >
          <ShiftParticipants
            shift={derivedShift}
            canAddParticipants={canAddParticipant()}
            canRemoveParticipants={canAddParticipant()}
            canTransferResponsibility={isCurrentUserResponsible()}
            onAddParticipant={() => setIsAddModalOpen(true)}
            onRemoveParticipant={handleRemoveParticipant}
            onTransferResponsibility={handleTransferFromCard}
          />

          <ShiftActivityTimeline
            activities={derivedShift.activity}
            folio={derivedShift.folio}
          />
        </div>

        <ShiftHistory shifts={closedShifts} />
      </div>

      <AddParticipantModal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        availableUsers={availableUsers}
        onAdd={handleAddParticipant}
      />

      {showTransferModal && (
        <TransferResponsibilityModal
          isEnding={isEnding}
          eligibleUsers={eligibleTransferUsers}
          selectedParticipant={selectedTransferUser}
          transferSummary={transferSummary}
          transferPin={transferPin}
          transferError={transferError}
          endMyParticipation={endMyParticipation}
          onEndMyParticipationChange={handleEndMyParticipationChange}
          onSelectUser={selectUser}
          onClearSelectedUser={clearSelectedUser}
          onClose={closeTransfer}
          onPinChange={handlePinChange}
          onConfirm={handleTransferConfirm}
        />
      )}

      <RemoveParticipantDialog
        isOpen={isRemoveDialogOpen}
        onClose={() => {
          setIsRemoveDialogOpen(false);
          setSelectedParticipant(null);
        }}
        participant={selectedParticipant}
        onConfirm={() => {
          if (selectedParticipant) {
            handleRemoveParticipant(selectedParticipant.id);
          }
        }}
      />

      <ShiftDetailsModal
        isOpen={isDetailsModalOpen}
        onClose={() => setIsDetailsModalOpen(false)}
        shift={derivedShift}
      />
    </div>
  );
}
