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

const pad = (value: number): string => String(value).padStart(2, '0');

// Today as the date words of the notes are written (see findDate)
const todayText = (now = new Date()): string => `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

// The time of day, in the style of the setting for the 24 hour clock
const nowTimeText = (use24Hour: boolean, now = new Date()): string => {
    const hours = now.getHours();
    if (use24Hour) return `${pad(hours)}:${pad(now.getMinutes())}`;
    return `${hours % 12 || 12}:${pad(now.getMinutes())}${hours >= 12 ? 'pm' : 'am'}`;
};

export { nowTimeText, todayText };
