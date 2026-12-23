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

// The microphone cut into sentences: what is said between two pauses is handed over as one piece of 16 kHz samples

const TARGET_RATE = 16000;
const MIN_LEVEL = 0.012;
const SILENCE_MS = 700;
const MIN_SPEECH_MS = 120;
const MAX_UTTERANCE_MS = 15000;
const PRE_ROLL_MS = 200;

type tAudioContextClass = typeof AudioContext;

const resample = (input: Float32Array, rate: number): Float32Array => {
    if (rate === TARGET_RATE) return input.slice();
    const ratio = rate / TARGET_RATE;
    const output = new Float32Array(Math.floor(input.length / ratio));
    for (let i = 0; i < output.length; i++) {
        const from = Math.floor(i * ratio);
        const to = Math.max(from + 1, Math.floor((i + 1) * ratio));
        let sum = 0;
        for (let j = from; j < to && j < input.length; j++) sum += input[j];
        output[i] = sum / (to - from);
    }
    return output;
};

const levelOf = (samples: Float32Array): number => {
    let sum = 0;
    for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
    return Math.sqrt(sum / Math.max(1, samples.length));
};

/**
 * Opens the microphone and calls onUtterance with every sentence. Rejects when there is no microphone or no permission.
 * Returns the function that closes it.
 */
const startMicrophone = async (
    onUtterance: (samples: Float32Array) => void,
    onLevel?: (level: number, speaking: boolean) => void,
): Promise<() => void> => {
    const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    const Context: tAudioContextClass =
        window.AudioContext ?? (window as unknown as { webkitAudioContext: tAudioContextClass }).webkitAudioContext;
    const context = new Context();
    await context.resume();
    const source = context.createMediaStreamSource(stream);
    // Safari has no worklet for this, the processor needs a way to the output to run at all
    const processor = context.createScriptProcessor(2048, 1, 1);
    const mute = context.createGain();
    mute.gain.value = 0;
    source.connect(processor);
    processor.connect(mute);
    mute.connect(context.destination);

    let noise = 0.004;
    let speaking = false;
    let silent = 0;
    let voiced = 0;
    let chunks: Float32Array[] = [];
    let preRoll: Float32Array[] = [];
    let total = 0;

    processor.onaudioprocess = (event) => {
        const samples = resample(event.inputBuffer.getChannelData(0), context.sampleRate);
        const ms = (samples.length / TARGET_RATE) * 1000;
        const level = levelOf(samples);
        const loud = level > Math.max(MIN_LEVEL, noise * 3);

        onLevel?.(level, speaking || loud);

        if (!speaking) {
            if (!loud) noise = noise * 0.95 + level * 0.05;
            preRoll.push(samples);
            total += ms;
            while (total - (preRoll[0].length / TARGET_RATE) * 1000 >= PRE_ROLL_MS) {
                total -= (preRoll[0].length / TARGET_RATE) * 1000;
                preRoll.shift();
            }
            if (loud) {
                speaking = true;
                chunks = preRoll;
                preRoll = [];
                silent = 0;
                voiced = ms;
                total = chunks.reduce((sum, chunk) => sum + chunk.length, 0) / (TARGET_RATE / 1000);
            }
            return;
        }

        chunks.push(samples);
        total += ms;
        if (loud) {
            silent = 0;
            voiced += ms;
        } else {
            silent += ms;
        }
        if (silent >= SILENCE_MS || total >= MAX_UTTERANCE_MS) {
            const length = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
            const joined = new Float32Array(length);
            let offset = 0;
            chunks.forEach((chunk) => {
                joined.set(chunk, offset);
                offset += chunk.length;
            });
            if (voiced >= MIN_SPEECH_MS) onUtterance(joined);
            speaking = false;
            chunks = [];
            preRoll = [];
            total = 0;
        }
    };

    return () => {
        processor.onaudioprocess = null;
        source.disconnect();
        processor.disconnect();
        mute.disconnect();
        stream.getTracks().forEach((track) => track.stop());
        void context.close();
    };
};

export { startMicrophone };
