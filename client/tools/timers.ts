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
import { useEffect, useState } from 'react';

// Types
import type { iNote, iTimerData, iTimerEntry } from '@/types';

type tTimerState = 'idle' | 'running' | 'over';

const MAX_TIMER_MS = 99 * 3600 * 1000;

// "90" is 90 minutes, "1:30" is 1 minute and 30 seconds, "1:00:00" an hour. Null for what is no duration.
const parseDuration = (value: string): number | null => {
    const trimmed = value.trim();
    if (!/^\d+(:\d{1,2}){0,2}$/.test(trimmed)) return null;
    const parts = trimmed.split(':').map(Number);
    const seconds =
        parts.length === 1 ? parts[0] * 60 : parts.length === 2 ? parts[0] * 60 + parts[1] : parts[0] * 3600 + parts[1] * 60 + parts[2];
    return seconds > 0 ? Math.min(seconds * 1000, MAX_TIMER_MS) : null;
};

// 5:00, 1:05:00: what a timer shows, rounded up so that it reads 0:01 until it is over
const formatDuration = (ms: number): string => {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    const pad = (n: number) => String(n).padStart(2, '0');
    return hours ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
};

const stateOf = (entry: iTimerEntry, now: number): tTimerState =>
    entry.endsAt === undefined ? 'idle' : entry.endsAt > now ? 'running' : 'over';

const timerEntries = (note: iNote): iTimerEntry[] =>
    note.blocks.flatMap((block) => (block.kind === 'timer' && !block.deletedAt ? (block.data as iTimerData).items : []));

const hasRunningTimer = (note: iNote, now: number): boolean => timerEntries(note).some((entry) => stateOf(entry, now) === 'running');

// The current time, once a second while `active`
const useNow = (active: boolean): number => {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!active) return;
        setNow(Date.now());
        const interval = window.setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(interval);
    }, [active]);
    return active ? now : Date.now();
};

// Browsers only start sound after a tap: the context is made by the tap that starts a timer
let audio: AudioContext | null = null;

const primeAlerts = () => {
    try {
        const Context = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (Context) audio ??= new Context();
        void audio?.resume();
    } catch {
        // No sound then
    }
    if ('Notification' in window && Notification.permission === 'default') void Notification.requestPermission();
};

const beep = () => {
    if (!audio) return;
    const start = audio.currentTime;
    [0, 0.25, 0.5].forEach((offset) => {
        const oscillator = audio!.createOscillator();
        const gain = audio!.createGain();
        oscillator.frequency.value = 880;
        gain.gain.setValueAtTime(0.2, start + offset);
        gain.gain.exponentialRampToValueAtTime(0.001, start + offset + 0.2);
        oscillator.connect(gain).connect(audio!.destination);
        oscillator.start(start + offset);
        oscillator.stop(start + offset + 0.2);
    });
};

// Timers that ended longer ago than this are not announced, e.g. the ones of a note that was opened after days
const ALERT_WINDOW_MS = 60 * 1000;

const alerted = new Set<string>();

/**
 * Announces every timer of the notes when it ends: a sound, a vibration and a notification if it was allowed.
 * Only runs while the app is open, a timer that ended before it is not announced.
 */
const useTimerAlerts = (notes: iNote[], onOver: (entry: iTimerEntry, note: iNote) => void) => {
    const watching = notes.some((note) => timerEntries(note).some((entry) => entry.endsAt !== undefined && Date.now() - entry.endsAt < ALERT_WINDOW_MS));
    const now = useNow(watching);

    useEffect(() => {
        notes.forEach((note) =>
            timerEntries(note).forEach((entry) => {
                const key = `${entry.id}:${entry.endsAt}`;
                if (entry.endsAt === undefined || entry.endsAt > now || now - entry.endsAt > ALERT_WINDOW_MS || alerted.has(key)) return;
                alerted.add(key);
                beep();
                navigator.vibrate?.([300, 150, 300]);
                if ('Notification' in window && Notification.permission === 'granted') {
                    new Notification('Timer over', { body: entry.text.trim() || `${note.title}: ${formatDuration(entry.durationMs)}` });
                }
                onOver(entry, note);
            }),
        );
    });
};

export { formatDuration, hasRunningTimer, parseDuration, primeAlerts, stateOf, timerEntries, useNow, useTimerAlerts };
export type { tTimerState };
