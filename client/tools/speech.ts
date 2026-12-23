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

// The speech models of the voice mode, on top of the shared engine (@teatype/toolkit/speech). A mode is what the user picks: quality
// (default) understands better, fast is smaller and answers sooner, hybrid uses fast for the commands and quality for dictation.

import type { iTeaModel } from '@teatype/toolkit/models';
import { createSpeechEngine } from '@teatype/toolkit/speech';

type tSpeechModel = 'base' | 'tiny';
type tSpeechMode = 'quality' | 'fast' | 'hybrid';
type tSpeechRole = 'command' | 'dictation';

const MODELS: Record<tSpeechModel, iTeaModel> = {
    base: { label: 'Quality', repo: 'Xenova/whisper-base.en', size: 'about 80 MB' },
    tiny: { label: 'Fast', repo: 'Xenova/whisper-tiny.en', size: 'about 40 MB' },
};

const MODES: Record<tSpeechMode, { label: string; size: string; models: tSpeechModel[]; command: tSpeechModel; dictation: tSpeechModel }> = {
    quality: { label: 'Quality', size: 'about 80 MB', models: ['base'], command: 'base', dictation: 'base' },
    fast: { label: 'Fast', size: 'about 40 MB', models: ['tiny'], command: 'tiny', dictation: 'tiny' },
    hybrid: { label: 'Hybrid', size: 'about 120 MB', models: ['tiny', 'base'], command: 'tiny', dictation: 'base' },
};
const ORDER: tSpeechMode[] = ['quality', 'fast', 'hybrid'];

const MODE_KEY = 'lockkliye-voice-quality';

const engine = createSpeechEngine(MODELS);

const getMode = (): tSpeechMode => {
    const stored = localStorage.getItem(MODE_KEY) as tSpeechMode | null;
    return stored && stored in MODES ? stored : 'quality';
};
const setMode = (mode: tSpeechMode) => localStorage.setItem(MODE_KEY, mode);
const nextMode = (mode: tSpeechMode): tSpeechMode => ORDER[(ORDER.indexOf(mode) + 1) % ORDER.length];

// The model that understands a sentence of this role in this mode
const modelFor = (mode: tSpeechMode, role: tSpeechRole): tSpeechModel => MODES[mode][role];

export type { tSpeechMode, tSpeechModel, tSpeechRole };
export { MODELS, MODES, ORDER, engine, getMode, modelFor, nextMode, setMode };
