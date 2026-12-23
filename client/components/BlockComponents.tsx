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
import { useEffect, useRef, useState, type CSSProperties, type FocusEvent, type KeyboardEvent } from 'react';

// TeaType
import { PlusIcon, XIcon } from '@teatype/icons';
import { TeaCheckbox } from '@teatype/components';

// Types
import { SEPARATOR_SIZES, SEPARATOR_WIDTHS, textWords, wordsText } from '@/types';
import type { iChecklistData, iChecklistItem, iSeparatorData, iTableData, iTimerData, iTimerEntry, iWord, tFormatMode, tSeparatorStyle } from '@/types';
import { DEFAULT_TIMER_MS } from '@/types';
import { formatDuration, parseDuration, primeAlerts, stateOf, useNow } from '@/tools/timers';
import RichTextEditor from '@/components/RichTextEditor';
import { TeaButton } from '@teatype/components';

// The components a block can hold besides text. Each edits the data of its block through onChange.
// What the fields need to format their text like the text of any block
interface iRichFieldProps {
    formatMode: tFormatMode;
    selectedColor: string;
    selectedSize: string;
    selectedAnchorId?: string | null;
    formatPicks?: number;
    onOpenAnchor?: (noteId: string) => void;
    onClearFormatMode?: () => void;
    onAddBlockAfter: () => void;
}

interface iBlockContentProps<T> {
    data: T;
    rich: iRichFieldProps;
    autoFocus?: boolean; // The block was just added
    onAutoFocused?: () => void;
    onChange: (data: T) => void;
}

// The lines of pasted text, the newline at its end does not make one more
const pastedLines = (text: string): string[] => text.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n');

// The words of an item, one that was never formatted has none stored
const wordsOfItem = (item: iChecklistItem | iTimerEntry): iWord[] => item.words ?? textWords(item.text, item.id);

// An editor with nothing in it reports one empty word, a field stores none
const normalizedWords = (words: iWord[]): iWord[] => (words.length === 1 && !words[0].text ? [] : words);

const sameWords = (a: iWord[], b: iWord[]): boolean =>
    a.length === b.length && a.every((word, index) => word.text === b[index].text && JSON.stringify(word.format) === JSON.stringify(b[index].format));

// Where the caret is in a field, null when it is not in it
const caretOf = (field: HTMLElement) => {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || !field.contains(selection.anchorNode)) return null;
    const range = selection.getRangeAt(0);
    const before = document.createRange();
    before.selectNodeContents(field);
    before.setEnd(range.startContainer, range.startOffset);
    const after = document.createRange();
    after.selectNodeContents(field);
    after.setStart(range.endContainer, range.endOffset);
    const atStart = before.toString() === '';
    const atEnd = after.toString() === '';
    return { collapsed: selection.isCollapsed, atStart, atEnd, whole: !selection.isCollapsed && atStart && atEnd };
};

// Whether the caret is in the first (up) or last (down) line of a field that wraps
const onEdgeLine = (field: HTMLElement, side: 'up' | 'down'): boolean => {
    const range = window.getSelection()?.getRangeAt(0);
    const caret = range?.getClientRects()[0];
    if (!caret || (caret.height === 0 && caret.top === 0)) return true;
    const box = field.getBoundingClientRect();
    const line = parseFloat(getComputedStyle(field).lineHeight) || 24;
    return side === 'up' ? caret.top - box.top < line * 0.9 : box.bottom - caret.bottom < line * 0.9;
};

const focusField = (field: HTMLElement | undefined, where: 'start' | 'end') => {
    if (!field) return;
    // A field is not editable while a format mode is on, until it has the focus
    if (!field.isContentEditable) field.contentEditable = 'true';
    field.focus();
    const range = document.createRange();
    range.selectNodeContents(field);
    range.collapse(where === 'start');
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
};

// Focuses the first field of a block that was just added, after the blocks moved into place
const useAutoFocus = (autoFocus: boolean | undefined, onAutoFocused: (() => void) | undefined, focus: () => void) => {
    useEffect(() => {
        if (!autoFocus) return;
        const timer = setTimeout(() => {
            focus();
            onAutoFocused?.();
        }, 80);
        return () => clearTimeout(timer);
    }, [autoFocus]); // eslint-disable-line react-hooks/exhaustive-deps
};

