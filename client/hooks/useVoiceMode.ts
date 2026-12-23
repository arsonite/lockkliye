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

import { startMicrophone } from '@teatype/toolkit/microphone';

import { blur, breakLine, focusBlockNumber, focusRelativeBlock, hasTypingTarget, insertAtCaret } from '@/tools/caret';
import { nowTimeText, todayText } from '@/tools/clock';
import { MODES, engine, getMode, modelFor, nextMode, setMode, type tSpeechMode } from '@/tools/speech';
import { scrollRegion } from '@/tools/voiceScroll';
import {
    describeCommand,
    isNoise,
    parseCommand,
    parseDictation,
    rankItems,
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

interface iVoicePicker {
    kind: 'note' | 'folder';
    items: iVoiceNote[]; // The numbers shown are the positions here plus one
}

interface iVoiceMode {
    status: tVoiceStatus;
    progress: number; // Download in percent
    picker: iVoicePicker | null; // A numbered list of notes or folders, a number (said or tapped) opens one
    choose: (index: number) => void; // 1 based
    heard: string; // The last thing that was understood, as said
    matched: string; // What it was taken for, '' if it is text or no command
    mode: tSpeechMode;
    switching: boolean; // The model of the other mode is being loaded
    selectMode: (mode: tSpeechMode) => void;
    cycleMode: () => void;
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
    const [picker, setPicker] = useState<iVoicePicker | null>(null);
    const pickerRef = useRef<iVoicePicker | null>(null);
    const [mode, setModeState] = useState<tSpeechMode>(getMode);
    const [switching, setSwitching] = useState(false);
    const modeRef = useRef(mode);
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

    const closePicker = useCallback(() => {
        pickerRef.current = null;
        setPicker(null);
        if (region.current === 'picker') region.current = 'note';
    }, []);

    const stop = useCallback(() => {
        closePicker();
        stopMicrophone.current?.();
        stopMicrophone.current = null;
        queued.current = 0;
        setWorking(false);
        setMessage('');
        changeStatus('off');
    }, [changeStatus, closePicker]);

    // Opens the note or folder with this number of the list that is shown
    const choose = useCallback(
        (index: number) => {
            const open = pickerRef.current;
            const item = open?.items[index - 1];
            if (!open || !item) {
                setMessage(`No item ${index} in the list`);
                return;
            }
            setMatched(`${index}: ${item.title || 'Untitled'}`);
            closePicker();
            if (open.kind === 'note') {
                region.current = 'note';
                actionsRef.current.openNote(item.id);
                setMessage('Opened the note');
            } else {
                region.current = 'sidebar';
                actionsRef.current.openFolder(item.id, true);
                setMessage('Opened the folder');
            }
        },
        [closePicker],
    );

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
            const open = pickerRef.current;
            if (open) {
                // While a list is shown a number picks from it, most other commands put it away first
                if (command.type === 'select-block') {
                    choose(command.index);
                    return;
                }
                if (!['scroll', 'region', 'hints', 'pick'].includes(command.type)) closePicker();
            }
            setMatched(describeCommand(command, notesRef.current, foldersRef.current));
            switch (command.type) {
                case 'pick': {
                    const items = rankItems(command.kind === 'note' ? notesRef.current : foldersRef.current, command.query);
                    if (!items.length) {
                        setMessage(command.kind === 'note' ? 'No notes' : 'No folders');
                        break;
                    }
                    const next = { kind: command.kind, items };
                    pickerRef.current = next;
                    setPicker(next);
                    region.current = 'picker';
                    setMessage(`Say a number to open the ${command.kind}`);
                    break;
                }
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
        [changeStatus, choose, closePicker, showHints, stop],
    );

    const handleSamples = useCallback(
        async (samples: Float32Array) => {
            queued.current++;
            setWorking(true);
            try {
                // Hybrid: the fast model for commands, the quality model for what is typed
                const role = statusRef.current === 'typing' ? 'dictation' : 'command';
                const text = (await engine.transcribe(samples, modelFor(modeRef.current, role))).trim();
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
            await engine.load(MODES[modeRef.current].models, setProgress);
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
        void engine.isDownloaded(MODES[modeRef.current].models).then((downloaded) => {
            if (downloaded) void begin();
            else changeStatus('prompt');
        });
    }, [begin, changeStatus, stop]);

    useEffect(() => stop, [stop]);

    // Switching the mode while it runs: the models of the new mode are loaded first (downloaded if need be), what is said
    // meanwhile is still understood by the ones in use
    const selectMode = useCallback((next: tSpeechMode) => {
        if (next === modeRef.current) return;
        const apply = () => {
            modeRef.current = next;
            setModeState(next);
            setMode(next);
        };
        if (statusRef.current !== 'listening' && statusRef.current !== 'typing') {
            if (statusRef.current === 'prompt') apply();
            return;
        }
        const label = MODES[next].label.toLowerCase();
        void (async () => {
            setSwitching(true);
            setProgress(0);
            setMessage(`Switching to ${label} mode`);
            try {
                await engine.load(MODES[next].models, setProgress);
                apply();
                setMessage(`${MODES[next].label} mode`);
            } catch {
                setMessage(`The ${label} model could not be loaded, is there a connection?`);
            }
            setSwitching(false);
        })();
    }, []);

    const cycleMode = useCallback(() => selectMode(nextMode(modeRef.current)), [selectMode]);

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
        picker,
        choose,
        mode,
        switching,
        selectMode,
        cycleMode,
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
