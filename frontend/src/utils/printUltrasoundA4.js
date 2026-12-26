/**
 * Isolated A4 Print Engine for Bethzatha Medium Clinic Ultrasound Reports.
 * Prints ONLY the clean white A4 report sheet (210mm x 297mm) with dedicated @page rules,
 * hiding all dark dashboard chrome, modals, toolbars, and navigation across Options A, B, and C.
 */

const A4_PRINT_STYLES = `
  @page {
    size: A4 portrait;
    margin: 12mm 14mm;
  }
  *, *::before, *::after {
    box-sizing: border-box !important;
  }
  html, body {
    margin: 0 !important;
    padding: 0 !important;
    background: #ffffff !important;
    color: #0f172a !important;
    font-family: Arial, Helvetica, sans-serif;
    font-size: 12.5px;
    line-height: 1.5;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }
  .us-a4-sheet {
    width: 100% !important;
    max-width: none !important;
    margin: 0 !important;
    padding: 0 !important;
    background: #ffffff !important;
    color: #0f172a !important;
    box-shadow: none !important;
    border: none !important;
    border-radius: 0 !important;
  }
  .us-a4-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 12px;
    padding-bottom: 10px;
    border-bottom: 2px solid #0284c7;
    page-break-inside: avoid;
    break-inside: avoid;
  }
  .us-a4-brand {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .us-a4-logo {
    width: 54px;
    height: 54px;
    object-fit: contain;
    border-radius: 8px;
    border: 1px solid #cbd5e1;
  }
  .us-a4-title-band {
    margin-top: 10px;
    padding: 7px 10px;
    background: #f0f9ff;
    border-left: 4px solid #0284c7;
    page-break-inside: avoid;
    break-inside: avoid;
  }
  .us-a4-patient-grid {
    margin-top: 10px;
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 5px 14px;
    padding: 8px 10px;
    border-radius: 6px;
    background: #f8fafc;
    border: 1px solid #cbd5e1;
    font-size: 11.5px;
    page-break-inside: avoid;
    break-inside: avoid;
  }
  .us-a4-section {
    margin-top: 11px;
    page-break-inside: auto;
    break-inside: auto;
  }
  .us-a4-section h4 {
    font-size: 11.5px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: #0369a1;
    margin: 0 0 5px 0;
    border-bottom: 1px solid #cbd5e1;
    padding-bottom: 3px;
    page-break-after: avoid;
    break-after: avoid;
  }
  .us-a4-finding-item {
    padding: 4px 0;
    border-bottom: 1px dashed #e2e8f0;
    page-break-inside: avoid;
    break-inside: avoid;
  }
  .us-a4-finding-item:last-child {
    border-bottom: none;
  }
  .us-a4-anatomy-block {
    margin-bottom: 8px;
    page-break-inside: avoid;
    break-inside: avoid;
  }
  .us-a4-anatomy-heading {
    font-weight: 800;
    color: #0369a1;
    font-size: 12px;
    margin-bottom: 2px;
    page-break-after: avoid;
    break-after: avoid;
  }
  .us-a4-rich-body {
    color: #0f172a;
    font-size: 12.5px;
    line-height: 1.55;
    word-break: break-word;
  }
  .us-a4-rich-body h1, .us-a4-rich-body h2, .us-a4-rich-body h3 {
    color: #0369a1;
    margin: 8px 0 4px 0;
    page-break-after: avoid;
    break-after: avoid;
  }
  .us-a4-rich-body p {
    margin: 0 0 6px 0;
  }
  .us-a4-rich-body ul, .us-a4-rich-body ol {
    margin: 4px 0 8px 18px;
    padding: 0;
  }
  .us-a4-rich-body img {
    max-width: 100%;
    height: auto;
    page-break-inside: avoid;
    break-inside: avoid;
  }
  .us-a4-rich-body table, .us-a4-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 11.5px;
    margin: 6px 0;
  }
  .us-a4-rich-body th, .us-a4-rich-body td, .us-a4-table th, .us-a4-table td {
    border: 1px solid #cbd5e1;
    padding: 5px 7px;
    text-align: left;
  }
  .us-a4-table th {
    background: #f1f5f9;
    font-weight: 700;
  }
  .us-a4-table tr, .us-a4-rich-body tr {
    page-break-inside: avoid;
    break-inside: avoid;
  }
  .us-a4-impression-box {
    padding: 8px 11px;
    border-radius: 6px;
    background: #f0f9ff;
    border: 1.5px solid #0284c7;
    border-left: 4px solid #0284c7;
    font-weight: 700;
    white-space: pre-wrap;
    page-break-inside: avoid;
    break-inside: avoid;
  }
  .us-a4-signature {
    margin-top: 18px;
    padding-top: 10px;
    border-top: 1px solid #cbd5e1;
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    gap: 14px;
    font-size: 11.5px;
    page-break-inside: avoid;
    break-inside: avoid;
  }
`;

/**
 * Print an A4 report DOM element cleanly via an isolated hidden iframe.
 * Falls back to window.print() if iframe printing is unavailable (e.g. unit test environments).
 */
export const printUltrasoundA4Element = (sheetElement, documentTitle = 'Ultrasound Report — Bethzatha Medium Clinic') => {
  if (!sheetElement || typeof document === 'undefined') {
    window.print?.();
    return;
  }

  try {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const frameDoc = iframe.contentWindow?.document;
    if (!frameDoc) {
      document.body.removeChild(iframe);
      window.print?.();
      return;
    }

    const baseHref = window.location.origin;
    frameDoc.open();
    frameDoc.write(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <base href="${baseHref}" />
    <title>${String(documentTitle).replace(/</g, '&lt;')}</title>
    <style>${A4_PRINT_STYLES}</style>
  </head>
  <body>
    ${sheetElement.outerHTML}
  </body>
</html>`);
    frameDoc.close();

    const triggerPrint = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch {
        window.print?.();
      } finally {
        setTimeout(() => {
          if (iframe.parentNode) {
            iframe.parentNode.removeChild(iframe);
          }
        }, 1200);
      }
    };

    // Give logo / embedded images a brief tick to decode inside the print iframe
    setTimeout(triggerPrint, 220);
  } catch {
    window.print?.();
  }
};