// For when the clipboard API is refused: a hidden field takes the text, then the focus goes back
const copyWithField = (text: string) => {
    const before = document.activeElement as HTMLElement | null;
    const field = document.createElement('textarea');
    field.value = text;
    field.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(field);
    field.select();
    document.execCommand('copy');
    field.remove();
    before?.focus?.();
};

// Ctrl/Cmd+A selects the text of the whole block (every field), which then can be copied, cut or deleted at once
const useSelectAll = (text: () => string, clear: () => void) => {
    const [all, setAll] = useState(false);
    const handlers = {
        onKeyDownCapture: (event: KeyboardEvent<HTMLElement>) => {
            const modifier = event.ctrlKey || event.metaKey;
            if (modifier && !event.shiftKey && event.key.toLowerCase() === 'a') {
                event.preventDefault();
                setAll(true);
                // Selects the text of the field as well, so that the browser copies
                const field = (event.target as HTMLElement).closest('[contenteditable]');
                if (field) window.getSelection()?.selectAllChildren(field);
                return;
            }
            if (!all || ['Control', 'Meta', 'Shift', 'Alt'].includes(event.key)) return;
            if (modifier && ['c', 'x'].includes(event.key.toLowerCase())) return;
            if (event.key === 'Backspace' || event.key === 'Delete') {
                event.preventDefault();
                event.stopPropagation();
                clear();
            }
            setAll(false);
        },
        onCopy: (event: React.ClipboardEvent<HTMLElement>) => {
            if (!all) return;
            event.preventDefault();
            event.clipboardData.setData('text/plain', text());
        },
        onCut: (event: React.ClipboardEvent<HTMLElement>) => {
            if (!all) return;
            event.preventDefault();
            event.clipboardData.setData('text/plain', text());
            clear();
            setAll(false);
        },
        onPasteCapture: () => setAll(false),
        onMouseDownCapture: () => setAll(false),
        onBlur: (event: FocusEvent<HTMLElement>) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setAll(false);
        },
    };
    return { all, handlers };
};

