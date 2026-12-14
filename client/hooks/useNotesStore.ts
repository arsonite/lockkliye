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

// React imports
import { useState, useCallback, useEffect, useMemo, useRef } from 'react';

// TeaType Sync
import { usePersist } from '@teatype/sync';

// Types
import { iNote, iFolder, tFormatMode, iNotesState, iWord, iTextBlock, iBlockStyle, iAnchorStyle, iHistoryEntry, iListOptions, tBlockData, tBlockKind, tPaletteKind, tPin, tSettingsPage } from '@/types';

// Util
import { DEFAULT_BLOCK_GAP, MAX_BLOCK_GAP, MIN_BLOCK_GAP, createNote, createFolder, createBlock, cloneBlock, createBlockOfKind, createWord, isBlockBlank, FORMAT_COLORS, exportNotesAsText, exportNotesAsJson, exportSettingsAsJson, importFromJson as parseImportJson } from '@/types';
import { descendantIds, repairFolders } from '@/tools/folderTree';
import { DEFAULT_ACCENT, sanitizeAccent } from '@/tools/accent';
import { DEFAULT_ANCHOR_STYLE, sanitizeAnchorStyle } from '@/tools/anchorStyle';
import { DEFAULT_LIST_OPTIONS, sanitizeListOptions } from '@/tools/lists';
import { MAX_ENABLED, catalogOf, defaultPalette, sanitizePalette } from '@/tools/palette';
import { generateRandomFolderTree, generateRandomNote, randomizeDates } from '@/tools/randomGenerator';
import { isLocked, sanitizeLockSetup } from '@/tools/lock';
import { isArchived, isBlockExpired, isExpired, isHidden, isTrashed } from '@/tools/trash';
import { fallbackNoteId, validActiveNoteId, writeActiveNoteId } from '@/tools/activeNote';
import { createTutorialNote } from '@/tools/tutorialNote';
import { isConflict, type iConflict } from '@/tools/conflicts';
import useSync from '@/sync/useSync';
import { localStore, type iPersisted } from '@/tools/indexedDB';
import useNoteLock from '@/hooks/useNoteLock';

const MAX_HISTORY_SIZE = 100;
// Edits of one kind within this time are one undo step: a typed sentence is not one step per keystroke
const COALESCE_MS = 1500;
const COALESCED = ['Edit text', 'Edit block', 'Update block style', 'Update note'];

// How many of the local states that lost against newer server rows are kept in this browser
const MAX_CONFLICT_COPIES = 5;
const CONFLICT_NOTES_KEY = 'conflict-notes';

// Which way the sidebar is, is a thing of this browser: it stays in localStorage and is not saved with the data
const SIDEBAR_KEY = 'lockkliye-sidebar-expanded';
const readSidebarExpanded = (): boolean => {
    try {
        return localStorage.getItem(SIDEBAR_KEY) !== 'false';
    } catch {
        return true;
    }
};

// Light is the default look. A browser that saved the old dark default is switched once, a choice made after that is kept
const LIGHT_DEFAULT_KEY = 'lockkliye-light-default';
const LIGHT_MODE_KEY = 'lockkliye-light-mode'; // Read by index.html before the page is drawn
const readLightMode = (stored: boolean | undefined): boolean => {
    try {
        return localStorage.getItem(LIGHT_DEFAULT_KEY) === 'done' ? (stored ?? true) : true;
    } catch {
        return stored ?? true;
    }
};

const getInitialState = (stored?: iNotesState): iNotesState => {
    if (stored) {
        // Older versions saved less
        return {
            ...stored,
            notes: stored.notes,
            activeNoteId: validActiveNoteId(stored.notes, stored.activeNoteId),
            lockSetup: sanitizeLockSetup(stored.lockSetup),
            sidebarExpanded: readSidebarExpanded(),
            lightMode: readLightMode(stored.lightMode),
            selectedSize: stored.selectedSize ?? 'normal',
            selectedAnchorId: stored.selectedAnchorId ?? null,
            editorWidth: stored.editorWidth ?? 70,
            showBlockBorders: stored.showBlockBorders ?? true,
            showStyleButton: stored.showStyleButton ?? false,
            use24HourTime: stored.use24HourTime ?? true,
            accentColor: sanitizeAccent(stored.accentColor),
            listOptions: sanitizeListOptions(stored.listOptions),
            anchorStyle: sanitizeAnchorStyle(stored.anchorStyle),
            palette: sanitizePalette(stored.palette),
        };
    }

    // Create default state with sample data
    const sampleNote = createTutorialNote();

    return {
        notes: [sampleNote],
        folders: [],
        activeNoteId: sampleNote.id,
        activeFolderId: null,
        sidebarExpanded: readSidebarExpanded(),
        formatMode: null,
        selectedColor: FORMAT_COLORS[0],
        selectedSize: 'normal',
        selectedAnchorId: null,
        lightMode: true,
        editorWidth: 70,
        confirmDeletions: true,
        showBlockBorders: true,
        showStyleButton: false,
        use24HourTime: true,
        accentColor: DEFAULT_ACCENT,
        listOptions: DEFAULT_LIST_OPTIONS,
        anchorStyle: DEFAULT_ANCHOR_STYLE,
        lockSetup: null,
        palette: defaultPalette(),
        blockPresets: [
            // Default presets
            { title: 'Note', borderStyle: 'solid', borderRadius: 8, backgroundColor: 'rgba(255,212,59,0.1)' },
            { title: 'Important', borderStyle: 'solid', borderRadius: 4, backgroundGradient: 'linear-gradient(135deg, rgba(255,107,107,0.15) 0%, rgba(255,169,77,0.15) 100%)' },
            { title: 'Info', borderStyle: 'dashed', borderRadius: 8, backgroundColor: 'rgba(116,192,252,0.1)' },
        ],
    };
};

const sameFormat = (a: iWord['format'], b: iWord['format']): boolean => {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof iWord['format']>;
    return [...keys].every((key) => a[key] === b[key]);
};

// Same text and formatting, the ids do not matter
const sameWords = (a: iWord[], b: iWord[]): boolean =>
    a.length === b.length && a.every((word, i) => word.text === b[i].text && sameFormat(word.format, b[i].format));

// Takes the anchor off every word whose anchor note matches, notes with such words count as edited
const stripAnchors = (notes: iNote[], strip: (anchorId: string) => boolean): iNote[] =>
    notes.map((note) => {
        let changed = false;
        const blocks = note.blocks.map((block) => {
            if (!block.words.some((word) => word.format.anchor && strip(word.format.anchor))) {
                return block;
            }
            changed = true;
            return {
                ...block,
                words: block.words.map((word) => {
                    if (!word.format.anchor || !strip(word.format.anchor)) {
                        return word;
                    }
                    const { anchor: _anchor, ...format } = word.format;
                    return { ...word, format };
                }),
            };
        });
        return changed ? { ...note, blocks, updatedAt: Date.now() } : note;
    });

// Imported data may point to folders or anchor notes that are not there, those move to the top level or lose the anchor
const withValidReferences = (notes: iNote[], folders: iFolder[]): { notes: iNote[]; folders: iFolder[] } => {
    const repaired = repairFolders(folders);
    const ids = new Set(repaired.map((folder) => folder.id));
    const anchorIds = new Set(notes.filter((note) => note.isAnchor && !note.isTemplate).map((note) => note.id));
    return {
        folders: repaired,
        notes: stripAnchors(
            notes.map((note) => (note.folderId && !ids.has(note.folderId) ? { ...note, folderId: null } : note)),
            (anchorId) => !anchorIds.has(anchorId),
        ),
    };
};

// A change to one block, whether it is in the note or set aside in its workspace
const inBothLists = (note: iNote, change: (block: iTextBlock) => iTextBlock) => ({
    blocks: note.blocks.map(change),
    ...(note.workspace ? { workspace: note.workspace.map(change) } : {}),
});

const findBlock = (note: iNote | undefined, blockId: string): iTextBlock | undefined =>
    note?.blocks.find((block: iTextBlock) => block.id === blockId) ?? note?.workspace?.find((block: iTextBlock) => block.id === blockId);

