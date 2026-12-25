import { jsPDF } from "jspdf";
import {
  buildPrintableReceiptFields,
  getReceiptFieldVisibility,
} from "@/lib/receipt";
import type {
  ReceiptBusinessIdentity,
  ReceiptData,
  ReceiptPaperSize,
  ReceiptPreferences,
} from "@/types/receipt";

type PaperMetrics = {
  widthMm: number;
  marginMm: number;
  titleFontSize: number;
  labelFontSize: number;
  valueFontSize: number;
  smallFontSize: number;
  lineHeightMm: number;
  minHeightMm: number;
};

const PAPER_METRICS: Record<ReceiptPaperSize, PaperMetrics> = {
  "58mm": {
    widthMm: 58,
    marginMm: 4,
    titleFontSize: 10.5,
    labelFontSize: 7.5,
    valueFontSize: 9,
    smallFontSize: 7,
    lineHeightMm: 3.6,
    minHeightMm: 95,
  },
  "80mm": {
    widthMm: 80,
    marginMm: 6,
    titleFontSize: 12,
    labelFontSize: 8.5,
    valueFontSize: 10,
    smallFontSize: 8,
    lineHeightMm: 4.1,
    minHeightMm: 105,
  },
  digital: {
    widthMm: 105,
    marginMm: 10,
    titleFontSize: 13.5,
    labelFontSize: 9,
    valueFontSize: 11,
    smallFontSize: 8.5,
    lineHeightMm: 4.6,
    minHeightMm: 130,
  },
};

function sanitizeFolioForFilename(folio: string): string {
  const cleaned = folio
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || "sin-folio";
}

function renderReceiptPage(
  doc: jsPDF,
  metrics: PaperMetrics,
  data: ReceiptData,
  businessIdentity: ReceiptBusinessIdentity,
  preferences: ReceiptPreferences,
  copyIndex: number,
  totalCopies: number,
  dryRun: boolean,
): number {
  const visibility = getReceiptFieldVisibility(preferences, data.operationType);
  const fields = buildPrintableReceiptFields(data, preferences);
  const centerX = metrics.widthMm / 2;
  const contentWidth = metrics.widthMm - metrics.marginMm * 2;
  let y = metrics.marginMm + 3;

  const drawCenteredBlock = (
    text: string,
    fontSize: number,
    style: "normal" | "bold",
    gapAfter: number,
  ) => {
    doc.setFont("courier", style);
    doc.setFontSize(fontSize);
    const lines = doc.splitTextToSize(text, contentWidth) as string[];
    const step = metrics.lineHeightMm * (fontSize / metrics.valueFontSize);
    for (const line of lines) {
      if (!dryRun) {
        doc.text(line, centerX, y, { align: "center" });
      }
      y += Math.max(metrics.lineHeightMm * 0.85, step);
    }
    y += gapAfter;
  };

  const drawDivider = (gapAfter = 3) => {
    if (!dryRun) {
      doc.setDrawColor(40, 40, 40);
      doc.setLineWidth(0.2);
      doc.line(metrics.marginMm, y, metrics.widthMm - metrics.marginMm, y);
    }
    y += gapAfter;
  };

  // Encabezado
  if (visibility.showBusinessName && businessIdentity.businessName.trim()) {
    drawCenteredBlock(
      businessIdentity.businessName.trim().toUpperCase(),
      metrics.titleFontSize,
      "bold",
      1.2,
    );
  }
  if (visibility.showPhone && businessIdentity.phone?.trim()) {
    drawCenteredBlock(
      `TEL. ${businessIdentity.phone.trim().toUpperCase()}`,
      metrics.smallFontSize,
      "normal",
      0.8,
    );
  }
  if (visibility.showAddress && businessIdentity.address?.trim()) {
    drawCenteredBlock(
      businessIdentity.address.trim().toUpperCase(),
      metrics.smallFontSize,
      "normal",
      0.8,
    );
  }
  if (visibility.showHeaderMessage && preferences.headerMessage?.trim()) {
    drawCenteredBlock(
      preferences.headerMessage.trim().toUpperCase(),
      metrics.smallFontSize,
      "normal",
      1.2,
    );
  }

  y += 1.5;
  drawDivider(4.5);

  // Campos visibles
  for (const field of fields) {
    const labelLines = field.label.split("\n");
    for (const labelLine of labelLines) {
      drawCenteredBlock(labelLine, metrics.labelFontSize, "bold", 0.3);
    }
    drawCenteredBlock(field.value, metrics.valueFontSize, "normal", 1.2);

    if (field.line) {
      y += 0.8;
      drawDivider(3.8);
    } else {
      y += 2.2;
    }
  }

  // Firma
  if (visibility.showSignatureSpace) {
    y += 2;
    drawCenteredBlock("FIRMA", metrics.labelFontSize, "bold", 8.5);
    drawDivider(4);
  }

  // Mensajes de pie
  const hasFooter =
    (visibility.showFooterMessage &&
      Boolean(preferences.footerMessage?.trim())) ||
    (visibility.showClarificationMessage &&
      Boolean(preferences.clarificationMessage?.trim()));

  if (hasFooter) {
    y += 1;
    if (visibility.showFooterMessage && preferences.footerMessage?.trim()) {
      drawCenteredBlock(
        preferences.footerMessage.trim().toUpperCase(),
        metrics.smallFontSize,
        "normal",
        1.5,
      );
    }
    if (
      visibility.showClarificationMessage &&
      preferences.clarificationMessage?.trim()
    ) {
      drawCenteredBlock(
        preferences.clarificationMessage.trim().toUpperCase(),
        metrics.smallFontSize,
        "normal",
        1.5,
      );
    }
  }

  if (totalCopies > 1) {
    y += 1.5;
    drawCenteredBlock(
      `COPIA ${copyIndex} DE ${totalCopies}`,
      metrics.smallFontSize,
      "bold",
      1,
    );
  }

  return y + metrics.marginMm + 2;
}

