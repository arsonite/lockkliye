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

import { useCallback, useEffect, useRef, useState } from 'react';

import { blur, breakLine, focusBlockNumber, hasFieldFocus, insertAtCaret } from '@/tools/caret';
import { nowTimeText, todayText } from '@/tools/clock';
import { startMicrophone } from '@/tools/microphone';
import { isModelDownloaded, loadModel, transcribe } from '@/tools/speech';
import { isNoise, parseCommand, parseDictation, type iVoiceNote } from '@/tools/voiceCommands';

type tVoiceStatus =
    | 'off'
    | 'prompt' // Waits for the answer to the download of the model
    | 'loading' // Downloads and starts the model
    | 'listening' // Waits for a command
    | 'typing'; // What is said is typed

interface iVoiceActions {
    newNote: () => void;
    newBlock: () => void;
    openNote: (noteId: string) => void;
    openTemplates: () => void;
    openSettings: () => void;
    closeSettings: () => void;
    save: () => void;
    use24HourTime: boolean;
}

interface iVoiceMode {
    status: tVoiceStatus;
    progress: number; // Download in percent
    heard: string; // The last thing that was understood, as said
    message: string; // What the app did with it, or why not
    working: boolean; // A sentence is being turned into text
    toggle: () => void;
    confirmDownload: () => void;
    cancel: () => void;
    stopTyping: () => void;
}

/**
 * The voice mode: listens to the microphone, hands the sentences to the speech model and does what is said. While listening
 * a sentence is a command (see parseCommand), after "type" it is written to the selected block until "send it".
 */
const useVoiceMode = (notes: iVoiceNote[], actions: iVoiceActions): iVoiceMode => {
    const [status, setStatus] = useState<tVoiceStatus>('off');
    const [progress, setProgress] = useState(0);
    const [heard, setHeard] = useState('');
    const [message, setMessage] = useState('');
    const [working, setWorking] = useState(false);

    const statusRef = useRef<tVoiceStatus>('off');
    const notesRef = useRef(notes);
    const actionsRef = useRef(actions);
    const stopMicrophone = useRef<(() => void) | null>(null);
    const queued = useRef(0);
    notesRef.current = notes;
    actionsRef.current = actions;

    const changeStatus = useCallback((next: tVoiceStatus) => {
        statusRef.current = next;
        setStatus(next);
    }, []);

    const stop = useCallback(() => {
        stopMicrophone.current?.();
        stopMicrophone.current = null;
        queued.current = 0;
        setWorking(false);
        setMessage('');
        changeStatus('off');
    }, [changeStatus]);

    const handleText = useCallback(
        (text: string) => {
            const act = actionsRef.current;
            if (statusRef.current === 'typing') {
                const { text: typed, action } = parseDictation(text);
                if (typed && !insertAtCaret(typed, true)) {
                    setMessage('Select a block first, say its number');
                    changeStatus('listening');
                    return;
                }
                if (action === 'newline') breakLine();
                else if (action === 'send') {
                    blur();
                    act.save();
                    changeStatus('listening');
                    setMessage('Sent');
                } else if (action === 'stop') {
                    blur();
                    changeStatus('listening');
                    setMessage('Stopped typing');
                } else setMessage('Typed');
                return;
            }

            const command = parseCommand(text, notesRef.current);
            switch (command.type) {
                case 'new-note':
                    act.newNote();
                    setMessage('New note');
                    break;
                case 'new-block':
                    act.newBlock();
                    setMessage('New block, say "type" to write in it');
                    break;
                case 'from-template':
                    act.openTemplates();
                    setMessage('Choose a template');
                    break;
                case 'open-note':
                    act.openNote(command.noteId);
                    setMessage('Opened the note');
                    break;
                case 'select-block':
                    setMessage(focusBlockNumber(command.index) ? `Block ${command.index}, say "type" to write in it` : `No block ${command.index}`);
                    break;
                case 'type':
                    if (hasFieldFocus()) {
                        changeStatus('typing');
                        setMessage('Typing, say "send it" when done');
                    } else setMessage('Select a block first, say its number');
                    break;
                case 'save':
                    blur();
                    act.save();
                    setMessage('Saved');
                    break;
                case 'settings':
                    act.openSettings();
                    setMessage('Settings');
                    break;
                case 'close':
                    act.closeSettings();
                    blur();
                    setMessage('Closed');
                    break;
                case 'insert-date':
                    setMessage(insertAtCaret(todayText(), true) ? 'Date inserted' : 'Select a block first, say its number');
                    break;
                case 'insert-time':
                    setMessage(insertAtCaret(nowTimeText(act.use24HourTime), true) ? 'Time inserted' : 'Select a block first, say its number');
                    break;
                case 'stop':
                    stop();
                    break;
                default:
                    setMessage('Not a command, try one of the hints');
            }
        },
        [changeStatus, stop],
    );

    const handleSamples = useCallback(
        async (samples: Float32Array) => {
            queued.current++;
            setWorking(true);
            try {
                const text = (await transcribe(samples)).trim();
                if (statusRef.current === 'off' || isNoise(text)) return;
                setHeard(text);
                handleText(text);
            } catch {
                // The model was removed or stopped while it worked
            } finally {
                queued.current = Math.max(0, queued.current - 1);
                if (queued.current === 0) setWorking(false);
            }
        },
        [handleText],
    );

    const begin = useCallback(async () => {
        changeStatus('loading');
        setProgress(0);
        setHeard('');
        setMessage('');
        try {
            await loadModel(setProgress);
            stopMicrophone.current = await startMicrophone((samples) => void handleSamples(samples));
            changeStatus('listening');
            setMessage('Say "new note", a note\'s name or a block number');
        } catch (error) {
            stop();
            setMessage(
                error instanceof DOMException && error.name === 'NotAllowedError'
                    ? 'No permission for the microphone'
                    : 'The voice mode could not start, is there a connection for the first download?',
            );
        }
    }, [changeStatus, handleSamples, stop]);

    const toggle = useCallback(() => {
        if (statusRef.current !== 'off') {
            stop();
            return;
        }
        void isModelDownloaded().then((downloaded) => {
            if (downloaded) void begin();
            else changeStatus('prompt');
        });
    }, [begin, changeStatus, stop]);

    useEffect(() => stop, [stop]);

    // A reason for a failed start is shown for a while
    useEffect(() => {
        if (status !== 'off' || !message) return;
        const timer = setTimeout(() => setMessage(''), 6000);
        return () => clearTimeout(timer);
    }, [status, message]);

    return {
        status,
        progress,
        heard,
        message,
        working,
        toggle,
        confirmDownload: () => void begin(),
        cancel: stop,
        stopTyping: () => {
            blur();
            changeStatus('listening');
            setMessage('Stopped typing');
        },
    };
};

export type { iVoiceActions, iVoiceMode, tVoiceStatus };
export default useVoiceMode;
