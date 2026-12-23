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
import { useEffect, useState } from 'react';

// TeaType
import { TeaToastContainer, useTeaToast } from '@teatype/components';
import { NoteIcon, QuickAccessIcon } from '@teatype/icons';
import { edgeSwipe } from '@teatype/toolkit/gestures';

// Components
import ModeCursor from '@/components/ModeCursor';
import LockedNote from '@/components/LockedNote';
import { NoteEditor } from '@/components/NoteEditor';
import PasswordModal, { type tPasswordMode } from '@/components/PasswordModal';
import { SettingsView } from '@/components/SettingsView';
import { QuickAccess } from '@/components/QuickAccess';
import { Sidebar, type iSidebarRequest } from '@/components/Sidebar';
import { VoiceOverlay } from '@/components/VoiceOverlay';

// Hooks
import useHeldModifiers from '@/hooks/useHeldModifiers';
import useKeyboardFocus from '@/hooks/useKeyboardFocus';
import useIsMobile from '@teatype/hooks/useIsMobile';
import useKeyboardShortcuts from '@/hooks/useKeyboardShortcuts';
import useNotesStore from '@/hooks/useNotesStore';
import useSwipeDown from '@/hooks/useSwipeDown';
import useVoiceMode from '@/hooks/useVoiceMode';

// Utility
import { insertAtCaret, trackCaret } from '@/tools/caret';
import { nowTimeText, todayText } from '@/tools/clock';
import { loadPersisted, type iPersisted } from '@/tools/indexedDB';
import { accentVars } from '@/tools/accent';
import { useTimerAlerts } from '@/tools/timers';
import { anchorVars } from '@/tools/anchorStyle';
import { isLocked } from '@/tools/lock';
import { enabledOf } from '@/tools/palette';

// Types
import type { iBlockStyle } from '@/types';
import { DEFAULT_BLOCK_GAP } from '@/types';

/**
 * Main application shell.
 *
 * Wires the notes store to the sidebar, the note editor and the settings view,
 * and provides save handling with user feedback via toasts.
 * Rendered only after the persisted data has been read from IndexedDB.
 *
 * @param persisted Data loaded from IndexedDB, used to initialize the store
 */
