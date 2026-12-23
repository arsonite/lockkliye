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

import { blur, breakLine, focusBlockNumber, focusRelativeBlock, hasTypingTarget, insertAtCaret } from '@/tools/caret';
import { nowTimeText, todayText } from '@/tools/clock';
import { startMicrophone } from '@/tools/microphone';
import { MODELS, getQuality, isModelDownloaded, loadModel, setQuality, transcribe, type tSpeechQuality } from '@/tools/speech';
import { scrollRegion } from '@/tools/voiceScroll';
import {
    describeCommand,
    isNoise,
    parseCommand,
    parseDictation,
    type iVoiceNote,
    type tVoiceRegion,
    type tVoiceSpace,
} from '@/tools/voiceCommands';
import type { tBlockKind } from '@/types';

const HINTS_KEY = 'lockkliye-voice-hints';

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
    openFolder: (folderId: string, open: boolean) => void;
    openSpace: (space: tVoiceSpace) => void;
    setSidebar: (open: boolean) => void;
    openSettings: () => void;
    closeSettings: () => void;
    addComponent: (kind: tBlockKind) => void;
    undo: () => void;
    redo: () => void;
    setLightMode: (light?: boolean) => void; // Not set: the other way round than now
    save: () => void;
    use24HourTime: boolean;
}

interface iVoiceMode {
    status: tVoiceStatus;
    progress: number; // Download in percent
    heard: string; // The last thing that was understood, as said
    matched: string; // What it was taken for, '' if it is text or no command
    quality: tSpeechQuality;
    switching: boolean; // The other model is being loaded
    toggleQuality: () => void;
    message: string; // What the app did with it, or why not
    working: boolean; // A sentence is being turned into text
    hintsOpen: boolean;
    toggleHints: () => void;
    // Calls back with the level of the microphone (0 to 1) many times a second, without rendering the app each time
    watchLevel: (listener: (level: number, speaking: boolean) => void) => () => void;
    toggle: () => void;
    confirmDownload: () => void;
    cancel: () => void;
    stopTyping: () => void;
}

/**
 * The voice mode: listens to the microphone, hands the sentences to the speech model and does what is said. While listening
 * a sentence is a command (see parseCommand), after "type" it is written to the selected block until "send it".
 */
