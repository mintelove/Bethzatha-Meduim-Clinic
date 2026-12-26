/**
 * Server-side HTML sanitizer & plain-text extractor for Option B Word-style ultrasound reports.
 * Strips scripts, iframes, objects, embeds, inline event handlers, Word MSO conditionals,
 * and dangerous URI schemes while preserving clean clinical formatting and safe data:image URIs.
 */

const BLOCK_REMOVE_TAGS = [
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'applet',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'meta',
  'link',
  'base',
  'xml',
  'title',
  'head',
];

const ALLOWED_TAGS = new Set([
  'p',
  'br',
  'div',
  'span',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'b',
  'strong',
  'i',
  'em',
  'u',
  's',
  'strike',
  'sub',
  'sup',
  'ul',
  'ol',
  'li',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'colgroup',
  'col',
  'blockquote',
  'hr',
  'font',
  'img',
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
  'display',
  'vertical-align',
  'list-style-type',
]);

const sanitizeStyleString = (rawStyle = '') => {
  const safeParts = [];
  const declarations = String(rawStyle).split(';');
  for (const decl of declarations) {
    const colonIdx = decl.indexOf(':');
    if (colonIdx === -1) continue;
    const prop = decl.slice(0, colonIdx).trim().toLowerCase();
    const val = decl.slice(colonIdx + 1).trim();
    if (!ALLOWED_CSS_PROPS.has(prop) || !val) continue;
    if (/expression\s*\(|javascript:|vbscript:|url\s*\(/i.test(val)) continue;
    safeParts.push(`${prop}: ${val}`);
  }
  return safeParts.join('; ');
};

const isSafeImageSrc = (src = '') => {
  const trimmed = String(src || '').trim();
  if (!trimmed) return false;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-z0-9+/=\s]+$/i.test(trimmed)) {
    return true;
  }
  if (/^https?:\/\//i.test(trimmed)) return true;
  if (/^\/assets\//i.test(trimmed)) return true;
  return false;
};

const sanitizeAttributes = (tagName, rawAttrs = '') => {
  const attrs = [];
  const attrRegex = /([a-zA-Z0-9:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match;
  while ((match = attrRegex.exec(rawAttrs)) !== null) {
    const name = match[1].toLowerCase();
    const val = match[2] ?? match[3] ?? match[4] ?? '';

    if (name.startsWith('on')) continue; // strip all JS event handlers
    if (name === 'style') {
      const cleanStyle = sanitizeStyleString(val);
      if (cleanStyle) attrs.push(`style="${cleanStyle.replace(/"/g, '&quot;')}"`);
      continue;
    }
    if (tagName === 'img') {
      if (name === 'src' && isSafeImageSrc(val)) {
        attrs.push(`src="${val.replace(/"/g, '&quot;')}"`);
      } else if (name === 'alt') {
        attrs.push(`alt="${val.replace(/"/g, '&quot;').slice(0, 200)}"`);
      } else if ((name === 'width' || name === 'height') && /^\d+(%|px)?$/.test(val.trim())) {
        attrs.push(`${name}="${val.trim()}"`);
      }
      continue;
    }
    if (tagName === 'td' || tagName === 'th') {
      if ((name === 'colspan' || name === 'rowspan') && /^\d+$/.test(val.trim())) {
        attrs.push(`${name}="${val.trim()}"`);
      }
      continue;
    }
    if (tagName === 'font') {
      if (name === 'color' && /^[#a-zA-Z0-9(),.\s%-]+$/.test(val)) {
        attrs.push(`color="${val.replace(/"/g, '&quot;')}"`);
      } else if (name === 'face' && /^[a-zA-Z0-9,\s"-]+$/.test(val)) {
        attrs.push(`face="${val.replace(/"/g, '&quot;')}"`);
      } else if (name === 'size' && /^[1-7]$/.test(val.trim())) {
        attrs.push(`size="${val.trim()}"`);
      }
      continue;
    }
    if (name === 'align' && /^(left|center|right|justify)$/i.test(val.trim())) {
      attrs.push(`align="${val.trim().toLowerCase()}"`);
    }
  }
  return attrs.length ? ` ${attrs.join(' ')}` : '';
};

export const sanitizeReportHtml = (rawHtml = '') => {
  if (!rawHtml || typeof rawHtml !== 'string') return '';
  let html = String(rawHtml);

  // Extract Microsoft Word fragment when full clipboard HTML envelope is submitted
  const fragmentMatch = html.match(/<!--StartFragment-->([\s\S]*?)<!--EndFragment-->/i);
  if (fragmentMatch && fragmentMatch[1] && fragmentMatch[1].trim()) {
    html = fragmentMatch[1];
  }

  // Remove HTML/Word conditional comments
  html = html.replace(/<!--[\s\S]*?-->/g, '');
  // Remove dangerous block tags + contents
  for (const tag of BLOCK_REMOVE_TAGS) {
    const re = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}>`, 'gi');
    html = html.replace(re, '');
    const selfRe = new RegExp(`<${tag}\\b[^>]*\\/?>`, 'gi');
    html = html.replace(selfRe, '');
  }
  // Remove Office namespace tags like <o:p>, </o:p>, <w:...>, <m:...>
  html = html.replace(/<\/?[a-z]+:[a-z0-9_-]+[^>]*>/gi, '');

  // Filter every remaining tag through allowlist
  html = html.replace(/<(\/?)([a-zA-Z0-9]+)((?:\s+[^<>]*)?)(\/?)>/g, (_full, closing, rawTag, rawAttrs, selfClosing) => {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return '';
    if (closing) return `</${tag}>`;
    if (tag === 'br' || tag === 'hr') return `<${tag} />`;
    const cleanAttrs = sanitizeAttributes(tag, rawAttrs || '');
    if (tag === 'img') {
      if (!cleanAttrs.includes('src=')) return '';
      return `<img${cleanAttrs} />`;
    }
    return `<${tag}${cleanAttrs}${selfClosing ? ' /' : ''}>`;
  });

  return html.trim().slice(0, 120000);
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

export const parseHtmlToPdfBlocks = (html = '') => {
  const clean = sanitizeReportHtml(html);
  if (!clean) return [];
  const blocks = [];
  // Unwrap wrapper <div> elements that merely enclose other block tags (common in MS Word & contentEditable)
  let normalized = clean
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<hr\s*\/?>/gi, '\n---DIVIDER---\n');

  // Iteratively unwrap outer <div> wrappers that contain nested block-level tags
  for (let pass = 0; pass < 3; pass += 1) {
    const next = normalized.replace(
      /<div\b[^>]*>([\s\S]*?<(?:h[1-6]|p|ul|ol|li|table|blockquote|div)\b[\s\S]*?)<\/div>/gi,
      '$1'
    );
    if (next === normalized) break;
    normalized = next;
  }

  const blockRegex = /<(h[1-6]|p|div|li|blockquote|tr)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let match;
  while ((match = blockRegex.exec(normalized)) !== null) {
    const tag = match[1].toLowerCase();
    const inner = match[2];
    const text = extractPlainTextFromHtml(inner);
    if (!text) continue;
    if (tag.startsWith('h')) {
      blocks.push({ type: 'heading', level: Number(tag[1]) || 2, text });
    } else if (tag === 'li') {
      blocks.push({ type: 'bullet', text: text.replace(/^•\s*/, '') });
    } else if (tag === 'tr') {
      const cells = [];
      const cellRe = /<(?:td|th)\b[^>]*>([\s\S]*?)<\/(?:td|th)>/gi;
      let cm;
      while ((cm = cellRe.exec(inner)) !== null) {
        cells.push(extractPlainTextFromHtml(cm[1]));
      }
      if (cells.some(Boolean)) {
        blocks.push({ type: 'row', text: cells.join('   |   ') });
      }
    } else {
      const isBoldBlock = /^\s*<(b|strong)\b[^>]*>[\s\S]*<\/\1>\s*$/i.test(inner.trim());
      blocks.push({ type: isBoldBlock ? 'subheading' : 'paragraph', text });
    }
  }

  if (blocks.length === 0) {
    const fallback = extractPlainTextFromHtml(clean);
    if (fallback) {
      fallback.split('\n').forEach((line) => {
        const trimmed = line.trim();
        if (trimmed) blocks.push({ type: 'paragraph', text: trimmed });
      });
    }
  }
  return blocks;
};
