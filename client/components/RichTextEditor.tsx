/**
 * @license
 * Copyright (C) 2024-2026 Burak Günaydin
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 */

// React imports
import { useRef, useCallback, useEffect, useState } from 'react';

// Components
import { TeaDatePicker, TeaTimePicker } from '@teatype/components';
import { applyFormatMode } from '@/components/WordComponent';
import LinkModal from '@/components/LinkModal';
import { findDate, formatDate, type iFoundDate } from '@/tools/dates';
import { CHECKBOX_DONE, CHECKBOX_OPEN, DEFAULT_LIST_OPTIONS, convertPastedLists, decoratorOf, isCheckbox, isIndent as isIndentWord, nextLineStart, shiftedItem } from '@/tools/lists';
import { shortcutOf } from '@/tools/shortcuts';
import useLongPress from '@/hooks/useLongPress';
import { findTime, formatTime, type iFoundTime } from '@/tools/times';

// Types
import { createWord, HYPERLINKS_ENABLED, iListOptions, iWord, iWordFormat, tFormatMode } from '@/types';

// The modes that need a color or an anchor note chosen before they format anything
const PICKED_MODES: tFormatMode[] = ['color', 'highlight', 'anchor'];

// Marks the caret in a copy of the text, a character that is not typed
// The state of every checkbox line: the box is a word at the start of a line, after the indentation
const checkboxLines = (wordList: iWord[]): ('open' | 'done' | null)[] => {
    const states: ('open' | 'done' | null)[] = [];
    let atStart = true;
    let state: 'open' | 'done' | null = null;
    wordList.forEach((word) => {
        if (word.text === '\n') {
            atStart = true;
            state = null;
        } else if (atStart && isIndentWord(word.text)) {
            states.push(null);
        } else {
            if (atStart && isCheckbox(word.text)) state = word.text === CHECKBOX_DONE ? 'done' : 'open';
            atStart = false;
            states.push(state);
        }
    });
    return states;
};

// What the boxes of the words look like, only a change of it needs the editor to be drawn again
const checkboxSignature = (wordList: iWord[]): string => {
    let atStart = true;
    let signature = '';
    wordList.forEach((word) => {
        if (word.text === '\n') atStart = true;
        else if (atStart && !isIndentWord(word.text)) {
            atStart = false;
            if (isCheckbox(word.text)) signature += word.text;
        }
    });
    return signature;
};

const textLengthOf = (node: Node): number => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent?.length ?? 0;
    if (node.nodeName === 'BR') return 1;
    return Array.from(node.childNodes).reduce((sum, child) => sum + textLengthOf(child), 0);
};

// The caret as a count of characters from the start of the editor (a line break counts one), null if it is not in there
const caretOffsetIn = (root: HTMLElement): number | null => {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || !selection.isCollapsed) return null;
    const { anchorNode, anchorOffset } = selection;
    if (!anchorNode || !root.contains(anchorNode)) return null;
    let total = 0;
    const walk = (node: Node): boolean => {
        if (node === anchorNode) {
            if (node.nodeType === Node.TEXT_NODE) total += anchorOffset;
            else for (let i = 0; i < anchorOffset; i++) total += textLengthOf(node.childNodes[i]);
            return true;
        }
        if (node.nodeType === Node.TEXT_NODE || node.nodeName === 'BR') {
            total += textLengthOf(node);
            return false;
        }
        return Array.from(node.childNodes).some(walk);
    };
    walk(root);
    return total;
};

const placeCaretAtOffset = (root: HTMLElement, offset: number) => {
    let left = Math.max(0, offset);
    const range = document.createRange();
    const walk = (node: Node): boolean => {
        if (node.nodeType === Node.TEXT_NODE) {
            const length = node.textContent?.length ?? 0;
            if (left <= length) {
                range.setStart(node, left);
                return true;
            }
            left -= length;
            return false;
        }
        if (node.nodeName === 'BR') {
            if (left === 0) {
                range.setStartBefore(node);
                return true;
            }
            left -= 1;
            return false;
        }
        return Array.from(node.childNodes).some(walk);
    };
    if (walk(root)) range.collapse(true);
    else {
        range.selectNodeContents(root);
        range.collapse(false);
    }
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
};

const CARET_MARK = '\uE000';
// Marks the ends of a selection in a copy of the editor
const SELECTION_START = '\uE001';
const SELECTION_END = '\uE002';
const SELECTION_MARKS = /[\uE001\uE002]/g;

interface iRichTextEditorProps {
    formatMode: tFormatMode;
    placeholder?: string;
    selectedColor: string;
    selectedSize: string;
    selectedAnchorId?: string | null;
    // Counts the colors and anchors that were picked: a pick formats the selection, the mode itself does not
    formatPicks?: number;
    words: iWord[];

    variant?: 'code'; // Shifted to the right with a gray line and a monospaced font
    listOptions?: iListOptions; // The decorators of lists that are typed or pasted

    // A right-click on selected text: take() cuts the selection out of the text and returns it and what remains
    onSelectionMenu?: (menu: { x: number; y: number; take: () => { selected: iWord[]; remaining: iWord[] } }) => void;
    onOpenAnchor?: (noteId: string) => void;
    autoFocus?: boolean; // Takes the focus and scrolls into view when it appears, for a block that was just added
    onAutoFocused?: () => void;
    onWordsChange: (words: iWord[]) => void;
    onAddBlockAfter: () => void;
    onClearFormatMode?: () => void;

    // For the fields of a checklist or a table: no lists, Enter is the field's own, and the keys of the field go first
    plain?: boolean;
    className?: string;
    onEnter?: () => void;
    // Returns true when the key was dealt with
    onKeyDownFirst?: (event: React.KeyboardEvent<HTMLDivElement>) => boolean | void;
    // Returns true when the pasted text was dealt with, else it is inserted as it is
    onPasteText?: (text: string) => boolean | void;
    registerEditor?: (element: HTMLDivElement | null) => void;
}

