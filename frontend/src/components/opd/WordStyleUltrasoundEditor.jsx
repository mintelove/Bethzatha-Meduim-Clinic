/**
 * Option B — Professional Word-Style Ultrasound Report Editor
 * Fully editable contentEditable A4 canvas with:
 * - Safe Microsoft Word copy/paste (prioritizes text/html & text/plain over Word's bitmap preview image)
 * - Selection preservation across toolbar buttons, font dropdowns, and color pickers
 * - Dedicated Undo/Redo snapshot stack (Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z + toolbar buttons)
 * - Native Ctrl+A, Ctrl+C, Ctrl+V, Ctrl+X, keyboard navigation, mouse & mobile touch selection
 * - Bold, Italic, Underline, Font Family, Font Size, Paragraph Spacing, Alignment, Lists, Headings,
 *   Text Color, Tables, Images, Find & Replace, Clear Formatting, Copy & Paste toolbar helpers.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bold,
  Italic,
  Underline,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  List,
  ListOrdered,
  Undo2,
  Redo2,
  Search,
  Table as TableIcon,
  ImagePlus,
  RemoveFormatting,
  FileText,
  CheckSquare,
  Copy,
  ClipboardPaste,
  Lock,
  Plus,
  FileEdit,
  X,
} from 'lucide-react';
import {
  sanitizeReportHtml,
  extractPlainTextFromHtml,
  normalizePastedHtmlForTheme,
} from '../../utils/sanitizeReportHtml';

const FONT_FAMILIES = [
  { label: 'Arial (Clinical)', value: 'Arial, Helvetica, sans-serif' },
  { label: 'Calibri', value: 'Calibri, Candara, "Segoe UI", sans-serif' },
  { label: 'Times New Roman', value: '"Times New Roman", Times, serif' },
  { label: 'Georgia', value: 'Georgia, serif' },
  { label: 'Inter / System', value: 'Inter, system-ui, sans-serif' },
  { label: 'Courier New', value: '"Courier New", Courier, monospace' },
];

const FONT_SIZES = [
  { label: '11 px', value: '11px' },
  { label: '12 px', value: '12px' },
  { label: '13 px (Body)', value: '13px' },
  { label: '14 px', value: '14px' },
  { label: '16 px (Subhead)', value: '16px' },
  { label: '18 px (H3)', value: '18px' },
  { label: '20 px (H2)', value: '20px' },
  { label: '24 px (H1)', value: '24px' },
  { label: '28 px (Title)', value: '28px' },
];

const LINE_SPACINGS = [
  { label: 'Spacing: Compact (1.25)', value: '1.25' },
  { label: 'Spacing: Standard (1.5)', value: '1.5' },
  { label: 'Spacing: Relaxed (1.75)', value: '1.75' },
  { label: 'Spacing: Double (2.0)', value: '2.0' },
];

const DARK_TEXT_COLORS = [
  { label: 'Default (White)', value: '#ffffff' },
  { label: 'Cyan Accent', value: '#7dd3fc' },
  { label: 'Teal Accent', value: '#5eead4' },
  { label: 'Soft Gray', value: '#cbd5e1' },
  { label: 'Alert Coral', value: '#f87171' },
  { label: 'Amber', value: '#fbbf24' },
];

const LIGHT_TEXT_COLORS = [
  { label: 'Default (Dark)', value: '#1f2937' },
  { label: 'Clinical Navy', value: '#0369a1' },
  { label: 'Teal', value: '#0f766e' },
  { label: 'Slate Gray', value: '#475569' },
  { label: 'Alert Red', value: '#b91c1c' },
  { label: 'Amber', value: '#b45309' },
];

const readActiveTheme = () => {
  if (typeof document === 'undefined') return 'dark';
  return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
};

const MAX_UNDO_HISTORY = 100;

const escapeHtmlText = (str = '') =>
  String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

const plainTextToParagraphHtml = (plainText = '') => {
  const escaped = escapeHtmlText(plainText);
  const blocks = escaped.split(/\r?\n\r?\n/);
  if (blocks.length <= 1 && !/\r?\n/.test(escaped)) {
    return escaped;
  }
  return blocks
    .map((para) => `<p>${para.replace(/\r?\n/g, '<br/>')}</p>`)
    .join('');
};

const hasVisibleRichContent = (html = '') => {
  if (!html) return false;
  if (extractPlainTextFromHtml(html).length > 0) return true;
  if (/<img\b/i.test(html) || /<table\b/i.test(html) || /<hr\b/i.test(html)) return true;
  return false;
};

export default function WordStyleUltrasoundEditor({
  value = '',
  onChange,
  disabled = false,
  onImportFromOtherMode,
  onStartNewReport,
  onAmendReport,
  placeholder = 'Click here and type, or copy & paste an ultrasound report from Microsoft Word (Ctrl+V)…',
}) {
  const editorRef = useRef(null);
  const imageInputRef = useRef(null);
  const savedRangeRef = useRef(null);
  const lastEmittedHtmlRef = useRef(null);
  const historyTimerRef = useRef(null);
  const historyRef = useRef({
    stack: [String(value || '')],
    index: 0,
  });

  const [activeTheme, setActiveTheme] = useState(readActiveTheme);
  const [editorFont, setEditorFont] = useState('Arial, Helvetica, sans-serif');
  const [editorSize, setEditorSize] = useState('13px');
  const [lineSpacing, setLineSpacing] = useState('1.5');
  const [textColor, setTextColor] = useState(() => (readActiveTheme() === 'light' ? '#1f2937' : '#ffffff'));

  // Sync automatically with Dark <-> Light theme toggles without resetting editor DOM, cursor, or autosave
  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return undefined;
    const syncTheme = () => {
      const next = readActiveTheme();
      setActiveTheme(next);
      setTextColor((prev) => {
        if (prev === '#ffffff' || prev === '#1f2937' || prev === '#0f172a') {
          return next === 'light' ? '#1f2937' : '#ffffff';
        }
        return prev;
      });
    };
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => observer.disconnect();
  }, []);

  const paletteColors = activeTheme === 'light' ? LIGHT_TEXT_COLORS : DARK_TEXT_COLORS;
  const [selectedImg, setSelectedImg] = useState(null);
  const [imgToolbarPos, setImgToolbarPos] = useState({ top: 8, left: 12 });
  const [clipboardNotice, setClipboardNotice] = useState('');
  const [historyState, setHistoryState] = useState({ canUndo: false, canRedo: false });

  // Find & Replace bar state
  const [findOpen, setFindOpen] = useState(false);
  const [findTerm, setFindTerm] = useState('');
  const [replaceTerm, setReplaceTerm] = useState('');
  const [findFeedback, setFindFeedback] = useState('');

  const syncHistoryFlags = useCallback(() => {
    const { stack, index } = historyRef.current;
    setHistoryState({
      canUndo: index > 0,
      canRedo: index < stack.length - 1,
    });
  }, []);

  const pushHistorySnapshot = useCallback(
    (htmlStr) => {
      const normalized = String(htmlStr || '');
      const hist = historyRef.current;
      if (hist.stack[hist.index] === normalized) {
        syncHistoryFlags();
        return;
      }
      const nextStack = hist.stack.slice(0, hist.index + 1);
      nextStack.push(normalized);
      if (nextStack.length > MAX_UNDO_HISTORY) {
        nextStack.shift();
      }
      historyRef.current = {
        stack: nextStack,
        index: nextStack.length - 1,
      };
      syncHistoryFlags();
    },
    [syncHistoryFlags]
  );

  const scheduleHistorySnapshot = useCallback(
    (htmlStr) => {
      if (historyTimerRef.current) {
        window.clearTimeout(historyTimerRef.current);
      }
      historyTimerRef.current = window.setTimeout(() => {
        pushHistorySnapshot(htmlStr);
      }, 280);
    },
    [pushHistorySnapshot]
  );

  useEffect(() => {
    return () => {
      if (historyTimerRef.current) {
        window.clearTimeout(historyTimerRef.current);
      }
    };
  }, []);

  // Capture selection range whenever user moves cursor or selects text inside the editor
  const saveCurrentSelection = useCallback(() => {
    const editorEl = editorRef.current;
    if (!editorEl) return;
    const sel = window.getSelection?.();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (editorEl.contains(range.commonAncestorContainer)) {
      savedRangeRef.current = range.cloneRange();
    }
  }, []);

  useEffect(() => {
    const onSelectionChange = () => {
      saveCurrentSelection();
    };
    document.addEventListener('selectionchange', onSelectionChange);
    return () => document.removeEventListener('selectionchange', onSelectionChange);
  }, [saveCurrentSelection]);

  // Restore last known caret/selection inside the editor (or place caret at the end)
  const restoreSelection = useCallback(() => {
    const editorEl = editorRef.current;
    if (!editorEl) return null;
    editorEl.focus({ preventScroll: true });
    const sel = window.getSelection?.();
    if (!sel) return null;

    if (
      sel.rangeCount > 0 &&
      editorEl.contains(sel.getRangeAt(0).commonAncestorContainer)
    ) {
      return sel.getRangeAt(0);
    }

    if (
      savedRangeRef.current &&
      editorEl.contains(savedRangeRef.current.commonAncestorContainer)
    ) {
      try {
        sel.removeAllRanges();
        const cloned = savedRangeRef.current.cloneRange();
        sel.addRange(cloned);
        return cloned;
      } catch {
        // fall through to placing caret at end
      }
    }

    const fallbackRange = document.createRange();
    fallbackRange.selectNodeContents(editorEl);
    fallbackRange.collapse(false);
    sel.removeAllRanges();
    sel.addRange(fallbackRange);
    savedRangeRef.current = fallbackRange.cloneRange();
    return fallbackRange;
  }, []);

  // Sync external `value` changes (draft load, template import, report switch, reset)
  // without EVER overwriting active user keystrokes during React re-renders.
  useEffect(() => {
    const editorEl = editorRef.current;
    if (!editorEl) return;
    const incoming = String(value || '');
    if (lastEmittedHtmlRef.current === incoming) {
      return;
    }
    if (editorEl.innerHTML !== incoming) {
      editorEl.innerHTML = incoming;
      lastEmittedHtmlRef.current = incoming;
      savedRangeRef.current = null;
      historyRef.current = {
        stack: [incoming],
        index: 0,
      };
      syncHistoryFlags();
    }
  }, [value, syncHistoryFlags]);

  const emitChange = useCallback(
    ({ immediateSnapshot = false } = {}) => {
      const editorEl = editorRef.current;
      if (!editorEl) return;
      const html = editorEl.innerHTML;
      lastEmittedHtmlRef.current = html;
      if (immediateSnapshot) {
        if (historyTimerRef.current) {
          window.clearTimeout(historyTimerRef.current);
          historyTimerRef.current = null;
        }
        pushHistorySnapshot(html);
      } else {
        scheduleHistorySnapshot(html);
      }
      if (onChange) {
        onChange(html);
      }
    },
    [onChange, pushHistorySnapshot, scheduleHistorySnapshot]
  );

  // Selection-aware HTML insertion (replaces selected text cleanly, supports Ctrl+A -> Ctrl+V)
  const insertHtmlAtSelection = useCallback(
    (htmlToInsert) => {
      const editorEl = editorRef.current;
      if (disabled || !editorEl || !htmlToInsert) return;

      // Capture state before mutation so Undo always restores pre-paste state cleanly
      pushHistorySnapshot(editorEl.innerHTML);

      const range = restoreSelection();
      let insertedViaExec = false;

      if (typeof document.execCommand === 'function') {
        try {
          insertedViaExec = document.execCommand('insertHTML', false, htmlToInsert);
        } catch {
          insertedViaExec = false;
        }
      }

      if (!insertedViaExec) {
        const sel = window.getSelection?.();
        const activeRange =
          range && editorEl.contains(range.commonAncestorContainer)
            ? range
            : (() => {
                const r = document.createRange();
                r.selectNodeContents(editorEl);
                r.collapse(false);
                return r;
              })();

        activeRange.deleteContents();
        const temp = document.createElement('div');
        temp.innerHTML = htmlToInsert;
        const frag = document.createDocumentFragment();
        let lastNode = null;
        while (temp.firstChild) {
          lastNode = frag.appendChild(temp.firstChild);
        }
        activeRange.insertNode(frag);

        if (lastNode && sel) {
          const caretRange = document.createRange();
          caretRange.setStartAfter(lastNode);
          caretRange.collapse(true);
          sel.removeAllRanges();
          sel.addRange(caretRange);
          savedRangeRef.current = caretRange.cloneRange();
        }
      } else {
        saveCurrentSelection();
      }

      emitChange({ immediateSnapshot: true });
    },
    [disabled, emitChange, pushHistorySnapshot, restoreSelection, saveCurrentSelection]
  );

  const handleUndo = useCallback(() => {
    if (disabled || !editorRef.current) return;
    if (historyTimerRef.current) {
      window.clearTimeout(historyTimerRef.current);
      historyTimerRef.current = null;
      pushHistorySnapshot(editorRef.current.innerHTML);
    }
    const hist = historyRef.current;
    if (hist.index <= 0) return;
    hist.index -= 1;
    const prevHtml = hist.stack[hist.index] || '';
    editorRef.current.innerHTML = prevHtml;
    lastEmittedHtmlRef.current = prevHtml;
    syncHistoryFlags();
    if (onChange) onChange(prevHtml);
    // Keep caret at end so clinician can continue typing immediately
    const sel = window.getSelection?.();
    if (sel) {
      const r = document.createRange();
      r.selectNodeContents(editorRef.current);
      r.collapse(false);
      sel.removeAllRanges();
      sel.addRange(r);
      savedRangeRef.current = r.cloneRange();
    }
  }, [disabled, onChange, pushHistorySnapshot, syncHistoryFlags]);

  const handleRedo = useCallback(() => {
    if (disabled || !editorRef.current) return;
    const hist = historyRef.current;
    if (hist.index >= hist.stack.length - 1) return;
    hist.index += 1;
    const nextHtml = hist.stack[hist.index] || '';
    editorRef.current.innerHTML = nextHtml;
    lastEmittedHtmlRef.current = nextHtml;
    syncHistoryFlags();
    if (onChange) onChange(nextHtml);
    const sel = window.getSelection?.();
    if (sel) {
      const r = document.createRange();
      r.selectNodeContents(editorRef.current);
      r.collapse(false);
      sel.removeAllRanges();
      sel.addRange(r);
      savedRangeRef.current = r.cloneRange();
    }
  }, [disabled, onChange, syncHistoryFlags]);

  const execCmd = useCallback(
    (command, val = null) => {
      if (disabled || !editorRef.current) return;
      pushHistorySnapshot(editorRef.current.innerHTML);
      restoreSelection();
      if (typeof document.execCommand === 'function') {
        try {
          document.execCommand(command, false, val);
        } catch {
          // ignore unsupported execCommand in synthetic environments
        }
      }
      saveCurrentSelection();
      emitChange({ immediateSnapshot: true });
    },
    [disabled, emitChange, pushHistorySnapshot, restoreSelection, saveCurrentSelection]
  );

  const wrapSelectionWithStyle = useCallback(
    (styleProp, styleVal, fallbackCmd = null, fallbackArg = null) => {
      if (disabled || !editorRef.current) return;
      pushHistorySnapshot(editorRef.current.innerHTML);
      const range = restoreSelection();
      const sel = window.getSelection?.();
      if (!sel || !range || range.isCollapsed) {
        return;
      }
      const span = document.createElement('span');
      span.style[styleProp] = styleVal;
      try {
        const frag = range.extractContents();
        span.appendChild(frag);
        range.insertNode(span);
        const newRange = document.createRange();
        newRange.selectNodeContents(span);
        sel.removeAllRanges();
        sel.addRange(newRange);
        savedRangeRef.current = newRange.cloneRange();
      } catch {
        if (fallbackCmd && typeof document.execCommand === 'function') {
          document.execCommand(fallbackCmd, false, fallbackArg);
        }
      }
      emitChange({ immediateSnapshot: true });
    },
    [disabled, emitChange, pushHistorySnapshot, restoreSelection]
  );

  const applyCustomFontSize = (sizePx) => {
    setEditorSize(sizePx);
    wrapSelectionWithStyle('fontSize', sizePx, 'fontSize', '3');
  };

  const applyCustomFontFamily = (fontVal) => {
    setEditorFont(fontVal);
    wrapSelectionWithStyle('fontFamily', fontVal, 'fontName', fontVal);
  };

  const applyLineSpacing = (spacingVal) => {
    setLineSpacing(spacingVal);
    if (disabled || !editorRef.current) return;
    // Apply line-height to block elements inside editor so A4 preview & saved HTML preserve spacing
    const blocks = editorRef.current.querySelectorAll('p, div, li, blockquote');
    if (blocks.length > 0) {
      pushHistorySnapshot(editorRef.current.innerHTML);
      blocks.forEach((el) => {
        el.style.lineHeight = spacingVal;
      });
      emitChange({ immediateSnapshot: true });
    }
  };

  const applyTextColor = (colorHex) => {
    setTextColor(colorHex);
    execCmd('foreColor', colorHex);
  };

  const handleClearFormatting = () => {
    if (disabled || !editorRef.current) return;
    pushHistorySnapshot(editorRef.current.innerHTML);
    const range = restoreSelection();
    const sel = window.getSelection?.();

    if (sel && range && !range.isCollapsed) {
      if (typeof document.execCommand === 'function') {
        try {
          document.execCommand('removeFormat', false, null);
        } catch {
          // fall through
        }
      }
      // Also strip inline style attributes on selected elements
      const container = range.commonAncestorContainer;
      if (container && container.nodeType === 1 && editorRef.current.contains(container) && container !== editorRef.current) {
        container.removeAttribute('style');
      }
    } else {
      // No partial selection: clean inline styling across document while keeping text & paragraphs
      editorRef.current.querySelectorAll('[style]').forEach((el) => {
        if (el.tagName !== 'IMG' && el.tagName !== 'TABLE' && el.tagName !== 'TD' && el.tagName !== 'TH') {
          el.removeAttribute('style');
        }
      });
    }
    saveCurrentSelection();
    emitChange({ immediateSnapshot: true });
  };

  const handleSelectAll = () => {
    const editorEl = editorRef.current;
    if (!editorEl) return;
    editorEl.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(editorEl);
    const sel = window.getSelection?.();
    if (sel) {
      sel.removeAllRanges();
      sel.addRange(range);
      savedRangeRef.current = range.cloneRange();
    }
  };

  const showTempNotice = (msg) => {
    setClipboardNotice(msg);
    window.setTimeout(() => {
      setClipboardNotice((prev) => (prev === msg ? '' : prev));
    }, 3500);
  };

  const handleCopyToolbar = async () => {
    const editorEl = editorRef.current;
    if (!editorEl) return;
    const sel = window.getSelection?.();
    const selectedText =
      sel && sel.rangeCount > 0 && editorEl.contains(sel.getRangeAt(0).commonAncestorContainer) && !sel.isCollapsed
        ? sel.toString()
        : extractPlainTextFromHtml(editorEl.innerHTML);

    if (!selectedText) {
      showTempNotice('Nothing to copy yet.');
      return;
    }

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(selectedText);
        showTempNotice('Copied to clipboard.');
        return;
      }
    } catch {
      // fall back to execCommand
    }

    if (typeof document.execCommand === 'function') {
      try {
        restoreSelection();
        document.execCommand('copy');
        showTempNotice('Copied to clipboard.');
        return;
      } catch {
        // ignore
      }
    }
    showTempNotice('Press Ctrl+C to copy selected text.');
  };

  const handlePasteToolbar = async () => {
    if (disabled) return;
    restoreSelection();
    try {
      if (navigator.clipboard?.read) {
        const clipItems = await navigator.clipboard.read();
        for (const item of clipItems) {
          if (item.types.includes('text/html')) {
            const blob = await item.getType('text/html');
            const rawHtml = await blob.text();
            const safeHtml = normalizePastedHtmlForTheme(sanitizeReportHtml(rawHtml));
            if (hasVisibleRichContent(safeHtml)) {
              insertHtmlAtSelection(safeHtml);
              showTempNotice('Pasted formatted report from clipboard.');
              return;
            }
          }
          if (item.types.includes('text/plain')) {
            const blob = await item.getType('text/plain');
            const plain = await blob.text();
            if (plain) {
              insertHtmlAtSelection(plainTextToParagraphHtml(plain));
              showTempNotice('Pasted text from clipboard.');
              return;
            }
          }
        }
      } else if (navigator.clipboard?.readText) {
        const plain = await navigator.clipboard.readText();
        if (plain) {
          insertHtmlAtSelection(plainTextToParagraphHtml(plain));
          showTempNotice('Pasted text from clipboard.');
          return;
        }
      }
    } catch {
      // Browser permission blocked programmatic read — guide user gracefully
    }
    editorRef.current?.focus();
    showTempNotice('Press Ctrl+V (or tap & hold → Paste on mobile) inside the document.');
  };

  const insertImageAtCursor = (dataUrl, alt = 'Ultrasound Image') => {
    if (disabled || !dataUrl) return;
    const imgHtml = `<p style="margin: 10px 0; text-align: center;"><img src="${dataUrl}" alt="${alt.replace(/"/g, '')}" style="max-width: 100%; height: auto; border-radius: 6px; display: inline-block;" /></p><p><br/></p>`;
    insertHtmlAtSelection(imgHtml);
  };

  // Safe Paste Handler:
  // CRITICAL: Always check text/html and text/plain BEFORE clipboardData.items image/*,
  // because Microsoft Word on Windows includes an image/png bitmap preview alongside rich text!
  const handlePaste = (e) => {
    if (disabled) {
      e.preventDefault();
      return;
    }
    const clipboardData = e.clipboardData || window.clipboardData;
    if (!clipboardData) return;

    // 1. Rich HTML from Microsoft Word / Google Docs / Web — sanitize & strip conflicting neutral colors so text adapts to both Dark and Light themes
    const rawHtml = clipboardData.getData('text/html');
    if (rawHtml && rawHtml.trim()) {
      const safeHtml = normalizePastedHtmlForTheme(sanitizeReportHtml(rawHtml));
      if (hasVisibleRichContent(safeHtml)) {
        e.preventDefault();
        insertHtmlAtSelection(safeHtml);
        return;
      }
    }

    // 2. Plain text fallback preserving paragraphs & line breaks
    const plainText = clipboardData.getData('text/plain');
    if (plainText && plainText.length > 0) {
      e.preventDefault();
      insertHtmlAtSelection(plainTextToParagraphHtml(plainText));
      return;
    }

    // 3. Genuine image-only clipboard paste (Snipping Tool / Ultrasound Frame Capture)
    const items = clipboardData.items;
    if (items) {
      for (let i = 0; i < items.length; i += 1) {
        if (items[i].type && items[i].type.indexOf('image') !== -1) {
          e.preventDefault();
          const file = items[i].getAsFile();
          if (file) {
            const reader = new FileReader();
            reader.onload = (evt) => {
              insertImageAtCursor(String(evt.target?.result || ''), file.name || 'Pasted Ultrasound Image');
            };
            reader.readAsDataURL(file);
            return;
          }
        }
      }
    }
  };

  const handleKeyDown = (e) => {
    if (disabled) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = (e.key || '').toLowerCase();

    if (mod && key === 'z' && !e.shiftKey) {
      if (historyRef.current.index > 0) {
        e.preventDefault();
        handleUndo();
      }
      return;
    }
    if ((mod && key === 'y') || (mod && e.shiftKey && key === 'z')) {
      if (historyRef.current.index < historyRef.current.stack.length - 1) {
        e.preventDefault();
        handleRedo();
      }
      return;
    }
    if (mod && key === 'f') {
      e.preventDefault();
      setFindOpen(true);
      setFindFeedback('');
      return;
    }
    if (e.key === 'Enter' && editorRef.current) {
      pushHistorySnapshot(editorRef.current.innerHTML);
    }
  };

  const handleImageUpload = (e) => {
    const files = Array.from(e.target.files || []);
    files.forEach((file) => {
      if (!/^image\/(png|jpeg|jpg|webp)$/i.test(file.type)) return;
      if (file.size > 1500000) return;
      const reader = new FileReader();
      reader.onload = (evt) => {
        insertImageAtCursor(String(evt.target?.result || ''), file.name);
      };
      reader.readAsDataURL(file);
    });
    if (imageInputRef.current) imageInputRef.current.value = '';
  };

  const handleInsertTable = () => {
    const tableHtml =
      '<table style="width: 100%; border-collapse: collapse; margin: 10px 0; font-size: 13px;">' +
      '<thead><tr>' +
      '<th style="padding: 6px 10px; text-align: left;">Structure / Parameter</th>' +
      '<th style="padding: 6px 10px; text-align: left;">Measurement / Finding</th>' +
      '<th style="padding: 6px 10px; text-align: left;">Comment</th>' +
      '</tr></thead><tbody>' +
      '<tr><td style="padding: 6px 10px;">—</td><td style="padding: 6px 10px;">—</td><td style="padding: 6px 10px;">—</td></tr>' +
      '<tr><td style="padding: 6px 10px;">—</td><td style="padding: 6px 10px;">—</td><td style="padding: 6px 10px;">—</td></tr>' +
      '</tbody></table><p><br/></p>';
    insertHtmlAtSelection(tableHtml);
  };

  // Find & Replace inside text nodes only (never corrupts HTML tags)
  const handleReplaceInEditor = (replaceAll = false) => {
    if (disabled || !editorRef.current || !findTerm) return;
    pushHistorySnapshot(editorRef.current.innerHTML);
    const escapedTerm = findTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escapedTerm, replaceAll ? 'gi' : 'i');
    const walker = document.createTreeWalker(editorRef.current, NodeFilter.SHOW_TEXT);
    let count = 0;
    let node;
    while ((node = walker.nextNode())) {
      if (!node.nodeValue) continue;
      if (regex.test(node.nodeValue)) {
        if (replaceAll) {
          const matches = node.nodeValue.match(new RegExp(escapedTerm, 'gi'));
          count += matches ? matches.length : 0;
          node.nodeValue = node.nodeValue.replace(new RegExp(escapedTerm, 'gi'), replaceTerm);
        } else {
          node.nodeValue = node.nodeValue.replace(regex, replaceTerm);
          count += 1;
          break;
        }
      }
    }
    if (count > 0) {
      emitChange({ immediateSnapshot: true });
      setFindFeedback(`Replaced ${count} occurrence${count > 1 ? 's' : ''}.`);
    } else {
      setFindFeedback(`No matches found for "${findTerm}".`);
    }
  };

  const handleEditorClick = (e) => {
    if (disabled) return;
    if (e.target.tagName === 'IMG' && editorRef.current) {
      setSelectedImg(e.target);
      const rect = e.target.getBoundingClientRect();
      const editorRect = editorRef.current.getBoundingClientRect();
      setImgToolbarPos({
        top: Math.max(8, rect.top - editorRect.top - 42),
        left: Math.max(8, rect.left - editorRect.left),
      });
    } else {
      setSelectedImg(null);
      saveCurrentSelection();
    }
  };

  const handleStageMouseDown = (e) => {
    if (disabled || !editorRef.current) return;
    // Clicking the gray margin around the white A4 paper focuses the editable document cleanly
    if (e.target === e.currentTarget) {
      e.preventDefault();
      restoreSelection();
    }
  };

  const handleResizeImg = (widthPct) => {
    if (!selectedImg || !editorRef.current) return;
    pushHistorySnapshot(editorRef.current.innerHTML);
    selectedImg.style.width = widthPct;
    selectedImg.style.maxWidth = '100%';
    selectedImg.style.height = 'auto';
    emitChange({ immediateSnapshot: true });
  };

  const handleAlignImg = (align) => {
    if (!selectedImg || !editorRef.current) return;
    pushHistorySnapshot(editorRef.current.innerHTML);
    const parent = selectedImg.parentElement;
    if (parent && (parent.tagName === 'P' || parent.tagName === 'DIV')) {
      parent.style.textAlign = align;
    }
    emitChange({ immediateSnapshot: true });
  };

  const handleDeleteImg = () => {
    if (!selectedImg || !editorRef.current) return;
    pushHistorySnapshot(editorRef.current.innerHTML);
    const parent = selectedImg.parentElement;
    selectedImg.remove();
    if (parent && parent.children.length === 0 && !parent.textContent.trim()) {
      parent.remove();
    }
    setSelectedImg(null);
    emitChange({ immediateSnapshot: true });
  };

  const preventFocusLoss = (e) => {
    e.preventDefault();
  };

  const wordStats = useMemo(() => {
    const plain = extractPlainTextFromHtml(value);
    const words = plain ? plain.split(/\s+/).filter(Boolean).length : 0;
    return { words, chars: plain.length };
  }, [value]);

  return (
    <div className="us-word-editor" data-testid="word-style-ultrasound-editor">
      {/* Finalized Read-Only Unlock Guidance Banner */}
      {disabled && (
        <div className="us-word-editor__locked-banner" role="status">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flex: '1 1 260px' }}>
            <Lock size={15} />
            <span>
              <strong>Viewing Finalized Report (Read-Only):</strong> Finalized reports are locked for clinical audit integrity. Start a new report to edit freely or amend this finalized report.
            </span>
          </div>
          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
            {onStartNewReport && (
              <button
                type="button"
                className="us-word-editor__import-btn"
                onClick={onStartNewReport}
              >
                <Plus size={13} />
                <span>Start New Editable Report</span>
              </button>
            )}
            {onAmendReport && (
              <button
                type="button"
                className="us-word-editor__import-btn"
                onClick={onAmendReport}
              >
                <FileEdit size={13} />
                <span>Amend Report</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Info / Quick-Import Banner */}
      <div className="us-word-editor__hint">
        <div>
          <strong>Word-Style Document Editor:</strong> Click anywhere in the document below to type freely, or copy &amp; paste complete ultrasound reports from Microsoft Word / Google Docs (<code>Ctrl+V</code>) — text automatically adapts to Dark and Light themes while A4 printing stays dark text on white paper.
        </div>
        {!disabled && onImportFromOtherMode && (
          <button
            type="button"
            className="us-word-editor__import-btn"
            onClick={onImportFromOtherMode}
          >
            <FileText size={13} />
            <span>Populate from Current Report Fields</span>
          </button>
        )}
      </div>

      {/* Formatting Toolbar */}
      <div className="us-word-toolbar" role="toolbar" aria-label="Word-style formatting toolbar">
        <select
          aria-label="Font family"
          className="us-word-select"
          disabled={disabled}
          value={editorFont}
          onMouseDown={saveCurrentSelection}
          onChange={(e) => applyCustomFontFamily(e.target.value)}
        >
          {FONT_FAMILIES.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>

        <select
          aria-label="Font size"
          className="us-word-select"
          disabled={disabled}
          value={editorSize}
          onMouseDown={saveCurrentSelection}
          onChange={(e) => applyCustomFontSize(e.target.value)}
        >
          {FONT_SIZES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>

        <select
          aria-label="Paragraph spacing"
          className="us-word-select"
          disabled={disabled}
          value={lineSpacing}
          onMouseDown={saveCurrentSelection}
          onChange={(e) => applyLineSpacing(e.target.value)}
        >
          {LINE_SPACINGS.map((ls) => (
            <option key={ls.value} value={ls.value}>
              {ls.label}
            </option>
          ))}
        </select>

        <span className="us-word-divider" />

        {/* Text Formatting */}
        <button type="button" className="us-word-btn" disabled={disabled} onMouseDown={preventFocusLoss} onClick={() => execCmd('bold')} title="Bold (Ctrl+B)" aria-label="Bold">
          <Bold size={14} />
        </button>
        <button type="button" className="us-word-btn" disabled={disabled} onMouseDown={preventFocusLoss} onClick={() => execCmd('italic')} title="Italic (Ctrl+I)" aria-label="Italic">
          <Italic size={14} />
        </button>
        <button type="button" className="us-word-btn" disabled={disabled} onMouseDown={preventFocusLoss} onClick={() => execCmd('underline')} title="Underline (Ctrl+U)" aria-label="Underline">
          <Underline size={14} />
        </button>

        {/* Text Color */}
        <label className="us-word-color-wrap" title="Text Color" onMouseDown={saveCurrentSelection}>
          <span style={{ fontWeight: 800, fontSize: '0.75rem', borderBottom: `3px solid ${textColor}` }}>A</span>
          <input
            type="color"
            aria-label="Text color"
            disabled={disabled}
            value={textColor}
            onChange={(e) => applyTextColor(e.target.value)}
            style={{ width: 0, height: 0, opacity: 0, position: 'absolute' }}
          />
        </label>
        <div className="us-word-swatches" aria-label="Quick text colors">
          {paletteColors.map((c) => (
            <button
              key={c.value}
              type="button"
              disabled={disabled}
              title={c.label}
              aria-label={`Color ${c.label}`}
              className="us-word-swatch"
              style={{ background: c.value }}
              onMouseDown={preventFocusLoss}
              onClick={() => applyTextColor(c.value)}
            />
          ))}
        </div>

        <span className="us-word-divider" />

        {/* Headings */}
        <button type="button" className="us-word-btn us-word-btn--text" disabled={disabled} onMouseDown={preventFocusLoss} onClick={() => execCmd('formatBlock', '<h1>')} title="Heading 1">
          H1
        </button>
        <button type="button" className="us-word-btn us-word-btn--text" disabled={disabled} onMouseDown={preventFocusLoss} onClick={() => execCmd('formatBlock', '<h2>')} title="Heading 2">
          H2
        </button>
        <button type="button" className="us-word-btn us-word-btn--text" disabled={disabled} onMouseDown={preventFocusLoss} onClick={() => execCmd('formatBlock', '<h3>')} title="Heading 3">
          H3
        </button>
        <button type="button" className="us-word-btn us-word-btn--text" disabled={disabled} onMouseDown={preventFocusLoss} onClick={() => execCmd('formatBlock', '<p>')} title="Normal Paragraph">
          P
        </button>

        <span className="us-word-divider" />

        {/* Alignment */}
        <button type="button" className="us-word-btn" disabled={disabled} onMouseDown={preventFocusLoss} onClick={() => execCmd('justifyLeft')} title="Align Left" aria-label="Align left">
          <AlignLeft size={14} />
        </button>
        <button type="button" className="us-word-btn" disabled={disabled} onMouseDown={preventFocusLoss} onClick={() => execCmd('justifyCenter')} title="Align Center" aria-label="Align center">
          <AlignCenter size={14} />
        </button>
        <button type="button" className="us-word-btn" disabled={disabled} onMouseDown={preventFocusLoss} onClick={() => execCmd('justifyRight')} title="Align Right" aria-label="Align right">
          <AlignRight size={14} />
        </button>
        <button type="button" className="us-word-btn" disabled={disabled} onMouseDown={preventFocusLoss} onClick={() => execCmd('justifyFull')} title="Justify" aria-label="Justify">
          <AlignJustify size={14} />
        </button>

        <span className="us-word-divider" />

        {/* Lists & Table & Image */}
        <button type="button" className="us-word-btn" disabled={disabled} onMouseDown={preventFocusLoss} onClick={() => execCmd('insertUnorderedList')} title="Bullet List" aria-label="Bullet list">
          <List size={14} />
        </button>
        <button type="button" className="us-word-btn" disabled={disabled} onMouseDown={preventFocusLoss} onClick={() => execCmd('insertOrderedList')} title="Numbered List" aria-label="Numbered list">
          <ListOrdered size={14} />
        </button>
        <button type="button" className="us-word-btn us-word-btn--text" disabled={disabled} onMouseDown={preventFocusLoss} onClick={handleInsertTable} title="Insert Clinical Table">
          <TableIcon size={13} />
          <span>Table</span>
        </button>
        <button
          type="button"
          className="us-word-btn us-word-btn--text"
          disabled={disabled}
          onMouseDown={saveCurrentSelection}
          onClick={() => imageInputRef.current?.click()}
          title="Insert Ultrasound Image"
        >
          <ImagePlus size={13} />
          <span>Image</span>
        </button>
        <input
          ref={imageInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          multiple
          style={{ display: 'none' }}
          onChange={handleImageUpload}
        />

        <span className="us-word-divider" />

        {/* Clipboard, Undo, Redo, Select All, Find & Replace, Clear */}
        <button type="button" className="us-word-btn us-word-btn--text" onMouseDown={preventFocusLoss} onClick={handleCopyToolbar} title="Copy (Ctrl+C)" aria-label="Copy">
          <Copy size={13} />
          <span>Copy</span>
        </button>
        <button type="button" className="us-word-btn us-word-btn--text" disabled={disabled} onMouseDown={preventFocusLoss} onClick={handlePasteToolbar} title="Paste (Ctrl+V)" aria-label="Paste">
          <ClipboardPaste size={13} />
          <span>Paste</span>
        </button>
        <button
          type="button"
          className="us-word-btn"
          disabled={disabled || !historyState.canUndo}
          onMouseDown={preventFocusLoss}
          onClick={handleUndo}
          title="Undo (Ctrl+Z)"
          aria-label="Undo"
        >
          <Undo2 size={14} />
        </button>
        <button
          type="button"
          className="us-word-btn"
          disabled={disabled || !historyState.canRedo}
          onMouseDown={preventFocusLoss}
          onClick={handleRedo}
          title="Redo (Ctrl+Y)"
          aria-label="Redo"
        >
          <Redo2 size={14} />
        </button>
        <button type="button" className="us-word-btn us-word-btn--text" onMouseDown={preventFocusLoss} onClick={handleSelectAll} title="Select All (Ctrl+A)" aria-label="Select all">
          <CheckSquare size={13} />
          <span>All</span>
        </button>
        <button
          type="button"
          className={`us-word-btn us-word-btn--text ${findOpen ? 'is-active' : ''}`}
          disabled={disabled}
          onClick={() => {
            setFindOpen((prev) => !prev);
            setFindFeedback('');
          }}
          title="Find and Replace (Ctrl+F)"
        >
          <Search size={13} />
          <span>Find</span>
        </button>
        <button type="button" className="us-word-btn" disabled={disabled} onMouseDown={preventFocusLoss} onClick={handleClearFormatting} title="Clear Formatting" aria-label="Clear formatting">
          <RemoveFormatting size={14} />
        </button>
      </div>

      {clipboardNotice && (
        <div className="us-word-clipboard-notice" role="status">
          {clipboardNotice}
        </div>
      )}

      {/* Collapsible Find & Replace Bar */}
      {findOpen && !disabled && (
        <div className="us-word-findbar">
          <input
            type="text"
            className="us-word-find-input"
            placeholder="Find text…"
            value={findTerm}
            onChange={(e) => setFindTerm(e.target.value)}
          />
          <input
            type="text"
            className="us-word-find-input"
            placeholder="Replace with…"
            value={replaceTerm}
            onChange={(e) => setReplaceTerm(e.target.value)}
          />
          <button type="button" className="us-word-btn us-word-btn--text" onClick={() => handleReplaceInEditor(false)}>
            Replace
          </button>
          <button type="button" className="us-word-btn us-word-btn--text" onClick={() => handleReplaceInEditor(true)}>
            Replace All
          </button>
          {findFeedback && <span className="us-word-find-status">{findFeedback}</span>}
          <button type="button" className="us-word-btn" onClick={() => setFindOpen(false)} aria-label="Close find bar">
            <X size={13} />
          </button>
        </div>
      )}

      {/* A4 Page Canvas */}
      <div className="us-word-stage" onMouseDown={handleStageMouseDown}>
        {selectedImg && !disabled && (
          <div
            className="us-word-img-bar"
            style={{ top: `${imgToolbarPos.top}px`, left: `${imgToolbarPos.left}px` }}
          >
            <span>Image:</span>
            {['25%', '50%', '75%', '100%'].map((pct) => (
              <button key={pct} type="button" onMouseDown={preventFocusLoss} onClick={() => handleResizeImg(pct)}>
                {pct}
              </button>
            ))}
            <span>|</span>
            <button type="button" onMouseDown={preventFocusLoss} onClick={() => handleAlignImg('left')}>Left</button>
            <button type="button" onMouseDown={preventFocusLoss} onClick={() => handleAlignImg('center')}>Center</button>
            <button type="button" onMouseDown={preventFocusLoss} onClick={() => handleAlignImg('right')}>Right</button>
            <span>|</span>
            <button type="button" className="is-danger" onMouseDown={preventFocusLoss} onClick={handleDeleteImg}>Delete</button>
          </div>
        )}

        <div
          ref={editorRef}
          role="textbox"
          aria-multiline="true"
          aria-readonly={disabled}
          aria-label="Word-style ultrasound report document editor"
          contentEditable={!disabled}
          suppressContentEditableWarning
          spellCheck
          tabIndex={disabled ? -1 : 0}
          onInput={() => {
            saveCurrentSelection();
            emitChange({ immediateSnapshot: false });
          }}
          onKeyDown={handleKeyDown}
          onKeyUp={saveCurrentSelection}
          onMouseUp={saveCurrentSelection}
          onFocus={saveCurrentSelection}
          onPaste={handlePaste}
          onClick={handleEditorClick}
          className={`us-word-paper ${disabled ? 'is-readonly' : 'is-editable'}`}
          data-editor-theme={activeTheme}
          style={{
            fontFamily: editorFont,
            fontSize: editorSize,
            lineHeight: lineSpacing,
          }}
          data-placeholder={placeholder}
        />
      </div>

      {/* Status Footer */}
      <div className="us-word-footer">
        <span>
          <strong>A4 Page Layout Canvas</strong> · {disabled ? 'Finalized (Read-Only)' : 'Editable · Ctrl+V Word paste, Ctrl+A, Ctrl+Z/Y active'}
        </span>
        <span>
          {wordStats.words} words · {wordStats.chars} chars
        </span>
      </div>
    </div>
  );
}
