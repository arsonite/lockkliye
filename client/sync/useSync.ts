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
import { useMemo, useRef } from 'react';
import type { Dispatch, SetStateAction } from 'react';

// TeaType Sync
import { hashOf, mergeItems, useSync as useGenericSync } from '@teatype/sync';
import type { iCollectionResult, tSeed } from '@teatype/sync';

// Sync
import {
    blockCollection,
    folderCollection,
    historyCollection,
    noteCollection,
    presetCollection,
    settingsCollection,
    wordCollection,
    type iBlockItem,
    type iPresetItem,
    type iSettingsItem,
    type iWordItem,
} from '@/sync/collections';
import { assemble, deriveItems, type iSyncItems } from '@/sync/tree';

// Tools
import { fallbackNoteId, isOpenable } from '@/tools/activeNote';
import { isTrashed } from '@/tools/trash';

// Types
import type { iFolder, iHistoryEntry, iNote, iNotesState } from '@/types';

// Bump when the row format changes: an older meta would otherwise make unchanged-looking entities count as deleted on the server
const META_VERSION = 4;
// Entries point to entries of the collections before them, so this is also the order of saving
const COLLECTIONS = [
    folderCollection,
    noteCollection,
    settingsCollection,
    blockCollection,
    wordCollection,
    presetCollection,
    historyCollection,
];

interface iUseSyncProps {
    state: iNotesState;
    history: iHistoryEntry[];
    historyLimit: number;
    freshInstall: boolean; // The browser had no stored data, so the state is the generated welcome content
    storedMeta?: unknown; // The sync meta of the last session
    isIntentionalDelete: (collection: string, key: string) => boolean; // Folders and notes the user deleted
    onConflict: (collection: string, items: object[]) => void; // Local changes that lost against newer server rows
    setState: Dispatch<SetStateAction<iNotesState>>;
    setHistory: Dispatch<SetStateAction<iHistoryEntry[]>>;
}

interface iResults {
    folders: iCollectionResult<iFolder>;
    notes: iCollectionResult<iNote>;
    settings: iCollectionResult<iSettingsItem>;
    blocks: iCollectionResult<iBlockItem>;
    words: iCollectionResult<iWordItem>;
    presets: iCollectionResult<iPresetItem>;
    history: iCollectionResult<iHistoryEntry>;
}

const settingsOf = (state: iNotesState): iSettingsItem => ({
    lightMode: state.lightMode,
    editorWidth: state.editorWidth,
    confirmDeletions: state.confirmDeletions,
    showBlockBorders: state.showBlockBorders,
    hideSidebar: state.hideSidebar,
    rememberFolderStates: state.rememberFolderStates,
    blockWhenOutOfSync: state.blockWhenOutOfSync,
    blockGap: state.blockGap,
    use24HourTime: state.use24HourTime,
    accentColor: state.accentColor,
    listOptions: state.listOptions,
    anchorStyle: state.anchorStyle,
    lockSetup: state.lockSetup,
    palette: state.palette,
});

// The generated welcome content is no change of the user, it is replaced as soon as the server has data of its own
const seedOf = (state: iNotesState): Record<string, tSeed> => {
    const items = deriveItems(state.folders, state.notes, state.blockPresets, settingsOf(state), []);
    const seed: Record<string, tSeed> = {};
    for (const collection of COLLECTIONS) {
        seed[collection.name] = {};
    }
    const add = <L extends object>(collection: { name: string; key: (item: L) => string }, list: L[]) => {
        for (const item of list) {
            seed[collection.name][collection.key(item)] = hashOf(collection as never, item);
        }
    };
    add(folderCollection, items.folders);
    add(noteCollection, items.notes);
    add(settingsCollection, items.settings);
    add(blockCollection, items.blocks);
    add(wordCollection, items.words);
    add(presetCollection, items.presets);
    return seed;
};

// Without a pause of this long in the editing nothing is sent, and at the latest after the maximum. Saving by hand (Ctrl+S, the
// button of the sidebar) is still there. It asks the server first, so what was changed on another device is pulled as well
const IDLE_BEFORE_SAVE = 3000;
const LONGEST_WITHOUT_SAVE = 30_000;

