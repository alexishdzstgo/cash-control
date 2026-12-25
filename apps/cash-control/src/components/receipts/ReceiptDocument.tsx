import {
  buildPrintableReceiptFields,
  getReceiptFieldVisibility,
  type PrintableReceiptField,
} from "@/lib/receipt";
import type {
  ReceiptBusinessIdentity,
  ReceiptData,
  ReceiptPaperSize,
  ReceiptPreferences,
} from "@/types/receipt";

type ReceiptDocumentProps = {
  data: ReceiptData;
  businessIdentity: ReceiptBusinessIdentity;
  preferences: ReceiptPreferences;
  paperSize?: ReceiptPaperSize;
  copyLabel?: string;
};

export function ReceiptDocument({
  data,
  businessIdentity,
  preferences,
  paperSize = preferences.paperSize,
  copyLabel,
}: ReceiptDocumentProps) {
  const visibility = getReceiptFieldVisibility(preferences, data.operationType);
  const fields = buildPrintableReceiptFields(data, preferences);

  return (
    <article
      className={`receipt-document receipt-paper-${paperSize} bg-white text-black`}
    >
      <header className="space-y-2 text-center">
        {visibility.showBusinessName && businessIdentity.businessName && (
          <h1 className="text-base font-bold uppercase leading-tight tracking-normal">
            {businessIdentity.businessName}
          </h1>
        )}
        {visibility.showPhone && businessIdentity.phone && (
          <p className="text-xs uppercase">TEL. {businessIdentity.phone}</p>
        )}
        {visibility.showAddress && businessIdentity.address && (
          <p className="text-xs uppercase">{businessIdentity.address}</p>
        )}
        {visibility.showHeaderMessage && preferences.headerMessage && (
          <p className="text-xs uppercase">{preferences.headerMessage}</p>
        )}
      </header>

      <section className="mt-6 space-y-5">
        {fields.map((field) => (
          <ReceiptField
            key={field.label}
            label={field.label}
            value={field.value}
            line={field.line}
          />
        ))}
      </section>

      {visibility.showSignatureSpace && (
        <section className="mt-7 text-center">
          <p className="whitespace-pre-line text-xs font-bold uppercase leading-snug">
            FIRMA
          </p>
          <div className="mx-auto mt-7 w-full border-t border-black" />
        </section>
      )}

      {(visibility.showFooterMessage ||
        visibility.showClarificationMessage) && (
        <footer className="mt-6 space-y-2 text-center text-xs uppercase">
          {visibility.showFooterMessage && preferences.footerMessage && (
            <p>{preferences.footerMessage}</p>
          )}
          {visibility.showClarificationMessage &&
            preferences.clarificationMessage && (
              <p>{preferences.clarificationMessage}</p>
            )}
        </footer>
      )}

      {copyLabel && (
        <p className="mt-5 text-center text-[11px] font-bold uppercase">
          {copyLabel}
        </p>
      )}
    </article>
  );
}

function ReceiptField({ label, value, line = false }: PrintableReceiptField) {
  return (
    <div className="text-center">
      <p className="whitespace-pre-line text-xs font-bold uppercase leading-snug">
        {label}
      </p>
      {value && (
        <p className="mt-2 break-words text-sm leading-snug">{value}</p>
      )}
      {line && <div className="mx-auto mt-3 w-full border-t border-black" />}
    </div>
  );
}
