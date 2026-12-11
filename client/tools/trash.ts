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
import type { iFolder, iNote } from '@/types';

type tTrashable = Pick<iNote | iFolder, 'trashedAt'>;

// Notes stay in the trash this long, then they are deleted for good
const TRASH_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

// A restored note or folder keeps trashedAt = 0, so only a set time counts
const isTrashed = (note: tTrashable): boolean => !!note.trashedAt;

const isExpired = (note: tTrashable, now: number = Date.now()): boolean =>
    isTrashed(note) && now - (note.trashedAt as number) >= TRASH_DAYS * DAY_MS;

// Days until the note is deleted for good, a started day counts
const daysLeft = (note: tTrashable, now: number = Date.now()): number =>
    Math.max(0, Math.ceil(((note.trashedAt ?? 0) + TRASH_DAYS * DAY_MS - now) / DAY_MS));

export { TRASH_DAYS, daysLeft, isExpired, isTrashed };