export const ChecklistBlock = ({ data, rich, autoFocus, onAutoFocused, onChange }: iBlockContentProps<iChecklistData>) => {
    const { items } = data;
    const fields = useRef(new Map<string, HTMLDivElement>());
    // The item that gets the focus once the list is rendered again
    const focusNext = useRef<string | null>(null);
    // Always the latest list: a key press can change it twice before the block is rendered again
    const dataRef = useRef(data);
    dataRef.current = data;
    const commit = (next: iChecklistItem[]) => {
        dataRef.current = { ...dataRef.current, items: next };
        onChange(dataRef.current);
    };

    useEffect(() => {
        if (focusNext.current) {
            const field = fields.current.get(focusNext.current);
            if (field) focusField(field, 'end');
            focusNext.current = null;
        }
    });
    useAutoFocus(autoFocus, onAutoFocused, () => {
        const field = fields.current.get(items[0]?.id);
        if (field) focusField(field, 'end');
    });

    const update = (id: string, patch: Partial<iChecklistItem>) =>
        commit(dataRef.current.items.map((item) => (item.id === id ? { ...item, ...patch } : item)));

    const setWords = (id: string, typed: iWord[]) => {
        const item = dataRef.current.items.find((candidate) => candidate.id === id);
        const words = normalizedWords(typed);
        if (!item || sameWords(wordsOfItem(item), words)) return;
        update(id, { words, text: wordsText(words) });
    };

    const addAfter = (id: string) => {
        const list = dataRef.current.items;
        const added = { id: crypto.randomUUID(), text: '', done: false };
        focusNext.current = added.id;
        const next = [...list];
        next.splice(list.findIndex((item) => item.id === id) + 1, 0, added);
        commit(next);
    };

    const remove = (index: number) => {
        const list = dataRef.current.items;
        if (list.length === 1) return;
        focusNext.current = list[index === 0 ? 1 : index - 1].id;
        commit(list.filter((_, position) => position !== index));
    };

    const emptied = (item: iChecklistItem): iChecklistItem => ({ ...item, text: '', words: [], done: false });

    const { all, handlers } = useSelectAll(
        () => items.map((item) => item.text).join('\n'),
        () => commit([emptied(dataRef.current.items[0])]),
    );

    // Several items at once: Shift+Up/Down at the edge of an item, or a drag from one item into another
    const [range, setRange] = useState<{ anchor: number; head: number } | null>(null);
    const dragFrom = useRef<number | null>(null);
    useEffect(() => {
        const release = () => (dragFrom.current = null);
        document.addEventListener('mouseup', release);
        return () => document.removeEventListener('mouseup', release);
    }, []);
    useEffect(() => {
        if (range && Math.max(range.anchor, range.head) >= items.length) setRange(null);
    }, [range, items.length]);
    const first = range ? Math.min(range.anchor, range.head) : -1;
    const last = range ? Math.max(range.anchor, range.head) : -1;
    const picked = (index: number) => index >= first && index <= last;
    const pickedText = () => items.slice(first, last + 1).map((item) => item.text).join('\n');

    // The items go, the focus lands on the one before them. The last one left is emptied instead
    const removeItems = (from: number, to: number) => {
        const list = dataRef.current.items;
        const rest = list.filter((_, position) => position < from || position > to);
        if (rest.length === 0) {
            focusNext.current = list[0].id;
            commit([emptied(list[0])]);
        } else {
            focusNext.current = rest[Math.max(0, from - 1)].id;
            commit(rest);
        }
        setRange(null);
    };

    const rangeKey = (event: KeyboardEvent<HTMLElement>): boolean => {
        if (!range) return false;
        const modifier = event.ctrlKey || event.metaKey;
        if (modifier && ['c', 'x'].includes(event.key.toLowerCase()) && navigator.clipboard?.writeText) {
            // Not left to the copy event: browsers skip it when the caret is collapsed, which it is during a range
            event.preventDefault();
            event.stopPropagation();
            const text = pickedText();
            void navigator.clipboard.writeText(text).catch(() => copyWithField(text));
            if (event.key.toLowerCase() === 'x') removeItems(first, last);
            return true;
        }
        if (['Control', 'Meta', 'Shift', 'Alt'].includes(event.key) || (modifier && ['c', 'x'].includes(event.key.toLowerCase()))) return true;
        if (event.shiftKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
            event.preventDefault();
            event.stopPropagation();
            const head = Math.min(items.length - 1, Math.max(0, range.head + (event.key === 'ArrowUp' ? -1 : 1)));
            setRange({ anchor: range.anchor, head });
            return true;
        }
        if (event.key === 'Backspace' || event.key === 'Delete') {
            event.preventDefault();
            event.stopPropagation();
            removeItems(first, last);
            return true;
        }
        setRange(null);
        return false;
    };

    const keyIn = (id: string) => (event: KeyboardEvent<HTMLDivElement>) => {
        const list = dataRef.current.items;
        const index = list.findIndex((item) => item.id === id);
        const item = list[index];
        const caret = caretOf(event.currentTarget);
        const modifier = event.ctrlKey || event.metaKey;
        const up = event.key === 'ArrowUp';
        const neighbour = list[index + (up || (event.key === 'Tab' && event.shiftKey) ? -1 : 1)];

        if (event.shiftKey && !modifier && (up || event.key === 'ArrowDown') && caret && (up ? caret.atStart : caret.atEnd) && neighbour) {
            // Starts the selection of several items with this one and its neighbour
            event.preventDefault();
            setRange({ anchor: index, head: index + (up ? -1 : 1) });
            return true;
        }
        if (modifier && event.key.toLowerCase() === 'x' && !all && !range && caret && (caret.collapsed || caret.whole)) {
            // No part of the text is selected (or all of it): the whole entry is cut, not only its text
            event.preventDefault();
            void navigator.clipboard?.writeText(item.text);
            removeItems(index, index);
            return true;
        }
        if (event.key === 'Backspace' && !item.text && list.length > 1) {
            event.preventDefault();
            remove(index);
            return true;
        }
        if (!modifier && !event.shiftKey && (up || event.key === 'ArrowDown') && neighbour && caret?.collapsed && onEdgeLine(event.currentTarget, up ? 'up' : 'down')) {
            event.preventDefault();
            focusField(fields.current.get(neighbour.id), up ? 'end' : 'start');
            return true;
        }
        if (event.key === 'Tab' && !modifier && neighbour) {
            event.preventDefault();
            focusField(fields.current.get(neighbour.id), 'start');
            return true;
        }
        return false;
    };

    // Several lines: the first goes in at the caret, the others become the items after this one
    const pasteIn = (id: string) => (text: string) => {
        const lines = pastedLines(text);
        if (lines.length < 2) return false;
        document.execCommand('insertText', false, lines[0]);
        const added = lines.slice(1).map((line) => ({ id: crypto.randomUUID(), text: line, done: false }));
        focusNext.current = added[added.length - 1].id;
        const list = dataRef.current.items;
        const next = [...list];
        next.splice(list.findIndex((item) => item.id === id) + 1, 0, ...added);
        commit(next);
        return true;
    };

    return (
        <div
            className={`checklist ${all ? 'checklist--all-selected' : ''}`}
            {...handlers}
            onKeyDownCapture={(event) => {
                if (!rangeKey(event)) handlers.onKeyDownCapture(event);
            }}
            onMouseDownCapture={(event) => {
                handlers.onMouseDownCapture();
                if (range) setRange(null);
                dragFrom.current = (event.target as HTMLElement).closest('.checklist__field') ? Number((event.target as HTMLElement).closest<HTMLElement>('.checklist__item')?.dataset.index) : null;
            }}
            onCopyCapture={(event) => {
                if (!range) return;
                event.preventDefault();
                event.stopPropagation();
                event.clipboardData.setData('text/plain', pickedText());
            }}
            onCutCapture={(event) => {
                if (!range) return;
                event.preventDefault();
                event.stopPropagation();
                event.clipboardData.setData('text/plain', pickedText());
                removeItems(first, last);
            }}
        >
            {items.map((item, index) => (
                <div
                    key={item.id}
                    data-index={index}
                    className={`checklist__item ${item.done ? 'checklist__item--done' : ''} ${picked(index) ? 'checklist__item--picked' : ''}`}
                    onMouseEnter={(event) => {
                        if (dragFrom.current === null || dragFrom.current === index || event.buttons !== 1) return;
                        window.getSelection()?.removeAllRanges();
                        setRange({ anchor: dragFrom.current, head: index });
                    }}
                >
                    {/* Keeps the focus where it is: a tap that blurs the text first moves the layout (keyboard) and misses the box */}
                    <span className='checklist__box' onMouseDown={(event) => event.preventDefault()}>
                        <TeaCheckbox checked={item.done} onChange={(done) => update(item.id, { done })} />
                    </span>
                    <div className='checklist__field'>
                        <RichTextEditor
                            {...rich}
                            plain
                            className='checklist__text'
                            placeholder='Item'
                            words={wordsOfItem(item)}
                            registerEditor={(element) => {
                                if (element) fields.current.set(item.id, element);
                                else fields.current.delete(item.id);
                            }}
                            onWordsChange={(words) => setWords(item.id, words)}
                            onEnter={() => addAfter(item.id)}
                            onKeyDownFirst={keyIn(item.id)}
                            onPasteText={pasteIn(item.id)}
                        />
                    </div>
                    {items.length > 1 && (
                        <TeaButton
                            variant='borderless'
                            size='xs'
                            disableRipple
                            className='checklist__remove'
                            title='Remove item'
                            onClick={() => remove(index)}
                        >
                            <XIcon width='1em' height='1em' />
                        </TeaButton>
                    )}
                </div>
            ))}
            <div className='checklist__actions'>
                <TeaButton
                    variant='borderless'
                    size='xs'
                    disableRipple
                    icon={<PlusIcon />}
                    onClick={() => addAfter(items[items.length - 1].id)}
                >
                    Item
                </TeaButton>
            </div>
        </div>
    );
};

