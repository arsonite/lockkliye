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
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FocusEvent, type KeyboardEvent } from 'react';

// TeaType
import { PlusIcon, XIcon } from '@teatype/icons';
import { TeaCheckbox } from '@teatype/components';

// Types
import { SEPARATOR_SIZES, SEPARATOR_WIDTHS } from '@/types';
import type { iChecklistData, iSeparatorData, iTableData, tSeparatorStyle } from '@/types';
import { TeaButton } from '@teatype/components';

// The components a block can hold besides text. Each edits the data of its block through onChange.
interface iBlockContentProps<T> {
    data: T;
    autoFocus?: boolean; // The block was just added
    onAutoFocused?: () => void;
    onChange: (data: T) => void;
}

// The lines of pasted text, the newline at its end does not make one more
const pastedLines = (text: string): string[] => text.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n');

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
                (event.target as HTMLTextAreaElement).select?.();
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

export const ChecklistBlock = ({ data, autoFocus, onAutoFocused, onChange }: iBlockContentProps<iChecklistData>) => {
    const { items } = data;
    const inputs = useRef(new Map<string, HTMLTextAreaElement>());
    // The item that gets the focus once the list is rendered again
    const focusNext = useRef<string | null>(null);

    useEffect(() => {
        if (focusNext.current) {
            inputs.current.get(focusNext.current)?.focus();
            focusNext.current = null;
        }
    });
    useAutoFocus(autoFocus, onAutoFocused, () => inputs.current.get(items[0]?.id)?.focus());

    const update = (id: string, patch: Partial<iChecklistData['items'][number]>) =>
        onChange({ items: items.map((item) => (item.id === id ? { ...item, ...patch } : item)) });

    const addAfter = (index: number) => {
        const item = { id: crypto.randomUUID(), text: '', done: false };
        focusNext.current = item.id;
        const next = [...items];
        next.splice(index + 1, 0, item);
        onChange({ items: next });
    };

    const remove = (index: number) => {
        if (items.length === 1) return;
        focusNext.current = items[index === 0 ? 1 : index - 1].id;
        onChange({ items: items.filter((_, position) => position !== index) });
    };

    const { all, handlers } = useSelectAll(
        () => items.map((item) => item.text).join('\n'),
        () => onChange({ items: [{ ...items[0], text: '', done: false }] }),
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
        const rest = items.filter((_, position) => position < from || position > to);
        if (rest.length === 0) {
            focusNext.current = items[0].id;
            onChange({ items: [{ ...items[0], text: '', done: false }] });
        } else {
            focusNext.current = rest[Math.max(0, from - 1)].id;
            onChange({ items: rest });
        }
        setRange(null);
    };

    const rangeKey = (event: KeyboardEvent<HTMLElement>): boolean => {
        if (!range) return false;
        const modifier = event.ctrlKey || event.metaKey;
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
                    {/* The copy of the text gives the field its size: it grows with its text, up to the width of the note, and wraps there */}
                    <div className='checklist__field' data-text={item.text || 'Item'}>
                        <textarea
                            ref={(element) => {
                                if (element) inputs.current.set(item.id, element);
                                else inputs.current.delete(item.id);
                            }}
                            className='checklist__text'
                            rows={1}
                            placeholder='Item'
                            spellCheck={false}
                            value={item.text}
                            onChange={(event) => update(item.id, { text: event.target.value })}
                            onPaste={(event) => {
                                const lines = pastedLines(event.clipboardData.getData('text'));
                                if (lines.length < 2) return;
                                event.preventDefault();
                                const { selectionStart: from, selectionEnd: to } = event.currentTarget;
                                const rest = [...lines];
                                const first = item.text.slice(0, from) + rest.shift();
                                const last = rest.pop() + item.text.slice(to);
                                const added = [...rest, last].map((text) => ({ id: crypto.randomUUID(), text, done: false }));
                                focusNext.current = added[added.length - 1].id;
                                const next = [...items];
                                next.splice(index, 1, { ...item, text: first }, ...added);
                                onChange({ items: next });
                            }}
                            onKeyDown={(event) => {
                                const { selectionStart: from, selectionEnd: to } = event.currentTarget;
                                const edge = event.key === 'ArrowUp' ? from === 0 && to === 0 : from === item.text.length && to === item.text.length;
                                if (event.shiftKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown') && !event.ctrlKey && !event.metaKey && edge && items[index + (event.key === 'ArrowUp' ? -1 : 1)]) {
                                    // Starts the selection of several items with this one and its neighbour
                                    event.preventDefault();
                                    setRange({ anchor: index, head: index + (event.key === 'ArrowUp' ? -1 : 1) });
                                } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'x' && !all && !range && (from === to || (from === 0 && to === item.text.length))) {
                                    // No part of the text is selected (or all of it): the whole entry is cut, not only its text
                                    event.preventDefault();
                                    void navigator.clipboard?.writeText(item.text);
                                    removeItems(index, index);
                                } else if (event.key === 'Enter') {
                                    event.preventDefault();
                                    addAfter(index);
                                } else if (event.key === 'Backspace' && !item.text && items.length > 1) {
                                    event.preventDefault();
                                    remove(index);
                                } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                                    const target = items[index + (event.key === 'ArrowUp' ? -1 : 1)];
                                    if (target) {
                                        event.preventDefault();
                                        inputs.current.get(target.id)?.focus();
                                    }
                                }
                            }}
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
                    onClick={() => addAfter(items.length - 1)}
                >
                    Item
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
export const SeparatorBlock = ({ data, autoFocus, onAutoFocused }: Omit<iBlockContentProps<iSeparatorData>, 'onChange'>) => {
    useAutoFocus(autoFocus, onAutoFocused, () => undefined);

    return (
        <div className='separator'>
            <SeparatorLine data={data} />
        </div>
    );
};

