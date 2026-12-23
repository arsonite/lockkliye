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

import { useEffect, useRef } from 'react';

const ZONE_PX = 72; // The swipe starts this close to the top of the screen
const DISTANCE_PX = 70;

/**
 * A swipe down from the top of the screen. Only a mostly vertical one counts, and the page is kept from stretching or
 * reloading while it is made.
 */
const useSwipeDown = (onSwipe: () => void, enabled: boolean) => {
    const handler = useRef(onSwipe);
    handler.current = onSwipe;
    useEffect(() => {
        if (!enabled) return;
        let start: { x: number; y: number } | null = null;
        let fired = false;

        const onTouchStart = (event: TouchEvent) => {
            const touch = event.touches[0];
            const inside = event.target instanceof Element && event.target.closest('.quick-access, .voice-overlay, [role=dialog]');
            start = event.touches.length === 1 && touch.clientY <= ZONE_PX && !inside ? { x: touch.clientX, y: touch.clientY } : null;
            fired = false;
        };
        const onTouchMove = (event: TouchEvent) => {
            if (!start || fired) return;
            const dx = event.touches[0].clientX - start.x;
            const dy = event.touches[0].clientY - start.y;
            if (Math.abs(dx) > dy * 0.6 && Math.abs(dx) > 14) {
                start = null;
                return;
            }
            if (dy > 12 && event.cancelable) event.preventDefault();
            if (dy >= DISTANCE_PX) {
                fired = true;
                handler.current();
            }
        };
        const onTouchEnd = () => {
            start = null;
        };

        document.addEventListener('touchstart', onTouchStart, { passive: true });
        document.addEventListener('touchmove', onTouchMove, { passive: false });
        document.addEventListener('touchend', onTouchEnd, { passive: true });
        document.addEventListener('touchcancel', onTouchEnd, { passive: true });
        return () => {
            document.removeEventListener('touchstart', onTouchStart);
            document.removeEventListener('touchmove', onTouchMove);
            document.removeEventListener('touchend', onTouchEnd);
            document.removeEventListener('touchcancel', onTouchEnd);
        };
    }, [enabled]);
};

export default useSwipeDown;