/**
 * Construye el PDF vectorial del ticket de retiro completamente al vuelo
 * (sin almacenar archivos ni tickets en base de datos).
 */
export function buildWithdrawalReceiptPdf({
  data,
  businessIdentity,
  preferences,
  paperSize = preferences.paperSize,
}: {
  data: ReceiptData;
  businessIdentity: ReceiptBusinessIdentity;
  preferences: ReceiptPreferences;
  paperSize?: ReceiptPaperSize;
}): { doc: jsPDF; filename: string } {
  const metrics = PAPER_METRICS[paperSize] ?? PAPER_METRICS["80mm"];
  const totalCopies = Math.min(
    5,
    Math.max(1, Math.round(preferences.copies || 1)),
  );

  // Pasada 1 (medición): calcular la altura exacta del ticket según campos visibles
  const measureDoc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: [metrics.widthMm, 300],
  });
  const measuredHeight = renderReceiptPage(
    measureDoc,
    metrics,
    data,
    businessIdentity,
    preferences,
    1,
    totalCopies,
    true,
  );
  const pageHeightMm = Math.max(metrics.minHeightMm, Math.ceil(measuredHeight));

  // Pasada 2 (renderizado definitivo): 1 página por copia configurada
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: [metrics.widthMm, pageHeightMm],
  });

  for (let copy = 1; copy <= totalCopies; copy++) {
    if (copy > 1) {
      doc.addPage([metrics.widthMm, pageHeightMm], "portrait");
    }
    renderReceiptPage(
      doc,
      metrics,
      data,
      businessIdentity,
      preferences,
      copy,
      totalCopies,
      false,
    );
  }

  const safeFolio = sanitizeFolioForFilename(data.folio);
  const filename = `ticket-retiro-${safeFolio}.pdf`;

  return { doc, filename };
}

/**
 * Genera y descarga directamente el PDF del ticket de retiro en el navegador.
 */
export function downloadWithdrawalReceiptPdf(params: {
  data: ReceiptData;
  businessIdentity: ReceiptBusinessIdentity;
  preferences: ReceiptPreferences;
  paperSize?: ReceiptPaperSize;
}): string {
  const { doc, filename } = buildWithdrawalReceiptPdf(params);
  doc.save(filename);
  return filename;
}

const PRINT_IFRAME_ID = "cc-receipt-pdf-print-frame";

/**
 * Genera el PDF vectorial al vuelo en un <iframe> oculto y abre directamente el
 * diálogo de impresión en la misma pestaña, sin salir nunca de la aplicación.
 */