// The length of a timer is typed while it has not been started
const DurationField = ({ value, onChange }: { value: number; onChange: (ms: number) => void }) => {
    const [text, setText] = useState(formatDuration(value));
    useEffect(() => setText(formatDuration(value)), [value]);
    const commit = () => {
        const ms = parseDuration(text);
        if (ms) onChange(ms);
        else setText(formatDuration(value));
    };
    return (
        <input
            className='timer__duration'
            value={text}
            inputMode='numeric'
            title='Length: minutes, or minutes:seconds, or hours:minutes:seconds'
            aria-label='Length of the timer'
            onChange={(event) => setText(event.target.value)}
            onBlur={commit}
            onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur();
            }}
        />
    );
};

// Timers with a label each, for things that are done at the same time: every one is set, started on its own and counts
// down until it is over, then its entry is greyed out and struck through
export const TimerBlock = ({ data, rich, autoFocus, onAutoFocused, onChange }: iBlockContentProps<iTimerData>) => {
    const { items } = data;
    const fields = useRef(new Map<string, HTMLDivElement>());
    const focusNext = useRef<string | null>(null);
    const dataRef = useRef(data);
    dataRef.current = data;
    const running = items.some((item) => item.endsAt !== undefined);
    const now = useNow(running);

    const commit = (next: iTimerEntry[]) => {
        dataRef.current = { ...dataRef.current, items: next };
        onChange(dataRef.current);
    };
    const update = (id: string, patch: Partial<iTimerEntry>) =>
        commit(dataRef.current.items.map((item) => (item.id === id ? { ...item, ...patch } : item)));

    useEffect(() => {
        if (focusNext.current) {
            const field = fields.current.get(focusNext.current);
            if (field) focusField(field, 'end');
            focusNext.current = null;
        }
    });
    useAutoFocus(autoFocus, onAutoFocused, () => {
        const field = fields.current.get(items[0]?.id);
        if (field) focusField(field, 'end');
    });

    const setWords = (id: string, typed: iWord[]) => {
        const item = dataRef.current.items.find((candidate) => candidate.id === id);
        const words = normalizedWords(typed);
        if (!item || sameWords(wordsOfItem(item), words)) return;
        update(id, { words, text: wordsText(words) });
    };

    const addAfter = (id: string) => {
        const list = dataRef.current.items;
        const added = { id: crypto.randomUUID(), text: '', durationMs: list[list.findIndex((item) => item.id === id)]?.durationMs ?? DEFAULT_TIMER_MS };
        focusNext.current = added.id;
        const next = [...list];
        next.splice(list.findIndex((item) => item.id === id) + 1, 0, added);
        commit(next);
    };

    const remove = (index: number) => {
        const list = dataRef.current.items;
        if (list.length === 1) return;
        focusNext.current = list[index === 0 ? 1 : index - 1].id;
        commit(list.filter((_, position) => position !== index));
    };

    const keyIn = (id: string) => (event: KeyboardEvent<HTMLDivElement>) => {
        const list = dataRef.current.items;
        const index = list.findIndex((item) => item.id === id);
        if (event.key === 'Backspace' && !list[index].text && list.length > 1) {
            event.preventDefault();
            remove(index);
            return true;
        }
        return false;
    };

    return (
        <div className='timer'>
            {items.map((item, index) => {
                const state = stateOf(item, now);
                return (
                    <div key={item.id} className={`timer__item timer__item--${state}`}>
                        <div className='timer__field'>
                            <RichTextEditor
                                {...rich}
                                plain
                                className='timer__text'
                                placeholder='What is it for'
                                words={wordsOfItem(item)}
                                registerEditor={(element) => {
                                    if (element) fields.current.set(item.id, element);
                                    else fields.current.delete(item.id);
                                }}
                                onWordsChange={(words) => setWords(item.id, words)}
                                onEnter={() => addAfter(item.id)}
                                onKeyDownFirst={keyIn(item.id)}
                            />
                        </div>
                        {state === 'idle' ? (
                            <DurationField value={item.durationMs} onChange={(durationMs) => update(item.id, { durationMs })} />
                        ) : (
                            <span className='timer__clock' role='timer'>
                                {state === 'over' ? 'Over' : formatDuration(item.endsAt! - now)}
                            </span>
                        )}
                        <TeaButton
                            variant='borderless'
                            size='xs'
                            disableRipple
                            className='timer__toggle'
                            onClick={() => {
                                if (state !== 'idle') return update(item.id, { endsAt: undefined });
                                primeAlerts();
                                update(item.id, { endsAt: Date.now() + item.durationMs });
                            }}
                        >
                            {state === 'idle' ? 'Start' : state === 'running' ? 'Stop' : 'Reset'}
                        </TeaButton>
                        {items.length > 1 && (
                            <TeaButton variant='borderless' size='xs' disableRipple className='timer__remove' title='Remove timer' onClick={() => remove(index)}>
                                <XIcon width='1em' height='1em' />
                            </TeaButton>
                        )}
                    </div>
                );
            })}
            <div className='timer__actions'>
                <TeaButton variant='borderless' size='xs' disableRipple icon={<PlusIcon />} onClick={() => addAfter(items[items.length - 1].id)}>
                    Timer
                </TeaButton>
            </div>
        </div>
    );
};