const linkTitle = (url: string): string => `${url} (Ctrl+click to open)`;
const escapeAttribute = (value: string): string =>
    value.replace(/[&"<>]/g, (char) => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' })[char] as string);

// Link modal state
interface iLinkModalState {
    currentLink?: string;
    isOpen: boolean;
    position: { x: number; y: number };
    // Where the words are: blurring the editor to type the URL gives them new ids
    wordIndexes: number[];
    wordText: string;
}

const placeCaretAtEnd = (element: HTMLElement) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    range.collapse(false);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
};

// Generate inline styles from word format
const getWordStyle = (format: iWordFormat): React.CSSProperties => {
    const style: React.CSSProperties = {};

    if (format.bold) style.fontWeight = 'bold';
    if (format.italic) style.fontStyle = 'italic';
    if (format.underline) style.textDecoration = (style.textDecoration || '') + ' underline';
    if (format.strikethrough) style.textDecoration = (style.textDecoration || '') + ' line-through';
    // 'inherit' means use the default text color, so don't set any color style
    if (format.color && format.color !== 'inherit') style.color = format.color;
    if (format.highlight) style.backgroundColor = format.highlight;
    if (HYPERLINKS_ENABLED && format.link) {
        if (!format.color || format.color === 'inherit') style.color = '#0a84ff';
        style.textDecoration = (style.textDecoration || '') + ' underline';
        style.cursor = 'pointer';
    }

    switch (format.fontSize) {
        case 'tiny':
            style.fontSize = '0.75em';
            break;
        case 'smaller':
            style.fontSize = '0.85em';
            break;
        case 'large':
            style.fontSize = '1.1em';
            break;
        case 'larger':
            style.fontSize = '1.25em';
            break;
        case 'huge':
            style.fontSize = '1.5em';
            break;
    }

    return style;
};

// Convert CSS style object to inline style string
const styleToString = (style: React.CSSProperties): string => {
    return Object.entries(style)
        .map(([key, value]) => {
            const cssKey = key.replace(/([A-Z])/g, '-$1').toLowerCase();
            return `${cssKey}: ${value}`;
        })
        .join('; ');
};

export const RichTextEditor: React.FC<iRichTextEditorProps> = ({
    words,
    formatMode,
    selectedColor,
    selectedSize: _selectedSize,
    selectedAnchorId,
    formatPicks = 0,
    onOpenAnchor,
    autoFocus,
    onAutoFocused,
    onWordsChange,
    onAddBlockAfter,
    onClearFormatMode,
    onSelectionMenu,
    variant,
    plain,
    className,
    onEnter,
    onKeyDownFirst,
    onPasteText,
    registerEditor,
    listOptions = DEFAULT_LIST_OPTIONS,
    placeholder = 'Click to edit...',
}) => {
    const editorRef = useRef<HTMLDivElement | null>(null);
    const [isFocused, setIsFocused] = useState(false);
    const wordsRef = useRef(words);
    // The markup of the words as the editor last knew them, to tell a change from outside (undo) from its own
    const renderedHtmlRef = useRef('');

    // Link modal state
    const [linkModal, setLinkModal] = useState<iLinkModalState>({
        isOpen: false,
        wordIndexes: [],
        currentLink: undefined,
        wordText: '',
        position: { x: 0, y: 0 },
    });

    // The calendar of the date that was opened (Ctrl+click, or a tap on a touch screen)
    const [datePicker, setDatePicker] = useState<({ span: HTMLElement; x: number; y: number } & iFoundDate) | null>(null);
    // The clock of a time, opened the same way
    const [timePicker, setTimePicker] = useState<({ span: HTMLElement; x: number; y: number } & iFoundTime) | null>(null);

    // Keep wordsRef in sync
    useEffect(() => {
        wordsRef.current = words;
    }, [words]);

    // Update DOM to reflect words - call this after formatting
    const updateDOMContent = useCallback((wordList: iWord[]) => {
        if (!editorRef.current) return;
        const html = renderWordsAsHTML(wordList);
        if (html) {
            editorRef.current.innerHTML = html;
        }
    }, []);

    // Update styles of specific words in-place without rewriting DOM (preserves cursor)
    const updateWordStylesInPlace = useCallback((wordIds: string[], wordList: iWord[]) => {
        if (!editorRef.current) return;

        wordIds.forEach((wordId) => {
            const span = editorRef.current?.querySelector(`span[data-word-id="${wordId}"]`);
            if (span && span instanceof HTMLElement) {
                const word = wordList.find((w) => w.id === wordId);
                if (word) {
                    const style = getWordStyle(word.format);
                    const styleStr = styleToString(style);
                    span.setAttribute('style', styleStr);

                    // Update link class
                    if (HYPERLINKS_ENABLED && word.format.link) {
                        span.classList.add('rich-text-editor__linked');
                        span.title = linkTitle(word.format.link);
                    } else {
                        span.classList.remove('rich-text-editor__linked');
                        if (!word.format.anchor) span.removeAttribute('title');
                    }
                    span.classList.toggle('rich-text-editor__anchored', !!word.format.anchor);
                }
            }
        });
    }, []);

    // Render words as HTML with formatting
    const renderWordsAsHTML = useCallback((wordList: iWord[]): string => {
        if (wordList.length === 0 || (wordList.length === 1 && !wordList[0].text)) {
            return '';
        }

        const lines = checkboxLines(wordList);
        let lineIdx = -1;
        return wordList
            .map((word, idx) => {
                if (word.text === '\n') {
                    return '<br>';
                }
                lineIdx++;
                const boxState = lines[lineIdx];
                const isBox = isCheckbox(word.text) && boxState !== null && (idx === 0 || wordList[idx - 1].text === '\n' || isIndentWord(wordList[idx - 1].text));
                if (isBox) {
                    // The space after the box is always there, so that text typed after it is a word of its own. At the end of
                    // a line it is a fixed one, a normal space would not be shown there.
                    const last = idx === wordList.length - 1 || wordList[idx + 1].text === '\n';
                    return `<span data-word-id="${word.id}" class="rich-text-editor__word rich-text-editor__checkbox rich-text-editor__checkbox--${boxState}">${word.text}</span>${last ? '&nbsp;' : ' '}`;
                }
                const doneClass = boxState === 'done' ? ' rich-text-editor__done' : '';

                if (word.text === '\t') {
                    return `<span data-word-id="${word.id}" class="rich-text-editor__tab">\t</span>`;
                }

                // Handle non-breaking space indent markers (4 nbsp)
                if (word.text === '\u00A0\u00A0\u00A0\u00A0') {
                    return `<span data-word-id="${word.id}" class="rich-text-editor__indent">\u00A0\u00A0\u00A0\u00A0</span>`;
                }

                const style = getWordStyle(word.format);
                const styleStr = styleToString(style);
                const space =
                    idx < wordList.length - 1 &&
                    wordList[idx + 1]?.text !== '\n' &&
                    wordList[idx + 1]?.text !== '\t' &&
                    wordList[idx + 1]?.text !== '\u00A0\u00A0\u00A0\u00A0'
                        ? ' '
                        : '';

                // Add link class for hyperlinked words (indicator is added via CSS ::after)
                const linkClass = HYPERLINKS_ENABLED && word.format.link ? ' rich-text-editor__linked' : '';

                const anchorClass = word.format.anchor ? ' rich-text-editor__anchored' : '';
                const anchorTitle = word.format.anchor ? ' title="Ctrl+click to open the anchor note"' : '';
                const hyperlinkTitle = HYPERLINKS_ENABLED && word.format.link ? ` title="${escapeAttribute(linkTitle(word.format.link))}"` : '';

                const isDate = findDate(word.text) !== null;
                const isTime = !isDate && findTime(word.text) !== null;
                const dateClass = isDate ? ' rich-text-editor__date' : isTime ? ' rich-text-editor__time' : '';
                const title = isDate
                    ? ' title="Ctrl+click or long press to open the calendar"'
                    : isTime
                      ? ' title="Ctrl+click or long press to open the clock"'
                      : hyperlinkTitle || anchorTitle;

                if (styleStr || linkClass || anchorClass || isDate || isTime) {
                    return `<span data-word-id="${word.id}" class="rich-text-editor__word${linkClass}${anchorClass}${dateClass}${doneClass}"${title} style="${styleStr}">${word.text}</span>${space}`;
                }
                return `<span data-word-id="${word.id}" class="rich-text-editor__word${doneClass}">${word.text}</span>${space}`;
            })
            .join('');
    }, []);

    // Reports new words and remembers what they look like, so they are not mistaken for an outside change
    const emit = useCallback(
        (next: iWord[]) => {
            wordsRef.current = next;
            renderedHtmlRef.current = renderWordsAsHTML(next);
            onWordsChange(next);
        },
        [onWordsChange, renderWordsAsHTML],
    );

    // Parse HTML content back to words
    const parseHTMLToWords = useCallback((element: HTMLElement): iWord[] => {
        const result: iWord[] = [];

        const processNode = (node: Node) => {
            if (node.nodeType === Node.TEXT_NODE) {
                const text = node.textContent || '';
                // Split by whitespace while preserving it (including tabs)
                const parts = text.split(/(\s+)/);

                // Check if this text node is inside a word span with existing ID
                const parentSpan = node.parentElement;
                const parentWordId = parentSpan?.tagName === 'SPAN' ? parentSpan.getAttribute('data-word-id') : null;
                const existingWord = parentWordId ? wordsRef.current.find((w) => w.id === parentWordId) : null;

                parts.forEach((part) => {
                    if (part === '\n' || part.includes('\n')) {
                        // Handle newlines
                        const lines = part.split('\n');
                        lines.forEach((line, idx) => {
                            if (line.trim()) {
                                line.split(/\s+/)
                                    .filter(Boolean)
                                    .forEach((word) => {
                                        result.push(createWord(word));
                                    });
                            } else if (line.includes('\t')) {
                                // Preserve tabs
                                const tabCount = (line.match(/\t/g) || []).length;
                                for (let i = 0; i < tabCount; i++) {
                                    result.push(createWord('\t'));
                                }
                            }
                            if (idx < lines.length - 1) {
                                result.push(createWord('\n'));
                            }
                        });
                    } else if (part === '\t' || part.includes('\t')) {
                        // Handle tabs
                        const tabCount = (part.match(/\t/g) || []).length;
                        for (let i = 0; i < tabCount; i++) {
                            result.push(createWord('\t'));
                        }
                        // Also handle any non-tab content mixed with tabs
                        const nonTabParts = part.split('\t').filter(Boolean);
                        nonTabParts.forEach((nonTab) => {
                            if (nonTab.trim()) {
                                result.push(createWord(nonTab.trim()));
                            }
                        });
                    } else if (part.includes('\u00A0')) {
                        // Handle non-breaking spaces (used for fake tabs/indentation)
                        // Count groups of 4 non-breaking spaces as indent markers
                        const nbspCount = (part.match(/\u00A0/g) || []).length;
                        if (nbspCount >= 4) {
                            // Store as indent word (4 nbsp = 1 indent)
                            const indentCount = Math.floor(nbspCount / 4);
                            for (let i = 0; i < indentCount; i++) {
                                result.push(createWord('\u00A0\u00A0\u00A0\u00A0'));
                            }
                        }
                    } else if (part.trim()) {
                        // Regular word - preserve ID and format if from existing word span
                        if (existingWord && part.trim() === existingWord.text.trim()) {
                            // Preserve the existing word with its ID and format
                            result.push({ ...existingWord });
                        } else if (parentSpan && parentSpan.tagName === 'SPAN') {
                            // Parse format from the existing word or span styles
                            let format: iWordFormat = {};

                            if (existingWord) {
                                format = { ...existingWord.format };
                            } else {
                                // Parse styles from the element
                                const style = parentSpan.style;
                                if (style.fontWeight === 'bold') format.bold = true;
                                if (style.fontStyle === 'italic') format.italic = true;
                                if (style.textDecoration?.includes('underline')) format.underline = true;
                                if (style.textDecoration?.includes('line-through')) format.strikethrough = true;
                                if (style.color) format.color = style.color;
                                if (style.backgroundColor) format.highlight = style.backgroundColor;
                                if (style.fontSize) {
                                    const fs = style.fontSize;
                                    if (fs === '0.75em') format.fontSize = 'tiny';
                                    else if (fs === '0.85em') format.fontSize = 'smaller';
                                    else if (fs === '1.1em') format.fontSize = 'large';
                                    else if (fs === '1.25em') format.fontSize = 'larger';
                                    else if (fs === '1.5em') format.fontSize = 'huge';
                                }
                            }

                            result.push(createWord(part.trim(), format));
                        } else {
                            result.push(createWord(part.trim()));
                        }
                    }
                });
            } else if (node.nodeType === Node.ELEMENT_NODE) {
                const el = node as HTMLElement;

                if (el.tagName === 'BR') {
                    // Always add newline for BR - this allows empty lines
                    result.push(createWord('\n'));
                    return;
                }

                if (el.tagName === 'DIV' && result.length > 0) {
                    // New div means new line (contenteditable behavior)
                    // Only add if last isn't already a newline
                    const lastWord = result[result.length - 1];
                    if (lastWord && lastWord.text !== '\n') {
                        result.push(createWord('\n'));
                    }
                }

                // Process children
                el.childNodes.forEach((child) => processNode(child));
            }
        };

        element.childNodes.forEach((child) => processNode(child));

        // Don't strip trailing newlines anymore - preserve them for empty lines
        // Only remove excessive consecutive newlines (more than 2)
        const cleaned: iWord[] = [];
        let consecutiveNewlines = 0;

        for (const word of result) {
            if (word.text === '\n') {
                consecutiveNewlines++;
                // Allow up to 2 consecutive newlines (one empty line)
                if (consecutiveNewlines <= 2) {
                    cleaned.push(word);
                }
            } else {
                consecutiveNewlines = 0;
                cleaned.push(word);
            }
        }

        // Remove leading newlines only
        while (cleaned.length > 0 && cleaned[0].text === '\n') {
            cleaned.shift();
        }

        // The words on screen are only rewritten when the editor loses focus, so what is being typed is not cut short
        const isBlank = (word: iWord) =>
            ['\n', '\t', '\u00A0\u00A0\u00A0\u00A0'].includes(word.text) || !word.text.trim();
        while (cleaned.length > 0 && isBlank(cleaned[0])) cleaned.shift();
        while (cleaned.length > 0 && isBlank(cleaned[cleaned.length - 1])) cleaned.pop();
        if (cleaned.length > 0) {
            cleaned[0] = { ...cleaned[0], text: cleaned[0].text.trim() };
            cleaned[cleaned.length - 1] = {
                ...cleaned[cleaned.length - 1],
                text: cleaned[cleaned.length - 1].text.trim(),
            };
        }

        if (cleaned.length === 0) {
            return [createWord('')];
        }

        return cleaned;
    }, []);

    // Save cursor position
    const saveCursorPosition = useCallback((): { start: number; end: number } | null => {
        const selection = window.getSelection();
        if (!selection || !selection.rangeCount || !editorRef.current) return null;

        const range = selection.getRangeAt(0);
        const preRange = range.cloneRange();
        preRange.selectNodeContents(editorRef.current);
        preRange.setEnd(range.startContainer, range.startOffset);
        const start = preRange.toString().length;

        const endRange = range.cloneRange();
        endRange.selectNodeContents(editorRef.current);
        endRange.setEnd(range.endContainer, range.endOffset);
        const end = endRange.toString().length;

        return { start, end };
    }, []);

    // Restore cursor position
    const restoreCursorPosition = useCallback((pos: { start: number; end: number }) => {
        if (!editorRef.current) return;

        const selection = window.getSelection();
        if (!selection) return;

        const range = document.createRange();
        let charCount = 0;
        let startNode: Node | null = null;
        let startOffset = 0;
        let endNode: Node | null = null;
        let endOffset = 0;

        const traverse = (node: Node): boolean => {
            if (node.nodeType === Node.TEXT_NODE) {
                const text = node.textContent || '';
                const textLen = text.length;

                if (!startNode && charCount + textLen >= pos.start) {
                    startNode = node;
                    startOffset = pos.start - charCount;
                }

                if (!endNode && charCount + textLen >= pos.end) {
                    endNode = node;
                    endOffset = pos.end - charCount;
                    return true; // Done
                }

                charCount += textLen;
            } else if (node.nodeType === Node.ELEMENT_NODE) {
                if ((node as HTMLElement).tagName === 'BR') {
                    charCount += 1;
                    if (!startNode && charCount >= pos.start) {
                        startNode = node;
                        startOffset = 0;
                    }
                    if (!endNode && charCount >= pos.end) {
                        endNode = node;
                        endOffset = 0;
                    }
                } else {
                    for (const child of Array.from(node.childNodes)) {
                        if (traverse(child)) return true;
                    }
                }
            }
            return false;
        };

        traverse(editorRef.current);

        if (startNode && endNode) {
            try {
                range.setStart(startNode, startOffset);
                range.setEnd(endNode, endOffset);
                selection.removeAllRanges();
                selection.addRange(range);
            } catch {
                // Cursor position failed, that's okay
            }
        }
    }, []);

    // The words the selection touches. A copy of the editor gets a mark at each end of the selection and is parsed like the
    // editor is on input, because text that was typed has no word spans yet, so the spans cannot tell which words are selected.
    const getSelectedWords = useCallback((): { words: iWord[]; indices: number[] } | null => {
        const editor = editorRef.current;
        const selection = window.getSelection();
        if (!editor || !selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
        const range = selection.getRangeAt(0);
        if (!range.intersectsNode(editor)) return null;

        const clone = editor.cloneNode(true) as HTMLElement;
        const locate = (node: Node): Node => {
            const path: number[] = [];
            for (let current = node; current !== editor; current = current.parentNode as Node) {
                path.unshift(Array.prototype.indexOf.call(current.parentNode?.childNodes, current));
            }
            return path.reduce<Node>((found, index) => found.childNodes[index], clone);
        };
        const mark = (container: Node, offset: number, text: string) => {
            const node = locate(container);
            if (node.nodeType === Node.TEXT_NODE) (node as Text).insertData(offset, text);
            else node.insertBefore(document.createTextNode(text), node.childNodes[offset] ?? null);
        };

        const startsInside = editor.contains(range.startContainer);
        // The end first, so the start keeps its offset
        if (editor.contains(range.endContainer)) mark(range.endContainer, range.endOffset, SELECTION_END);
        if (startsInside) mark(range.startContainer, range.startOffset, SELECTION_START);

        const words: iWord[] = [];
        const indices: number[] = [];
        let selecting = !startsInside;
        parseHTMLToWords(clone).forEach((word) => {
            const clean = word.text.replace(SELECTION_MARKS, '');
            const positionOf = (mark: string) => {
                const at = word.text.indexOf(mark);
                return at < 0 ? -1 : word.text.slice(0, at).replace(SELECTION_MARKS, '').length;
            };
            const start = positionOf(SELECTION_START);
            const end = positionOf(SELECTION_END);
            // A mark that stands alone is no word
            if (!clean) {
                if (start >= 0) selecting = true;
                if (end >= 0) selecting = false;
                return;
            }
            let selected = selecting;
            if (start >= 0) {
                selecting = true;
                selected = start < clean.length;
            }
            if (end >= 0) {
                selecting = false;
                if (end === 0) selected = false;
            }
            if (selected && clean !== '\n') indices.push(words.length);
            words.push({ ...word, text: clean });
        });
        return { words, indices };
    }, [parseHTMLToWords]);

    // Apply formatting to selected words
    const applyFormattingToSelection = useCallback(() => {
        const editor = editorRef.current;
        if (!formatMode || !editor) return false;

        const found = getSelectedWords();
        if (!found || found.indices.length === 0) return false;

        // The words the editor reported last keep their ids and every format, as long as they are still what is on screen
        const base = wordsRef.current.length === found.words.length ? wordsRef.current : found.words;
        const selected = new Set(found.indices);
        const newWords = base.map((word, index) =>
            selected.has(index)
                ? { ...word, format: { ...word.format, ...applyFormatMode(word.format, formatMode, selectedColor, selectedAnchorId) } }
                : word,
        );

        emit(newWords);
        editor.innerHTML = renderWordsAsHTML(newWords);

        // The formatted words stay selected, so another format can follow
        if (isFocused) {
            const first = editor.querySelector(`span[data-word-id="${newWords[found.indices[0]].id}"]`);
            const last = editor.querySelector(`span[data-word-id="${newWords[found.indices[found.indices.length - 1]].id}"]`);
            if (first && last) {
                const range = document.createRange();
                range.setStartBefore(first);
                range.setEndAfter(last);
                const selection = window.getSelection();
                selection?.removeAllRanges();
                selection?.addRange(range);
            }
        }

        // Only clear format mode if editor is focused (typing mode)
        // Keep format mode active for quick formatting in non-edit mode
        if (onClearFormatMode && isFocused) {
            onClearFormatMode();
        }

        return true;
    }, [
        formatMode,
        selectedColor,
        selectedAnchorId,
        getSelectedWords,
        emit,
        renderWordsAsHTML,
        onClearFormatMode,
        isFocused,
    ]);

    // Apply formatting to a single word by ID
    const applyFormattingToWord = useCallback(
        (wordId: string) => {
            if (!formatMode) return;

            const newWords = wordsRef.current.map((word) => {
                if (word.id === wordId) {
                    const updates = applyFormatMode(word.format, formatMode, selectedColor, selectedAnchorId);
                    return { ...word, format: { ...word.format, ...updates } };
                }
                return word;
            });

            emit(newWords);

            // Update style in-place to preserve cursor
            updateWordStylesInPlace([wordId], newWords);

            // Only clear format mode if editor is focused (typing mode)
            // Keep format mode active for quick formatting in non-edit mode
            if (onClearFormatMode && isFocused) {
                onClearFormatMode();
            }
        },
        [formatMode, selectedColor, selectedAnchorId, emit, updateWordStylesInPlace, onClearFormatMode, isFocused],
    );

    // The latest callback, so the timer below does not depend on the identity of it
    const applyToSelectionRef = useRef(applyFormattingToSelection);
    applyToSelectionRef.current = applyFormattingToSelection;

    const openLinkForSelectionRef = useRef<() => void>(() => undefined);

    // Handle format mode changes - apply to selection when format mode is activated
    useEffect(() => {
        // A color or an anchor still has to be chosen, its mode stays open until then
        if (!formatMode || PICKED_MODES.includes(formatMode)) return;
        // Text that is selected gets its link from the dialog, without a selection the next click on a word does
        if (formatMode === 'link') {
            const timer = setTimeout(() => openLinkForSelectionRef.current(), 10);
            return () => clearTimeout(timer);
        }
        // Small delay to let selection settle. It must not be cancelled by a re-render, the mode would never be applied then.
        const timer = setTimeout(() => applyToSelectionRef.current(), 10);
        return () => clearTimeout(timer);
    }, [formatMode]);

    // A color or an anchor that is picked while text is selected goes onto the selection
    const lastPicks = useRef(formatPicks);
    useEffect(() => {
        if (formatPicks === lastPicks.current) return;
        lastPicks.current = formatPicks;
        applyFormattingToSelection();
    }, [formatPicks, applyFormattingToSelection]);

    // Handle input changes
    const handleInput = useCallback(() => {
        if (!editorRef.current) return;

        const newWords = parseHTMLToWords(editorRef.current);

        // A "-" or "*" at the start of a line (after its indentation) followed by text is a bullet, shown with the chosen
        // decorator of its level
        const convertedWords = newWords.map((word, idx) => {
            if (plain || !/^([-*]|\[[oO0xX]?\])$/.test(word.text)) return word;
            let start = idx;
            while (start > 0 && isIndentWord(newWords[start - 1].text)) start--;
            const next = newWords[idx + 1];
            const atStart = start === 0 || newWords[start - 1].text === '\n';
            if (!atStart || !next || next.text === '\n') return word;
            const decorator = decoratorOf(newWords.slice(start, idx + 1), listOptions);
            return decorator ? { ...word, text: decorator } : word;
        });

        const redraw = !plain && checkboxSignature(convertedWords) !== checkboxSignature(wordsRef.current);
        const caret = redraw ? caretOffsetIn(editorRef.current) : null;
        // A typed marker ("[O]") is shorter as a box, the caret moves with the text before it
        const shift = convertedWords.reduce((sum, word, i) => sum + word.text.length - newWords[i].text.length, 0);

        emit(convertedWords);

        // A box that came or went, or was ticked, is drawn from the words
        if (redraw) {
            const editor = editorRef.current;
            editor.innerHTML = renderedHtmlRef.current;
            if (caret !== null) {
                // The words have no empty line at their end, the caret can be in one: it is kept with line breaks
                const missing = caret + shift - textLengthOf(editor);
                if (missing > 0) editor.insertAdjacentHTML('beforeend', '<br>'.repeat(missing + 1));
                placeCaretAtOffset(editor, caret + shift);
            }
        }
    }, [parseHTMLToWords, emit, listOptions, plain]);

    // The words of the line the caret is in, up to the caret. An empty list means the line is empty.
    const lineBeforeCaret = useCallback((): iWord[] | null => {
        const editor = editorRef.current;
        const selection = window.getSelection();
        if (!editor || !selection || selection.rangeCount === 0 || !selection.isCollapsed) return null;
        if (!selection.anchorNode || !editor.contains(selection.anchorNode)) return null;

        const range = document.createRange();
        range.selectNodeContents(editor);
        range.setEnd(selection.anchorNode, selection.anchorOffset);
        const holder = document.createElement('div');
        holder.appendChild(range.cloneContents());
        // Without a mark at the caret the empty end of the text would be trimmed away
        holder.appendChild(document.createTextNode(CARET_MARK));
        const words = parseHTMLToWords(holder);
        const start = words.map((word) => word.text).lastIndexOf('\n') + 1;
        return words
            .slice(start)
            .map((word) => ({ ...word, text: word.text.replace(CARET_MARK, '') }))
            .filter((word) => word.text !== '');
    }, [parseHTMLToWords]);

    // Selects the characters before the caret
    const selectBackward = (count: number) => {
        const selection = window.getSelection();
        for (let i = 0; i < count; i++) selection?.modify('extend', 'backward', 'character');
    };

    // Enter in a list continues it, or ends it on an empty item. False when the caret is not in a list.
    const continuing = useRef(false);
    const continueList = useCallback((): boolean => {
        // The commands below send their own input events
        if (continuing.current) return false;
        const line = lineBeforeCaret();
        const next = line?.length ? nextLineStart(line, listOptions) : null;
        if (!line || !next) return false;
        // An empty item ends the list
        const empty = line.filter((word) => !isIndentWord(word.text)).length === 1;
        continuing.current = true;
        try {
            if (empty) {
                window.getSelection()?.modify('extend', 'backward', 'lineboundary');
                document.execCommand('delete');
            } else {
                document.execCommand('insertLineBreak');
                document.execCommand('insertText', false, `${next} `);
            }
        } finally {
            continuing.current = false;
        }
        return true;
    }, [lineBeforeCaret, listOptions]);

    // Backspace right after a checkbox takes the box away and leaves the text as it is. False when the caret is elsewhere.
    const removeBox = useCallback((): boolean => {
        const line = lineBeforeCaret();
        const rest = line?.filter((word) => !isIndentWord(word.text));
        if (!line || rest?.length !== 1 || !isCheckbox(rest[0].text)) return false;
        const indent = line.filter((word) => isIndentWord(word.text)).map((word) => word.text).join('');
        window.getSelection()?.modify('extend', 'backward', 'lineboundary');
        if (indent) document.execCommand('insertText', false, indent);
        else document.execCommand('delete');
        return true;
    }, [lineBeforeCaret]);

    // A touch keyboard does not always send a key that can be stopped (Enter arrives as "Unidentified"), the paragraph it
    // inserts would then come on top of the item that was made: that break is taken over here as well
    useEffect(() => {
        const editor = editorRef.current;
        if (!editor) return;
        const onBeforeInput = (event: InputEvent) => {
            if (event.inputType === 'deleteContentBackward' && !plain && removeBox()) event.preventDefault();
            if (event.inputType !== 'insertParagraph') return;
            if (onEnter) {
                event.preventDefault();
                onEnter();
            } else if (!plain && continueList()) event.preventDefault();
        };
        editor.addEventListener('beforeinput', onBeforeInput);
        return () => editor.removeEventListener('beforeinput', onBeforeInput);
    }, [continueList, onEnter, plain, removeBox]);

    // Handle keyboard shortcuts
    const handleKeyDown = useCallback(
        (e: React.KeyboardEvent<HTMLDivElement>) => {
            if (onKeyDownFirst?.(e)) return;
            if (shortcutOf(e) === 'newBlock') {
                e.preventDefault();
                onAddBlockAfter();
                return;
            }
            if (e.key === 'Enter' && !e.shiftKey && onEnter) {
                e.preventDefault();
                onEnter();
                return;
            }

            // Lists: a typed marker becomes the decorator, Enter continues the list or ends it on an empty item
            if (!plain && !e.ctrlKey && !e.metaKey && !e.altKey) {
                if (e.key === ' ' && !e.shiftKey) {
                    const line = lineBeforeCaret();
                    const decorator = line ? decoratorOf(line, listOptions) : null;
                    if (line && decorator) {
                        e.preventDefault();
                        selectBackward(line[line.length - 1].text.length);
                        document.execCommand('insertText', false, `${decorator} `);
                        return;
                    }
                }
                if (e.key === 'Backspace' && !e.shiftKey && removeBox()) {
                    e.preventDefault();
                    return;
                }
                if (e.key === 'Enter' && !e.shiftKey && continueList()) {
                    e.preventDefault();
                    return;
                }
            }

            // Tab and Shift+Tab on an empty list item move it a level in or out
            if (!plain && e.key === 'Tab') {
                const line = lineBeforeCaret();
                const shifted = line?.length ? shiftedItem(line, listOptions, e.shiftKey ? -1 : 1) : null;
                if (shifted) {
                    e.preventDefault();
                    window.getSelection()?.modify('extend', 'backward', 'lineboundary');
                    document.execCommand('insertText', false, `${shifted} `);
                    return;
                }
            }

            // Handle Tab key - insert 4 non-breaking spaces instead of tab character
            // Using \u00A0 (non-breaking space) prevents them from being collapsed
            if (!plain && e.key === 'Tab') {
                e.preventDefault();
                document.execCommand('insertText', false, '\u00A0\u00A0\u00A0\u00A0');
                return;
            }

            // Regular Enter inserts newline (default contenteditable behavior)
        },
        [onAddBlockAfter, listOptions, lineBeforeCaret, continueList, removeBox, plain, onEnter, onKeyDownFirst],
    );

    // Opens the menu of the selected text at a point, false when nothing of this editor is selected
    const openSelectionMenu = useCallback(
        (x: number, y: number) => {
            const editor = editorRef.current;
            const selection = window.getSelection();
            if (!onSelectionMenu || !editor || !selection || selection.isCollapsed || selection.rangeCount === 0) return false;
            const range = selection.getRangeAt(0);
            if (!editor.contains(range.commonAncestorContainer)) return false;

            // The menu takes the focus, the range stays valid as long as the text does not change
            const saved = range.cloneRange();
            onSelectionMenu({
                x,
                y,
                take: () => {
                    const holder = document.createElement('div');
                    holder.appendChild(saved.cloneContents());
                    const selected = parseHTMLToWords(holder).map((word) => ({ ...word, id: crypto.randomUUID() }));
                    saved.deleteContents();
                    return { selected, remaining: parseHTMLToWords(editor) };
                },
            });
            return true;
        },
        [onSelectionMenu, parseHTMLToWords],
    );

    // A finger selects text with the menu of the system (copy, paste), it gets no menu of the app: the context menu that
    // Safari may report after a touch is left alone
    const lastPointer = useRef('mouse');
    const handleContextMenu = (event: React.MouseEvent) => {
        if (lastPointer.current === 'touch' || !openSelectionMenu(event.clientX, event.clientY)) return;
        event.preventDefault();
        event.stopPropagation();
    };

    // Handle paste - strip formatting and insert plain text
    const handlePaste = useCallback(
        (e: React.ClipboardEvent) => {
            e.preventDefault();
            const text = e.clipboardData.getData('text/plain');
            if (onPasteText?.(text)) return;
            document.execCommand('insertText', false, plain ? text : convertPastedLists(text, listOptions));
        },
        [listOptions, plain, onPasteText],
    );

    // Handle saving a link to a word
    const handleLinkSave = useCallback(
        (url: string) => {
            if (linkModal.wordIndexes.length === 0) return;

            const newWords = wordsRef.current.map((word, index) => {
                if (linkModal.wordIndexes.includes(index)) {
                    return { ...word, format: { ...word.format, link: url } };
                }
                return word;
            });

            emit(newWords);
            updateDOMContent(newWords);
        },
        [linkModal.wordIndexes, emit, updateDOMContent],
    );

    // Handle deleting a link from a word
    const handleLinkDelete = useCallback(() => {
        if (linkModal.wordIndexes.length === 0) return;

        const newWords = wordsRef.current.map((word, index) => {
            if (linkModal.wordIndexes.includes(index)) {
                const { link: _, ...restFormat } = word.format;
                return { ...word, format: restFormat };
            }
            return word;
        });

        emit(newWords);
        updateDOMContent(newWords);
    }, [linkModal.wordIndexes, emit, updateDOMContent]);

    // Replaces a date with another one, in the style it was written in. The text is the source, like while typing.
    const handleDatePick = useCallback(
        (date: Date) => {
            if (!datePicker) return;
            datePicker.span.textContent = formatDate(date, datePicker);
            setDatePicker(null);
            handleInput();
        },
        [datePicker, handleInput],
    );

    const handleDateClose = useCallback(() => setDatePicker(null), []);

    // Replaces a time with another one, in the style it was written in
    const handleTimePick = useCallback(
        (hours: number, minutes: number) => {
            if (!timePicker) return;
            timePicker.span.textContent = formatTime(hours, minutes, timePicker);
            setTimePicker(null);
            handleInput();
        },
        [timePicker, handleInput],
    );

    const handleTimeClose = useCallback(() => setTimePicker(null), []);

    // Close link modal
    const handleLinkModalClose = useCallback(() => {
        setLinkModal({
            isOpen: false,
            wordIndexes: [],
            currentLink: undefined,
            wordText: '',
            position: { x: 0, y: 0 },
        });
        // Link mode ends with the dialog
        onClearFormatMode?.();
    }, [onClearFormatMode]);

    // Open link modal for a word
    const openLinkModal = useCallback((wordIndexes: number[], wordSpan: Element | Range) => {
        // The words that were linked together are one link
        const link = wordsRef.current[wordIndexes[0]]?.format.link;
        if (link && wordIndexes.length === 1) {
            let from = wordIndexes[0];
            let to = from;
            while (wordsRef.current[from - 1]?.format.link === link) from--;
            while (wordsRef.current[to + 1]?.format.link === link) to++;
            wordIndexes = Array.from({ length: to - from + 1 }, (_, i) => from + i);
        }
        const linked = wordIndexes.map((index) => wordsRef.current[index]).filter(Boolean);
        if (linked.length === 0) return;

        const rect = wordSpan.getBoundingClientRect();
        setLinkModal({
            isOpen: true,
            wordIndexes,
            currentLink: linked[0].format.link,
            wordText: linked.map((w) => w.text).join(' '),
            position: {
                x: rect.left + rect.width / 2,
                y: rect.top,
            },
        });
    }, []);

    openLinkForSelectionRef.current = () => {
        const editor = editorRef.current;
        const found = getSelectedWords();
        // No selection: the link of the word with the caret is edited, if it has one
        if (editor && !found) {
            const node = window.getSelection()?.anchorNode;
            const span = (node instanceof Element ? node : node?.parentElement)?.closest('span[data-word-id]');
            const index = span && editor.contains(span) ? wordsRef.current.findIndex((w) => w.id === span.getAttribute('data-word-id')) : -1;
            if (span && index >= 0 && wordsRef.current[index].format.link) openLinkModal([index], span);
            return;
        }
        // The ids are only known for the words the editor reported
        if (!editor || !found || found.indices.length === 0 || wordsRef.current.length !== found.words.length) return;
        const ids = found.indices;
        // Words that were just typed have no span yet, the selection is where the dialog goes
        const range = window.getSelection()?.rangeCount ? window.getSelection()!.getRangeAt(0) : null;
        const anchor = editor.querySelector(`span[data-word-id="${wordsRef.current[ids[0]].id}"]`) ?? range;
        if (anchor) openLinkModal(ids, anchor);
    };

    // Handle click on words when in format mode (for selection-based formatting)
    // Also handles link clicks (Ctrl+click to open, click to edit)
    const handleClick = useCallback(
        (e: React.MouseEvent) => {
            const target = e.target as HTMLElement;
            const wordSpan = target.closest('span[data-word-id]');

            if (wordSpan) {
                const wordId = wordSpan.getAttribute('data-word-id');
                if (wordId) {
                    const word = wordsRef.current.find((w) => w.id === wordId);

                    // A click on a box ticks it or unticks it
                    if (!plain && wordSpan.classList.contains('rich-text-editor__checkbox') && !formatMode) {
                        e.preventDefault();
                        wordSpan.textContent = wordSpan.textContent === CHECKBOX_DONE ? CHECKBOX_OPEN : CHECKBOX_DONE;
                        handleInput();
                        return;
                    }

                    // Check if it's a linked word
                    if (HYPERLINKS_ENABLED && word?.format.link) {
                        // A tap on a touch screen has no Ctrl: it opens the link, once the block is being edited it
                        // edits it
                        const tapped = (e.nativeEvent as PointerEvent).pointerType === 'touch' && !focusedBeforeTap.current;
                        if (e.ctrlKey || e.metaKey || (tapped && !formatMode)) {
                            // Ctrl+click opens the link
                            e.preventDefault();
                            window.open(word.format.link, '_blank', 'noopener,noreferrer');
                            return;
                        }
                        // Else the click only places the caret, Ctrl+K edits the link of the word it is in
                    }

                    // Ctrl+click on an anchored word opens its anchor note
                    if (word?.format.anchor && (e.ctrlKey || e.metaKey)) {
                        e.preventDefault();
                        onOpenAnchor?.(word.format.anchor);
                        return;
                    }

                    // Ctrl+click on a date opens its calendar, a long press does on a touch screen
                    const found = findDate(wordSpan.textContent ?? '');
                    if (found && (e.ctrlKey || e.metaKey) && !formatMode) {
                        e.preventDefault();
                        const rect = wordSpan.getBoundingClientRect();
                        setDatePicker({ span: wordSpan as HTMLElement, x: rect.left, y: rect.bottom + 6, ...found });
                        return;
                    }

                    // The same for a time, which opens its clock
                    const foundTime = found ? null : findTime(wordSpan.textContent ?? '');
                    if (foundTime && (e.ctrlKey || e.metaKey) && !formatMode) {
                        e.preventDefault();
                        const rect = wordSpan.getBoundingClientRect();
                        setTimePicker({ span: wordSpan as HTMLElement, x: rect.left, y: rect.bottom + 6, ...foundTime });
                        return;
                    }

                    // Handle link format mode - open modal for adding link
                    if (HYPERLINKS_ENABLED && formatMode === 'link') {
                        e.preventDefault();
                        openLinkModal([wordsRef.current.findIndex((w) => w.id === wordId)], wordSpan);
                        return;
                    }
                }
            }

            if (!formatMode || !editorRef.current) return;

            // A color or an anchor is applied by the pick, not by the selection
            if (PICKED_MODES.includes(formatMode)) return;

            // In edit mode with selection, apply formatting to selection
            if (isFocused) {
                const selection = window.getSelection();
                const hasSelection = selection && selection.toString().trim().length > 0;
                if (hasSelection) {
                    applyFormattingToSelection();
                }
            }
        },
        [formatMode, isFocused, applyFormattingToSelection, openLinkModal, onOpenAnchor, plain, handleInput],
    );

    // Handle mousedown for format mode clicking
    const handleMouseDown = useCallback(
        (e: React.MouseEvent) => {
            if (!formatMode || !editorRef.current) return;

            // Link mode is handled by handleClick to open modal
            if (formatMode === 'link') return;

            const target = e.target as HTMLElement;
            const wordSpan = target.closest('span[data-word-id]');

            // If user is focused (editing mode), allow selection for multi-word formatting
            if (isFocused) {
                // Don't prevent default - allow text selection
                // Selection-based formatting is handled by the useEffect that watches formatMode
                return;
            }

            // In non-edit mode (clicking from outside), prevent selection and format single word
            if (wordSpan) {
                e.preventDefault();
                const wordId = wordSpan.getAttribute('data-word-id');
                if (wordId) {
                    applyFormattingToWord(wordId);
                }
            }
        },
        [formatMode, applyFormattingToWord, isFocused],
    );

    // Handle mouseup - only prevent selection in format mode when NOT editing
    const handleMouseUp = useCallback(
        (e: React.MouseEvent) => {
            if (formatMode && !isFocused) {
                e.preventDefault();
                // Clear any accidental selection only in non-edit mode
                window.getSelection()?.removeAllRanges();
            }
        },
        [formatMode, isFocused],
    );

    // Handle selectstart to prevent text selection in format mode when NOT editing
    const handleSelectStart = useCallback(
        (e: React.SyntheticEvent) => {
            if (formatMode && !isFocused) {
                e.preventDefault();
            }
        },
        [formatMode, isFocused],
    );

    // Sync content when words change externally
    useEffect(() => {
        if (!editorRef.current) return;

        const html = renderWordsAsHTML(words);
        if (isFocused) {
            // Undo and redo change the words while the editor is being typed in, what the editor reported itself is already on screen
            if (html !== renderedHtmlRef.current) {
                editorRef.current.innerHTML = html;
                renderedHtmlRef.current = html;
                placeCaretAtEnd(editorRef.current);
            }
            return;
        }

        renderedHtmlRef.current = html;
        if (editorRef.current.innerHTML !== html) {
            editorRef.current.innerHTML = html || `<span class="rich-text-editor__placeholder">${placeholder}</span>`;
        }
    }, [words, isFocused, renderWordsAsHTML, placeholder]);

    // Initial render
    useEffect(() => {
        // The development mode runs this effect twice, the second time after a field was already focused
        if (editorRef.current && editorRef.current !== document.activeElement) {
            const html = renderWordsAsHTML(words);
            renderedHtmlRef.current = html;
            editorRef.current.innerHTML = html || `<span class="rich-text-editor__placeholder">${placeholder}</span>`;
        }
    }, []);

    useEffect(() => {
        const editor = editorRef.current;
        if (!autoFocus || !editor) return;
        // Later than the first render, which still writes the placeholder, and the blocks move into place first
        const timer = setTimeout(() => {
            editor.focus({ preventScroll: true });
            placeCaretAtEnd(editor);
            editor.scrollIntoView({ behavior: 'smooth', block: 'center' });
            onAutoFocused?.();
        }, 80);
        return () => clearTimeout(timer);
    }, [autoFocus]); // eslint-disable-line react-hooks/exhaustive-deps

    const focusedBeforeTap = useRef(false);

    // A long press on a date or a time opens its calendar or clock on a touch screen
    const { handlers: longPress } = useLongPress(({ x, y }) => {
        const span = document.elementFromPoint(x, y)?.closest('span[data-word-id]') as HTMLElement | null;
        if (!span || formatMode || !editorRef.current?.contains(span)) return;
        const rect = span.getBoundingClientRect();
        const foundDate = findDate(span.textContent ?? '');
        if (foundDate) {
            setDatePicker({ span, x: rect.left, y: rect.bottom + 6, ...foundDate });
            return;
        }
        const foundTime = findTime(span.textContent ?? '');
        if (foundTime) setTimePicker({ span, x: rect.left, y: rect.bottom + 6, ...foundTime });
    });

    const handleFocus = () => {
        setIsFocused(true);
        if (editorRef.current) {
            // Remove placeholder if present
            const ph = editorRef.current.querySelector('.rich-text-editor__placeholder');
            if (ph) {
                editorRef.current.innerHTML = '';
            }
        }
    };

    const handleBlur = () => {
        setIsFocused(false);
        handleInput(); // Final save on blur

        // Show placeholder if empty
        if (editorRef.current && !editorRef.current.textContent?.trim()) {
            editorRef.current.innerHTML = `<span class="rich-text-editor__placeholder">${placeholder}</span>`;
        }
    };

    return (
        <>
            <div
                ref={(element) => {
                    editorRef.current = element;
                    registerEditor?.(element);
                }}
                className={`rich-text-editor ${className ?? ''} ${variant ? `rich-text-editor--${variant}` : ''} ${isFocused ? 'rich-text-editor--focused' : ''} ${
                    formatMode ? 'rich-text-editor--format-mode' : ''
                }`}
                contentEditable={!formatMode || isFocused}
                suppressContentEditableWarning
                onInput={handleInput}
                onKeyDown={handleKeyDown}
                onPaste={handlePaste}
                onContextMenu={handleContextMenu}
                onFocus={handleFocus}
                onBlur={handleBlur}
                onClick={handleClick}
                onPointerDown={(event) => {
                    focusedBeforeTap.current = document.activeElement === editorRef.current;
                    lastPointer.current = event.pointerType;
                    longPress.onPointerDown(event);
                }}
                onPointerMove={longPress.onPointerMove}
                onPointerUp={longPress.onPointerUp}
                onPointerCancel={longPress.onPointerCancel}
                onClickCapture={longPress.onClickCapture}
                onMouseDown={handleMouseDown}
                onMouseUp={handleMouseUp}
                onSelect={handleSelectStart}
                spellCheck={false}
                style={formatMode && !isFocused ? { userSelect: 'none', caretColor: 'transparent' } : undefined}
            />
            <LinkModal
                isOpen={linkModal.isOpen}
                currentLink={linkModal.currentLink}
                wordText={linkModal.wordText}
                position={linkModal.position}
                onSave={handleLinkSave}
                onDelete={handleLinkDelete}
                onOpen={(url) => window.open(url, '_blank', 'noopener,noreferrer')}
                onClose={handleLinkModalClose}
            />
            {timePicker && (
                <TeaTimePicker
                    x={timePicker.x}
                    y={timePicker.y}
                    hours={timePicker.hours}
                    minutes={timePicker.minutes}
                    twelve={timePicker.twelve}
                    onPick={handleTimePick}
                    onClose={handleTimeClose}
                />
            )}
            {datePicker && (
                <TeaDatePicker x={datePicker.x} y={datePicker.y} date={datePicker.date} onPick={handleDatePick} onClose={handleDateClose} />
            )}
        </>
    );
};

export default RichTextEditor;
