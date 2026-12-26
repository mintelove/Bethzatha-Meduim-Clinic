/**
 * Client-side HTML sanitizer & conversion helpers for Option B (Word-Style Ultrasound Editor).
 * Preserves Microsoft Word headings, paragraphs, bold/italic/underline, lists, tables,
 * font families/sizes, colors, alignment, and safe images while stripping scripts, iframes,
 * MSO conditional comments, event handlers, and unsafe URLs.
 */

const ALLOWED_TAGS = new Set([
  'P',
  'BR',
  'DIV',
  'SPAN',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'B',
  'STRONG',
  'I',
  'EM',
  'U',
  'S',
  'STRIKE',
  'SUB',
  'SUP',
  'UL',
  'OL',
  'LI',
  'TABLE',
  'THEAD',
  'TBODY',
  'TFOOT',
  'TR',
  'TH',
  'TD',
  'COLGROUP',
  'COL',
  'BLOCKQUOTE',
  'HR',
  'FONT',
  'IMG',
]);

const STRIP_WITH_CONTENT_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'IFRAME',
  'OBJECT',
  'EMBED',
  'APPLET',
  'FORM',
  'INPUT',
  'BUTTON',
  'TEXTAREA',
  'SELECT',
  'META',
  'LINK',
  'BASE',
  'TITLE',
  'HEAD',
  'XML',
  'NOSCRIPT',
]);

const ALLOWED_CSS_PROPS = new Set([
  'color',
  'background-color',
  'font-size',
  'font-family',
  'font-weight',
  'font-style',
  'text-decoration',
  'text-align',
  'line-height',
  'margin',
  'margin-top',
  'margin-bottom',
  'margin-left',
  'margin-right',
  'padding',
  'padding-top',
  'padding-bottom',
  'padding-left',
  'padding-right',
  'border',
  'border-top',
  'border-bottom',
  'border-left',
  'border-right',
  'border-collapse',
  'border-radius',
  'width',
  'max-width',
  'height',
  'vertical-align',
  'list-style-type',
]);

