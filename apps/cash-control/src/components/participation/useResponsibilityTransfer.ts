"use client";

import { useCallback, useState } from "react";
import type { TransferSummary } from "@/lib/transferSummary";

export interface TargetTransferUser {
  userId: string;
  userName: string;
}

export interface TransferSuccessPayload {
  newResponsible: TargetTransferUser;
  endedOwnParticipation: boolean;
}

export interface UseResponsibilityTransferReturn {
  transferSummary: TransferSummary | null;
  showTransferModal: boolean;
  selectedTransferUser: TargetTransferUser | null;
  transferPin: string;
  transferError: string;
  endMyParticipation: boolean;
  isEnding: boolean;
  openTransfer: (userId?: string) => void;
  closeTransfer: () => void;
  selectUser: (user: TargetTransferUser) => void;
  clearSelectedUser: () => void;
  handlePinChange: (pin: string) => void;
  handleEndMyParticipationChange: (checked: boolean) => void;
  handleTransferConfirm: () => Promise<void>;
}

export function useResponsibilityTransfer(
  eligibleUsers: TargetTransferUser[] = [],
  refreshParticipants: () => Promise<void> = async () => {},
  onSuccess?: (payload: TransferSuccessPayload) => void | Promise<void>,
): UseResponsibilityTransferReturn {
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [selectedTransferUser, setSelectedTransferUser] =
    useState<TargetTransferUser | null>(null);
  const [transferPin, setTransferPin] = useState("");
  const [transferError, setTransferError] = useState("");
  const [endMyParticipation, setEndMyParticipation] = useState(false);
  const [isEnding, setIsEnding] = useState(false);

  const openTransfer = useCallback(
    (userId?: string) => {
      if (userId) {
        const found = eligibleUsers.find((u) => u.userId === userId);
        if (found) {
          setSelectedTransferUser(found);
        } else {
          setSelectedTransferUser(null);
        }
      } else if (eligibleUsers.length === 1) {
        setSelectedTransferUser(eligibleUsers[0]);
      } else {
        setSelectedTransferUser(null);
      }

      setTransferPin("");
      setTransferError("");
      setEndMyParticipation(false);
      setShowTransferModal(true);
    },
    [eligibleUsers],
  );

  const selectUser = useCallback((user: TargetTransferUser) => {
    setSelectedTransferUser(user);
    setTransferPin("");
    setTransferError("");
  }, []);

  const clearSelectedUser = useCallback(() => {
    setSelectedTransferUser(null);
    setTransferPin("");
    setTransferError("");
  }, []);

  const closeTransfer = useCallback(() => {
    if (isEnding) return;

    setShowTransferModal(false);
    setSelectedTransferUser(null);
    setTransferPin("");
    setTransferError("");
    setEndMyParticipation(false);
  }, [isEnding]);

  const handlePinChange = useCallback((pin: string) => {
    setTransferPin(pin.replace(/\D/g, "").slice(0, 4));
    setTransferError("");
  }, []);

  const handleEndMyParticipationChange = useCallback((checked: boolean) => {
    setEndMyParticipation(checked);
  }, []);

  const handleTransferConfirm = useCallback(async () => {
    if (!selectedTransferUser) {
      setTransferError("Selecciona al nuevo responsable.");
      return;
    }

    if (!/^\d{4}$/.test(transferPin)) {
      setTransferError("Ingresa un PIN de exactamente 4 dígitos.");
      return;
    }

    setIsEnding(true);
    setTransferError("");

    try {
      const response = await fetch(
        "/api/v2/workstation/transfer-responsibility",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            newResponsibleMemberId: selectedTransferUser.userId,
            receiverPin: transferPin,
            endPreviousParticipation: endMyParticipation,
          }),
        },
      );

      const result = await response.json();

      if (!response.ok || !result.ok) {
        setTransferError(
          result.error ?? "No se pudo transferir la responsabilidad.",
        );
        return;
      }

      const targetUser = selectedTransferUser;
      const shouldEndOwn = endMyParticipation;

      await refreshParticipants();

      setShowTransferModal(false);
      setSelectedTransferUser(null);
      setTransferPin("");
      setTransferError("");
      setEndMyParticipation(false);

      if (onSuccess) {
        await onSuccess({
          newResponsible: targetUser,
          endedOwnParticipation: shouldEndOwn,
        });
      }
    } catch (error) {
      console.error("Error transfiriendo responsabilidad:", error);
      setTransferError("No se pudo conectar con el servidor.");
    } finally {
      setIsEnding(false);
    }
  }, [
    selectedTransferUser,
    transferPin,
    endMyParticipation,
    refreshParticipants,
    onSuccess,
  ]);

  return {
    transferSummary: null,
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
  };
}