export const TableBlock = ({ data, autoFocus, onAutoFocused, onChange }: iBlockContentProps<iTableData>) => {
    const { rows } = data;
    const columns = rows[0]?.length ?? 1;
    const cells = useRef(new Map<string, HTMLTextAreaElement>());
    const tableRef = useRef<HTMLTableElement>(null);
    const focusNext = useRef<string | null>(null);

    // A cell grows with its text
    const fit = () =>
        cells.current.forEach((cell) => {
            cell.style.height = 'auto';
            cell.style.height = `${cell.scrollHeight}px`;
        });
    useLayoutEffect(fit);
    useEffect(() => {
        const table = tableRef.current;
        if (!table) return;
        // The width of the cells decides where a line breaks
        const observer = new ResizeObserver(fit);
        observer.observe(table);
        return () => observer.disconnect();
    }, []);

    useEffect(() => {
        if (focusNext.current) {
            cells.current.get(focusNext.current)?.focus();
            focusNext.current = null;
        }
    });
    useAutoFocus(autoFocus, onAutoFocused, () => cells.current.get('0:0')?.focus());

    const setCell = (row: number, column: number, value: string) =>
        onChange({
            rows: rows.map((cellsOfRow, r) =>
                r === row ? cellsOfRow.map((cell, c) => (c === column ? value : cell)) : cellsOfRow,
            ),
        });

    const addRow = () => onChange({ rows: [...rows, Array<string>(columns).fill('')] });

    const { all, handlers } = useSelectAll(
        () => rows.map((row) => row.join('\t')).join('\n'),
        () => onChange({ rows: rows.map((row) => row.map(() => '')) }),
    );

    return (
        <div className={`table-block ${all ? 'table-block--all-selected' : ''}`} {...handlers}>
            <table ref={tableRef}>
                <tbody>
                    {rows.map((row, r) => (
                        <tr key={r}>
                            {row.map((cell, c) => (
                                <td key={c}>
                                    <textarea
                                        rows={1}
                                        ref={(element) => {
                                            if (element) cells.current.set(`${r}:${c}`, element);
                                            else cells.current.delete(`${r}:${c}`);
                                        }}
                                        spellCheck={false}
                                        value={cell}
                                        onChange={(event) => setCell(r, c, event.target.value)}
                                        onPaste={(event) => {
                                            // Lines go to the cells below, tabs (a spreadsheet) to the cells beside, the table grows
                                            const lines = pastedLines(event.clipboardData.getData('text'));
                                            const pieces = lines.map((line) => line.split('\t'));
                                            if (pieces.length < 2 && pieces[0].length < 2) return;
                                            event.preventDefault();
                                            const { selectionStart: from, selectionEnd: to } = event.currentTarget;
                                            pieces[0][0] = cell.slice(0, from) + pieces[0][0];
                                            if (pieces[0].length === 1) pieces[0][0] += cell.slice(to);
                                            const width = Math.max(columns, c + Math.max(...pieces.map((p) => p.length)));
                                            const next = rows.map((row) => [...row, ...Array<string>(width - row.length).fill('')]);
                                            while (next.length < r + pieces.length) next.push(Array<string>(width).fill(''));
                                            pieces.forEach((piece, i) => piece.forEach((value, j) => (next[r + i][c + j] = value)));
                                            onChange({ rows: next });
                                        }}
                                        onKeyDown={(event) => {
                                            if (event.key !== 'Enter') return;
                                            event.preventDefault();
                                            if (r === rows.length - 1) addRow();
                                            focusNext.current = `${r + 1}:${c}`;
                                        }}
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
                    onClick={() => onChange({ rows: rows.map((row) => [...row, '']) })}
                >
                    + Column
                </TeaButton>
                <TeaButton
                    variant='borderless'
                    size='xs'
                    disableRipple
                    disabled={rows.length === 1}
                    onClick={() => onChange({ rows: rows.slice(0, -1) })}
                >
                    - Row
                </TeaButton>
                <TeaButton
                    variant='borderless'
                    size='xs'
                    disableRipple
                    disabled={columns === 1}
                    onClick={() => onChange({ rows: rows.map((row) => row.slice(0, -1)) })}
                >
                    - Column
                </TeaButton>
            </div>
        </div>
    );
};