const NotesAppContent: React.FC<{ persisted: iPersisted }> = ({ persisted }) => {
    // Central state and actions for notes, folders, formatting, history and settings
    const store = useNotesStore(persisted);
    // Toast notifications for save results and settings feedback
    const toast = useTeaToast();
    useTimerAlerts(store.notes, (entry, note) => toast.info(`Timer over: ${entry.text.trim() || note.title}`, { duration: 8000 }));
    // When true, the settings view replaces the editor in the main area
    const [showSettings, setShowSettings] = useState(false);
    // On a phone the sidebar is a sheet over everything, opened on demand and not part of the saved layout
    const mobile = useIsMobile();
    const held = useHeldModifiers();
    const [sheetOpen, setSheetOpen] = useState(false);
    const sidebarExpanded = mobile ? sheetOpen : store.sidebarExpanded;
    const toggleSidebar = mobile ? () => setSheetOpen((open) => !open) : store.toggleSidebar;
    const closeSheet = () => setSheetOpen(false);
    // Shows or hides the sidebar, as a sheet on a phone
    const showSidebar = (show: boolean) => (mobile ? setSheetOpen(show) : store.setSidebarExpanded(show));
    const hideSidebar = !!store.hideSidebar;
    useKeyboardFocus(mobile);
    // The sheet covers the whole page: an open keyboard goes away and the page is back at the top, Safari on iOS leaves the
    // fixed sheet partly outside of the shifted view otherwise (a white page)
    useEffect(() => {
        if (!mobile || !sheetOpen) return;
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        window.scrollTo(0, 0);
    }, [mobile, sheetOpen]);
    // Where inert is not supported (Safari before 15.5) the keyboard would still type into the blocked page
    useEffect(() => {
        if (store.outOfSync && document.activeElement instanceof HTMLElement) document.activeElement.blur();
    }, [store.outOfSync]);
    // The workspace belongs to the note that is shown, it is closed when another one is opened
    const [workspaceOpen, setWorkspaceOpen] = useState(false);
    // The trash of the note takes the place of the workspace, only one of them is beside the note
    const [trashOpen, setTrashOpen] = useState(false);
    useEffect(() => {
        setWorkspaceOpen(false);
        setTrashOpen(false);
    }, [store.activeNoteId]);
    const toggleWorkspace = () => {
        setTrashOpen(false);
        setWorkspaceOpen((open) => !open);
    };
    const toggleTrash = () => {
        setWorkspaceOpen(false);
        setTrashOpen((open) => !open);
    };
    // Hidden, the sidebar comes in by a swipe from the left edge. Hiding it is for phones only.
    const hidden = mobile && hideSidebar;
    useEffect(() => (hidden ? edgeSwipe(() => setSheetOpen(true)) : undefined), [hidden]);

    // The quick access menu comes down from the top edge on a phone, elsewhere it is opened by the shortcut or the sidebar
    const [quickOpen, setQuickOpen] = useState(false);
    useSwipeDown(() => setQuickOpen(true), mobile);
    useEffect(trackCaret, []);

    // The password dialog, with the note that is to be locked once it is through
    const [passwordMode, setPasswordMode] = useState<tPasswordMode | null>(null);
    const [noteToLock, setNoteToLock] = useState<string | null>(null);
    // A locked note whose lock is to come off as soon as the password has opened it
    const [unlockRemoval, setUnlockRemoval] = useState<string | null>(null);
    const closePassword = () => {
        setPasswordMode(null);
        setNoteToLock(null);
        setUnlockRemoval(null);
    };

    useEffect(() => {
        if (!unlockRemoval) return;
        const note = store.notes.find((n) => n.id === unlockRemoval);
        if (!note) {
            setUnlockRemoval(null);
        } else if (store.unlocked) {
            store.removeLock(unlockRemoval);
            setUnlockRemoval(null);
        }
    }, [unlockRemoval, store]);

    // The toast is rendered in the body, so its light mode comes from the body
    useEffect(() => {
        document.body.classList.toggle('light-mode', store.lightMode);
        // The color of the browser bar on Android and the desktop
        document.querySelector('meta[name="theme-color"]')?.setAttribute('content', store.lightMode ? '#f5f5f7' : '#0a0a0b');
    }, [store.lightMode]);

    // The accent color is on the page, so the toast and the modals in the body get it too
    useEffect(() => {
        Object.entries(accentVars(store.accentColor, store.lightMode)).forEach(([name, value]) =>
            document.documentElement.style.setProperty(name, value),
        );
    }, [store.accentColor, store.lightMode]);

    useEffect(() => {
        Object.entries(anchorVars(store.anchorStyle)).forEach(([name, value]) =>
            document.documentElement.style.setProperty(name, value),
        );
    }, [store.anchorStyle]);

    /**
     * Saves unsaved changes to the server and reports the outcome via toast.
     * Outcomes: busy (a save is already running, stay silent), server
     * unreachable, partial failure, overwritten newer remote versions, success.
     */
    const handleSave = async () => {
        const report = await store.save();
        // Another save is in progress, nothing to report
        if (report.busy) {
            return;
        }
        // Server unreachable: data is kept locally and stays marked as unsaved
        if (!report.ok) {
            toast.warning('Server not reachable. Changes are kept in this browser and stay marked as unsaved.');
        } else if (report.failed > 0) {
            toast.error(`${report.failed} item(s) could not be saved and stay marked as unsaved.`);
        } else if (report.overwritten > 0) {
            toast.warning(`Saved, but replaced a newer version of ${report.overwritten} item(s) saved elsewhere.`);
        } else {
            toast.success('Saved');
        }
    };

    // Locks a note, asking for a password only when there is none yet, or takes its lock off, which needs the notes open
    const handleToggleLock = (noteId: string) => {
        const note = store.notes.find((n) => n.id === noteId);
        if (!note) return;
        if (isLocked(note)) {
            if (store.unlocked) {
                store.removeLock(noteId);
            } else {
                setUnlockRemoval(noteId);
                setPasswordMode('unlock');
            }
            return;
        }
        // Putting a lock on needs no password once there is one, only the first lock asks for it
        if (!store.hasPassword) {
            setNoteToLock(noteId);
            setPasswordMode('create');
            return;
        }
        store.lockNote(noteId);
    };

    const handlePassword = async (
        mode: tPasswordMode,
        { current, next }: { current: string; next: string },
    ): Promise<string | null> => {
        if (mode === 'create') {
            if (!(await store.createPassword(next))) return 'Locking is not available here. Use HTTPS or localhost.';
        } else if (mode === 'unlock') {
            if (!(await store.unlock(current))) return 'Wrong password.';
        } else if (!(await store.changePassword(current, next))) {
            return 'The current password is wrong.';
        }
        if (noteToLock) await store.lockNote(noteToLock);
        setPasswordMode(null);
        setNoteToLock(null);
        if (mode === 'change') toast.success('Password changed');
        return null;
    };

    // Speaking to the app: what is understood is done with the same actions as the buttons
    const [sidebarRequest, setSidebarRequest] = useState<iSidebarRequest | null>(null);
    const requestSidebar = (request: Omit<iSidebarRequest, 'nonce'>) => {
        showSidebar(true);
        setSidebarRequest((current) => ({ ...request, nonce: (current?.nonce ?? 0) + 1 }));
    };
    const voice = useVoiceMode(
        store.notes.filter((n) => !n.isTemplate && !isLocked(n)).map((n) => ({ id: n.id, title: n.title })),
        store.folders.filter((f) => !f.isTemplate).map((f) => ({ id: f.id, title: f.name })),
        {
            newNote: () => {
                setShowSettings(false);
                store.createNewNote();
                closeSheet();
            },
            newBlock: () => {
                if (store.activeNoteId) store.addBlock(store.activeNoteId);
            },
            openNote: (noteId) => {
                setShowSettings(false);
                store.setActiveNote(noteId);
                closeSheet();
            },
            openTemplates: () => setQuickOpen(true),
            openFolder: (folderId, open) => requestSidebar({ folderId, open }),
            openSpace: (space) => requestSidebar({ space }),
            setSidebar: showSidebar,
            openSettings: () => {
                setShowSettings(true);
                closeSheet();
            },
            closeSettings: () => setShowSettings(false),
            addComponent: (kind) => {
                if (store.activeNoteId) store.insertBlock(store.activeNoteId, kind);
            },
            undo: store.undo,
            redo: store.redo,
            setLightMode: (light) => {
                if (light === undefined || light !== store.lightMode) store.toggleLightMode();
            },
            openQuickAccess: () => setQuickOpen(true),
            save: handleSave,
            use24HourTime: store.use24HourTime,
        },
    );
    const voiceOn = voice.status !== 'off';

    // Text for the caret, from the quick access menu
    const insertText = (text: string) => {
        if (!insertAtCaret(text, true)) toast.info('Place the caret in a block first');
    };

    // Global keyboard shortcuts: Escape leaves format mode and closes settings
    useKeyboardShortcuts({
        onQuickAccess: () => setQuickOpen((open) => !open),
        onToggleVoice: voice.toggle,
        onEscape: () => {
            store.setFormatMode(null);
            setShowSettings(false);
            closeSheet();
        },
        onFormatToggle: store.toggleFormatMode,
        onToggleSidebar: toggleSidebar,
        onLockAll: store.lockAll,
        onToggleWorkspace: () => {
            if (store.activeNote && !showSettings && (!isLocked(store.activeNote) || store.unlocked)) toggleWorkspace();
        },
        onToggleTrash: () => {
            if (store.activeNote && !showSettings && (!isLocked(store.activeNote) || store.unlocked)) toggleTrash();
        },
        onColorIndex: (index) => {
            const color = enabledOf('text', store.palette)[index];
            if ((store.formatMode !== 'color' && store.formatMode !== 'highlight') || !color) {
                return false;
            }
            store.setSelectedColor(color.value);
            return true;
        },
        onSave: handleSave,
        onUndo: store.undo,
        onRedo: store.redo,
    });

    // The handlers below bind editor events to the active note.
    // They do nothing when no note is active.

    // Applies a format to a single word of a block
    const handleWordFormatChange = (
        blockId: string,
        wordId: string,
        format: Parameters<typeof store.updateWordFormat>[3],
    ) => {
        if (store.activeNoteId) {
            store.updateWordFormat(store.activeNoteId, blockId, wordId, format);
        }
    };

    const handleWordsChange = (blockId: string, words: Parameters<typeof store.setBlockWords>[2]) => {
        if (store.activeNoteId) {
            store.setBlockWords(store.activeNoteId, blockId, words);
        }
    };

    const handleBlockDataChange = (blockId: string, data: Parameters<typeof store.setBlockData>[2]) => {
        if (store.activeNoteId) {
            store.setBlockData(store.activeNoteId, blockId, data);
        }
    };

    const handleMoveSelection = (
        blockId: string,
        remaining: Parameters<typeof store.moveSelectionToBlock>[2],
        selected: Parameters<typeof store.moveSelectionToBlock>[3],
        position: 'above' | 'below',
        focusNew: boolean,
    ) => {
        if (store.activeNoteId) {
            store.moveSelectionToBlock(store.activeNoteId, blockId, remaining, selected, position, focusNew);
        }
    };

    const handleCreateTemplate = (folderId?: string | null) => {
        setShowSettings(false);
        store.createNewTemplate(folderId);
        closeSheet();
    };

    // The text of a locked template is only copied while the notes are open
    const handleCreateFromTemplate = (templateId: string, folderId?: string | null) => {
        const template = store.notes.find((n) => n.id === templateId);
        if (template && isLocked(template) && !store.unlocked) {
            toast.warning('Unlock the notes to create a note from this locked template');
            return;
        }
        if (store.createNoteFromTemplate(templateId, folderId)) {
            setShowSettings(false);
            closeSheet();
        }
    };

    const handleBlockToWorkspace = (blockId: string, index?: number) => {
        if (store.activeNoteId) {
            store.moveToWorkspace(store.activeNoteId, blockId, index);
            setTrashOpen(false);
            setWorkspaceOpen(true);
        }
    };

    const handleWorkspaceReorder = (blockId: string, toIndex: number) => {
        if (store.activeNoteId) {
            store.reorderWorkspace(store.activeNoteId, blockId, toIndex);
        }
    };

    const handleBlockFromWorkspace = (blockId: string, index?: number) => {
        if (store.activeNoteId) {
            store.moveFromWorkspace(store.activeNoteId, blockId, index);
        }
    };

    const handleWorkspaceAdd = () => {
        if (store.activeNoteId) {
            store.addWorkspaceBlock(store.activeNoteId);
        }
    };

    const handleBlockInsert = (kind: Parameters<typeof store.insertBlock>[1], index?: number) => {
        if (store.activeNoteId) {
            store.insertBlock(store.activeNoteId, kind, index);
        }
    };

    const handleBlockStyleChange = (blockId: string, style: Parameters<typeof store.updateBlockStyle>[2]) => {
        if (store.activeNoteId) {
            store.updateBlockStyle(store.activeNoteId, blockId, style);
        }
    };

    const handleBlockDelete = (blockId: string) => {
        if (store.activeNoteId) {
            store.deleteBlock(store.activeNoteId, blockId);
        }
    };

    const handleBlockAdd = (afterBlockId?: string) => {
        if (store.activeNoteId) {
            store.addBlock(store.activeNoteId, afterBlockId);
        }
    };

    const handleBlockAddBefore = (beforeBlockId: string) => {
        if (store.activeNoteId) {
            store.addBlockBefore(store.activeNoteId, beforeBlockId);
        }
    };

    const handleBlockDuplicate = (blockId: string) => {
        if (store.activeNoteId) store.duplicateBlock(store.activeNoteId, blockId);
    };

    const handleBlockCopy = (blockId: string) => {
        if (store.activeNoteId) store.copyBlock(store.activeNoteId, blockId);
    };

    const handleBlockPaste = (afterBlockId: string) => {
        if (store.activeNoteId) store.pasteBlock(store.activeNoteId, afterBlockId);
    };

    const handleBlockPasteAt = (index: number) => {
        if (store.activeNoteId) store.pasteBlock(store.activeNoteId, undefined, index);
    };

    const handleBlockAddWithPreset = (preset: iBlockStyle, afterBlockId?: string) => {
        if (store.activeNoteId) {
            store.addBlockWithPreset(store.activeNoteId, preset, afterBlockId);
        }
    };

    const handleBlockReorder = (fromIndex: number, toIndex: number) => {
        if (store.activeNoteId) {
            store.reorderBlocks(store.activeNoteId, fromIndex, toIndex);
        }
    };

    const handleToggleAnchor = (isAnchor: boolean) => {
        if (store.activeNoteId) {
            store.setNoteAnchor(store.activeNoteId, isAnchor);
        }
    };

    const handleTitleChange = (title: string) => {
        if (store.activeNoteId) {
            store.updateNote(store.activeNoteId, { title });
        }
    };

    return (
        <div
            className={`notes-app ${sidebarExpanded && !mobile ? '' : 'notes-app--rail'} ${mobile ? 'notes-app--mobile' : ''} ${mobile && sheetOpen ? 'notes-app--sheet' : ''} ${hidden ? 'notes-app--hidden' : ''} ${voice.status === 'listening' || voice.status === 'typing' ? 'notes-app--voice' : ''} ${
                held.startsWith('ctrl') ? 'notes-app--ctrl' : ''
            } ${store.lightMode ? 'light-mode' : ''}`}
            style={{ '--block-gap': `${store.blockGap ?? DEFAULT_BLOCK_GAP}px` } as React.CSSProperties}
            inert={store.outOfSync}
        >
            <Sidebar
                notes={store.notes}
                trashedNotes={store.trashedNotes}
                trashedFolders={store.trashedFolders}
                archivedNotes={store.archivedNotes}
                archivedFolders={store.archivedFolders}
                folders={store.folders}
                activeNoteId={store.activeNoteId}
                expanded={sidebarExpanded}
                mobile={mobile}
                confirmDeletions={store.confirmDeletions}
                dirtyNoteIds={store.dirtyNoteIds}
                syncStatus={store.syncStatus}
                unsavedCount={store.unsavedCount}
                use24HourTime={store.use24HourTime}
                rememberFolderStates={!!store.rememberFolderStates}
                onToggle={toggleSidebar}
                onSave={handleSave}
                onNoteSelect={(noteId) => {
                    setShowSettings(false);
                    store.setActiveNote(noteId);
                    closeSheet();
                }}
                onCreateNote={(folderId) => {
                    setShowSettings(false);
                    store.createNewNote(folderId);
                    closeSheet();
                }}
                onCreateTemplate={handleCreateTemplate}
                onCreateFromTemplate={handleCreateFromTemplate}
                onSetTemplate={store.setNoteTemplate}
                onDuplicateNote={store.duplicateNote}
                onDeleteNote={store.trashNote}
                onRestoreNote={store.restoreNote}
                onArchiveNote={store.archiveNote}
                onRestoreArchivedNote={store.restoreArchivedNote}
                onArchiveFolder={store.archiveFolder}
                onRestoreArchivedFolder={store.restoreArchivedFolder}
                onDeleteNotePermanently={store.deleteNotePermanently}
                onEmptyTrash={store.emptyTrash}
                onMoveNote={store.moveNote}
                onCreateFolder={store.createNewFolder}
                onUpdateFolder={store.updateFolder}
                onDeleteFolder={store.deleteFolder}
                onRestoreFolder={store.restoreFolder}
                onDeleteFolderPermanently={store.deleteFolderPermanently}
                settingsOpen={showSettings}
                onOpenSettings={() => {
                    setShowSettings((open) => !open);
                    closeSheet();
                }}
                onOpenQuickAccess={mobile ? undefined : () => setQuickOpen(true)}
                request={sidebarRequest}
                onCloseSettings={() => setShowSettings(false)}
                onSetPin={store.setNotePin}
                onToggleLock={handleToggleLock}
                locksOpen={store.unlocked}
                onOrderNotes={store.orderNotes}
            />

            <main>
                {showSettings ? (
                    <SettingsView
                        lightMode={store.lightMode}
                        accentColor={store.accentColor}
                        listOptions={store.listOptions}
                        editorWidth={store.editorWidth}
                        confirmDeletions={store.confirmDeletions}
                        showBlockBorders={store.showBlockBorders}
                        use24HourTime={store.use24HourTime}
                        palette={store.palette}
                        onToggleLightMode={store.toggleLightMode}
                        hideSidebar={hideSidebar}
                        onHideSidebarChange={store.setHideSidebar}
                        onResetSettings={store.resetSettings}
                        rememberFolderStates={!!store.rememberFolderStates}
                        onRememberFolderStatesChange={store.setRememberFolderStates}
                        blockWhenOutOfSync={store.blockWhenOutOfSync !== false}
                        onBlockWhenOutOfSyncChange={store.setBlockWhenOutOfSync}
                        onAccentColorChange={store.setAccentColor}
                        onListOptionsChange={store.setListOptions}
                        anchorStyle={store.anchorStyle}
                        onAnchorStyleChange={store.setAnchorStyle}
                        onEditorWidthChange={store.setEditorWidth}
                        blockGap={store.blockGap ?? DEFAULT_BLOCK_GAP}
                        onBlockGapChange={store.setBlockGap}
                        onConfirmDeletionsChange={store.setConfirmDeletions}
                        onShowBlockBordersChange={store.setShowBlockBorders}
                        onUse24HourTimeChange={store.setUse24HourTime}
                        hasPassword={store.hasPassword}
                        locksOpen={store.unlocked}
                        onSetPassword={() => setPasswordMode(store.hasPassword ? 'change' : 'create')}
                        onLockAll={store.lockAll}
                        onClearAllHistory={store.clearAllHistory}
                        onTogglePaletteEntry={store.togglePaletteEntry}
                        onAddPaletteEntry={store.addCustomPaletteEntry}
                        onRemovePaletteEntry={store.removeCustomPaletteEntry}
                        onExportText={store.exportAsText}
                        onExportJson={store.exportAsJson}
                        onExportSettings={store.exportSettings}
                        onExportHistory={store.exportHistory}
                        onImportNotes={store.importNotes}
                        onImportSettings={store.importSettings}
                        onImportHistory={store.importHistory}
                        onCreateRandomNote={store.createRandomNote}
                        onCreateRandomFolder={store.createRandomFolder}
                        onRandomizeDates={store.randomizeNoteDates}
                        onExportBackup={store.exportBackup}
                        onImportBackup={store.importBackup}
                        onRestoreTutorial={() => {
                            store.restoreTutorialNote();
                            setShowSettings(false);
                            toast.success('Tutorial note restored');
                        }}
                        onClearAllData={store.clearAllData}
                        onClose={() => setShowSettings(false)}
                        toast={toast}
                    />
                ) : store.activeNote && isLocked(store.activeNote) && !store.unlocked ? (
                    <LockedNote
                        key={store.activeNote.id}
                        hasPassword={store.hasPassword}
                        onSync={handleSave}
                        onUnlock={store.unlock}
                    />
                ) : store.activeNote ? (
                    <NoteEditor
                        note={store.activeNote}
                        folders={store.folders}
                        anchorNotes={store.notes.filter((note) => note.isAnchor && !note.isTemplate)}
                        anchorUsage={store.anchorUsageCount(store.activeNote.id)}
                        formatMode={store.formatMode}
                        selectedColor={store.selectedColor}
                        palette={store.palette}
                        selectedSize={store.selectedSize}
                        selectedAnchorId={store.selectedAnchorId}
                        formatPicks={store.formatPicks}
                        editorWidth={store.editorWidth}
                        historyCount={store.historyCount}
                        redoCount={store.redoCount}
                        canUndo={store.canUndo}
                        canRedo={store.canRedo}
                        confirmDeletions={store.confirmDeletions}
                        showBlockBorders={store.showBlockBorders}
                        use24HourTime={store.use24HourTime}
                        blockPresets={store.blockPresets}
                        locksOpen={store.unlocked}
                        onLockAll={store.lockAll}
                        onLockNote={() => handleToggleLock(store.activeNote!.id)}
                        onCreateFromTemplate={() => handleCreateFromTemplate(store.activeNote!.id)}
                        workspaceOpen={workspaceOpen}
                        onWorkspaceToggle={toggleWorkspace}
                        trashOpen={trashOpen}
                        onTrashToggle={toggleTrash}
                        conflict={store.conflicts[store.activeNote!.id]}
                        onResolveConflict={(keepOther) => store.resolveConflict(store.activeNote!.id, keepOther)}
                        onRestoreTrashedBlock={(blockId) => store.activeNoteId && store.restoreTrashedBlock(store.activeNoteId, blockId)}
                        onDeleteTrashedBlock={(blockId) => store.activeNoteId && store.deleteTrashedBlock(store.activeNoteId, blockId)}
                        onBlockToWorkspace={handleBlockToWorkspace}
                        onWorkspaceReorder={handleWorkspaceReorder}
                        onBlockFromWorkspace={handleBlockFromWorkspace}
                        onWorkspaceAdd={handleWorkspaceAdd}
                        onTitleChange={handleTitleChange}
                        onToggleAnchor={handleToggleAnchor}
                        onAnchorChange={store.setSelectedAnchor}
                        onOpenNote={(noteId) =>
                            store.notes.some((note) => note.id === noteId) && store.setActiveNote(noteId)
                        }
                        onWordFormatChange={handleWordFormatChange}
                        onWordsChange={handleWordsChange}
                        listOptions={store.listOptions}
                        onBlockDataChange={handleBlockDataChange}
                        onBlockInsert={handleBlockInsert}
                        onMoveSelection={handleMoveSelection}
                        onBlockStyleChange={handleBlockStyleChange}
                        onBlockDelete={handleBlockDelete}
                        onBlockAdd={handleBlockAdd}
                        onBlockAddBefore={handleBlockAddBefore}
                        onBlockDuplicate={handleBlockDuplicate}
                        onBlockCopy={handleBlockCopy}
                        onBlockPaste={handleBlockPaste}
                        onBlockPasteAt={handleBlockPasteAt}
                        canPasteBlock={store.hasCopiedBlock}
                        focusBlockId={store.focusBlockId}
                        onFocusHandled={() => store.setFocusBlockId(null)}
                        onBlockAddWithPreset={handleBlockAddWithPreset}
                        onBlockReorder={handleBlockReorder}
                        onFormatModeChange={store.setFormatMode}
                        onColorChange={store.setSelectedColor}
                        onSizeChange={store.setSelectedSize}
                        onClearFormatMode={() => store.setFormatMode(null)}
                        onUndo={store.undo}
                        onRedo={store.redo}
                        getHistory={store.getActiveNoteHistory}
                        onClearHistory={store.clearActiveNoteHistory}
                        onAddBlockPreset={store.addBlockPreset}
                        onRemoveBlockPreset={store.removeBlockPreset}
                        onUpdateBlockPreset={store.updateBlockPreset}
                    />
                ) : (
                    <div id='notes-empty'>
                        <div id='notes-empty-icon'>
                            <NoteIcon />
                        </div>
                        <h2>No note selected</h2>
                        <p>Select a note from the sidebar or create a new one</p>
                        <button onClick={() => store.createNewNote()}>Create New Note</button>
                    </div>
                )}
            </main>

            <QuickAccess
                open={quickOpen}
                templates={store.notes.filter((n) => n.isTemplate)}
                lightMode={store.lightMode}
                voiceOn={voiceOn}
                hasNote={!!store.activeNote && !showSettings && (!isLocked(store.activeNote) || store.unlocked)}
                onClose={() => setQuickOpen(false)}
                onNewNote={() => {
                    setShowSettings(false);
                    store.createNewNote();
                }}
                onNewFromTemplate={handleCreateFromTemplate}
                onSave={handleSave}
                onOpenSettings={() => setShowSettings(true)}
                onToggleLightMode={store.toggleLightMode}
                onToggleVoice={voice.toggle}
                onInsertDate={() => insertText(todayText())}
                onInsertTime={() => insertText(nowTimeText(store.use24HourTime))}
                onNewBlock={() => handleBlockAdd()}
                onAddComponent={(kind) => handleBlockInsert(kind)}
            />

            <VoiceOverlay voice={voice} />

            {mobile && !quickOpen && !sheetOpen && (
                <button type='button' className='quick-tab' aria-label='Quick access' onClick={() => setQuickOpen(true)}>
                    <QuickAccessIcon />
                </button>
            )}

            <PasswordModal mode={passwordMode} onSubmit={handlePassword} onClose={closePassword} />

            <ModeCursor formatMode={store.formatMode} selectedColor={store.selectedColor} />

            <TeaToastContainer toasts={toast.toasts} onRemove={toast.removeToast} position={toast.position} />

            {store.outOfSync && (
                <div className='sync-block' role='status' aria-live='polite'>
                    <div className='sync-block__label'>
                        <span className='sync-block__dot' />
                        Syncing
                    </div>
                </div>
            )}
        </div>
    );
};

/**
 * Root component. Loads the persisted data from IndexedDB first and renders
 * nothing until it is available, then mounts the actual app.
 */
const NotesApp: React.FC = () => {
    const [persisted, setPersisted] = useState<iPersisted | null>(null);

    useEffect(() => {
        loadPersisted().then(setPersisted);
    }, []);

    return persisted ? <NotesAppContent persisted={persisted} /> : null;
};

export default NotesApp;
