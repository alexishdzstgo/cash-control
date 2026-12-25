"use client";

import type React from "react";
import { useState } from "react";
import { IconBadge, SurfaceCard } from "@/components/system";
import { AlertCircle, Lock, ShieldCheck } from "@/components/system/icons";
import { v2Client } from "@/lib/api-v2/client";
import type { OwnerSessionInfo } from "@/lib/api-v2/types";

interface OwnerLoginFormProps {
  onLoginSuccess: (session: OwnerSessionInfo) => void;
}

export function OwnerLoginForm({ onLoginSuccess }: OwnerLoginFormProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError(null);

    try {
      const res = await v2Client.loginOwner({
        email: email.trim(),
        password,
      });

      if (!res.ok) {
        setError(res.message);
        return;
      }

      onLoginSuccess({
        ownerUserId: res.data.ownerUserId,
        email: res.data.email,
        businessId: res.data.business.id,
        business: res.data.business,
        defaultWorkstation: res.data.defaultWorkstation,
      });
    } catch (_err) {
      setError("Error de conexión con el servidor.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <SurfaceCard
      title="Acceso al negocio"
      subtitle="Inicia sesión con tu cuenta de Dueño o Co-Dueño"
      icon={ShieldCheck}
      iconTone="blue"
      className="mx-auto max-w-md"
    >
      <div className="cc-panel-inset rounded-xl p-3.5 text-xs text-slate-600 dark:text-slate-300">
        <p className="font-semibold text-slate-900 dark:text-white">
          Sesión de estación requerida
        </p>
        <p className="mt-1">
          Inicia sesión para habilitar esta terminal y permitir el acceso por
          PIN a los cajeros del turno.
        </p>
      </div>

      {error && (
        <div className="cc-panel-inset mt-4 flex items-center gap-2.5 rounded-xl border-rose-200 p-3 text-xs font-medium text-rose-700 dark:border-rose-500/40 dark:text-rose-300">
          <IconBadge icon={AlertCircle} tone="rose" size="xs" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="mt-5 space-y-4">
        <div>
          <label
            htmlFor="owner-email-input"
            className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300"
          >
            Correo del Dueño
          </label>
          <input
            id="owner-email-input"
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="dueno@negocio.com"
            className="field-input w-full rounded-xl px-3.5 py-2.5 text-sm"
          />
        </div>

        <div>
          <label
            htmlFor="owner-pass-input"
            className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300"
          >
            Contraseña
          </label>
          <input
            id="owner-pass-input"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            className="field-input w-full rounded-xl px-3.5 py-2.5 text-sm"
          />
        </div>

        <button
          type="submit"
          disabled={isLoading}
          className="btn-primary mt-2 w-full rounded-xl px-4 py-3 text-sm font-semibold disabled:opacity-50"
        >
          {isLoading ? (
            "Validando credenciales..."
          ) : (
            <>
              <Lock className="h-4 w-4" />
              Iniciar sesión
            </>
          )}
        </button>
      </form>
    </SurfaceCard>
  );
}
