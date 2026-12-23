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

// The speech recognition runs in this worker, so the page stays responsive. The library comes from a CDN together with the
// model (Whisper, English only), the first time the voice mode is used; the browser keeps both afterwards.
const LIBRARY = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1';

interface iWorkerScope {
    postMessage: (message: unknown) => void;
    onmessage: ((event: MessageEvent) => void) | null;
}
const scope = self as unknown as iWorkerScope;

type tRecognizer = (audio: Float32Array) => Promise<{ text: string }>;
const loading = new Map<string, Promise<tRecognizer>>();

const load = (repo: string): Promise<tRecognizer> => {
    const known = loading.get(repo);
    if (known) return known;
    const started = (async () => {
        const library = await import(/* @vite-ignore */ LIBRARY);
        library.env.allowLocalModels = false;
        const files = new Map<string, { loaded: number; total: number }>();
        return (await library.pipeline('automatic-speech-recognition', repo, {
            progress_callback: (info: { status: string; file?: string; loaded?: number; total?: number }) => {
                if (info.status !== 'progress' || !info.file || !info.total) return;
                files.set(info.file, { loaded: info.loaded ?? 0, total: info.total });
                let loaded = 0;
                let total = 0;
                files.forEach((file) => {
                    loaded += file.loaded;
                    total += file.total;
                });
                scope.postMessage({ type: 'progress', percent: Math.min(99, Math.round((loaded / total) * 100)) });
            },
        })) as tRecognizer;
    })();
    loading.set(repo, started);
    started.catch(() => loading.delete(repo));
    return started;
};

scope.onmessage = async (event: MessageEvent) => {
    const message = event.data as
        | { type: 'load'; quality: string; repo: string }
        | { type: 'transcribe'; id: number; quality: string; repo: string; audio: Float32Array };
    try {
        const recognizer = await load(message.repo);
        if (message.type === 'load') {
            scope.postMessage({ type: 'ready', quality: message.quality });
        } else {
            const { text } = await recognizer(message.audio);
            scope.postMessage({ type: 'result', id: message.id, text });
        }
    } catch (error) {
        scope.postMessage({
            type: 'error',
            id: message.type === 'transcribe' ? message.id : undefined,
            quality: message.quality,
            message: String(error),
        });
    }
};

export {};
