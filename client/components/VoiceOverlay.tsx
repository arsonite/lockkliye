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

import { MicIcon } from '@teatype/icons';

import type { iVoiceMode } from '@/hooks/useVoiceMode';
import { MODES, ORDER } from '@/tools/speech';
import { COMMAND_HINTS } from '@/tools/voiceCommands';

/**
 * What the voice mode shows over the app: whether it listens or types, what it understood, what can be said, and before the
 * first use the question for the download of the speech model.
 */
const BARS = 28;

// The microphone as bars that run by, the latest on the right. The bars are set directly, a render of the app for each
// piece of sound would be too much.
const LevelMeter: React.FC<{ voice: iVoiceMode }> = ({ voice }) => {
    const bars = useRef<(HTMLSpanElement | null)[]>([]);
    const history = useRef<{ level: number; speaking: boolean }[]>(Array.from({ length: BARS }, () => ({ level: 0, speaking: false })));

    useEffect(
        () =>
            voice.watchLevel((level, speaking) => {
                history.current.push({ level, speaking });
                history.current.shift();
                history.current.forEach((entry, index) => {
                    const bar = bars.current[index];
                    if (!bar) return;
                    bar.style.transform = `scaleY(${Math.max(0.08, entry.level)})`;
                    bar.classList.toggle('voice-meter__bar--speaking', entry.speaking);
                });
            }),
        [voice.watchLevel], // eslint-disable-line react-hooks/exhaustive-deps
    );

    return (
        <span className='voice-meter' aria-hidden='true'>
            {Array.from({ length: BARS }, (_, index) => (
                <span key={index} className='voice-meter__bar' ref={(element) => {
                        bars.current[index] = element;
                    }} />
            ))}
        </span>
    );
};

const VoiceOverlay: React.FC<{ voice: iVoiceMode }> = ({ voice }) => {
    const { status } = voice;
    if (status === 'off' && !voice.message) return null;

    if (status === 'prompt') {
        return (
            <div className='voice-overlay voice-overlay--prompt' role='dialog' aria-label='Voice mode'>
                <h3>Download the speech model?</h3>
                <p>
                    The voice mode recognizes speech on this device, nothing is sent away while you talk. It needs a model
                    of {MODES[voice.mode].size} once ({MODES[voice.mode].label.toLowerCase()} mode), English only. It can be removed again in the settings.
                </p>
                <div className='voice-overlay__buttons'>
                    {ORDER.filter((mode) => mode !== voice.mode).map((mode) => (
                        <button key={mode} type='button' onClick={() => voice.selectMode(mode)}>
                            {MODES[mode].label} instead ({MODES[mode].size})
                        </button>
                    ))}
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
                <LevelMeter voice={voice} />
                <button
                    type='button'
                    onClick={voice.cycleMode}
                    disabled={voice.switching}
                    title='Quality understands better, fast answers sooner, hybrid uses fast for commands and quality for typing'
                >
                    {MODES[voice.mode].label}
                </button>
                <button type='button' onClick={voice.toggleHints} aria-expanded={voice.hintsOpen}>
                    Hints {voice.hintsOpen ? '▾' : '▸'}
                </button>
                <button type='button' onClick={voice.cancel}>
                    Stop
                </button>
            </div>
            {(status === 'loading' || voice.switching) && voice.progress > 0 && (
                <div className='voice-overlay__progress'>
                    <span style={{ width: `${voice.progress}%` }} />
                </div>
            )}
            {voice.heard && (
                <div className='voice-overlay__heard'>
                    &ldquo;{voice.heard}&rdquo;
                    {voice.matched && (
                        <>
                            <span className='voice-overlay__arrow' aria-hidden='true'>
                                →
                            </span>
                            <b>{voice.matched}</b>
                        </>
                    )}
                </div>
            )}
            {voice.message && <div className='voice-overlay__message'>{voice.message}</div>}
            {voice.picker && (
                <div className='voice-overlay__picker'>
                    <h5>Say a number to open the {voice.picker.kind}</h5>
                    <ol>
                        {voice.picker.items.map((item, index) => (
                            <li key={item.id}>
                                <button type='button' onClick={() => voice.choose(index + 1)}>
                                    <b>{index + 1}</b>
                                    <span>{item.title || 'Untitled'}</span>
                                </button>
                            </li>
                        ))}
                    </ol>
                </div>
            )}
            {voice.hintsOpen && !voice.picker && status !== 'loading' && (
                <div className='voice-overlay__hints'>
                    {COMMAND_HINTS.map((group) => (
                        <section key={group.title}>
                            <h5>{group.title}</h5>
                            <ul>
                                {group.hints.map((hint) => (
                                    <li key={hint.say}>
                                        <b>{hint.say}</b>
                                        <span>{hint.does}</span>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    ))}
                </div>
            )}
        </div>
    );
};

export { VoiceOverlay };
