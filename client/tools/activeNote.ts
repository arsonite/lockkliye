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

// Utility
import { scopedName } from '@teatype/sync';

// Tools
import { isHidden } from '@/tools/trash';

// Types
import type { iNote } from '@/types';

// The note that was open last is kept in localStorage as well: it is written at once, the saved data only after a pause,
// and a phone that closes the page quickly loses the pause
const ACTIVE_NOTE_KEY = () => scopedName('lockkliye-active-note');

const readActiveNoteId = (): string | null => {
    try {
        return localStorage.getItem(ACTIVE_NOTE_KEY());
    } catch {
        return null;
    }
};

const writeActiveNoteId = (noteId: string | null): void => {
    try {
        if (noteId) {
            localStorage.setItem(ACTIVE_NOTE_KEY(), noteId);
        }
    } catch {
        // Private mode or a full storage: the saved data still has it
    }
};

// A note that is shown in the editor: not in the trash and not archived
const isOpenable = (note: iNote): boolean => !isHidden(note);

// The note to open when the wanted one is not there: a note first, templates only when there is nothing else
const fallbackNoteId = (notes: iNote[], preferTemplate = false): string | null => {
    const open = notes.filter(isOpenable);
    return (open.find((note) => !!note.isTemplate === preferTemplate) ?? open[0])?.id ?? null;
};

// The wanted note if it can be opened, else the one that was open last in this browser, else a fallback
const validActiveNoteId = (notes: iNote[], wanted: string | null): string | null => {
    const openable = (id: string | null) => !!id && notes.some((note) => note.id === id && isOpenable(note));
    if (openable(readActiveNoteId())) {
        return readActiveNoteId();
    }
    return openable(wanted) ? wanted : fallbackNoteId(notes);
};

export { fallbackNoteId, isOpenable, validActiveNoteId, writeActiveNoteId };
