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

import { useState } from 'react';

import { MicIcon } from '@teatype/icons';

import type { iVoiceMode } from '@/hooks/useVoiceMode';
import { MODEL_SIZE_TEXT } from '@/tools/speech';
import { COMMAND_HINTS } from '@/tools/voiceCommands';

/**
 * What the voice mode shows over the app: whether it listens or types, what it understood, what can be said, and before the
 * first use the question for the download of the speech model.
 */
const VoiceOverlay: React.FC<{ voice: iVoiceMode }> = ({ voice }) => {
    const [hints, setHints] = useState(true);
    const { status } = voice;
    if (status === 'off' && !voice.message) return null;

    if (status === 'prompt') {
        return (
            <div className='voice-overlay voice-overlay--prompt' role='dialog' aria-label='Voice mode'>
                <h3>Download the speech model?</h3>
                <p>
                    The voice mode recognizes speech on this device, nothing is sent away while you talk. It needs a model
                    of {MODEL_SIZE_TEXT} once, English only. It can be removed again in the settings.
                </p>
                <div className='voice-overlay__buttons'>
                    <button type='button' onClick={voice.cancel}>
                        Not now
                    </button>
                    <button type='button' className='voice-overlay__primary' onClick={voice.confirmDownload}>
                        Download
                    </button>
                </div>
            </div>
        );
    }

    if (status === 'off') {
        return (
            <div className='voice-overlay voice-overlay--off' role='status'>
                {voice.message}
            </div>
        );
    }

    return (
        <div className={`voice-overlay voice-overlay--${status}`} role='status' aria-live='polite'>
            <div className='voice-overlay__bar'>
                <span className={`voice-overlay__mic ${voice.working ? 'voice-overlay__mic--working' : ''}`}>
                    <MicIcon />
                </span>
                <span className='voice-overlay__status'>
                    {status === 'loading'
                        ? voice.progress > 0
                            ? `Loading the model ${voice.progress}%`
                            : 'Starting'
                        : status === 'typing'
                          ? 'Typing, say "send it"'
                          : 'Listening'}
                </span>
                {status === 'typing' && (
                    <button type='button' onClick={voice.stopTyping}>
                        Stop typing
                    </button>
                )}
                <button type='button' onClick={() => setHints((shown) => !shown)} aria-pressed={hints}>
                    Hints
                </button>
                <button type='button' onClick={voice.cancel}>
                    Stop
                </button>
            </div>
            {status === 'loading' && voice.progress > 0 && (
                <div className='voice-overlay__progress'>
                    <span style={{ width: `${voice.progress}%` }} />
                </div>
            )}
            {voice.heard && <div className='voice-overlay__heard'>&ldquo;{voice.heard}&rdquo;</div>}
            {voice.message && <div className='voice-overlay__message'>{voice.message}</div>}
            {hints && status !== 'loading' && (
                <ul className='voice-overlay__hints'>
                    {COMMAND_HINTS.map((hint) => (
                        <li key={hint.say}>
                            <b>{hint.say}</b>
                            <span>{hint.does}</span>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
};

export { VoiceOverlay };