// Syncs the notes: by itself when the editing stopped, or by hand with Ctrl+S
const useSync = ({
    state,
    history,
    historyLimit,
    freshInstall,
    storedMeta,
    isIntentionalDelete,
    onConflict,
    setState,
    setHistory,
}: iUseSyncProps) => {
    const latest = useRef({ state, history });
    latest.current = { state, history };
    const handlers = useRef({ isIntentionalDelete, onConflict });
    handlers.current = { isIntentionalDelete, onConflict };
    // Which note a block belongs to, for the change time of blocks and words (they are saved with their note)
    const noteOfBlock = useRef<{ notes: iNotesState['notes']; map: Map<string, string> } | null>(null);
    const noteIdOf = (blockId: string): string | undefined => {
        const { notes } = latest.current.state;
        if (noteOfBlock.current?.notes !== notes) {
            const map = new Map<string, string>();
            for (const note of notes) {
                for (const block of [...note.blocks, ...(note.workspace ?? []), ...(note.trash ?? [])]) {
                    map.set(block.id, note.id);
                }
            }
            noteOfBlock.current = { notes, map };
        }
        return noteOfBlock.current.map.get(blockId);
    };

    const settings = useMemo(
        () => settingsOf(state),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [state.lightMode, state.editorWidth, state.confirmDeletions, state.showBlockBorders, state.hideSidebar, state.rememberFolderStates, state.blockWhenOutOfSync, state.blockGap, state.use24HourTime, state.accentColor, state.listOptions, state.anchorStyle, state.lockSetup, state.palette],
    );
    const presets = useMemo(
        () => deriveItems([], [], state.blockPresets, settings, []).presets,
        [state.blockPresets, settings],
    );

    // Edits of blocks and words always change the note itself (updatedAt), so the note row also shows those.
    // History is saved along with the notes, it does not count as an unsaved change on its own
    const tracked = [
        { collection: folderCollection, items: state.folders },
        { collection: noteCollection, items: state.notes },
        { collection: settingsCollection, items: [settings] },
        { collection: presetCollection, items: presets },
    ];

    const { dirty, meta, outOfSync, save, status, unsavedCount } = useGenericSync<{
        snapshot: iNotesState;
        snapshotHistory: iHistoryEntry[];
        snapshotSettings: iSettingsItem;
    }>({
        mode: 'auto',
        auto: {
            pushDelay: IDLE_BEFORE_SAVE,
            maxPushDelay: LONGEST_WITHOUT_SAVE,
            listing: 'server',
            // Every word of every note would be listed again whenever the app is opened from the app switcher
            refreshOnVisible: false,
        },
        // Every change of a block or word also changes its note, so the notes, folders, settings and presets say it all
        consistency: {
            enabled: state.blockWhenOutOfSync !== false,
            collections: [folderCollection, noteCollection, settingsCollection, presetCollection],
        },
        collections: COLLECTIONS,
        version: META_VERSION,
        trustStamps: true,
        storedMeta,
        initialSeed: freshInstall ? () => seedOf(latest.current.state) : undefined,
        tracked,
        changedAtOf: (name, item, stampOf) => {
            if (name === 'blocks') {
                return stampOf('notes', (item as iBlockItem).noteId);
            }
            if (name === 'words') {
                const noteId = noteIdOf((item as iWordItem).blockId);
                return noteId ? stampOf('notes', noteId) : 0;
            }
            if (name === 'history') {
                return stampOf('notes', (item as iHistoryEntry).noteId);
            }
            return 0;
        },
        isIntentionalDelete: (name, key) => handlers.current.isIntentionalDelete(name, key),
        isExpendable: (name, item) => (name === 'notes' || name === 'folders') && isTrashed(item as iNote | iFolder),
        onConflict: (name, items) => handlers.current.onConflict(name, items),
        read: () => {
            const { state: snapshot, history: snapshotHistory } = latest.current;
            const snapshotSettings = settingsOf(snapshot);
            const items: iSyncItems = deriveItems(
                snapshot.folders,
                snapshot.notes,
                snapshot.blockPresets,
                snapshotSettings,
                snapshotHistory,
            );
            return { items: { ...items }, context: { snapshot, snapshotHistory, snapshotSettings } };
        },
        apply: (generic, { snapshot, snapshotHistory, snapshotSettings }) => {
            const results = generic as unknown as iResults;
            const assembled = assemble(
                {
                    notes: results.notes.items,
                    blocks: results.blocks.items,
                    words: results.words.items,
                    presets: results.presets.items,
                    history: results.history.items,
                },
                snapshotHistory,
                snapshot.blockPresets,
            );
            // Notes the sync removed (deleted elsewhere), their history entries have nothing left to point to
            const removedNoteIds = new Set(snapshot.notes.map((note) => note.id));
            assembled.notes.forEach((note) => removedNoteIds.delete(note.id));

            setState((current) => {
                const mergedNotes = mergeItems((note) => note.id, current.notes, snapshot.notes, assembled.notes);
                const mergedFolders = mergeItems(
                    (folder) => folder.id,
                    current.folders,
                    snapshot.folders,
                    results.folders.items,
                );
                console.log('DBG apply', JSON.stringify({ snap: snapshot.notes.map((n) => n.id.slice(0, 6)), cur: current.notes.map((n) => n.id.slice(0, 6)), res: assembled.notes.map((n) => n.id.slice(0, 6)), merged: mergedNotes.map((n) => n.id.slice(0, 6)) }));
                const next = { ...current, notes: mergedNotes, folders: mergedFolders };
                // Only overwrite settings and presets if they were not changed while saving
                const syncedSettings = results.settings.items[0];
                if (
                    syncedSettings &&
                    hashOf(settingsCollection, settingsOf(current)) === hashOf(settingsCollection, snapshotSettings)
                ) {
                    Object.assign(next, syncedSettings);
                    // A server row without the password (an older server model drops it) must not erase the known one
                    next.lockSetup = syncedSettings.lockSetup ?? current.lockSetup;
                }
                if (current.blockPresets === snapshot.blockPresets) {
                    next.blockPresets = assembled.presets;
                }
                if (next.activeNoteId && !mergedNotes.some((note) => note.id === next.activeNoteId && isOpenable(note))) {
                    next.activeNoteId = fallbackNoteId(mergedNotes);
                }
                if (next.activeFolderId && !mergedFolders.some((folder) => folder.id === next.activeFolderId)) {
                    next.activeFolderId = mergedFolders[0]?.id ?? null;
                }
                return next;
            });
            setHistory((current) =>
                mergeItems(historyCollection.key, current, snapshotHistory, assembled.history)
                    .filter((entry) => !removedNoteIds.has(entry.noteId))
                    .sort((a, b) => a.timestamp - b.timestamp)
                    .slice(-historyLimit),
            );
        },
    });

    return {
        dirtyNoteIds: dirty.notes.dirty,
        meta,
        outOfSync,
        save,
        syncStatus: status,
        unsavedCount,
    };
};

export type { iSyncReport, tSyncStatus } from '@teatype/sync';
export default useSync;
