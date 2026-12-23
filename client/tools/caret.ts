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

// Where the text goes when it comes from outside of the editor (quick access, voice): the field that was typed in last

const EDITABLE = '[contenteditable], input, textarea';

let lastField: HTMLElement | null = null;
let lastRange: Range | null = null;
let lastSelection: [number, number] | null = null;

const remember = () => {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || !active.closest('.note-editor') || !active.matches(EDITABLE)) return;
    lastField = active;
    if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
        lastRange = null;
        lastSelection = [active.selectionStart ?? active.value.length, active.selectionEnd ?? active.value.length];
        return;
    }
    const selection = window.getSelection();
    lastSelection = null;
    lastRange = selection?.rangeCount && active.contains(selection.anchorNode) ? selection.getRangeAt(0).cloneRange() : null;
};

// Keeps track of the field with the caret for as long as the app runs
const trackCaret = (): (() => void) => {
    const events = ['focusin', 'focusout', 'selectionchange', 'keyup', 'pointerup'] as const;
    events.forEach((name) => document.addEventListener(name, remember));
    return () => events.forEach((name) => document.removeEventListener(name, remember));
};

// With atEnd the caret goes to the end of the field, else to where it was last
const placeCaret = (field: HTMLElement, atEnd = false) => {
    if (!field.isConnected) return false;
    // A field is not editable while a format mode is on, until it has the focus
    if (!field.isContentEditable && !(field instanceof HTMLInputElement) && !(field instanceof HTMLTextAreaElement)) {
        field.contentEditable = 'true';
    }
    field.focus({ preventScroll: true });
    if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
        const [start, end] = (!atEnd && lastSelection) || [field.value.length, field.value.length];
        field.setSelectionRange(start, end);
    } else {
        const selection = window.getSelection();
        selection?.removeAllRanges();
        if (!atEnd && lastRange && field.contains(lastRange.startContainer)) {
            selection?.addRange(lastRange);
        } else {
            const range = document.createRange();
            range.selectNodeContents(field);
            range.collapse(false);
            selection?.addRange(range);
        }
    }
    return true;
};

// The character in front of the caret, '' at the start of a field
const charBeforeCaret = (field: HTMLElement): string => {
    if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
        return field.value.charAt((field.selectionStart ?? 0) - 1);
    }
    const range = window.getSelection()?.rangeCount ? window.getSelection()?.getRangeAt(0) : null;
    if (!range || !range.collapsed || range.startOffset === 0) return '';
    const node = range.startContainer;
    return node instanceof Text ? node.data.charAt(range.startOffset - 1) : '';
};

// Types the text at the caret of the last field, false if there is none. Spoken text is set off from the word before it.
const insertAtCaret = (text: string, spoken = false): boolean => {
    if (!lastField || !placeCaret(lastField)) return false;
    const before = spoken ? charBeforeCaret(lastField) : '';
    document.execCommand('insertText', false, before && !/\s/.test(before) ? ` ${text}` : text);
    remember();
    return true;
};

// The blocks of the note in view, in the order of the numbers shown with the voice mode
const blocksInView = (): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>('.note-editor .text-block'));

// Puts the caret at the end of the first field of the block with the number (1 based)
const focusBlockNumber = (index: number): boolean => {
    const block = blocksInView()[index - 1];
    const field = block?.querySelector<HTMLElement>('.rich-text-editor, textarea, input:not([type=checkbox])');
    if (!block || !field) return false;
    block.scrollIntoView({ block: 'center', behavior: 'smooth' });
    lastField = field;
    // The focus event remembers the caret the browser puts at the start, so what is remembered is set after it
    const placed = placeCaret(field, true);
    remember();
    return placed;
};

// Selects the block before or after the one with the caret (the first one if there is none), false at the ends
const focusRelativeBlock = (delta: 1 | -1): number | null => {
    const blocks = blocksInView();
    const current = blocks.findIndex((block) => block.contains(document.activeElement) || (lastField !== null && block.contains(lastField)));
    const target = current === -1 ? (delta === 1 ? 0 : blocks.length - 1) : current + delta;
    if (target < 0 || target >= blocks.length) return null;
    return focusBlockNumber(target + 1) ? target + 1 : null;
};

// Whether a field of the note has the focus right now
const hasFieldFocus = (): boolean => {
    const active = document.activeElement;
    return active instanceof HTMLElement && !!active.closest('.note-editor') && active.matches(EDITABLE);
};

// Whether there is a field to type in, the one with the focus or the one that had it last
const hasTypingTarget = (): boolean => hasFieldFocus() || (lastField?.isConnected ?? false);

// A line break at the caret of the last field, false where there is none to break
const breakLine = (): boolean => {
    if (!lastField || lastField instanceof HTMLInputElement || !placeCaret(lastField)) return false;
    document.execCommand('insertLineBreak');
    remember();
    return true;
};

const blur = () => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    window.getSelection()?.removeAllRanges();
};

export { blocksInView, blur, breakLine, focusBlockNumber, focusRelativeBlock, hasFieldFocus, hasTypingTarget, insertAtCaret, trackCaret };