export function printWithdrawalReceiptPdfInSameTab(params: {
  data: ReceiptData;
  businessIdentity: ReceiptBusinessIdentity;
  preferences: ReceiptPreferences;
  paperSize?: ReceiptPaperSize;
}): { filename: string } {
  const { doc, filename } = buildWithdrawalReceiptPdf(params);

  if (typeof window === "undefined" || typeof document === "undefined") {
    return { filename };
  }

  // Limpiar cualquier iframe previo de impresión
  const existing = document.getElementById(PRINT_IFRAME_ID);
  if (existing) {
    existing.remove();
  }

  const blob = doc.output("blob");
  const blobUrl = URL.createObjectURL(blob);

  const iframe = document.createElement("iframe");
  iframe.id = PRINT_IFRAME_ID;
  iframe.title = filename;
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.style.visibility = "hidden";

  let cleanedUp = false;
  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    window.setTimeout(() => {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
      URL.revokeObjectURL(blobUrl);
    }, 1000);
  };

  let triggered = false;
  iframe.onload = () => {
    if (triggered) return;
    triggered = true;

    window.setTimeout(() => {
      try {
        const frameWin = iframe.contentWindow;
        if (!frameWin) {
          doc.save(filename);
          cleanup();
          return;
        }
        frameWin.addEventListener("afterprint", cleanup, { once: true });
        frameWin.focus();
        frameWin.print();
      } catch {
        // Respaldo seguro si el navegador bloquea print() sobre el PDF embebido
        doc.save(filename);
        cleanup();
      }
    }, 180);
  };

  // Respaldo de limpieza tras 2 minutos si el navegador no dispara afterprint
  window.setTimeout(cleanup, 2 * 60 * 1000);

  iframe.src = blobUrl;
  document.body.appendChild(iframe);

  return { filename };
}

/**
 * Pre-abre una pestaña en blanco de forma síncrona dentro del clic del usuario
 * para evitar que el navegador la bloquee al esperar la respuesta del servidor.
 */
export function preparePdfTab(
  title = "Generando ticket PDF...",
): Window | null {
  if (typeof window === "undefined") return null;
  const tab = window.open("", "_blank");
  if (!tab) return null;
  try {
    tab.document.open();
    tab.document.write(
      `<!doctype html><html lang="es"><head><meta charset="utf-8"/><title>${title}</title>` +
        `<style>body{margin:0;height:100vh;display:flex;align-items:center;justify-content:center;font-family:system-ui,-apple-system,sans-serif;background:#0f172a;color:#e2e8f0;}` +
        `.box{text-align:center;padding:24px 32px;border-radius:16px;background:#1e293b;border:1px solid #334155;}` +
        `.sub{margin-top:8px;font-size:13px;color:#94a3b8;}</style></head>` +
        `<body><div class="box"><strong>${title}</strong><div class="sub">Confirmando operación y preparando documento para impresión...</div></div></body></html>`,
    );
    tab.document.close();
  } catch {
    // Ignorar si el navegador restringe acceso al documento temporal
  }
  return tab;
}

/**
 * Cierra una pestaña previamente abierta si el registro en el servidor falló.
 */
export function closePreparedPdfTab(tab: Window | null): void {
  if (!tab) return;
  try {
    if (!tab.closed) {
      tab.close();
    }
  } catch {}
}

/**
 * Genera el PDF vectorial al vuelo y lo abre en una pestaña nueva listo para imprimir.
 * Si el navegador bloquea ventanas emergentes, realiza descarga directa como respaldo.
 */
export function openWithdrawalReceiptPdfInTab(
  params: {
    data: ReceiptData;
    businessIdentity: ReceiptBusinessIdentity;
    preferences: ReceiptPreferences;
    paperSize?: ReceiptPaperSize;
  },
  preparedTab?: Window | null,
): { openedInTab: boolean; filename: string } {
  const { doc, filename } = buildWithdrawalReceiptPdf(params);
  const blob = doc.output("blob");
  const blobUrl = URL.createObjectURL(blob);

  // Liberar la URL temporal tras unos minutos para evitar fugas de memoria
  if (typeof window !== "undefined") {
    window.setTimeout(
      () => {
        URL.revokeObjectURL(blobUrl);
      },
      5 * 60 * 1000,
    );
  }

  if (preparedTab && !preparedTab.closed) {
    try {
      preparedTab.location.replace(blobUrl);
      preparedTab.focus();
      return { openedInTab: true, filename };
    } catch {
      // Continuar al fallback
    }
  }

  if (typeof window !== "undefined") {
    const newTab = window.open(blobUrl, "_blank");
    if (newTab) {
      newTab.focus();
      return { openedInTab: true, filename };
    }
  }

  // Fallback seguro si el bloqueador de pop-ups impidió abrir la pestaña
  doc.save(filename);
  return { openedInTab: false, filename };
}