const sanitizeCssValue = (prop, val) => {
  const clean = String(val || '').trim();
  if (!clean) return '';
  if (/expression\s*\(|javascript:|vbscript:|url\s*\(/i.test(clean)) return '';
  // Drop Word-specific mso-* declarations and values that could hide or lock content
  if (prop.startsWith('mso-')) return '';
  if (prop === 'color' && /^(transparent|rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0\s*\))$/i.test(clean)) {
    return '';
  }
  return clean;
};

const sanitizeStyleAttr = (rawStyle = '') => {
  const parts = [];
  String(rawStyle)
    .split(';')
    .forEach((decl) => {
      const idx = decl.indexOf(':');
      if (idx === -1) return;
      const prop = decl.slice(0, idx).trim().toLowerCase();
      if (!ALLOWED_CSS_PROPS.has(prop)) return;
      const val = sanitizeCssValue(prop, decl.slice(idx + 1));
      if (val) parts.push(`${prop}: ${val}`);
    });
  return parts.join('; ');
};

const isSafeImageSrc = (src = '') => {
  const s = String(src || '').trim();
  if (!s) return false;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-z0-9+/=\s]+$/i.test(s)) return true;
  if (/^https?:\/\//i.test(s)) return true;
  if (/^\/assets\//i.test(s)) return true;
  return false;
};

const sanitizeNode = (node, doc) => {
  if (node.nodeType === 3) {
    // Text node
    return doc.createTextNode(node.nodeValue || '');
  }
  if (node.nodeType !== 1) {
    // Strip comments (including Word <!--[if gte mso ...]> blocks) and processing instructions
    return null;
  }

  const tag = node.tagName.toUpperCase();
  if (STRIP_WITH_CONTENT_TAGS.has(tag)) {
    return null;
  }

  // Unwrap disallowed tags (like <o:p>, <section>, <article>, <w:sdt>) while keeping inner clean content
  if (!ALLOWED_TAGS.has(tag)) {
    const frag = doc.createDocumentFragment();
    Array.from(node.childNodes).forEach((child) => {
      const cleanChild = sanitizeNode(child, doc);
      if (cleanChild) frag.appendChild(cleanChild);
    });
    return frag;
  }

  const cleanEl = doc.createElement(tag.toLowerCase());

  Array.from(node.attributes || []).forEach((attr) => {
    const name = attr.name.toLowerCase();
    const val = attr.value || '';
    if (name.startsWith('on')) return;

    if (name === 'style') {
      const cleanStyle = sanitizeStyleAttr(val);
      if (cleanStyle) cleanEl.setAttribute('style', cleanStyle);
      return;
    }

    if (tag === 'IMG') {
      if (name === 'src' && isSafeImageSrc(val)) {
        cleanEl.setAttribute('src', val.trim());
      } else if (name === 'alt') {
        cleanEl.setAttribute('alt', val.slice(0, 200));
      } else if ((name === 'width' || name === 'height') && /^\d+(%|px)?$/.test(val.trim())) {
        cleanEl.setAttribute(name, val.trim());
      }
      return;
    }

    if (tag === 'TD' || tag === 'TH') {
      if ((name === 'colspan' || name === 'rowspan') && /^\d+$/.test(val.trim())) {
        cleanEl.setAttribute(name, val.trim());
      }
      return;
    }

    if (tag === 'FONT') {
      if (name === 'color' && /^[#a-zA-Z0-9(),.\s%-]+$/.test(val)) {
        cleanEl.setAttribute('color', val);
      } else if (name === 'face' && /^[a-zA-Z0-9,\s"-]+$/.test(val)) {
        cleanEl.setAttribute('face', val);
      } else if (name === 'size' && /^[1-7]$/.test(val.trim())) {
        cleanEl.setAttribute('size', val.trim());
      }
      return;
    }

    if (name === 'align' && /^(left|center|right|justify)$/i.test(val.trim())) {
      cleanEl.setAttribute('align', val.trim().toLowerCase());
    }
  });

  if (tag === 'IMG' && !cleanEl.getAttribute('src')) {
    return null;
  }

  Array.from(node.childNodes).forEach((child) => {
    const cleanChild = sanitizeNode(child, doc);
    if (cleanChild) cleanEl.appendChild(cleanChild);
  });

  return cleanEl;
};

/**
 * Sanitize rich HTML pasted from Microsoft Word or edited in contentEditable.
 * Extracts Word StartFragment/EndFragment blocks when present and parses full documents
 * cleanly without dropping content behind a synthetic wrapper node.
 */
export const sanitizeReportHtml = (rawHtml = '') => {
  if (!rawHtml || typeof rawHtml !== 'string') return '';

  let working = String(rawHtml);
  // Extract Microsoft Word / Windows clipboard fragment if present
  const fragmentMatch = working.match(/<!--StartFragment-->([\s\S]*?)<!--EndFragment-->/i);
  if (fragmentMatch && fragmentMatch[1] && fragmentMatch[1].trim()) {
    working = fragmentMatch[1];
  }

  // Pre-strip Microsoft Word conditional comments, standard comments, and Office XML tags
  const preCleaned = working
    .replace(/<!--\[if[\s\S]*?<!\[endif\]-->/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\/?[a-z]+:[a-z0-9_-]+[^>]*>/gi, '');

  if (typeof DOMParser !== 'undefined' && typeof document !== 'undefined') {
    const parser = new DOMParser();
    const parsed = parser.parseFromString(preCleaned, 'text/html');
    const body = parsed?.body;
    if (!body) return '';

    const container = document.createElement('div');
    Array.from(body.childNodes).forEach((child) => {
      const cleanChild = sanitizeNode(child, document);
      if (cleanChild) container.appendChild(cleanChild);
    });
    return container.innerHTML.trim().slice(0, 120000);
  }

  // Fallback for non-DOM environments
  return preCleaned
    .replace(/<(script|style|iframe|object|embed)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .trim()
    .slice(0, 120000);
};

export const extractPlainTextFromHtml = (html = '') => {
  if (!html || typeof html !== 'string') return '';
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|tr|blockquote)>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
};

const escapeHtml = (str = '') =>
  String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');

/**
 * Convert Option A (Standard Template) or Option C (Structured) fields into clean Word-ready HTML
 * when a clinician clicks "Import from Standard/Structured Report" inside Option B.
 */
export const convertReportFieldsToWordHtml = ({
  reportTitle = '',
  examinationType = '',
  clinicalIndication = '',
  technique = '',
  comparison = '',
  findings = '',
  structuredFindings = [],
  measurements = [],
  impression = '',
  recommendations = '',
} = {}) => {
  const parts = [];
  const heading = reportTitle?.trim() || `${(examinationType || 'ULTRASOUND').toUpperCase()} REPORT`;
  parts.push(`<h2 style="color: #0369a1; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px;">${escapeHtml(heading)}</h2>`);

  if (clinicalIndication?.trim()) {
    parts.push(`<p><strong>CLINICAL INDICATION / HISTORY:</strong><br/>${escapeHtml(clinicalIndication.trim()).replace(/\n/g, '<br/>')}</p>`);
  }
  if (technique?.trim()) {
    parts.push(`<p><strong>TECHNIQUE / PROTOCOL:</strong><br/>${escapeHtml(technique.trim()).replace(/\n/g, '<br/>')}</p>`);
  }
  if (comparison?.trim()) {
    parts.push(`<p><strong>COMPARISON:</strong> ${escapeHtml(comparison.trim())}</p>`);
  }

  const filledStruct = (structuredFindings || []).filter((s) => s.value?.trim());
  if (filledStruct.length > 0) {
    parts.push(`<h3 style="color: #0369a1;">SONOGRAPHIC FINDINGS</h3>`);
    filledStruct.forEach((s) => {
      parts.push(`<p><strong>${escapeHtml(s.title)}:</strong> ${escapeHtml(s.value.trim()).replace(/\n/g, '<br/>')}</p>`);
    });
  } else if (findings?.trim()) {
    parts.push(`<h3 style="color: #0369a1;">FINDINGS</h3>`);
    findings
      .trim()
      .split(/\n{2,}/)
      .forEach((para) => {
        const lines = para.split('\n');
        if (/^[A-Z0-9\s&/()\-]+:$/.test((lines[0] || '').trim())) {
          const head = escapeHtml(lines[0].trim());
          const body = lines.slice(1).map((l) => escapeHtml(l)).join('<br/>');
          parts.push(`<p><strong>${head}</strong>${body ? `<br/>${body}` : ''}</p>`);
        } else {
          parts.push(`<p>${lines.map((l) => escapeHtml(l)).join('<br/>')}</p>`);
        }
      });
  }

  const filledMeas = (measurements || []).filter((m) => m.value?.trim());
  if (filledMeas.length > 0) {
    parts.push(`<h3 style="color: #0369a1;">MEASUREMENTS</h3>`);
    const rows = filledMeas
      .map(
        (m) =>
          `<tr><td style="border: 1px solid #cbd5e1; padding: 5px 8px;"><strong>${escapeHtml(m.label)}</strong></td><td style="border: 1px solid #cbd5e1; padding: 5px 8px;">${escapeHtml(m.value)} ${escapeHtml(m.unit || '')}</td><td style="border: 1px solid #cbd5e1; padding: 5px 8px;">${escapeHtml(m.referenceNote || '—')}</td></tr>`
      )
      .join('');
    parts.push(
      `<table style="width: 100%; border-collapse: collapse; margin: 8px 0;"><thead><tr><th style="border: 1px solid #cbd5e1; padding: 5px 8px; background: #f1f5f9; text-align: left;">Parameter</th><th style="border: 1px solid #cbd5e1; padding: 5px 8px; background: #f1f5f9; text-align: left;">Value</th><th style="border: 1px solid #cbd5e1; padding: 5px 8px; background: #f1f5f9; text-align: left;">Reference</th></tr></thead><tbody>${rows}</tbody></table>`
    );
  }

  if (impression?.trim()) {
    parts.push(
      `<p><strong>IMPRESSION / CONCLUSION:</strong><br/><strong>${escapeHtml(impression.trim()).replace(/\n/g, '<br/>')}</strong></p>`
    );
  }

  if (recommendations?.trim()) {
    parts.push(
      `<p><strong>RECOMMENDATIONS:</strong><br/>${escapeHtml(recommendations.trim()).replace(/\n/g, '<br/>')}</p>`
    );
  }

  return sanitizeReportHtml(parts.join('\n'));
};

/* -------------------------------------------------------------------------- */
/* Option B Dark-Editor Paste Normalization & Light-Paper Print Conversion    */
/* -------------------------------------------------------------------------- */

const NAMED_COLORS_RGB = {
  black: [0, 0, 0],
  windowtext: [0, 0, 0],
  navy: [0, 0, 128],
  darkblue: [0, 0, 139],
  mediumblue: [0, 0, 205],
  blue: [0, 0, 255],
  darkgreen: [0, 100, 0],
  green: [0, 128, 0],
  teal: [0, 128, 128],
  maroon: [128, 0, 0],
  darkred: [139, 0, 0],
  purple: [128, 0, 128],
  indigo: [75, 0, 130],
  brown: [165, 42, 42],
  darkslategray: [47, 79, 79],
  darkslategrey: [47, 79, 79],
  dimgray: [105, 105, 105],
  dimgrey: [105, 105, 105],
  gray: [128, 128, 128],
  grey: [128, 128, 128],
  white: [255, 255, 255],
  whitesmoke: [245, 245, 245],
  snow: [255, 250, 250],
  ivory: [255, 255, 240],
  ghostwhite: [248, 248, 255],
  aliceblue: [240, 248, 255],
  lightgray: [211, 211, 211],
  lightgrey: [211, 211, 211],
  gainsboro: [220, 220, 220],
  silver: [192, 192, 192],
  beige: [245, 245, 220],
};

const parseCssColorToRgb = (rawColor = '') => {
  const c = String(rawColor || '').trim().toLowerCase().replace(/\s*!important\s*$/i, '');
  if (!c) return null;
  if (Object.prototype.hasOwnProperty.call(NAMED_COLORS_RGB, c)) {
    return NAMED_COLORS_RGB[c];
  }
  const hex3 = c.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i);
  if (hex3) {
    return [
      parseInt(hex3[1] + hex3[1], 16),
      parseInt(hex3[2] + hex3[2], 16),
      parseInt(hex3[3] + hex3[3], 16),
    ];
  }
  const hex6 = c.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})(?:[0-9a-f]{2})?$/i);
  if (hex6) {
    return [
      parseInt(hex6[1], 16),
      parseInt(hex6[2], 16),
      parseInt(hex6[3], 16),
    ];
  }
  const rgbMatch = c.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i);
  if (rgbMatch) {
    const a = rgbMatch[4] !== undefined ? Number(rgbMatch[4]) : 1;
    if (a === 0) return null;
    return [Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3])];
  }
  return null;
};