// These are drawn with signs, the others with borders. More signs than any width needs, the rest wraps into a line that is cut off
const SEPARATOR_SIGNS: Partial<Record<tSeparatorStyle, string>> = {
    dots: '• '.repeat(200),
    stars: '✦ '.repeat(200),
};

// The wave is a mask, and its stroke width cannot be a CSS variable inside of it
const waveOf = (width: number) => {
    const height = 8 + width;
    const mid = height / 2;
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='16' height='${height}' viewBox='0 0 16 ${height}'><path d='M0 ${mid} Q4 ${mid - 3} 8 ${mid} T16 ${mid}' fill='none' stroke='black' stroke-width='${width}'/></svg>`;
    const mask = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
    return { height, WebkitMaskImage: mask, maskImage: mask };
};

// A line across the width, with the text in the middle if there is one: ------ text ------
export const SeparatorLine = ({ data }: { data: iSeparatorData }) => {
    const { style, text } = data;
    const width = data.width ?? SEPARATOR_WIDTHS[style];
    const color = data.color && data.color !== 'inherit' ? data.color : undefined;
    const em = SEPARATOR_SIZES.find(([size]) => size === (data.size ?? 'normal'))?.[2];
    const rule = (side: string) => (
        <span
            className={`separator__rule separator__rule--${style} separator__rule--${side}`}
            style={style === 'wave' ? waveOf(width) : undefined}
        >
            {SEPARATOR_SIGNS[style]}
        </span>
    );
    const label = text?.trim();

    return (
        <div
            className='separator__row'
            role='separator'
            style={{ '--sep-width': `${width}px`, ...(color ? { '--sep-color': color } : {}) } as CSSProperties}
        >
            {rule(label ? 'start' : 'whole')}
            {label && (
                <>
                    <span className='separator__text' style={{ fontSize: em }}>
                        {label}
                    </span>
                    {rule('end')}
                </>
            )}
        </div>
    );
};

// Nothing to edit here, the style and the text are chosen in the block customizer
export const SeparatorBlock = ({ data, autoFocus, onAutoFocused }: Omit<iBlockContentProps<iSeparatorData>, 'onChange' | 'rich'>) => {
    useAutoFocus(autoFocus, onAutoFocused, () => undefined);

    return (
        <div className='separator'>
            <SeparatorLine data={data} />
        </div>
    );
};

export const TableBlock = ({ data, rich, autoFocus, onAutoFocused, onChange }: iBlockContentProps<iTableData>) => {
    const { rows } = data;
    const columns = rows[0]?.length ?? 1;
    const cells = useRef(new Map<string, HTMLDivElement>());
    const focusNext = useRef<string | null>(null);
    // Always the latest table: a key press can change it twice before the block is rendered again
    const dataRef = useRef(data);
    dataRef.current = data;
    const commit = (next: iTableData) => {
        dataRef.current = next;
        onChange(next);
    };

    useEffect(() => {
        if (focusNext.current) {
            const cell = cells.current.get(focusNext.current);
            if (cell) focusField(cell, 'end');
            focusNext.current = null;
        }
    });
    useAutoFocus(autoFocus, onAutoFocused, () => {
        const cell = cells.current.get('0:0');
        if (cell) focusField(cell, 'end');
    });

    const wordsOfCell = (row: number, column: number): iWord[] => {
        const key = `${row}:${column}`;
        return data.words?.[key] ?? textWords(rows[row][column], `cell${key}`);
    };

    // Rows and columns that are gone take their formatting with them
    const keptWords = (words: iTableData['words'], rowCount: number, columnCount: number) =>
        words && Object.fromEntries(Object.entries(words).filter(([key]) => Number(key.split(':')[0]) < rowCount && Number(key.split(':')[1]) < columnCount));

    const setCellWords = (row: number, column: number, typed: iWord[]) => {
        const current = dataRef.current;
        if (!current.rows[row]) return;
        const words = normalizedWords(typed);
        const key = `${row}:${column}`;
        const old = current.words?.[key] ?? textWords(current.rows[row][column], `cell${key}`);
        if (sameWords(old, words)) return;
        commit({
            rows: current.rows.map((cellsOfRow, r) => (r === row ? cellsOfRow.map((cell, c) => (c === column ? wordsText(words) : cell)) : cellsOfRow)),
            words: { ...current.words, [key]: words },
        });
    };

    const addRow = () => commit({ ...dataRef.current, rows: [...dataRef.current.rows, Array<string>(columns).fill('')] });

    const { all, handlers } = useSelectAll(
        () => rows.map((row) => row.join('\t')).join('\n'),
        () => commit({ rows: dataRef.current.rows.map((row) => row.map(() => '')) }),
    );

    const keyIn = (r: number, c: number) => (event: KeyboardEvent<HTMLDivElement>) => {
        const modifier = event.ctrlKey || event.metaKey;
        if (modifier) return false;
        const up = event.key === 'ArrowUp';
        if (!event.shiftKey && (up || event.key === 'ArrowDown') && getSelection()?.isCollapsed && onEdgeLine(event.currentTarget, up ? 'up' : 'down')) {
            const target = cells.current.get(`${r + (up ? -1 : 1)}:${c}`);
            if (!target) return false;
            event.preventDefault();
            focusField(target, up ? 'end' : 'start');
            return true;
        }
        if (event.key === 'Tab') {
            const target = event.shiftKey
                ? cells.current.get(c > 0 ? `${r}:${c - 1}` : `${r - 1}:${columns - 1}`)
                : cells.current.get(c < columns - 1 ? `${r}:${c + 1}` : `${r + 1}:0`);
            if (!target) return false;
            event.preventDefault();
            focusField(target, 'start');
            return true;
        }
        return false;
    };

    // Lines go to the cells below, tabs (a spreadsheet) to the cells beside, the table grows
    const pasteIn = (r: number, c: number) => (text: string) => {
        const pieces = pastedLines(text).map((line) => line.split('\t'));
        if (pieces.length < 2 && pieces[0].length < 2) return false;
        const current = dataRef.current;
        const width = Math.max(columns, c + Math.max(...pieces.map((p) => p.length)));
        const next = current.rows.map((row) => [...row, ...Array<string>(width - row.length).fill('')]);
        while (next.length < r + pieces.length) next.push(Array<string>(width).fill(''));
        const words = { ...current.words };
        pieces.forEach((piece, i) =>
            piece.forEach((value, j) => {
                next[r + i][c + j] = value;
                delete words[`${r + i}:${c + j}`];
            }),
        );
        commit({ rows: next, words });
        return true;
    };

    return (
        <div className={`table-block ${all ? 'table-block--all-selected' : ''}`} {...handlers}>
            <table>
                <tbody>
                    {rows.map((row, r) => (
                        <tr key={r}>
                            {row.map((_, c) => (
                                <td key={c}>
                                    <RichTextEditor
                                        {...rich}
                                        plain
                                        className='table-block__cell'
                                        placeholder=''
                                        words={wordsOfCell(r, c)}
                                        registerEditor={(element) => {
                                            if (element) cells.current.set(`${r}:${c}`, element);
                                            else cells.current.delete(`${r}:${c}`);
                                        }}
                                        onWordsChange={(words) => setCellWords(r, c, words)}
                                        onEnter={() => {
                                            if (r === dataRef.current.rows.length - 1) {
                                                addRow();
                                                focusNext.current = `${r + 1}:${c}`;
                                            } else focusField(cells.current.get(`${r + 1}:${c}`), 'start');
                                        }}
                                        onKeyDownFirst={keyIn(r, c)}
                                        onPasteText={pasteIn(r, c)}
                                    />
                                </td>
                            ))}
                        </tr>
                    ))}
                </tbody>
            </table>
            <div className='table-block__actions'>
                <TeaButton variant='borderless' size='xs' disableRipple onClick={addRow}>
                    + Row
                </TeaButton>
                <TeaButton
                    variant='borderless'
                    size='xs'
                    disableRipple
                    onClick={() => commit({ ...data, rows: rows.map((row) => [...row, '']) })}
                >
                    + Column
                </TeaButton>
                <TeaButton
                    variant='borderless'
                    size='xs'
                    disableRipple
                    disabled={rows.length === 1}
                    onClick={() => commit({ rows: rows.slice(0, -1), words: keptWords(data.words, rows.length - 1, columns) })}
                >
                    - Row
                </TeaButton>
                <TeaButton
                    variant='borderless'
                    size='xs'
                    disableRipple
                    disabled={columns === 1}
                    onClick={() => commit({ rows: rows.map((row) => row.slice(0, -1)), words: keptWords(data.words, rows.length, columns - 1) })}
                >
                    - Column
                </TeaButton>
            </div>
        </div>
    );
};
