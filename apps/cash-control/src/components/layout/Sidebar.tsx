"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useFinancialAlerts } from "@/components/bank-alerts/FinancialAlertsContext";
import { useBusinessFunds } from "@/components/business-funds/BusinessFundsContext";
import { useMockSession } from "@/components/session/MockSessionContext";
import { Menu } from "@/components/system/icons";
import { getNavigationForRole, type NavigationItem } from "./navigationConfig";

const SIDEBAR_PINNED_STORAGE_KEY = "cash-control:sidebar-pinned";
const HOVER_ENTER_DELAY_MS = 90;
const HOVER_LEAVE_DELAY_MS = 140;

type SidebarBadge = {
  count: number;
  severity: "warning" | "critical";
};

export function Sidebar() {
  const pathname = usePathname();
  const { authenticatedUser } = useMockSession();
  const { overview } = useFinancialAlerts();
  const { operations } = useBusinessFunds();

  // Comprimido por defecto; se fija extendido solo al pulsar el botón hamburguesa
  const [pinned, setPinned] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [hasHydrated, setHasHydrated] = useState(false);

  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    try {
      setPinned(
        window.localStorage.getItem(SIDEBAR_PINNED_STORAGE_KEY) === "1",
      );
    } catch {
      // localStorage no disponible
    }
    setHasHydrated(true);

    return () => {
      if (hoverTimerRef.current) {
        clearTimeout(hoverTimerRef.current);
      }
    };
  }, []);

  function clearHoverTimer() {
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  }

  function handleMouseEnter() {
    if (pinned) return;
    clearHoverTimer();
    hoverTimerRef.current = setTimeout(() => {
      setIsHovered(true);
    }, HOVER_ENTER_DELAY_MS);
  }

  function handleMouseLeave() {
    clearHoverTimer();
    if (pinned) return;
    hoverTimerRef.current = setTimeout(() => {
      setIsHovered(false);
    }, HOVER_LEAVE_DELAY_MS);
  }

  function togglePinned() {
    clearHoverTimer();
    setPinned((previous) => {
      const next = !previous;
      setIsHovered(false);
      try {
        window.localStorage.setItem(
          SIDEBAR_PINNED_STORAGE_KEY,
          next ? "1" : "0",
        );
      } catch {
        // localStorage no disponible
      }
      return next;
    });
  }

  const isExpanded = pinned || isHovered;
  const isFloatingOverlay = isHovered && !pinned;

  const role = authenticatedUser?.systemRole ?? "employee";
  const groups = getNavigationForRole(role);

  const alertBadge: SidebarBadge | undefined =
    overview.activeAlerts > 0
      ? {
          count: overview.activeAlerts,
          severity: overview.alerts.some(
            (alert) => alert.severity === "critical",
          )
            ? "critical"
            : "warning",
        }
      : undefined;

  const pendingWithdrawalsCount = useMemo(
    () =>
      operations.filter(
        (op) => op.type === "retiro" && op.status === "pendiente",
      ).length,
    [operations],
  );

  const pendingBadge: SidebarBadge | undefined =
    pendingWithdrawalsCount > 0
      ? { count: pendingWithdrawalsCount, severity: "warning" }
      : undefined;

  function getItemBadge(href?: string): SidebarBadge | undefined {
    if (href === "/bank-alerts") return alertBadge;
    if (href === "/pending-withdrawals") return pendingBadge;
    return undefined;
  }

  return (
    /* Riel de reserva en el layout: crece suavemente al fijar el menú; en hover flota encima sin mover el contenido */
    <div
      className={`cc-sidebar-rail relative h-full shrink-0 ${
        hasHydrated ? "" : "!transition-none"
      } ${pinned ? "w-[264px]" : "w-[76px]"}`}
    >
      <aside
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        className={`cc-sidebar-glass absolute inset-y-0 left-0 z-40 flex h-full flex-col overflow-hidden ${
          hasHydrated ? "" : "!transition-none"
        } ${isExpanded ? "w-[264px]" : "w-[76px]"} ${
          isFloatingOverlay ? "cc-sidebar-overlay-shadow" : ""
        }`}
      >
        {/* Cabecera con aparición suave de marca y botón hamburguesa sin saltos bruscos */}
        <div className="flex h-16 shrink-0 flex-nowrap items-center border-b border-[var(--chrome-divider)] px-[20px]">
          <div
            className={`cc-sidebar-reveal flex min-w-0 items-center overflow-hidden ${
              isExpanded
                ? "mr-2.5 max-w-[180px] flex-1 translate-x-0 opacity-100"
                : "mr-0 max-w-0 flex-none -translate-x-2 opacity-0 pointer-events-none"
            }`}
          >
            <div className="cc-brand-badge flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white">
              <span className="text-xs font-bold tracking-wider">CE</span>
            </div>

            <div className="ml-2.5 min-w-0 flex-1">
              <h2 className="truncate whitespace-nowrap text-sm font-semibold tracking-tight text-[var(--chrome-title)]">
                Control de efectivo
              </h2>
              <p className="truncate whitespace-nowrap text-[11px] font-medium text-[var(--chrome-subtitle)]">
                {role === "owner" ? "Administración" : "Mostrador"}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={togglePinned}
            aria-pressed={pinned}
            title={
              pinned
                ? "Desfijar menú (volver a modo automático)"
                : "Fijar menú extendido"
            }
            aria-label={pinned ? "Desfijar menú" : "Fijar menú extendido"}
            className={`cc-chrome-control ml-auto flex h-9 w-9 shrink-0 items-center justify-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${
              pinned ? "cc-chrome-control-pinned" : ""
            }`}
          >
            <Menu
              className={`h-[18px] w-[18px] transition-transform duration-300 ${
                pinned ? "rotate-90" : "rotate-0"
              }`}
            />
          </button>
        </div>

        {/* Navegación principal: íconos fijos en su eje vertical mientras las etiquetas se despliegan suavemente */}
        <nav className="cc-nav-scroll-mask scrollbar-hidden min-h-0 flex-1 overflow-y-auto px-2.5 py-4">
          <ul className="space-y-4">
            {groups.map((group, groupIndex) => (
              <li key={group.label ?? `group-${groupIndex}`}>
                {group.label && (
                  <div className="relative mb-1.5">
                    <p
                      className={`cc-sidebar-group-heading overflow-hidden whitespace-nowrap px-3 text-[11px] font-semibold uppercase tracking-wider text-[var(--chrome-group-label)] ${
                        isExpanded
                          ? "max-h-5 opacity-100"
                          : "max-h-0 opacity-0 pointer-events-none"
                      }`}
                    >
                      {group.label}
                    </p>
                    {groupIndex > 0 && (
                      <div
                        className={`cc-sidebar-group-heading mx-auto rounded-full bg-[var(--chrome-divider)] ${
                          isExpanded
                            ? "max-h-0 opacity-0"
                            : "my-1.5 h-px w-6 max-h-2 opacity-100"
                        }`}
                        aria-hidden="true"
                      />
                    )}
                  </div>
                )}

                <ul className="space-y-1">
                  {group.items.map((item) => (
                    <SidebarNavItem
                      key={item.href ?? item.label}
                      item={item}
                      pathname={pathname}
                      expanded={isExpanded}
                      badge={getItemBadge(item.href)}
                      onNavigate={() => {
                        if (!pinned) {
                          clearHoverTimer();
                          setIsHovered(false);
                        }
                      }}
                    />
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </nav>
      </aside>
    </div>
  );
}

function SidebarNavItem({
  item,
  pathname,
  expanded,
  badge,
  onNavigate,
}: {
  item: NavigationItem;
  pathname: string;
  expanded: boolean;
  badge?: SidebarBadge;
  onNavigate: () => void;
}) {
  const Icon = item.icon;
  const href = item.href ?? "/";
  const isActive =
    href === "/"
      ? pathname === "/"
      : pathname === href || pathname.startsWith(`${href}/`);

  return (
    <li>
      <Link
        href={href}
        onClick={onNavigate}
        aria-current={isActive ? "page" : undefined}
        /* pl-[19px] centra matemáticamente el ícono de 18px dentro del ancho de 56px cuando está comprimido: 0px de salto al expandir */
        className={`cc-nav-item relative flex min-h-[38px] items-center overflow-hidden pl-[19px] pr-3 py-2 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${
          isActive ? "cc-nav-item-active font-semibold" : ""
        }`}
      >
        {isActive && (
          <span
            className="cc-nav-active-bar absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full"
            aria-hidden="true"
          />
        )}

        <Icon className="cc-nav-icon h-[18px] w-[18px] shrink-0" />

        <span
          className={`cc-sidebar-reveal cc-nav-label min-w-0 truncate whitespace-nowrap ${
            expanded
              ? "ml-3 max-w-[170px] flex-1 translate-x-0 opacity-100"
              : "ml-0 max-w-0 flex-none -translate-x-1.5 opacity-0 pointer-events-none"
          }`}
        >
          {item.label}
        </span>

        {badge && (
          <span
            className={`shrink-0 rounded-full text-[11px] font-bold leading-none transition-opacity duration-200 ${
              badge.severity === "critical"
                ? "cc-alert-badge-critical"
                : "cc-alert-badge-warning"
            } ${
              expanded
                ? "relative ml-2 min-w-[1.375rem] px-1.5 py-0.5 text-center"
                : "absolute right-2.5 top-1 flex h-[17px] min-w-[17px] items-center justify-center px-1 text-[10px] ring-2 ring-[var(--chrome-glass-bg)]"
            }`}
            title={`${badge.count} pendientes`}
          >
            <span
              className={`cc-alert-radar-ring ${
                badge.severity === "critical" ? "bg-rose-400" : "bg-amber-300"
              }`}
              aria-hidden="true"
            />
            <span className="relative z-10">{badge.count}</span>
          </span>
        )}
      </Link>
    </li>
  );
}