const useNotesStore = (persisted: iPersisted) => {
    // Nothing saved yet means the state is the generated welcome content
    const [freshInstall] = useState(() => persisted.data === undefined);
    const [state, setState] = useState<iNotesState>(() => getInitialState(persisted.data));
    const [history, setHistory] = useState<iHistoryEntry[]>(() => persisted.history ?? []);
    const [redoStack, setRedoStack] = useState<iHistoryEntry[]>(() => persisted.redo ?? []);
    // A block that was just added, the editor of it takes the focus and scrolls into view
    const [focusBlockId, setFocusBlockId] = useState<string | null>(null);
    // The block that was copied, it stays until another one is copied
    const [copiedBlock, setCopiedBlock] = useState<iTextBlock | null>(null);
    const isUndoing = useRef(false);
    const lastChange = useRef<{ noteId: string; group: string; time: number } | null>(null);

    const lock = useNoteLock({ state, setState });
    const resetLock = lock.reset;

    // Folders and notes the user deleted for good: only those may be deleted on the server when many are missing at once
    const deletedByUser = useRef(new Set<string>());
    // The version of a note that lost against the server, by note: the user decides which one stays
    const [conflicts, setConflicts] = useState<Record<string, iConflict>>({});
    useEffect(() => {
        void localStore.read<Record<string, iConflict>>(CONFLICT_NOTES_KEY).then((stored) => {
            if (stored) setConflicts((found) => ({ ...stored, ...found }));
        });
    }, []);
    const storeConflicts = (next: Record<string, iConflict>) => {
        localStore.write({ [CONFLICT_NOTES_KEY]: next }).catch((error) => console.error('Sync: the conflicts could not be kept', error));
    };
    const keepBeforeOverwrite = useCallback(
        (collection: string, items: object[]) => {
            // The notes the lost items belong to
            const noteIds = new Set<string>();
            for (const item of items as Record<string, string>[]) {
                if (collection === 'notes') noteIds.add(item.id);
                else if (collection === 'blocks') noteIds.add(item.noteId);
                else if (collection === 'words') {
                    const owner = state.notes.find((note: iNote) =>
                        [...note.blocks, ...(note.workspace ?? []), ...(note.trash ?? [])].some((block: iTextBlock) => block.id === item.blockId),
                    );
                    if (owner) noteIds.add(owner.id);
                }
            }
            if (noteIds.size > 0) {
                const found = Date.now();
                setConflicts((before) => {
                    const next = { ...before };
                    for (const id of noteIds) {
                        const note = state.notes.find((n: iNote) => n.id === id);
                        if (note && !next[id]) next[id] = { at: found, note };
                    }
                    storeConflicts(next);
                    return next;
                });
            }
            // A local change lost against a newer server row: the whole local state is kept in this browser, to be recovered
            const at = Date.now();
            const key = `conflict-${at}`;
            console.warn(`Sync: ${items.length} local ${collection} were not sent, newer data is on the server. Kept as ${key}`);
            void (async () => {
                try {
                    const index = (await localStore.read<string[]>('conflicts')) ?? [];
                    const kept = [...index, key].slice(-MAX_CONFLICT_COPIES);
                    await localStore.write({ [key]: { at, collection, items, notes: state.notes, folders: state.folders }, conflicts: kept });
                } catch (error) {
                    console.error('Sync: the local state could not be kept', error);
                }
            })();
        },
        [state.notes, state.folders],
    );

    const sync = useSync({
        state,
        history,
        historyLimit: MAX_HISTORY_SIZE,
        freshInstall,
        storedMeta: persisted.sync,
        isIntentionalDelete: (_collection: string, key: string) => deletedByUser.current.has(key),
        onConflict: keepBeforeOverwrite,
        setState,
        setHistory,
    });

    useEffect(() => {
        try {
            localStorage.setItem(SIDEBAR_KEY, String(state.sidebarExpanded));
        } catch {
            // Private mode or a full storage: the sidebar just starts expanded next time
        }
    }, [state.sidebarExpanded]);

    useEffect(() => {
        try {
            localStorage.setItem(LIGHT_DEFAULT_KEY, 'done');
            localStorage.setItem(LIGHT_MODE_KEY, String(state.lightMode));
        } catch {
            // Private mode or a full storage: the page is drawn light first and switches to dark once it is loaded
        }
    }, [state.lightMode]);

    useEffect(() => writeActiveNoteId(state.activeNoteId), [state.activeNoteId]);

    // One transaction, so the sync meta never says more than the saved data
    usePersist(localStore, { data: state, history, redo: redoStack, sync: sync.meta });

    // Save state to history before modifications (per-note)
    // Edits with the same group within a short time are one step, the group tells a block from another
    const saveToHistory = useCallback((noteId: string, description: string, group = description) => {
        if (isUndoing.current) return;

        const note = state.notes.find((n: iNote) => n.id === noteId);
        if (!note) return;

        // Any new change ends what could be redone
        setRedoStack([]);

        const now = Date.now();
        const last = lastChange.current;
        lastChange.current = { noteId, group, time: now };
        if (last && last.noteId === noteId && last.group === group && COALESCED.includes(description) && now - last.time < COALESCE_MS) {
            return;
        }

        setHistory((prev: iHistoryEntry[]) => {
            const newEntry: iHistoryEntry = {
                noteId,
                note: JSON.parse(JSON.stringify(note)), // Deep clone
                timestamp: Date.now(),
                description,
            };
            const newHistory = [...prev, newEntry];
            // Limit history size
            if (newHistory.length > MAX_HISTORY_SIZE) {
                return newHistory.slice(-MAX_HISTORY_SIZE);
            }
            return newHistory;
        });
    }, [state.notes]);

    // Get history for active note
    const getActiveNoteHistory = useCallback(() => {
        if (!state.activeNoteId) return [];
        return history.filter((h: iHistoryEntry) => h.noteId === state.activeNoteId);
    }, [history, state.activeNoteId]);

    const clearActiveNoteHistory = useCallback(() => {
        const noteId = state.activeNoteId;
        setHistory((prev: iHistoryEntry[]) => prev.filter((h: iHistoryEntry) => h.noteId !== noteId));
        setRedoStack((prev: iHistoryEntry[]) => prev.filter((r: iHistoryEntry) => r.noteId !== noteId));
    }, [state.activeNoteId]);

    const clearAllHistory = useCallback(() => {
        setHistory([]);
        setRedoStack([]);
    }, []);

    // Undo - restore previous state for active note
    const undo = useCallback(() => {
        const noteHistory = getActiveNoteHistory();
        if (noteHistory.length === 0) return;

        isUndoing.current = true;
        lastChange.current = null;
        const previousEntry = noteHistory[noteHistory.length - 1];

        // What is undone can be redone, under the name of the change
        // (the redo stack is not history, it only remembers what was undone)
        const currentNote = state.notes.find((n: iNote) => n.id === state.activeNoteId);
        if (currentNote) {
            setRedoStack((prev: iHistoryEntry[]) => [...prev, {
                noteId: currentNote.id,
                note: JSON.parse(JSON.stringify(currentNote)),
                timestamp: Date.now(),
                description: previousEntry.description,
            }]);
        }

        setState((prev: iNotesState) => ({
            ...prev,
            notes: prev.notes.map((n: iNote) =>
                n.id === previousEntry.noteId ? previousEntry.note : n
            ),
        }));

        setHistory((prev: iHistoryEntry[]) => prev.filter((h: iHistoryEntry) => h !== previousEntry));

        setTimeout(() => {
            isUndoing.current = false;
        }, 0);
    }, [getActiveNoteHistory, state.notes, state.activeNoteId]);

    // Redo - restore from redo stack
    const redo = useCallback(() => {
        const noteRedos = redoStack.filter((r: iHistoryEntry) => r.noteId === state.activeNoteId);
        if (noteRedos.length === 0) return;

        isUndoing.current = true;
        lastChange.current = null;
        const redoEntry = noteRedos[noteRedos.length - 1];

        // Redoing is the change again, so it is undone as that change and keeps its name
        const currentNote = state.notes.find((n: iNote) => n.id === state.activeNoteId);
        if (currentNote) {
            setHistory((prev: iHistoryEntry[]) => [...prev, {
                noteId: currentNote.id,
                note: JSON.parse(JSON.stringify(currentNote)),
                timestamp: Date.now(),
                description: redoEntry.description,
            }]);
        }

        setState((prev: iNotesState) => ({
            ...prev,
            notes: prev.notes.map((n: iNote) =>
                n.id === redoEntry.noteId ? redoEntry.note : n
            ),
        }));

        setRedoStack((prev: iHistoryEntry[]) => prev.filter((r: iHistoryEntry) => r !== redoEntry));

        setTimeout(() => {
            isUndoing.current = false;
        }, 0);
    }, [redoStack, state.notes, state.activeNoteId]);

    // Check if undo/redo is available
    const canUndo = getActiveNoteHistory().length > 0;
    const canRedo = redoStack.filter((r: iHistoryEntry) => r.noteId === state.activeNoteId).length > 0;
    const historyCount = getActiveNoteHistory().length;
    const redoCount = redoStack.filter((r: iHistoryEntry) => r.noteId === state.activeNoteId).length;

    // The trash is kept apart, the rest of the app only sees the notes that are not in it
    const liveNotes = useMemo(() => state.notes.filter((n: iNote) => !isHidden(n)), [state.notes]);
    const liveFolders = useMemo(() => state.folders.filter((f: iFolder) => !isHidden(f)), [state.folders]);
    // The archive is kept apart in the same way, what was archived together with its folder is listed with the folder
    const archivedFolders = useMemo(() => {
        const byId = new Map<string, iFolder>(state.folders.map((f: iFolder) => [f.id, f]));
        return state.folders
            .filter((f: iFolder) => isArchived(f) && !(f.parentId && byId.get(f.parentId)?.archivedAt === f.archivedAt))
            .sort((a: iFolder, b: iFolder) => (b.archivedAt ?? 0) - (a.archivedAt ?? 0));
    }, [state.folders]);
    const archivedNotes = useMemo(() => {
        const byId = new Map<string, iFolder>(state.folders.map((f: iFolder) => [f.id, f]));
        return state.notes
            .filter((n: iNote) => isArchived(n) && !(n.folderId && byId.get(n.folderId)?.archivedAt === n.archivedAt))
            .sort((a: iNote, b: iNote) => (b.archivedAt ?? 0) - (a.archivedAt ?? 0));
    }, [state.notes, state.folders]);
    // What went to the trash together with its folder is listed with the folder, not on its own
    const trashedFolders = useMemo(() => {
        const byId = new Map<string, iFolder>(state.folders.map((f: iFolder) => [f.id, f]));
        return state.folders
            .filter((f: iFolder) => isTrashed(f) && !(f.parentId && byId.get(f.parentId)?.trashedAt === f.trashedAt))
            .sort((a: iFolder, b: iFolder) => (b.trashedAt ?? 0) - (a.trashedAt ?? 0));
    }, [state.folders]);
    const trashedNotes = useMemo(() => {
        const byId = new Map<string, iFolder>(state.folders.map((f: iFolder) => [f.id, f]));
        return state.notes
            .filter((n: iNote) => isTrashed(n) && !(n.folderId && byId.get(n.folderId)?.trashedAt === n.trashedAt))
            .sort((a: iNote, b: iNote) => (b.trashedAt ?? 0) - (a.trashedAt ?? 0));
    }, [state.notes, state.folders]);

    const activeNote = liveNotes.find((n: iNote) => n.id === state.activeNoteId) || null;

    // Note actions
    const createNewNote = useCallback((folderId?: string | null) => {
        const note = createNote('Untitled', folderId ?? null);
        setState((prev: iNotesState) => ({
            ...prev,
            notes: [note, ...prev.notes],
            activeNoteId: note.id,
        }));
        return note;
    }, []);

    // A template is made like a note, it is only listed in the templates
    const createNewTemplate = useCallback((folderId?: string | null) => {
        const template = { ...createNote('Untitled template', folderId ?? null), isTemplate: true };
        setState((prev: iNotesState) => ({ ...prev, notes: [template, ...prev.notes], activeNoteId: template.id }));
        return template;
    }, []);

    // A new note with the title and a copy of the blocks of the template (the workspace stays with the template)
    const createNoteFromTemplate = useCallback((templateId: string, folderId?: string | null) => {
        const template = state.notes.find((n: iNote) => n.id === templateId && n.isTemplate);
        if (!template) return null;
        const note: iNote = {
            ...createNote(template.title, folderId ?? null),
            blocks: template.blocks.map(cloneBlock),
        };
        setState((prev: iNotesState) => ({ ...prev, notes: [note, ...prev.notes], activeNoteId: note.id }));
        return note;
    }, [state.notes]);

    // A copy of a note or template with its own ids, in the same folder. Pin, anchor status and the anchors of other notes stay with the original
    const duplicateNote = useCallback((noteId: string) => {
        const source = state.notes.find((n: iNote) => n.id === noteId);
        if (!source) return null;
        const note: iNote = {
            ...createNote(`${source.title || 'Untitled'} copy`, source.folderId),
            blocks: source.blocks.map(cloneBlock),
            ...(source.workspace?.length ? { workspace: source.workspace.map(cloneBlock) } : {}),
            ...(source.isTemplate ? { isTemplate: true } : {}),
            ...(source.locked ? { locked: true } : {}),
        };
        setState((prev: iNotesState) => ({ ...prev, notes: [note, ...prev.notes], activeNoteId: note.id }));
        return note;
    }, [state.notes]);

    // A note becomes a template and the other way round. It leaves its folder, the folders of the notes and of the templates
    // are apart, and a template is neither pinned, locked nor an anchor. Like moving a note, this is no edit of its text, so it stays out of the undo
    // history.
    const setNoteTemplate = useCallback((noteId: string, isTemplate: boolean) => {
        setState((prev: iNotesState) => {
            // A template is no anchor either, the words that pointed to the note lose it
            const wasAnchor = isTemplate && prev.notes.some((n: iNote) => n.id === noteId && n.isAnchor);
            const notes = wasAnchor ? stripAnchors(prev.notes, (anchorId) => anchorId === noteId) : prev.notes;
            return {
                ...prev,
                notes: notes.map((n: iNote) =>
                    n.id === noteId
                        ? {
                              ...n,
                              isTemplate,
                              folderId: null,
                              ...(isTemplate
                                  ? { pinned: undefined, ...(n.locked ? { locked: false } : {}), ...(n.isAnchor ? { isAnchor: false } : {}) }
                                  : {}),
                          }
                        : n,
                ),
                selectedAnchorId: wasAnchor && prev.selectedAnchorId === noteId ? null : prev.selectedAnchorId,
            };
        });
    }, []);

    const updateNote = useCallback((noteId: string, updates: Partial<iNote>) => {
        saveToHistory(noteId, 'Update note');
        setState((prev: iNotesState) => ({
            ...prev,
            notes: prev.notes.map((n: iNote) =>
                n.id === noteId
                    ? { ...n, ...updates, updatedAt: Date.now() }
                    : n
            ),
        }));
    }, [saveToHistory]);

    // Takes notes out of the app and clears their history, the others get another active note if theirs is gone. The words that
    // pointed to them lose the anchor
    const removeNotes = useCallback((ids: Set<string>, remove: (notes: iNote[]) => iNote[]) => {
        setState((prev: iNotesState) => {
            const kept = remove(prev.notes);
            const keptIds = new Set(kept.map((n: iNote) => n.id));
            prev.notes.forEach((n: iNote) => !keptIds.has(n.id) && deletedByUser.current.add(n.id));
            const notes = stripAnchors(kept, (anchorId) => ids.has(anchorId));
            // The next note is one of the same kind, the sidebar shows templates apart from the notes
            const goneIsTemplate = !!prev.notes.find((n: iNote) => n.id === prev.activeNoteId)?.isTemplate;
            const nextId = fallbackNoteId(notes, goneIsTemplate);
            return {
                ...prev,
                notes,
                selectedAnchorId: prev.selectedAnchorId && ids.has(prev.selectedAnchorId) ? null : prev.selectedAnchorId,
                activeNoteId: prev.activeNoteId && ids.has(prev.activeNoteId) ? nextId : prev.activeNoteId,
            };
        });
        setHistory((prev: iHistoryEntry[]) => prev.filter((h: iHistoryEntry) => !ids.has(h.noteId)));
        setRedoStack((prev: iHistoryEntry[]) => prev.filter((r: iHistoryEntry) => !ids.has(r.noteId)));
    }, []);

    // Deleting a note puts it in the trash first
    const trashNote = useCallback(
        (noteId: string) => {
            const now = Date.now();
            removeNotes(new Set([noteId]), (notes) =>
                notes.map((n: iNote) => (n.id === noteId ? { ...n, trashedAt: now } : n)),
            );
        },
        [removeNotes],
    );

    // Back in the folder it was in, or at the top level when that folder is gone
    const restoreNote = useCallback((noteId: string) => {
        setState((prev: iNotesState) => ({
            ...prev,
            notes: prev.notes.map((n: iNote) =>
                n.id === noteId
                    ? {
                          ...n,
                          trashedAt: 0,
                          folderId: n.folderId && prev.folders.some((f: iFolder) => f.id === n.folderId && !isHidden(f)) ? n.folderId : null,
                      }
                    : n,
            ),
            activeNoteId: noteId,
        }));
    }, []);

    const deleteNotePermanently = useCallback(
        (noteId: string) => removeNotes(new Set([noteId]), (notes) => notes.filter((n: iNote) => n.id !== noteId)),
        [removeNotes],
    );

    // The folders in the trash are gone for good with the notes that are in them
    const removeFolders = useCallback(
        (ids: Set<string>) => {
            ids.forEach((id) => deletedByUser.current.add(id));
            setState((prev: iNotesState) => ({
                ...prev,
                folders: prev.folders.filter((f: iFolder) => !ids.has(f.id)),
                activeFolderId: prev.activeFolderId && ids.has(prev.activeFolderId) ? null : prev.activeFolderId,
            }));
        },
        [],
    );

    const emptyTrash = useCallback(() => {
        const ids = new Set<string>(state.notes.filter(isTrashed).map((n: iNote) => n.id));
        if (ids.size > 0) removeNotes(ids, (notes) => notes.filter((n: iNote) => !ids.has(n.id)));
        const folderIds = new Set<string>(state.folders.filter(isTrashed).map((f: iFolder) => f.id));
        if (folderIds.size > 0) removeFolders(folderIds);
    }, [state.notes, state.folders, removeNotes, removeFolders]);

    // The same for the blocks in the trash of a note, the ones deleted before the time was kept start now
    useEffect(() => {
        const purgeBlocks = () => {
            const now = Date.now();
            const needsWork = (note: iNote) => !!note.trash?.some((block: iTextBlock) => !block.deletedAt || isBlockExpired(block, now));
            if (!state.notes.some(needsWork)) return;
            setState((prev: iNotesState) => ({
                ...prev,
                notes: prev.notes.map((note: iNote) => {
                    if (!needsWork(note)) return note;
                    const trash = (note.trash ?? [])
                        .filter((block: iTextBlock) => !isBlockExpired(block, now))
                        .map((block: iTextBlock) => (block.deletedAt ? block : { ...block, deletedAt: now }));
                    return { ...note, trash: trash.length > 0 ? trash : undefined, updatedAt: now };
                }),
            }));
        };
        purgeBlocks();
        const timer = window.setInterval(purgeBlocks, 60 * 60 * 1000);
        return () => window.clearInterval(timer);
    }, [state.notes]);

    // What stayed in the trash for too long is deleted, also on a device that was closed for a while
    useEffect(() => {
        const purge = () => {
            const expired = new Set<string>(state.notes.filter((n: iNote) => isExpired(n)).map((n: iNote) => n.id));
            if (expired.size > 0) removeNotes(expired, (notes) => notes.filter((n: iNote) => !expired.has(n.id)));
            const expiredFolders = new Set<string>(state.folders.filter((f: iFolder) => isExpired(f)).map((f: iFolder) => f.id));
            if (expiredFolders.size > 0) removeFolders(expiredFolders);
        };
        purge();
        const timer = window.setInterval(purge, 60 * 60 * 1000);
        return () => window.clearInterval(timer);
    }, [state.notes, state.folders, removeNotes, removeFolders]);

    const setActiveNote = useCallback((noteId: string | null) => {
        setState((prev: iNotesState) => ({ ...prev, activeNoteId: noteId }));
    }, []);

    // Folder actions
    const createNewFolder = useCallback((name: string, parentId: string | null = null, isTemplate = false) => {
        const folder = { ...createFolder(name, parentId), ...(isTemplate ? { isTemplate } : {}) };
        setState((prev: iNotesState) => ({
            ...prev,
            folders: [...prev.folders, folder],
        }));
        return folder;
    }, []);

    const updateFolder = useCallback((folderId: string, updates: Partial<iFolder>) => {
        setState((prev: iNotesState) => {
            // A folder cannot move into itself or into one of its own subfolders
            const blocked = updates.parentId
                ? updates.parentId === folderId || descendantIds(prev.folders, folderId).has(updates.parentId)
                : false;
            const { parentId, ...rest } = updates;
            return {
                ...prev,
                folders: prev.folders.map((f: iFolder) =>
                    f.id === folderId ? { ...f, ...rest, ...(parentId !== undefined && !blocked ? { parentId } : {}) } : f
                ),
            };
        });
    }, []);

    // Deleting a folder puts it in the trash with its subfolders and the notes in them, all with the same time
    const deleteFolder = useCallback(
        (folderId: string) => {
            const folderIds = descendantIds(state.folders, folderId).add(folderId);
            const goneNotes = new Set(
                state.notes
                    .filter((n: iNote) => n.folderId && folderIds.has(n.folderId) && !isTrashed(n))
                    .map((n: iNote) => n.id),
            );
            const now = Date.now();
            setState((prev: iNotesState) => {
                const moved = prev.notes.map((n: iNote) => (goneNotes.has(n.id) ? { ...n, trashedAt: now } : n));
                const notes = stripAnchors(moved, (anchorId) => goneNotes.has(anchorId));
                return {
                    ...prev,
                    folders: prev.folders.map((f: iFolder) =>
                        folderIds.has(f.id) && !isTrashed(f) ? { ...f, trashedAt: now } : f,
                    ),
                    notes,
                    selectedAnchorId:
                        prev.selectedAnchorId && goneNotes.has(prev.selectedAnchorId) ? null : prev.selectedAnchorId,
                    activeNoteId:
                        prev.activeNoteId && goneNotes.has(prev.activeNoteId)
                            ? fallbackNoteId(notes)
                            : prev.activeNoteId,
                    activeFolderId:
                        prev.activeFolderId && folderIds.has(prev.activeFolderId) ? null : prev.activeFolderId,
                };
            });
            setHistory((prev: iHistoryEntry[]) => prev.filter((entry) => !goneNotes.has(entry.noteId)));
            setRedoStack((prev: iHistoryEntry[]) => prev.filter((entry) => !goneNotes.has(entry.noteId)));
        },
        [state.folders, state.notes],
    );

    // The folder comes back with what went to the trash with it, in its parent or at the top level when that is gone
    const restoreFolder = useCallback((folderId: string) => {
        setState((prev: iNotesState) => {
            const folder = prev.folders.find((f: iFolder) => f.id === folderId);
            if (!folder) return prev;
            const stamp = folder.trashedAt;
            const restored = new Set<string>(
                [...descendantIds(prev.folders, folderId), folderId].filter(
                    (id) => prev.folders.find((f: iFolder) => f.id === id)?.trashedAt === stamp,
                ),
            );
            const parent = prev.folders.find((f: iFolder) => f.id === folder.parentId);
            return {
                ...prev,
                folders: prev.folders.map((f: iFolder) =>
                    restored.has(f.id)
                        ? {
                              ...f,
                              trashedAt: 0,
                              ...(f.id === folderId ? { parentId: parent && !isHidden(parent) ? parent.id : null } : {}),
                          }
                        : f,
                ),
                notes: prev.notes.map((n: iNote) =>
                    n.folderId && restored.has(n.folderId) && n.trashedAt === stamp ? { ...n, trashedAt: 0 } : n,
                ),
            };
        });
    }, []);

    // Archiving is like deleting, without the end: the note is out of the way until it is restored
    const archiveNote = useCallback((noteId: string) => {
        const now = Date.now();
        setState((prev: iNotesState) => {
            const notes = prev.notes.map((n: iNote) => (n.id === noteId ? { ...n, archivedAt: now } : n));
            return {
                ...prev,
                notes,
                activeNoteId: prev.activeNoteId === noteId ? fallbackNoteId(notes, !!prev.notes.find((n: iNote) => n.id === noteId)?.isTemplate) : prev.activeNoteId,
            };
        });
    }, []);

    const restoreArchivedNote = useCallback((noteId: string) => {
        setState((prev: iNotesState) => ({
            ...prev,
            notes: prev.notes.map((n: iNote) =>
                n.id === noteId
                    ? {
                          ...n,
                          archivedAt: 0,
                          folderId: n.folderId && prev.folders.some((f: iFolder) => f.id === n.folderId && !isHidden(f)) ? n.folderId : null,
                      }
                    : n,
            ),
            activeNoteId: noteId,
        }));
    }, []);

    // The folder is archived with its subfolders and the notes in them, all with the same time
    const archiveFolder = useCallback((folderId: string) => {
        const now = Date.now();
        setState((prev: iNotesState) => {
            const folderIds = descendantIds(prev.folders, folderId).add(folderId);
            const notes = prev.notes.map((n: iNote) => (n.folderId && folderIds.has(n.folderId) && !isHidden(n) ? { ...n, archivedAt: now } : n));
            return {
                ...prev,
                folders: prev.folders.map((f: iFolder) => (folderIds.has(f.id) && !isHidden(f) ? { ...f, archivedAt: now } : f)),
                notes,
                activeNoteId: prev.activeNoteId && isHidden(notes.find((n: iNote) => n.id === prev.activeNoteId) ?? {}) ? fallbackNoteId(notes) : prev.activeNoteId,
                activeFolderId: prev.activeFolderId && folderIds.has(prev.activeFolderId) ? null : prev.activeFolderId,
            };
        });
    }, []);

    const restoreArchivedFolder = useCallback((folderId: string) => {
        setState((prev: iNotesState) => {
            const folder = prev.folders.find((f: iFolder) => f.id === folderId);
            if (!folder) return prev;
            const stamp = folder.archivedAt;
            const restored = new Set<string>(
                [...descendantIds(prev.folders, folderId), folderId].filter(
                    (id) => prev.folders.find((f: iFolder) => f.id === id)?.archivedAt === stamp,
                ),
            );
            const parent = prev.folders.find((f: iFolder) => f.id === folder.parentId);
            return {
                ...prev,
                folders: prev.folders.map((f: iFolder) =>
                    restored.has(f.id)
                        ? { ...f, archivedAt: 0, ...(f.id === folderId ? { parentId: parent && !isHidden(parent) ? parent.id : null } : {}) }
                        : f,
                ),
                notes: prev.notes.map((n: iNote) =>
                    n.folderId && restored.has(n.folderId) && n.archivedAt === stamp ? { ...n, archivedAt: 0 } : n,
                ),
            };
        });
    }, []);

    const deleteFolderPermanently = useCallback(
        (folderId: string) => {
            const folderIds = descendantIds(state.folders, folderId).add(folderId);
            const noteIds = new Set<string>(
                state.notes.filter((n: iNote) => n.folderId && folderIds.has(n.folderId)).map((n: iNote) => n.id),
            );
            if (noteIds.size > 0) removeNotes(noteIds, (notes) => notes.filter((n: iNote) => !noteIds.has(n.id)));
            removeFolders(folderIds);
        },
        [state.folders, state.notes, removeNotes, removeFolders],
    );

    // Moving a note is not an edit of its text, so it stays out of the undo history
    const moveNote = useCallback((noteId: string, folderId: string | null) => {
        setState((prev: iNotesState) => ({
            ...prev,
            notes: prev.notes.map((n: iNote) => (n.id === noteId && n.folderId !== folderId ? { ...n, folderId } : n)),
        }));
    }, []);

    // Pinning is no edit of the note, so it neither counts as last edited nor as an undo step
    const setNotePin = useCallback((noteId: string, pinned: tPin | undefined) => {
        setState((prev: iNotesState) => ({
            ...prev,
            notes: prev.notes.map((n: iNote) => (n.id === noteId ? { ...n, pinned } : n)),
        }));
    }, []);

    // The notes in the order they were dragged into, a folder that has such an order is sorted manually from then on
    const orderNotes = useCallback((folderId: string | null, ids: string[]) => {
        setState((prev: iNotesState) => ({
            ...prev,
            notes: prev.notes.map((n: iNote) => (ids.includes(n.id) ? { ...n, order: ids.indexOf(n.id) } : n)),
            folders: folderId
                ? prev.folders.map((f: iFolder) => (f.id === folderId ? { ...f, sort: 'manual' as const } : f))
                : prev.folders,
        }));
    }, []);

    const setActiveFolder = useCallback((folderId: string | null) => {
        setState((prev: iNotesState) => ({ ...prev, activeFolderId: folderId }));
    }, []);

    // Sidebar
    const toggleSidebar = useCallback(() => {
        setState((prev: iNotesState) => ({ ...prev, sidebarExpanded: !prev.sidebarExpanded }));
    }, []);

    const setSidebarExpanded = useCallback((expanded: boolean) => {
        setState((prev: iNotesState) => ({ ...prev, sidebarExpanded: expanded }));
    }, []);

    // Format mode
    // Anchor mode applies the chosen anchor note, so one is picked as soon as the mode starts
    const startMode = (prev: iNotesState, mode: tFormatMode): iNotesState => {
        if (mode !== 'anchor') return { ...prev, formatMode: mode };
        const anchors = prev.notes.filter((note) => note.isAnchor && !note.isTemplate);
        const chosen = anchors.some((note) => note.id === prev.selectedAnchorId) ? prev.selectedAnchorId : anchors[0]?.id;
        return { ...prev, formatMode: mode, selectedAnchorId: chosen ?? null };
    };

    const setFormatMode = useCallback((mode: tFormatMode) => {
        setState((prev: iNotesState) => startMode(prev, mode));
    }, []);

    const toggleFormatMode = useCallback((mode: tFormatMode) => {
        setState((prev: iNotesState) => (prev.formatMode === mode ? { ...prev, formatMode: null } : startMode(prev, mode)));
    }, []);

    // A pick formats the selected text, even if it is the color or the anchor that was chosen already
    const [formatPicks, setFormatPicks] = useState(0);

    const setSelectedColor = useCallback((color: string) => {
        setState((prev: iNotesState) => ({ ...prev, selectedColor: color }));
        setFormatPicks((picks) => picks + 1);
    }, []);

    const setSelectedSize = useCallback((size: string) => {
        setState((prev: iNotesState) => ({ ...prev, selectedSize: size }));
    }, []);

    const setSelectedAnchor = useCallback((noteId: string | null) => {
        setState((prev: iNotesState) => ({ ...prev, selectedAnchorId: noteId }));
        setFormatPicks((picks) => picks + 1);
    }, []);

    // Taking the anchor off a note also takes it off every word that points to it
    const setNoteAnchor = useCallback((noteId: string, isAnchor: boolean) => {
        setState((prev: iNotesState) => ({
            ...prev,
            notes: (isAnchor ? prev.notes : stripAnchors(prev.notes, (anchorId) => anchorId === noteId)).map(
                (n: iNote) => (n.id === noteId ? { ...n, isAnchor } : n),
            ),
            selectedAnchorId: !isAnchor && prev.selectedAnchorId === noteId ? null : prev.selectedAnchorId,
        }));
    }, []);

    const anchorUsageCount = useCallback(
        (noteId: string) =>
            state.notes.reduce(
                (sum: number, n: iNote) =>
                    sum +
                    n.blocks.reduce(
                        (inNote: number, block: iTextBlock) =>
                            inNote + block.words.filter((word: iWord) => word.format.anchor === noteId).length,
                        0,
                    ),
                0,
            ),
        [state.notes],
    );

    // Light mode toggle
    const setLightMode = useCallback((lightMode: boolean) => {
        setState((prev: iNotesState) => ({ ...prev, lightMode }));
    }, []);

    const toggleLightMode = useCallback(() => {
        setState((prev: iNotesState) => ({ ...prev, lightMode: !prev.lightMode }));
    }, []);

    // Editor width setting
    const setEditorWidth = useCallback((width: number) => {
        setState((prev: iNotesState) => ({ ...prev, editorWidth: Math.max(50, Math.min(100, width)) }));
    }, []);

    // Word formatting
    const updateWordFormat = useCallback((
        noteId: string,
        blockId: string,
        wordId: string,
        formatUpdates: Partial<iWord['format']>
    ) => {
        saveToHistory(noteId, 'Format word');
        setState((prev: iNotesState) => ({
            ...prev,
            notes: prev.notes.map((note: iNote) => {
                if (note.id !== noteId) return note;
                return {
                    ...note,
                    updatedAt: Date.now(),
                    ...inBothLists(note, (block: iTextBlock) => {
                        if (block.id !== blockId) return block;
                        return {
                            ...block,
                            words: block.words.map((word: iWord) => {
                                if (word.id !== wordId) return word;
                                return {
                                    ...word,
                                    format: { ...word.format, ...formatUpdates },
                                };
                            }),
                        };
                    }),
                };
            }),
        }));
    }, [saveToHistory]);

    // Block operations
    const addBlock = useCallback((noteId: string, afterBlockId?: string, style?: iBlockStyle) => {
        saveToHistory(noteId, 'Add block');
        const newBlock = createBlock([createWord('')], style);
        setState((prev: iNotesState) => ({
            ...prev,
            notes: prev.notes.map((note: iNote) => {
                if (note.id !== noteId) return note;
                if (!afterBlockId) {
                    return { ...note, blocks: [...note.blocks, newBlock], updatedAt: Date.now() };
                }
                const idx = note.blocks.findIndex((b: iTextBlock) => b.id === afterBlockId);
                const newBlocks = [...note.blocks];
                newBlocks.splice(idx + 1, 0, newBlock);
                return { ...note, blocks: newBlocks, updatedAt: Date.now() };
            }),
        }));
        setFocusBlockId(newBlock.id);
        return newBlock;
    }, [saveToHistory]);

    const addBlockBefore = useCallback((noteId: string, beforeBlockId: string) => {
        saveToHistory(noteId, 'Add block');
        const newBlock = createBlock([createWord('')]);
        setState((prev: iNotesState) => ({
            ...prev,
            notes: prev.notes.map((note: iNote) => {
                if (note.id !== noteId) return note;
                const idx = note.blocks.findIndex((b: iTextBlock) => b.id === beforeBlockId);
                const newBlocks = [...note.blocks];
                newBlocks.splice(Math.max(idx, 0), 0, newBlock);
                return { ...note, blocks: newBlocks, updatedAt: Date.now() };
            }),
        }));
        setFocusBlockId(newBlock.id);
        return newBlock;
    }, [saveToHistory]);

    // Puts a copy of the block (all of it: content, style, width, data) right after the original
    const duplicateBlock = useCallback((noteId: string, blockId: string) => {
        const source = state.notes.find((note: iNote) => note.id === noteId)?.blocks.find((block: iTextBlock) => block.id === blockId);
        if (!source) return;
        saveToHistory(noteId, 'Duplicate block');
        const copy = cloneBlock(source);
        setState((prev: iNotesState) => ({
            ...prev,
            notes: prev.notes.map((note: iNote) => {
                if (note.id !== noteId) return note;
                const blocks = [...note.blocks];
                blocks.splice(blocks.findIndex((block: iTextBlock) => block.id === blockId) + 1, 0, copy);
                return { ...note, blocks, updatedAt: Date.now() };
            }),
        }));
        setFocusBlockId(copy.id);
    }, [state.notes, saveToHistory]);

    const copyBlock = useCallback((noteId: string, blockId: string) => {
        const source = state.notes.find((note: iNote) => note.id === noteId)?.blocks.find((block: iTextBlock) => block.id === blockId);
        if (source) setCopiedBlock(structuredClone(source));
    }, [state.notes]);

    // The copied block can be pasted as often as wanted, every time as a block of its own
    const pasteBlock = useCallback((noteId: string, afterBlockId?: string, atIndex?: number) => {
        if (!copiedBlock) return;
        saveToHistory(noteId, 'Paste block');
        const copy = cloneBlock(copiedBlock);
        setState((prev: iNotesState) => ({
            ...prev,
            notes: prev.notes.map((note: iNote) => {
                if (note.id !== noteId) return note;
                const blocks = [...note.blocks];
                const index = afterBlockId ? blocks.findIndex((block: iTextBlock) => block.id === afterBlockId) : -1;
                blocks.splice(atIndex !== undefined ? Math.min(Math.max(atIndex, 0), blocks.length) : index < 0 ? blocks.length : index + 1, 0, copy);
                return { ...note, blocks, updatedAt: Date.now() };
            }),
        }));
        setFocusBlockId(copy.id);
    }, [copiedBlock, saveToHistory]);

    const updateBlock = useCallback((noteId: string, blockId: string, updates: Partial<iTextBlock>) => {
        saveToHistory(noteId, 'Update block');
        setState((prev: iNotesState) => ({
            ...prev,
            notes: prev.notes.map((note: iNote) => {
                if (note.id !== noteId) return note;
                return {
                    ...note,
                    updatedAt: Date.now(),
                    ...inBothLists(note, (block: iTextBlock) => (block.id === blockId ? { ...block, ...updates } : block)),
                };
            }),
        }));
    }, [saveToHistory]);

    const updateBlockStyle = useCallback((noteId: string, blockId: string, style: Partial<iBlockStyle>) => {
        const current = findBlock(state.notes.find((n: iNote) => n.id === noteId), blockId);
        if (current && Object.entries(style).every(([key, value]) => current.style[key as keyof iBlockStyle] === value)) return;
        saveToHistory(noteId, 'Update block style', `Update block style ${blockId}`);
        setState((prev: iNotesState) => ({
            ...prev,
            notes: prev.notes.map((note: iNote) => {
                if (note.id !== noteId) return note;
                return {
                    ...note,
                    updatedAt: Date.now(),
                    ...inBothLists(note, (block: iTextBlock) =>
                        block.id === blockId ? { ...block, style: { ...block.style, ...style } } : block,
                    ),
                };
            }),
        }));
    }, [saveToHistory, state.notes]);

    const deleteBlock = useCallback((noteId: string, blockId: string) => {
        saveToHistory(noteId, 'Delete block');
        setState((prev: iNotesState) => ({
            ...prev,
            notes: prev.notes.map((note: iNote) => {
                if (note.id !== noteId) return note;
                const newBlocks = note.blocks.filter((b: iTextBlock) => b.id !== blockId);
                // Keep at least one block
                if (newBlocks.length === 0) {
                    newBlocks.push(createBlock([createWord('')]));
                }
                const workspace = note.workspace?.filter((b: iTextBlock) => b.id !== blockId);
                // The block can be restored from the trash of the note, unless there was nothing in it
                const removed = findBlock(note, blockId);
                const trash = removed && !isBlockBlank(removed) ? [{ ...removed, deletedAt: Date.now() }, ...(note.trash ?? [])] : note.trash;
                return {
                    ...note,
                    blocks: newBlocks,
                    workspace: workspace?.length ? workspace : undefined,
                    ...(trash ? { trash } : {}),
                    updatedAt: Date.now(),
                };
            }),
        }));
    }, [saveToHistory]);

    // A block of the trash of the note goes back to the end of the note
    const restoreTrashedBlock = useCallback((noteId: string, blockId: string) => {
        saveToHistory(noteId, 'Restore block');
        setState((prev: iNotesState) => ({
            ...prev,
            notes: prev.notes.map((note: iNote) => {
                const block = note.id === noteId ? note.trash?.find((b: iTextBlock) => b.id === blockId) : undefined;
                if (!block) return note;
                const trash = note.trash?.filter((b: iTextBlock) => b.id !== blockId);
                // A note that only has its empty first block gets the block in place of it
                const onlyBlank = note.blocks.length === 1 && isBlockBlank(note.blocks[0]);
                return {
                    ...note,
                    blocks: onlyBlank ? [{ ...block, deletedAt: 0 }] : [...note.blocks, { ...block, deletedAt: 0 }],
                    trash: trash?.length ? trash : undefined,
                    updatedAt: Date.now(),
                };
            }),
        }));
        setFocusBlockId(blockId);
    }, [saveToHistory]);

    // One block of the trash for good, or all of them when no id is given. This is not undone with the history
    const deleteTrashedBlock = useCallback((noteId: string, blockId?: string) => {
        setState((prev: iNotesState) => ({
            ...prev,
            notes: prev.notes.map((note: iNote) => {
                if (note.id !== noteId || !note.trash) return note;
                const trash = blockId ? note.trash.filter((b: iTextBlock) => b.id !== blockId) : [];
                return { ...note, trash: trash.length > 0 ? trash : undefined, updatedAt: Date.now() };
            }),
        }));
    }, []);

    // Of a conflict only the notes that still exist and still read differently count
    const openConflicts = useMemo(
        () =>
            Object.fromEntries(
                Object.entries(conflicts).filter(([id, conflict]) => {
                    const current = state.notes.find((note: iNote) => note.id === id);
                    return !!current && isConflict(conflict, current);
                }),
            ),
        [conflicts, state.notes],
    );

    const resolveConflict = useCallback(
        (noteId: string, keepOther: boolean) => {
            const conflict = conflicts[noteId];
            if (conflict && keepOther) {
                saveToHistory(noteId, 'Keep the other version');
                // A new change now, so it is the one that wins at the next save
                setState((prev: iNotesState) => ({
                    ...prev,
                    notes: prev.notes.map((note: iNote) =>
                        note.id === noteId
                            ? { ...conflict.note, folderId: note.folderId, order: note.order, updatedAt: Date.now() }
                            : note,
                    ),
                }));
            }
            setConflicts((before) => {
                const rest = { ...before };
                delete rest[noteId];
                storeConflicts(rest);
                return rest;
            });
        },
        [conflicts, saveToHistory],
    );

    const reorderBlocks = useCallback((noteId: string, fromIndex: number, toIndex: number) => {
        if (fromIndex === toIndex) return;
        saveToHistory(noteId, 'Reorder blocks');
        setState((prev: iNotesState) => ({
            ...prev,
            notes: prev.notes.map((note: iNote) => {
                if (note.id !== noteId) return note;
                const newBlocks = [...note.blocks];
                const [movedBlock] = newBlocks.splice(fromIndex, 1);
                newBlocks.splice(toIndex, 0, movedBlock);
                return { ...note, blocks: newBlocks, updatedAt: Date.now() };
            }),
        }));
    }, [saveToHistory]);

    // Update words in a block (for typing)
    const setBlockWords = useCallback((noteId: string, blockId: string, words: iWord[]) => {
        // Clicking around a note reports its text again, that is no edit and no undo step
        const current = findBlock(state.notes.find((n: iNote) => n.id === noteId), blockId);
        if (current && sameWords(current.words, words)) return;
        saveToHistory(noteId, 'Edit text', `Edit text ${blockId}`);
        setState((prev: iNotesState) => ({
            ...prev,
            notes: prev.notes.map((note: iNote) => {
                if (note.id !== noteId) return note;
                return {
                    ...note,
                    updatedAt: Date.now(),
                    ...inBothLists(note, (block: iTextBlock) => (block.id === blockId ? { ...block, words } : block)),
                };
            }),
        }));
    }, [saveToHistory, state.notes]);

    // A component (checklist, table, code) at a position between the blocks, the end if no index is given
    const insertBlock = useCallback((noteId: string, kind: tBlockKind, index?: number) => {
        saveToHistory(noteId, 'Add block');
        const newBlock = createBlockOfKind(kind);
        setState((prev: iNotesState) => ({
            ...prev,
            notes: prev.notes.map((note: iNote) => {
                if (note.id !== noteId) return note;
                const blocks = [...note.blocks];
                blocks.splice(index === undefined ? blocks.length : Math.min(Math.max(index, 0), blocks.length), 0, newBlock);
                return { ...note, blocks, updatedAt: Date.now() };
            }),
        }));
        setFocusBlockId(newBlock.id);
    }, [saveToHistory]);

    // What a component holds changes while it is typed in, like the words of a text block
    const setBlockData = useCallback((noteId: string, blockId: string, data: tBlockData) => {
        saveToHistory(noteId, 'Edit block', `Edit block ${blockId}`);
        setState((prev: iNotesState) => ({
            ...prev,
            notes: prev.notes.map((note: iNote) =>
                note.id !== noteId
                    ? note
                    : {
                          ...note,
                          updatedAt: Date.now(),
                          ...inBothLists(note, (block: iTextBlock) => (block.id === blockId ? { ...block, data } : block)),
                      },
            ),
        }));
    }, [saveToHistory]);

    // Text that was selected in a block goes into a new block above or below it, the block keeps the rest.
    // The focus goes to the new block or stays with the old one.
    const moveSelectionToBlock = useCallback(
        (noteId: string, blockId: string, remaining: iWord[], selected: iWord[], position: 'above' | 'below', focusNew: boolean) => {
            saveToHistory(noteId, 'Move text');
            const newBlock = createBlock(selected.length > 0 ? selected : [createWord('')]);
            setState((prev: iNotesState) => ({
                ...prev,
                notes: prev.notes.map((note: iNote) => {
                    if (note.id !== noteId) return note;
                    const index = note.blocks.findIndex((block: iTextBlock) => block.id === blockId);
                    if (index === -1) return note;
                    const blocks = note.blocks.map((block: iTextBlock) =>
                        block.id === blockId ? { ...block, words: remaining.length > 0 ? remaining : [createWord('')] } : block,
                    );
                    blocks.splice(position === 'above' ? index : index + 1, 0, newBlock);
                    return { ...note, blocks, updatedAt: Date.now() };
                }),
            }));
            setFocusBlockId(focusNew ? newBlock.id : blockId);
        },
        [saveToHistory],
    );

    // Setting a block aside takes it out of the note, a block in the workspace goes back into the note at an index
    // (the end if none is given). A new block in the workspace is for writing a comment or a draft.
    const moveToWorkspace = useCallback(
        (noteId: string, blockId: string, index?: number) => {
            saveToHistory(noteId, 'Move to workspace');
            setState((prev: iNotesState) => ({
                ...prev,
                notes: prev.notes.map((note: iNote) => {
                    const block = note.id === noteId ? note.blocks.find((b: iTextBlock) => b.id === blockId) : undefined;
                    if (!block) return note;
                    const blocks = note.blocks.filter((b: iTextBlock) => b.id !== blockId);
                    if (blocks.length === 0) blocks.push(createBlock([createWord('')]));
                    const workspace = [...(note.workspace ?? [])];
                    const at = index === undefined ? workspace.length : Math.min(Math.max(index, 0), workspace.length);
                    workspace.splice(at, 0, block);
                    return { ...note, blocks, workspace, updatedAt: Date.now() };
                }),
            }));
        },
        [saveToHistory],
    );

    const reorderWorkspace = useCallback(
        (noteId: string, blockId: string, toIndex: number) => {
            saveToHistory(noteId, 'Reorder workspace');
            setState((prev: iNotesState) => ({
                ...prev,
                notes: prev.notes.map((note: iNote) => {
                    const from = note.id === noteId ? note.workspace?.findIndex((b: iTextBlock) => b.id === blockId) : -1;
                    if (!note.workspace || from === undefined || from < 0 || from === toIndex) return note;
                    const workspace = [...note.workspace];
                    const [moved] = workspace.splice(from, 1);
                    workspace.splice(toIndex, 0, moved);
                    return { ...note, workspace, updatedAt: Date.now() };
                }),
            }));
        },
        [saveToHistory],
    );

    const moveFromWorkspace = useCallback(
        (noteId: string, blockId: string, index?: number) => {
            saveToHistory(noteId, 'Move from workspace');
            setState((prev: iNotesState) => ({
                ...prev,
                notes: prev.notes.map((note: iNote) => {
                    const block = note.id === noteId ? note.workspace?.find((b: iTextBlock) => b.id === blockId) : undefined;
                    if (!block) return note;
                    const workspace = note.workspace?.filter((b: iTextBlock) => b.id !== blockId);
                    const blocks = [...note.blocks];
                    // The empty block of a note that had nothing is not worth keeping
                    const empty = blocks.length === 1 && blocks[0].words.every((word: iWord) => !word.text) && !blocks[0].kind;
                    if (empty) blocks.length = 0;
                    const at = index === undefined ? blocks.length : Math.min(Math.max(index, 0), blocks.length);
                    blocks.splice(at, 0, block);
                    return { ...note, blocks, workspace: workspace?.length ? workspace : undefined, updatedAt: Date.now() };
                }),
            }));
        },
        [saveToHistory],
    );

    const addWorkspaceBlock = useCallback(
        (noteId: string, kind?: tBlockKind) => {
            saveToHistory(noteId, 'Add to workspace');
            const newBlock = kind && kind !== 'text' ? createBlockOfKind(kind) : createBlock([createWord('')]);
            setState((prev: iNotesState) => ({
                ...prev,
                notes: prev.notes.map((note: iNote) =>
                    note.id === noteId
                        ? { ...note, workspace: [...(note.workspace ?? []), newBlock], updatedAt: Date.now() }
                        : note,
                ),
            }));
            setFocusBlockId(newBlock.id);
        },
        [saveToHistory],
    );

    // Export functions
    const exportAsText = useCallback(() => {
        return exportNotesAsText(state.notes.filter((note) => !isHidden(note) && (!isLocked(note) || lock.unlocked)));
    }, [state.notes, lock.unlocked]);

    const exportAsJson = useCallback(() => {
        return exportNotesAsJson(state.notes, state.folders);
    }, [state.notes, state.folders]);

    const exportSettings = useCallback(() => {
        return exportSettingsAsJson(
            {
                lightMode: state.lightMode,
                editorWidth: state.editorWidth,
                confirmDeletions: state.confirmDeletions,
                showBlockBorders: state.showBlockBorders,
                showStyleButton: state.showStyleButton,
                use24HourTime: state.use24HourTime,
                accentColor: state.accentColor,
                listOptions: state.listOptions,
                anchorStyle: state.anchorStyle,
                palette: state.palette,
            },
            state.blockPresets
        );
    }, [state.lightMode, state.editorWidth, state.confirmDeletions, state.showBlockBorders, state.showStyleButton, state.use24HourTime, state.accentColor, state.listOptions, state.anchorStyle, state.palette, state.blockPresets]);

    const importFromJson = useCallback((jsonString: string) => {
        const result = parseImportJson(jsonString);
        if (!result) return false;

        setState((prev: iNotesState) => {
            const newState = { ...prev };

            // Handle notes import (notes or legacy format)
            if (result.type === 'notes' || result.type === 'legacy') {
                if (result.notes) {
                    // Merge notes by ID - skip if ID already exists, otherwise add
                    const existingIds = new Set(prev.notes.map(n => n.id));
                    const newNotes = result.notes.filter((n: iNote) => !existingIds.has(n.id));
                    newState.notes = [...newNotes, ...prev.notes];
                }
                if (result.folders) {
                    // Merge folders by ID - skip if ID already exists
                    const existingFolderIds = new Set(prev.folders.map(f => f.id));
                    const newFolders = result.folders.filter((f: iFolder) => !existingFolderIds.has(f.id));
                    newState.folders = [...newFolders, ...prev.folders];
                }
                Object.assign(newState, withValidReferences(newState.notes, newState.folders));
            }

            // Handle settings import (settings or legacy format)
            if (result.type === 'settings' || result.type === 'legacy') {
                if (result.settings) {
                    if (result.settings.lightMode !== undefined) newState.lightMode = result.settings.lightMode;
                    if (result.settings.editorWidth !== undefined) newState.editorWidth = result.settings.editorWidth;
                    if (result.settings.confirmDeletions !== undefined) newState.confirmDeletions = result.settings.confirmDeletions;
                    if (result.settings.showBlockBorders !== undefined) newState.showBlockBorders = result.settings.showBlockBorders;
                    if (result.settings.showStyleButton !== undefined) newState.showStyleButton = result.settings.showStyleButton;
                    if (result.settings.use24HourTime !== undefined) newState.use24HourTime = result.settings.use24HourTime;
                    if (result.settings.accentColor !== undefined) newState.accentColor = sanitizeAccent(result.settings.accentColor);
                    if (result.settings.listOptions !== undefined) newState.listOptions = sanitizeListOptions(result.settings.listOptions);
                    if (result.settings.anchorStyle !== undefined) newState.anchorStyle = sanitizeAnchorStyle(result.settings.anchorStyle);
                    if (result.settings.palette) newState.palette = sanitizePalette(result.settings.palette);
                }
                if (result.blockPresets) {
                    // Merge presets by title (presets don't have IDs)
                    const existingTitles = new Set(prev.blockPresets.map(p => p.title));
                    const newPresets = result.blockPresets.filter((p: iBlockStyle) => {
                        if (existingTitles.has(p.title)) return false;
                        return true;
                    });
                    newState.blockPresets = [...prev.blockPresets, ...newPresets];
                }
            }

            return newState;
        });
        return true;
    }, []);

    // Import notes only (expects notes-type JSON)
    const importNotes = useCallback((jsonString: string) => {
        const result = parseImportJson(jsonString);
        if (!result) return false;
        // Only accept notes-type or legacy format for notes import
        if (result.type !== 'notes' && result.type !== 'legacy') return false;

        setState((prev: iNotesState) => {
            const newState = { ...prev };

            if (result.notes) {
                const existingIds = new Set(prev.notes.map(n => n.id));
                const newNotes = result.notes.filter((n: iNote) => !existingIds.has(n.id));
                newState.notes = [...newNotes, ...prev.notes];
            }
            if (result.folders) {
                const existingFolderIds = new Set(prev.folders.map(f => f.id));
                const newFolders = result.folders.filter((f: iFolder) => !existingFolderIds.has(f.id));
                newState.folders = [...newFolders, ...prev.folders];
            }
            Object.assign(newState, withValidReferences(newState.notes, newState.folders));

            return newState;
        });
        return true;
    }, []);

    // Import settings only (expects settings-type JSON)
    const importSettings = useCallback((jsonString: string) => {
        const result = parseImportJson(jsonString);
        if (!result) return false;
        // Only accept settings-type or legacy format for settings import
        if (result.type !== 'settings' && result.type !== 'legacy') return false;

        setState((prev: iNotesState) => {
            const newState = { ...prev };

            if (result.settings) {
                if (result.settings.lightMode !== undefined) newState.lightMode = result.settings.lightMode;
                if (result.settings.editorWidth !== undefined) newState.editorWidth = result.settings.editorWidth;
                if (result.settings.confirmDeletions !== undefined) newState.confirmDeletions = result.settings.confirmDeletions;
                if (result.settings.showBlockBorders !== undefined) newState.showBlockBorders = result.settings.showBlockBorders;
                if (result.settings.showStyleButton !== undefined) newState.showStyleButton = result.settings.showStyleButton;
                if (result.settings.use24HourTime !== undefined) newState.use24HourTime = result.settings.use24HourTime;
                if (result.settings.accentColor !== undefined) newState.accentColor = sanitizeAccent(result.settings.accentColor);
                if (result.settings.listOptions !== undefined) newState.listOptions = sanitizeListOptions(result.settings.listOptions);
                if (result.settings.anchorStyle !== undefined) newState.anchorStyle = sanitizeAnchorStyle(result.settings.anchorStyle);
                if (result.settings.palette) newState.palette = sanitizePalette(result.settings.palette);
            }
            if (result.blockPresets) {
                const existingTitles = new Set(prev.blockPresets.map(p => p.title));
                const newPresets = result.blockPresets.filter((p: iBlockStyle) => {
                    if (existingTitles.has(p.title)) return false;
                    return true;
                });
                newState.blockPresets = [...prev.blockPresets, ...newPresets];
            }

            return newState;
        });
        return true;
    }, []);

    // Export history as JSON (separate file with note ID references)
    const exportHistory = useCallback(() => {
        const historyExport = {
            type: 'lockkliye-history',
            version: 1,
            exportedAt: new Date().toISOString(),
            entries: history.map((entry: iHistoryEntry) => ({
                noteId: entry.noteId,
                timestamp: entry.timestamp,
                description: entry.description,
                // Store full note snapshot
                noteSnapshot: entry.note,
            })),
        };
        return JSON.stringify(historyExport, null, 2);
    }, [history]);

    // Import history from JSON
    const importHistory = useCallback((jsonString: string): boolean => {
        try {
            const data = JSON.parse(jsonString);
            if (data.type !== 'lockkliye-history' || !data.entries) {
                return false;
            }

            const importedHistory: iHistoryEntry[] = data.entries.map((entry: {
                noteId: string;
                timestamp: number;
                description: string;
                noteSnapshot: iNote;
            }) => ({
                noteId: entry.noteId,
                timestamp: entry.timestamp,
                description: entry.description,
                note: entry.noteSnapshot,
            }));

            // Merge with existing history or replace
            setHistory((prev: iHistoryEntry[]) => [...importedHistory, ...prev].slice(0, MAX_HISTORY_SIZE));
            return true;
        } catch {
            return false;
        }
    }, []);

    // Everything in one file, as it is in the app: notes, folders, settings with the colors, presets and the history
    const exportBackup = useCallback(() => {
        return JSON.stringify(
            {
                type: 'lockkliye-backup',
                version: 1,
                exportedAt: Date.now(),
                notes: state.notes,
                folders: state.folders,
                settings: {
                    lightMode: state.lightMode,
                    editorWidth: state.editorWidth,
                    confirmDeletions: state.confirmDeletions,
                    showBlockBorders: state.showBlockBorders,
                    showStyleButton: state.showStyleButton,
                    use24HourTime: state.use24HourTime,
                    accentColor: state.accentColor,
                    listOptions: state.listOptions,
                    anchorStyle: state.anchorStyle,
                    lockSetup: state.lockSetup,
                    palette: state.palette,
                },
                blockPresets: state.blockPresets,
                history,
            },
            null,
            2,
        );
    }, [state, history]);

    // A backup replaces everything that is here, the next save makes the server match it
    const importBackup = useCallback((jsonString: string): boolean => {
        try {
            const data = JSON.parse(jsonString);
            if (data?.type !== 'lockkliye-backup' || !Array.isArray(data.notes) || !Array.isArray(data.folders)) {
                return false;
            }
            const settings = data.settings ?? {};
            const references = withValidReferences(data.notes, data.folders);
            // Nothing is open after a restore, the password of the backup (or this one) opens the locked notes again
            resetLock();
            setState((prev: iNotesState) => ({
                ...prev,
                ...references,
                lockSetup: sanitizeLockSetup(settings.lockSetup) ?? prev.lockSetup,
                lightMode: settings.lightMode ?? prev.lightMode,
                editorWidth: settings.editorWidth ?? prev.editorWidth,
                confirmDeletions: settings.confirmDeletions ?? prev.confirmDeletions,
                showBlockBorders: settings.showBlockBorders ?? prev.showBlockBorders,
                showStyleButton: settings.showStyleButton ?? prev.showStyleButton,
                use24HourTime: settings.use24HourTime ?? prev.use24HourTime,
                accentColor: settings.accentColor !== undefined ? sanitizeAccent(settings.accentColor) : prev.accentColor,
                listOptions: settings.listOptions !== undefined ? sanitizeListOptions(settings.listOptions) : prev.listOptions,
                anchorStyle: settings.anchorStyle !== undefined ? sanitizeAnchorStyle(settings.anchorStyle) : prev.anchorStyle,
                palette: settings.palette ? sanitizePalette(settings.palette) : prev.palette,
                blockPresets: Array.isArray(data.blockPresets) ? data.blockPresets : prev.blockPresets,
                activeNoteId: references.notes[0]?.id ?? null,
                activeFolderId: null,
                selectedAnchorId: null,
                formatMode: null,
            }));
            setHistory(Array.isArray(data.history) ? data.history : []);
            setRedoStack([]);
            return true;
        } catch {
            return false;
        }
    }, [resetLock]);

    // A random folder with subfolders, notes and subnotes for testing
    const createRandomFolder = useCallback(() => {
        const tree = generateRandomFolderTree();
        setState((prev: iNotesState) => ({
            ...prev,
            folders: [...prev.folders, ...tree.folders],
            notes: [...tree.notes, ...prev.notes],
        }));
    }, []);

    // New random creation and edit dates for every note
    const randomizeNoteDates = useCallback(() => {
        setState((prev: iNotesState) => ({ ...prev, notes: prev.notes.map(randomizeDates) }));
    }, []);

    // Create a random note for testing (without pushing to history)
    const createRandomNote = useCallback(() => {
        const note = generateRandomNote();
        setState((prev: iNotesState) => ({
            ...prev,
            notes: [note, ...prev.notes],
            activeNoteId: note.id,
        }));
        return note;
    }, []);

    // The tutorial note is added again, or reset when it is still there
    const restoreTutorialNote = useCallback(() => {
        const tutorial = createTutorialNote();
        setState((prev: iNotesState) => {
            const existing = prev.notes.find((note: iNote) => note.title === tutorial.title);
            if (!existing) {
                return { ...prev, notes: [tutorial, ...prev.notes], activeNoteId: tutorial.id };
            }
            return {
                ...prev,
                notes: prev.notes.map((note: iNote) =>
                    note.id === existing.id ? { ...note, blocks: tutorial.blocks, updatedAt: Date.now() } : note,
                ),
                activeNoteId: existing.id,
            };
        });
    }, []);

    // Clear all data
    const clearAllData = useCallback(() => {
        setHistory([]);
        setRedoStack([]);
        setState(getInitialState());
    }, []);

    // Toggle confirmation dialogs
    const setConfirmDeletions = useCallback((value: boolean) => {
        setState((prev: iNotesState) => ({ ...prev, confirmDeletions: value }));
    }, []);

    const setShowBlockBorders = useCallback((value: boolean) => {
        setState((prev: iNotesState) => ({ ...prev, showBlockBorders: value }));
    }, []);

    const setShowStyleButton = useCallback((value: boolean) => {
        setState((prev: iNotesState) => ({ ...prev, showStyleButton: value }));
    }, []);

    const setBlockGap = useCallback((value: number) => {
        setState((prev: iNotesState) => ({ ...prev, blockGap: Math.max(MIN_BLOCK_GAP, Math.min(MAX_BLOCK_GAP, Math.round(value))) }));
    }, []);

    const setHideSidebar = useCallback((value: boolean) => {
        setState((prev: iNotesState) => ({ ...prev, hideSidebar: value }));
    }, []);

    const setRememberFolderStates = useCallback((value: boolean) => {
        setState((prev: iNotesState) => ({ ...prev, rememberFolderStates: value }));
    }, []);

    const setBlockWhenOutOfSync = useCallback((value: boolean) => {
        setState((prev: iNotesState) => ({ ...prev, blockWhenOutOfSync: value }));
    }, []);

    // Puts the settings of one page of the settings view back to their defaults
    const resetSettings = useCallback((page: tSettingsPage) => {
        setState((prev: iNotesState) => {
            switch (page) {
                case 'appearance':
                    return {
                        ...prev,
                        lightMode: true,
                        accentColor: DEFAULT_ACCENT,
                        use24HourTime: true,
                        editorWidth: 70,
                        blockGap: DEFAULT_BLOCK_GAP,
                        hideSidebar: false,
                        rememberFolderStates: false,
                    };
                case 'editor':
                    return {
                        ...prev,
                        showBlockBorders: true,
                        showStyleButton: false,
                        confirmDeletions: true,
                        listOptions: DEFAULT_LIST_OPTIONS,
                        anchorStyle: DEFAULT_ANCHOR_STYLE,
                    };
                case 'colors':
                    return { ...prev, palette: defaultPalette() };
                case 'developer':
                    return { ...prev, blockWhenOutOfSync: true };
            }
        });
    }, []);

    const setAccentColor = useCallback((value: string) => {
        setState((prev: iNotesState) => ({ ...prev, accentColor: sanitizeAccent(value) }));
    }, []);

    const setAnchorStyle = useCallback((value: iAnchorStyle) => {
        setState((prev: iNotesState) => ({ ...prev, anchorStyle: sanitizeAnchorStyle(value) }));
    }, []);

    const setListOptions = useCallback((value: iListOptions) => {
        setState((prev: iNotesState) => ({ ...prev, listOptions: sanitizeListOptions(value) }));
    }, []);

    const setUse24HourTime = useCallback((value: boolean) => {
        setState((prev: iNotesState) => ({ ...prev, use24HourTime: value }));
    }, []);

    // Colors and gradients offered by the toolbar and the block style menu
    const togglePaletteEntry = useCallback((kind: tPaletteKind, value: string) => {
        setState((prev: iNotesState) => {
            const { enabled, custom } = prev.palette[kind];
            if (enabled.includes(value)) {
                return { ...prev, palette: { ...prev.palette, [kind]: { custom, enabled: enabled.filter((entry) => entry !== value) } } };
            }
            if (enabled.length >= MAX_ENABLED) return prev;
            return { ...prev, palette: { ...prev.palette, [kind]: { custom, enabled: [...enabled, value] } } };
        });
    }, []);

    // A new custom entry is switched on right away if there is room
    const addCustomPaletteEntry = useCallback((kind: tPaletteKind, value: string) => {
        setState((prev: iNotesState) => {
            if (catalogOf(kind, prev.palette).some((entry) => entry.value === value)) return prev;
            const { enabled, custom } = prev.palette[kind];
            return {
                ...prev,
                palette: {
                    ...prev.palette,
                    [kind]: {
                        custom: [...custom, value],
                        enabled: enabled.length < MAX_ENABLED ? [...enabled, value] : enabled,
                    },
                },
            };
        });
    }, []);

    // Words and blocks that already use it keep it
    const removeCustomPaletteEntry = useCallback((kind: tPaletteKind, value: string) => {
        setState((prev: iNotesState) => {
            const { enabled, custom } = prev.palette[kind];
            return {
                ...prev,
                palette: {
                    ...prev.palette,
                    [kind]: { custom: custom.filter((entry) => entry !== value), enabled: enabled.filter((entry) => entry !== value) },
                },
            };
        });
    }, []);

    // Block presets management
    const addBlockPreset = useCallback((preset: iBlockStyle) => {
        setState((prev: iNotesState) => ({
            ...prev,
            blockPresets: [...prev.blockPresets, preset],
        }));
    }, []);

    const removeBlockPreset = useCallback((index: number) => {
        setState((prev: iNotesState) => ({
            ...prev,
            blockPresets: prev.blockPresets.filter((_, i) => i !== index),
        }));
    }, []);

    const updateBlockPreset = useCallback((index: number, preset: iBlockStyle) => {
        setState((prev: iNotesState) => ({
            ...prev,
            blockPresets: prev.blockPresets.map((p, i) => i === index ? preset : p),
        }));
    }, []);

    // Add block with preset style
    const addBlockWithPreset = useCallback((noteId: string, preset: iBlockStyle, afterBlockId?: string) => {
        saveToHistory(noteId, 'Add preset block');
        const newBlock = createBlock([createWord('')], preset);
        setState((prev: iNotesState) => ({
            ...prev,
            notes: prev.notes.map((note: iNote) => {
                if (note.id !== noteId) return note;
                const blocks = [...note.blocks];
                if (afterBlockId) {
                    const idx = blocks.findIndex((b: iTextBlock) => b.id === afterBlockId);
                    if (idx !== -1) {
                        blocks.splice(idx + 1, 0, newBlock);
                    } else {
                        blocks.push(newBlock);
                    }
                } else {
                    blocks.push(newBlock);
                }
                return { ...note, blocks, updatedAt: Date.now() };
            }),
        }));
        setFocusBlockId(newBlock.id);
    }, [saveToHistory]);

    return {
        // State
        ...state,
        folders: liveFolders,
        notes: liveNotes,
        trashedNotes,
        trashedFolders,
        archivedNotes,
        archivedFolders,
        archiveNote,
        archiveFolder,
        restoreArchivedNote,
        restoreArchivedFolder,
        activeNote,
        canUndo,
        canRedo,
        historyCount,
        redoCount,

        // Note actions
        createNewNote,
        createNewTemplate,
        createNoteFromTemplate,
        duplicateNote,
        setNoteTemplate,
        updateNote,
        trashNote,
        restoreNote,
        deleteNotePermanently,
        emptyTrash,
        setActiveNote,

        // Folder actions
        createNewFolder,
        updateFolder,
        deleteFolder,
        restoreFolder,
        deleteFolderPermanently,
        moveNote,
        setNotePin,
        orderNotes,
        setActiveFolder,

        // Locked notes
        ...lock,

        // Sidebar
        toggleSidebar,
        setSidebarExpanded,

        // Format mode
        formatPicks,
        setFormatMode,
        toggleFormatMode,
        setSelectedColor,
        setSelectedSize,
        setSelectedAnchor,
        setNoteAnchor,
        anchorUsageCount,

        // Light mode
        setLightMode,
        toggleLightMode,

        // Editor width
        setBlockGap,
        setEditorWidth,

        // Word/Block operations
        updateWordFormat,
        addBlock,
        addBlockBefore,
        duplicateBlock,
        copyBlock,
        pasteBlock,
        hasCopiedBlock: !!copiedBlock,
        focusBlockId,
        setFocusBlockId,
        updateBlock,
        updateBlockStyle,
        deleteBlock,
        restoreTrashedBlock,
        conflicts: openConflicts,
        resolveConflict,
        deleteTrashedBlock,
        reorderBlocks,
        setBlockWords,
        insertBlock,
        setBlockData,
        moveSelectionToBlock,
        moveToWorkspace,
        reorderWorkspace,
        moveFromWorkspace,
        addWorkspaceBlock,

        // History
        undo,
        redo,
        getActiveNoteHistory,
        clearActiveNoteHistory,
        clearAllHistory,

        // Export/Import
        exportAsText,
        exportAsJson,
        exportSettings,
        exportHistory,
        importFromJson,
        importNotes,
        importSettings,
        importHistory,

        // Settings
        setConfirmDeletions,
        setShowBlockBorders,
        setShowStyleButton,
        setHideSidebar,
        resetSettings,
        setRememberFolderStates,
        setBlockWhenOutOfSync,
        setAccentColor,
        setListOptions,
        setAnchorStyle,
        setUse24HourTime,
        togglePaletteEntry,
        addCustomPaletteEntry,
        removeCustomPaletteEntry,

        // Block presets
        addBlockPreset,
        removeBlockPreset,
        updateBlockPreset,
        addBlockWithPreset,

        // Dev
        clearAllData,
        createRandomNote,
        createRandomFolder,
        randomizeNoteDates,
        exportBackup,
        importBackup,
        restoreTutorialNote,

        // Server sync
        dirtyNoteIds: sync.dirtyNoteIds,
        save: sync.save,
        syncStatus: sync.syncStatus,
        outOfSync: sync.outOfSync,
        unsavedCount: sync.unsavedCount,
    };
};

export default useNotesStore;

export type tNotesStore = ReturnType<typeof useNotesStore>;