const getRelativeLuminance = ([r, g, b]) =>
  (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

export const isDarkColorForDarkEditor = (rawColor = '') => {
  const c = String(rawColor || '').trim().toLowerCase();
  if (!c) return false;
  if (c === 'windowtext' || c === 'initial' || c === 'unset' || c === 'canvastext') return true;
  const rgb = parseCssColorToRgb(c);
  if (!rgb) return false;
  return getRelativeLuminance(rgb) < 0.42;
};

export const isLightColorForLightBackground = (rawColor = '') => {
  const c = String(rawColor || '').trim().toLowerCase();
  if (!c) return false;
  if (c === 'white') return true;
  const rgb = parseCssColorToRgb(c);
  if (!rgb) return false;
  return getRelativeLuminance(rgb) > 0.72;
};

/**
 * Determines whether a CSS color is a neutral black/gray/white foreground that
 * should inherit the active editor theme rather than being hardcoded inline.
 * Intentional saturated accent colors (e.g. red, coral, amber, cyan, teal, green)
 * are preserved!
 */
const isNeutralGrayscaleColor = (rawColor = '') => {
  const c = String(rawColor || '').trim().toLowerCase().replace(/\s*!important\s*$/i, '');
  if (!c) return false;
  if (
    c === 'black' ||
    c === 'white' ||
    c === 'windowtext' ||
    c === 'canvastext' ||
    c === 'initial' ||
    c === 'unset' ||
    c === 'inherit' ||
    c === 'currentcolor'
  ) {
    return true;
  }
  const rgb = parseCssColorToRgb(c);
  if (!rgb) return false;
  const [r, g, b] = rgb;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const chroma = max - min;
  const lum = getRelativeLuminance(rgb);
  // Neutral dark (incl. slate #0f172a / #1f2937 / #334155) OR neutral light (#f1f5f9 / #e2e8f0 / #fff)
  if (lum < 0.25 && chroma < 55) return true;
  if (lum > 0.85 && chroma < 40) return true;
  return false;
};

/**
 * Normalizes pasted HTML to be **theme-aware** across Dark Mode and Light Mode:
 * - Strips conflicting neutral dark (`black`, `windowtext`, `#000`, `#1f2937`, `rgb(0,0,0)`)
 *   and neutral white (`#fff`, `white`, `rgb(255,255,255)`) inline colors so text cleanly
 *   inherits the active editor theme (white in Dark Mode, dark `#1f2937` in Light Mode).
 * - Strips neutral white/light and dark inline `background-color` highlights that could
 *   hide text after switching themes.
 * - Preserves intentional saturated accent colors, bold, italic, underline, headings,
 *   lists, paragraph spacing, alignment, tables, and safe images.
 */
export const normalizePastedHtmlForTheme = (sanitizedHtml = '') => {
  if (!sanitizedHtml || typeof sanitizedHtml !== 'string') return '';

  if (typeof DOMParser !== 'undefined' && typeof document !== 'undefined') {
    const parser = new DOMParser();
    const parsed = parser.parseFromString(`<div>${sanitizedHtml}</div>`, 'text/html');
    const root = parsed?.body?.firstElementChild;
    if (!root) return sanitizedHtml;

    root.querySelectorAll('*').forEach((el) => {
      const tag = el.tagName.toUpperCase();

      // Strip conflicting neutral foreground colors from legacy <font color="..."> tags
      if (tag === 'FONT' && el.hasAttribute('color')) {
        const fontColor = el.getAttribute('color') || '';
        if (isNeutralGrayscaleColor(fontColor) || isDarkColorForDarkEditor(fontColor) || isLightColorForLightBackground(fontColor)) {
          // Preserve saturated accent colors; only strip neutral dark/light foregrounds
          if (isNeutralGrayscaleColor(fontColor)) {
            el.removeAttribute('color');
          }
        }
      }

      if (el.style) {
        const inlineColor = el.style.color || '';
        if (inlineColor && isNeutralGrayscaleColor(inlineColor)) {
          el.style.removeProperty('color');
        }

        const inlineBg = el.style.backgroundColor || '';
        if (inlineBg) {
          if (tag === 'TH' && (isLightColorForLightBackground(inlineBg) || isDarkColorForDarkEditor(inlineBg))) {
            el.style.removeProperty('background-color');
          } else if (isNeutralGrayscaleColor(inlineBg) || isLightColorForLightBackground(inlineBg)) {
            el.style.removeProperty('background-color');
          }
        }

        // Remove empty style attribute to keep stored HTML clean
        if (!el.getAttribute('style') || !el.getAttribute('style').trim()) {
          el.removeAttribute('style');
        }
      }
    });

    return root.innerHTML;
  }

  return sanitizedHtml
    .replace(/\bcolor\s*:\s*(black|white|windowtext|canvastext|#0{3,6}|#f{3,6}|#1[0-9a-f]{5}|#2[0-9a-f]{5}|rgb\(\s*0\s*,\s*0\s*,\s*0\s*\)|rgb\(\s*255\s*,\s*255\s*,\s*255\s*\))\s*;?/gi, '')
    .replace(/\s+color\s*=\s*["']?(black|white|windowtext|#0{3,6}|#f{3,6})["']?/gi, '');
};

// Backward-compatible alias
export const normalizePastedHtmlForDarkEditor = normalizePastedHtmlForTheme;

/**
 * Converts white/very-light editor foreground colors back to crisp dark print colors
 * so A4 Preview and A4 Print always stay dark-text-on-white-paper.
 */
export const prepareReportHtmlForPrint = (rawHtml = '') => {
  const safe = sanitizeReportHtml(rawHtml);
  if (!safe) return '';

  if (typeof DOMParser !== 'undefined' && typeof document !== 'undefined') {
    const parser = new DOMParser();
    const parsed = parser.parseFromString(`<div>${safe}</div>`, 'text/html');
    const root = parsed?.body?.firstElementChild;
    if (!root) return safe;

    root.querySelectorAll('*').forEach((el) => {
      const tag = el.tagName.toUpperCase();
      if (tag === 'FONT' && el.hasAttribute('color')) {
        const fc = el.getAttribute('color') || '';
        if (isLightColorForLightBackground(fc)) {
          el.setAttribute('color', ['H1', 'H2', 'H3'].includes(tag) ? '#0369a1' : '#0f172a');
        }
      }
      if (el.style) {
        const inlineColor = el.style.color || '';
        if (inlineColor && isLightColorForLightBackground(inlineColor)) {
          el.style.color = ['H1', 'H2', 'H3'].includes(tag) ? '#0369a1' : '#0f172a';
        }
        // Normalize dark-editor heading cyan (#7dd3fc) to crisp print navy/teal (#0369a1)
        if (['H1', 'H2', 'H3'].includes(tag) && isLightColorForLightBackground(inlineColor)) {
          el.style.color = '#0369a1';
        }
        const inlineBg = el.style.backgroundColor || '';
        if (tag === 'TH' && inlineBg && isDarkColorForDarkEditor(inlineBg)) {
          el.style.backgroundColor = '#f1f5f9';
          el.style.color = '#0f172a';
        } else if (inlineBg && isDarkColorForDarkEditor(inlineBg)) {
          el.style.removeProperty('background-color');
        }
        if (el.getAttribute('style') === '') {
          el.removeAttribute('style');
        }
      }
    });

    return root.innerHTML;
  }

  return safe
    .replace(/color\s*:\s*(#f{3,6}|#e[0-9a-f]{5}|white|rgb\(\s*255\s*,\s*255\s*,\s*255\s*\))/gi, 'color: #0f172a');
};
