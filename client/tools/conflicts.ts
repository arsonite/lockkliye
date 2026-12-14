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

// Types
import type { iNote } from '@/types';
import { blockText } from '@/types';

// What a device had of a note when a newer version from the server took its place
interface iConflict {
    at: number; // When it was found
    note: iNote; // The version that lost
}

// The text of a note without formatting, titles included
const noteText = (note: iNote): string =>
    [note.title, ...note.blocks.map(blockText)].filter((part) => part.trim()).join('\n\n');

// A version that reads the same as the one that is kept is no conflict
const isConflict = (conflict: iConflict, current: iNote): boolean => noteText(conflict.note) !== noteText(current);

export type { iConflict };
export { isConflict, noteText };
