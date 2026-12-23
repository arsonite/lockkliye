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

// The models of the voice mode: loaded on first use, kept by the browser, removable from the settings. Quality is the default,
// fast is smaller and answers sooner but misunderstands more.

type tSpeechQuality = 'quality' | 'fast';

const MODEL_CACHE = 'transformers-cache';
const QUALITY_KEY = 'lockkliye-voice-quality';
const MODELS: Record<tSpeechQuality, { name: string; repo: string; size: string; label: string }> = {
    quality: { name: 'whisper-base.en', repo: 'Xenova/whisper-base.en', size: 'about 80 MB', label: 'Quality' },
    fast: { name: 'whisper-tiny.en', repo: 'Xenova/whisper-tiny.en', size: 'about 40 MB', label: 'Fast' },
};

const getQuality = (): tSpeechQuality => (localStorage.getItem(QUALITY_KEY) === 'fast' ? 'fast' : 'quality');
const setQuality = (quality: tSpeechQuality) => localStorage.setItem(QUALITY_KEY, quality);

let worker: Worker | null = null;
const ready = new Set<tSpeechQuality>();
let nextId = 1;
const pending = new Map<number, { resolve: (text: string) => void; reject: (error: Error) => void }>();
let onProgress: ((percent: number) => void) | null = null;
const loadWaiters = new Map<tSpeechQuality, { resolve: () => void; reject: (error: Error) => void }>();

const ensureWorker = (): Worker => {
    if (worker) return worker;
    worker = new Worker(new URL('./whisper.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent) => {
        const message = event.data as {
            type: string;
            percent?: number;
            id?: number;
            text?: string;
            message?: string;
            quality?: tSpeechQuality;
        };
        if (message.type === 'progress') onProgress?.(message.percent ?? 0);
        else if (message.type === 'ready' && message.quality) {
            ready.add(message.quality);
            loadWaiters.get(message.quality)?.resolve();
            loadWaiters.delete(message.quality);
        } else if (message.type === 'result' && message.id !== undefined) {
            pending.get(message.id)?.resolve(message.text ?? '');
            pending.delete(message.id);
        } else if (message.type === 'error') {
            const error = new Error(message.message);
            if (message.id !== undefined) {
                pending.get(message.id)?.reject(error);
                pending.delete(message.id);
            } else if (message.quality) {
                loadWaiters.get(message.quality)?.reject(error);
                loadWaiters.delete(message.quality);
            }
        }
    };
    return worker;
};

// Whether the model is in the storage of the browser already
const isModelDownloaded = async (quality: tSpeechQuality): Promise<boolean> => {
    try {
        if (!('caches' in window) || !(await caches.has(MODEL_CACHE))) return false;
        const keys = await (await caches.open(MODEL_CACHE)).keys();
        return keys.some((request) => request.url.includes(MODELS[quality].name) && request.url.endsWith('.onnx'));
    } catch {
        return false;
    }
};

// Downloads the model if it is not there yet and starts it, progress in percent
const loadModel = (quality: tSpeechQuality, progress?: (percent: number) => void): Promise<void> => {
    if (ready.has(quality)) return Promise.resolve();
    onProgress = progress ?? null;
    return new Promise((resolve, reject) => {
        loadWaiters.set(quality, { resolve, reject });
        ensureWorker().postMessage({ type: 'load', quality, repo: MODELS[quality].repo });
    });
};

// 16 kHz mono samples to text
const transcribe = (audio: Float32Array, quality: tSpeechQuality): Promise<string> =>
    new Promise((resolve, reject) => {
        const id = nextId++;
        pending.set(id, { resolve, reject });
        ensureWorker().postMessage({ type: 'transcribe', id, quality, repo: MODELS[quality].repo, audio }, [audio.buffer]);
    });

// Removes the files of one model from the browser; the others stay
const removeModel = async (quality: tSpeechQuality): Promise<void> => {
    worker?.terminate();
    worker = null;
    ready.clear();
    loadWaiters.forEach(({ reject }) => reject(new Error('The model was removed')));
    loadWaiters.clear();
    pending.forEach(({ reject }) => reject(new Error('The model was removed')));
    pending.clear();
    if (!('caches' in window)) return;
    const cache = await caches.open(MODEL_CACHE);
    const keys = await cache.keys();
    await Promise.all(keys.filter((request) => request.url.includes(MODELS[quality].name)).map((request) => cache.delete(request)));
};

export type { tSpeechQuality };
export { MODELS, getQuality, isModelDownloaded, loadModel, removeModel, setQuality, transcribe };
