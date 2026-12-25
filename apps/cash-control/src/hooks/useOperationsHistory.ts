"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type {
  HistoryOperation,
  HistoryTypeFilter,
  OperationStatus,
} from "@/types/operation";

const DEFAULT_PAGE_SIZE = 10;

export type HistoryShiftFilter = "current" | "todos" | string;

export function useOperationsHistory(
  operations: HistoryOperation[],
  activeShiftId?: string | null,
) {
  const [operationList, setOperationList] =
    useState<HistoryOperation[]>(operations);
  const [search, setSearch] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [statusFilter, setStatusFilter] = useState<"todos" | OperationStatus>(
    "todos",
  );
  const [typeFilter, setTypeFilter] = useState<HistoryTypeFilter>("todos");
  const [shiftFilter, setShiftFilter] = useState<HistoryShiftFilter>(
    activeShiftId ? "current" : "todos",
  );
  const hasUserSelectedShiftRef = useRef(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedOperationId, setSelectedOperationId] = useState<string | null>(
    null,
  );

  useEffect(() => {
    setOperationList(operations);
  }, [operations]);

  // Al cargar el turno abierto, iniciar por defecto en "Solo turno actual"
  // mientras el usuario no haya elegido manualmente otro filtro de turno.
  useEffect(() => {
    if (hasUserSelectedShiftRef.current) return;
    if (activeShiftId) {
      setShiftFilter("current");
    } else {
      setShiftFilter("todos");
    }
  }, [activeShiftId]);

  const filteredOperations = useMemo(() => {
    const normalizedSearch = search.toLowerCase().trim();

    const startDate = dateFrom
      ? new Date(`${dateFrom}T00:00:00`).getTime()
      : null;

    const endDate = dateTo
      ? new Date(`${dateTo}T23:59:59.999`).getTime()
      : null;

    return operationList
      .filter((operation) => {
        const operationDate = new Date(operation.createdAt).getTime();

        const matchesShift =
          shiftFilter === "todos"
            ? true
            : shiftFilter === "current"
              ? activeShiftId
                ? operation.shiftId === activeShiftId
                : true
              : operation.shiftId === shiftFilter;

        const matchesSearch =
          normalizedSearch === "" ||
          (operation.folio ?? "").toLowerCase().includes(normalizedSearch) ||
          operation.bankFolio.toLowerCase().includes(normalizedSearch) ||
          (operation.bankReference ?? "")
            .toLowerCase()
            .includes(normalizedSearch) ||
          (operation.destinationAccountLast4 ?? "")
            .toLowerCase()
            .includes(normalizedSearch) ||
          (operation.whatsappLast4 ?? "")
            .toLowerCase()
            .includes(normalizedSearch) ||
          operation.senderName.toLowerCase().includes(normalizedSearch) ||
          operation.receiverName.toLowerCase().includes(normalizedSearch) ||
          (operation.observations ?? "")
            .toLowerCase()
            .includes(normalizedSearch) ||
          operation.createdBy.toLowerCase().includes(normalizedSearch) ||
          (operation.otherMovement?.folio ?? "")
            .toLowerCase()
            .includes(normalizedSearch) ||
          (operation.otherMovement?.reference ?? "")
            .toLowerCase()
            .includes(normalizedSearch) ||
          (operation.otherMovement?.reason ?? "")
            .toLowerCase()
            .includes(normalizedSearch) ||
          (operation.otherMovement?.resourceName ?? "")
            .toLowerCase()
            .includes(normalizedSearch) ||
          (operation.administrativeMovement?.folio ?? "")
            .toLowerCase()
            .includes(normalizedSearch) ||
          (operation.administrativeMovement?.resourceName ?? "")
            .toLowerCase()
            .includes(normalizedSearch) ||
          (operation.administrativeMovement?.originResourceName ?? "")
            .toLowerCase()
            .includes(normalizedSearch) ||
          (operation.administrativeMovement?.destinationResourceName ?? "")
            .toLowerCase()
            .includes(normalizedSearch) ||
          (operation.administrativeMovement?.explanation ?? "")
            .toLowerCase()
            .includes(normalizedSearch);

        const matchesStatus =
          statusFilter === "todos" || operation.status === statusFilter;

        const matchesType =
          typeFilter === "todos"
            ? true
            : typeFilter === "otros"
              ? operation.type === "otro_cobro_tienda" ||
                operation.type === "otro_pago_tienda" ||
                operation.type === "otro_ingreso" ||
                operation.type === "otro_egreso"
              : typeFilter === "fondos"
                ? operation.type === "fondo_ingreso" ||
                  operation.type === "fondo_egreso" ||
                  operation.type === "fondo_transferencia"
                : operation.type === typeFilter;

        const matchesStartDate =
          startDate === null || operationDate >= startDate;

        const matchesEndDate = endDate === null || operationDate <= endDate;

        return (
          matchesShift &&
          matchesSearch &&
          matchesStatus &&
          matchesType &&
          matchesStartDate &&
          matchesEndDate
        );
      })
      .sort(
        (firstOperation, secondOperation) =>
          new Date(secondOperation.createdAt).getTime() -
          new Date(firstOperation.createdAt).getTime(),
      );
  }, [
    operationList,
    search,
    dateFrom,
    dateTo,
    statusFilter,
    typeFilter,
    shiftFilter,
    activeShiftId,
  ]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredOperations.length / DEFAULT_PAGE_SIZE),
  );

  const paginatedOperations = useMemo(() => {
    const startIndex = (currentPage - 1) * DEFAULT_PAGE_SIZE;
    const endIndex = startIndex + DEFAULT_PAGE_SIZE;

    return filteredOperations.slice(startIndex, endIndex);
  }, [filteredOperations, currentPage]);

  function updateSearch(value: string) {
    setSearch(value);
    setCurrentPage(1);
  }

  function updateDateFrom(value: string) {
    setDateFrom(value);
    setCurrentPage(1);
  }

  function updateDateTo(value: string) {
    setDateTo(value);
    setCurrentPage(1);
  }

  function updateStatusFilter(value: "todos" | OperationStatus) {
    setStatusFilter(value);
    setCurrentPage(1);
  }

  function updateTypeFilter(value: HistoryTypeFilter) {
    setTypeFilter(value);
    setCurrentPage(1);
  }

  function updateShiftFilter(value: HistoryShiftFilter) {
    hasUserSelectedShiftRef.current = true;
    setShiftFilter(value);
    setCurrentPage(1);
  }

  function clearFilters() {
    hasUserSelectedShiftRef.current = false;
    setSearch("");
    setDateFrom("");
    setDateTo("");
    setStatusFilter("todos");
    setTypeFilter("todos");
    setShiftFilter(activeShiftId ? "current" : "todos");
    setCurrentPage(1);
  }

  function openOperationDetails(operationId: string) {
    setSelectedOperationId(operationId);
  }

  function closeOperationDetails() {
    setSelectedOperationId(null);
  }

  return {
    search,
    dateFrom,
    dateTo,
    statusFilter,
    typeFilter,
    shiftFilter,
    currentPage,
    selectedOperationId,
    filteredOperations,
    paginatedOperations,
    totalPages,
    pageSize: DEFAULT_PAGE_SIZE,
    setCurrentPage,
    setSelectedOperationId,
    updateSearch,
    updateDateFrom,
    updateDateTo,
    updateStatusFilter,
    updateTypeFilter,
    updateShiftFilter,
    clearFilters,
    openOperationDetails,
    closeOperationDetails,
  };
}
