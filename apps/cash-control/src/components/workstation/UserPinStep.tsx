"use client";

import { useEffect, useRef, useState } from "react";
import { ModalSection } from "@/components/shared/ModalShell";
import { UserAvatar } from "@/components/shared/UserAvatar";
import type { UserAvatar as UserAvatarModel } from "@/types/user";

//const VALID_PIN = "1234";

interface UserPinStepProps {
  selectedUserId: string;
  selectedUserName: string;
  selectedUserAvatar?: UserAvatarModel;
  onBack: () => void;
  onConfirm: () => void;
  onVerifyPin?: (pin: string) => Promise<{ ok: boolean; error?: string }>;
}

export function UserPinStep({
  selectedUserId,
  selectedUserName,
  selectedUserAvatar,
  onBack,
  onConfirm,
  onVerifyPin,
}: UserPinStepProps) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const pinInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    pinInputRef.current?.focus();
  }, []);

  const handlePinChange = (value: string) => {
    if (/^\d*$/.test(value) && value.length <= 4) {
      setPin(value);
      if (error) setError(null);
    }
  };

  const handleConfirm = async () => {
    if (pin.length !== 4 || verifying) return;

    setVerifying(true);
    setError(null);

    try {
      if (onVerifyPin) {
        const v2Res = await onVerifyPin(pin);
        if (!v2Res.ok) {
          setError(v2Res.error ?? "PIN incorrecto. Intenta de nuevo.");
          return;
        }
        onConfirm();
        return;
      }

      const response = await fetch("/api/v2/workstation/verify-pin", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          memberId: selectedUserId,
          pin,
        }),
      });

      const data: {
        ok: boolean;
        valid?: boolean;
        data?: { valid?: boolean };
        error?: string;
        message?: string;
      } = await response.json();

      if (!response.ok || !data.ok) {
        setError(data.message ?? data.error ?? "No se pudo verificar el PIN.");
        return;
      }

      const isValid =
        typeof data.data?.valid === "boolean"
          ? data.data.valid
          : Boolean(data.valid);

      if (!isValid) {
        setError("PIN incorrecto. Intenta de nuevo.");
        return;
      }

      onConfirm();
    } catch (error) {
      console.error("Error verificando PIN:", error);
      setError("No se pudo verificar el PIN. Intenta de nuevo.");
    } finally {
      setVerifying(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && pin.length === 4) {
      handleConfirm();
    }
  };

  return (
    <div className="space-y-6">
      <ModalSection>
        <div className="flex items-center gap-3">
          <UserAvatar name={selectedUserName} avatar={selectedUserAvatar} />
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Usuario seleccionado
            </p>
            <p className="text-lg font-bold text-slate-900 dark:text-white">
              {selectedUserName}
            </p>
          </div>
        </div>
      </ModalSection>

      <div>
        <label
          htmlFor="user-pin"
          className="cc-form-label mb-2 block text-sm font-semibold"
        >
          Ingresa tu PIN de 4 dígitos
        </label>
        <input
          id="user-pin"
          type="password"
          inputMode="numeric"
          maxLength={4}
          ref={pinInputRef}
          value={pin}
          onChange={(e) => handlePinChange(e.target.value)}
          onKeyDown={handleKeyDown}
          aria-describedby={error ? "pin-error" : undefined}
          aria-invalid={error ? "true" : undefined}
          className={`field-input block max-w-[180px] text-center text-2xl tracking-[0.5em] ${
            error
              ? "border-rose-300 focus:border-rose-400 focus:ring-rose-500/20 dark:border-rose-500/50"
              : ""
          }`}
          placeholder="••••"
        />

        {error && (
          <p
            id="pin-error"
            className="mt-2 text-sm font-medium text-rose-600 dark:text-rose-400"
            role="alert"
          >
            {error}
          </p>
        )}
      </div>

      <div className="flex items-center justify-between gap-3 border-t border-slate-200 pt-5 dark:border-slate-700">
        <button
          type="button"
          onClick={onBack}
          className="text-sm font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
        >
          No soy {selectedUserName}
        </button>
        <div className="flex gap-3">
          <button type="button" className="btn-secondary" onClick={onBack}>
            Volver
          </button>
          <button
            type="button"
            className="btn-primary disabled:cursor-not-allowed disabled:opacity-60"
            onClick={handleConfirm}
            disabled={pin.length !== 4 || verifying}
          >
            {verifying ? "Verificando..." : "Confirmar"}
          </button>
        </div>
      </div>
    </div>
  );
}
