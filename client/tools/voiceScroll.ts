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

import type { tVoiceRegion, tVoiceScroll } from '@/tools/voiceCommands';

// The scrolling of parts of the screen by voice

const ROOTS: Record<tVoiceRegion, string> = {
    note: '.note-editor__body',
    sidebar: '.tea-sidebar',
    hints: '.voice-overlay__hints',
    settings: '.tea-settings',
    picker: '.voice-overlay__picker',
};

const visible = (element: Element): boolean => element.getClientRects().length > 0;

// The element in or at the root that has something to scroll, the tallest one
const scrollerOf = (root: HTMLElement): HTMLElement | null => {
    const candidates = [root, ...Array.from(root.querySelectorAll<HTMLElement>('*'))].filter((element) => {
        const overflow = getComputedStyle(element).overflowY;
        return /auto|scroll|overlay/.test(overflow) && element.scrollHeight > element.clientHeight + 1;
    });
    return candidates.sort((a, b) => b.clientHeight - a.clientHeight)[0] ?? null;
};

// Scrolls a part of the screen, falls back to the note or the settings only when it is not shown. Returns the part that moved.
const scrollRegion = (region: tVoiceRegion, direction: tVoiceScroll): tVoiceRegion | null => {
    const order: tVoiceRegion[] = region === 'note' || region === 'settings' ? ['note', 'settings'] : [region, 'note', 'settings'];
    for (const candidate of order) {
        const root = document.querySelector<HTMLElement>(ROOTS[candidate]);
        if (!root || !visible(root)) continue;
        const scroller = scrollerOf(root);
        if (!scroller) return null;
        const page = Math.max(80, scroller.clientHeight * 0.8);
        const top =
            direction === 'top' ? 0 : direction === 'bottom' ? scroller.scrollHeight : scroller.scrollTop + (direction === 'down' ? page : -page);
        scroller.scrollTo({ top, behavior: 'smooth' });
        return candidate;
    }
    return null;
};

export { scrollRegion };