const useVoiceMode = (notes: iVoiceNote[], folders: iVoiceNote[], actions: iVoiceActions): iVoiceMode => {
    const [status, setStatus] = useState<tVoiceStatus>('off');
    const [progress, setProgress] = useState(0);
    const [heard, setHeard] = useState('');
    const [matched, setMatched] = useState('');
    const [quality, setQualityState] = useState<tSpeechQuality>(getQuality);
    const [switching, setSwitching] = useState(false);
    const qualityRef = useRef(quality);
    const [message, setMessage] = useState('');
    const [working, setWorking] = useState(false);

    const statusRef = useRef<tVoiceStatus>('off');
    const notesRef = useRef(notes);
    const foldersRef = useRef(folders);
    // What "scroll down" moves: the part that was spoken to last
    const region = useRef<tVoiceRegion>('note');
    const levelListeners = useRef(new Set<(level: number, speaking: boolean) => void>());
    const [hintsOpen, setHintsOpen] = useState(() => localStorage.getItem(HINTS_KEY) !== 'closed');
    const hintsRef = useRef(hintsOpen);
    const actionsRef = useRef(actions);
    const stopMicrophone = useRef<(() => void) | null>(null);
    const queued = useRef(0);
    notesRef.current = notes;
    foldersRef.current = folders;
    hintsRef.current = hintsOpen;
    actionsRef.current = actions;

    const changeStatus = useCallback((next: tVoiceStatus) => {
        statusRef.current = next;
        setStatus(next);
    }, []);

    const showHints = useCallback((open: boolean) => {
        setHintsOpen(open);
        localStorage.setItem(HINTS_KEY, open ? 'open' : 'closed');
        region.current = open ? 'hints' : 'note';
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

            const command = parseCommand(text, notesRef.current, foldersRef.current);
            setMatched(describeCommand(command, notesRef.current, foldersRef.current));
            switch (command.type) {
                case 'new-note':
                    region.current = 'note';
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
                    region.current = 'note';
                    act.openNote(command.noteId);
                    setMessage('Opened the note');
                    break;
                case 'open-folder':
                    region.current = 'sidebar';
                    act.openFolder(command.folderId, command.open);
                    setMessage(command.open ? 'Opened the folder' : 'Closed the folder');
                    break;
                case 'space':
                    region.current = 'sidebar';
                    act.openSpace(command.space);
                    setMessage(command.space === 'notes' ? 'Notes' : command.space[0].toUpperCase() + command.space.slice(1));
                    break;
                case 'sidebar':
                    act.setSidebar(command.open);
                    region.current = command.open ? 'sidebar' : 'note';
                    setMessage(command.open ? 'Sidebar, say "scroll down" to move it' : 'Sidebar closed');
                    break;
                case 'hints': {
                    const open = command.open ?? !hintsRef.current;
                    showHints(open);
                    setMessage(open ? 'Hints shown' : 'Hints hidden');
                    break;
                }
                case 'region':
                    region.current = command.region;
                    setMessage('Scrolling the note');
                    break;
                case 'scroll': {
                    const scrolled = scrollRegion(command.region ?? region.current, command.direction);
                    if (command.region && scrolled) region.current = scrolled;
                    setMessage(scrolled ? `Scrolled the ${scrolled === 'hints' ? 'hints' : scrolled}` : 'Nothing to scroll');
                    break;
                }
                case 'relative-block': {
                    const index = focusRelativeBlock(command.delta);
                    region.current = 'note';
                    setMessage(index ? `Block ${index}, say "type" to write in it` : 'No more blocks that way');
                    break;
                }
                case 'add-component':
                    act.addComponent(command.kind);
                    setMessage(`Added a ${command.kind}`);
                    break;
                case 'undo':
                    act.undo();
                    setMessage('Undone');
                    break;
                case 'redo':
                    act.redo();
                    setMessage('Redone');
                    break;
                case 'theme':
                    act.setLightMode(command.light);
                    setMessage('Colors switched');
                    break;
                case 'select-block':
                    region.current = 'note';
                    setMessage(focusBlockNumber(command.index) ? `Block ${command.index}, say "type" to write in it` : `No block ${command.index}`);
                    break;
                case 'type':
                    if (hasTypingTarget()) {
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
                    region.current = 'settings';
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
        [changeStatus, showHints, stop],
    );

    const handleSamples = useCallback(
        async (samples: Float32Array) => {
            queued.current++;
            setWorking(true);
            try {
                const text = (await transcribe(samples, qualityRef.current)).trim();
                if (statusRef.current === 'off' || isNoise(text)) return;
                setHeard(text);
                setMatched('');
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
        setMatched('');
        setMessage('');
        try {
            await loadModel(qualityRef.current, setProgress);
            stopMicrophone.current = await startMicrophone(
                (samples) => void handleSamples(samples),
                (level, speaking) => levelListeners.current.forEach((listener) => listener(Math.min(1, Math.sqrt(level) * 2.4), speaking)),
            );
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
        void isModelDownloaded(qualityRef.current).then((downloaded) => {
            if (downloaded) void begin();
            else changeStatus('prompt');
        });
    }, [begin, changeStatus, stop]);

    useEffect(() => stop, [stop]);

    // Quality and fast: while the mode runs the other model is loaded first (downloaded if need be), what is said meanwhile is
    // still understood by the one in use
    const toggleQuality = useCallback(() => {
        const next: tSpeechQuality = qualityRef.current === 'quality' ? 'fast' : 'quality';
        const apply = () => {
            qualityRef.current = next;
            setQualityState(next);
            setQuality(next);
        };
        if (statusRef.current !== 'listening' && statusRef.current !== 'typing') {
            if (statusRef.current === 'prompt') apply();
            return;
        }
        void (async () => {
            setSwitching(true);
            setProgress(0);
            setMessage(`Switching to ${MODELS[next].label.toLowerCase()} mode`);
            try {
                await loadModel(next, setProgress);
                apply();
                setMessage(`${MODELS[next].label} mode`);
            } catch {
                setMessage(`The ${MODELS[next].label.toLowerCase()} model could not be loaded, is there a connection?`);
            }
            setSwitching(false);
        })();
    }, []);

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
        matched,
        quality,
        switching,
        toggleQuality,
        message,
        working,
        hintsOpen,
        toggleHints: () => showHints(!hintsRef.current),
        watchLevel: (listener) => {
            levelListeners.current.add(listener);
            return () => void levelListeners.current.delete(listener);
        },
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
