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

// The model of the voice mode: loaded on first use, kept by the browser, removable from the settings

const MODEL_CACHE = 'transformers-cache';
const MODEL_NAME = 'whisper-tiny.en';
export const MODEL_SIZE_TEXT = 'about 40 MB';

let worker: Worker | null = null;
let ready = false;
let nextId = 1;
const pending = new Map<number, { resolve: (text: string) => void; reject: (error: Error) => void }>();
let onProgress: ((percent: number) => void) | null = null;
let loadWaiter: { resolve: () => void; reject: (error: Error) => void } | null = null;

const ensureWorker = (): Worker => {
    if (worker) return worker;
    worker = new Worker(new URL('./whisper.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent) => {
        const message = event.data as { type: string; percent?: number; id?: number; text?: string; message?: string };
        if (message.type === 'progress') onProgress?.(message.percent ?? 0);
        else if (message.type === 'ready') {
            ready = true;
            loadWaiter?.resolve();
            loadWaiter = null;
        } else if (message.type === 'result' && message.id !== undefined) {
            pending.get(message.id)?.resolve(message.text ?? '');
            pending.delete(message.id);
        } else if (message.type === 'error') {
            const error = new Error(message.message);
            if (message.id !== undefined) {
                pending.get(message.id)?.reject(error);
                pending.delete(message.id);
            } else {
                loadWaiter?.reject(error);
                loadWaiter = null;
            }
        }
    };
    return worker;
};

// Whether the model is in the storage of the browser already
export const isModelDownloaded = async (): Promise<boolean> => {
    try {
        if (!('caches' in window) || !(await caches.has(MODEL_CACHE))) return false;
        const keys = await (await caches.open(MODEL_CACHE)).keys();
        return keys.some((request) => request.url.includes(MODEL_NAME) && request.url.endsWith('.onnx'));
    } catch {
        return false;
    }
};

// Downloads the model if it is not there yet and starts it, progress in percent
export const loadModel = (progress?: (percent: number) => void): Promise<void> => {
    if (ready) return Promise.resolve();
    onProgress = progress ?? null;
    return new Promise((resolve, reject) => {
        loadWaiter = { resolve, reject };
        ensureWorker().postMessage({ type: 'load' });
    });
};

// 16 kHz mono samples to text
export const transcribe = (audio: Float32Array): Promise<string> =>
    new Promise((resolve, reject) => {
        const id = nextId++;
        pending.set(id, { resolve, reject });
        ensureWorker().postMessage({ type: 'transcribe', id, audio }, [audio.buffer]);
    });

export const removeModel = async (): Promise<void> => {
    worker?.terminate();
    worker = null;
    ready = false;
    pending.forEach(({ reject }) => reject(new Error('The model was removed')));
    pending.clear();
    if ('caches' in window) await caches.delete(MODEL_CACHE);
};
