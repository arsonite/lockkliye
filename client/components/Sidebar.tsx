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
import { useState, useRef, useEffect } from 'react';

// TeaType
import {
    BookmarkIcon,
    ChevronIcon,
    DuplicateIcon,
    ArchiveIcon,
    FolderIcon,
    LockIcon,
    TimerIcon,
    NoteIcon,
    PencilIcon,
    PinIcon,
    PlusIcon,
    SettingsIcon,
    QuickAccessIcon,
    TemplateIcon,
    TransferIcon,
    TrashIcon,
    UndoIcon,
    UnlockIcon,
    XIcon,
} from '@teatype/icons';
import { TeaButton, TeaModal, TeaSidebar } from '@teatype/components';

// Utility
import { descendantIds, folderPath } from '@/tools/folderTree';
import { isLocked } from '@/tools/lock';
import { hasRunningTimer, useNow } from '@/tools/timers';
import { TRASH_DAYS, daysLeft } from '@/tools/trash';
import { DEFAULT_SORT, SORT_MODES, arrangeNotes } from '@/tools/sorting';

// Hooks
import useHeldModifiers from '@/hooks/useHeldModifiers';
import useLongPress from '@/hooks/useLongPress';
import { shortcutBase, shortcutKey, shortcutText } from '@/tools/shortcuts';

// Types
import { contentText } from '@/types';
import type { iFolder, iNote, tPin, tSortMode } from '@/types';
import type { tSyncStatus } from '@/sync/useSync';

const ROOT_SORT_KEY = 'lockkliye-root-sort';

interface iSidebarProps {
    notes: iNote[];
    trashedNotes: iNote[]; // Deleted notes, kept for a while
    trashedFolders: iFolder[]; // The same for folders, the notes in them are restored with them
    archivedNotes: iNote[]; // Archived notes, kept without a time limit
    archivedFolders: iFolder[]; // The same for folders, the notes in them are restored with them
    folders: iFolder[];
    activeNoteId: string | null;
    expanded: boolean;
    mobile: boolean;
    confirmDeletions: boolean;
    dirtyNoteIds: Set<string>;
    syncStatus: tSyncStatus;
    settingsOpen: boolean;
    unsavedCount: number;
    use24HourTime: boolean;

    onToggle: () => void;
    onSave: () => void;
    onNoteSelect: (noteId: string) => void;
    onCreateNote: (folderId?: string | null) => void;
    onCreateTemplate: (folderId?: string | null) => void;
    onCreateFromTemplate: (templateId: string, folderId?: string | null) => void;
    onSetTemplate: (noteId: string, isTemplate: boolean) => void;
    onDuplicateNote: (noteId: string) => void;
    onDeleteNote: (noteId: string) => void; // Moves the note to the trash
    onRestoreNote: (noteId: string) => void;
    onArchiveNote: (noteId: string) => void;
    onRestoreArchivedNote: (noteId: string) => void;
    onArchiveFolder: (folderId: string) => void;
    onRestoreArchivedFolder: (folderId: string) => void;
    onDeleteNotePermanently: (noteId: string) => void;
    onEmptyTrash: () => void;
    onMoveNote: (noteId: string, folderId: string | null) => void;
    onCreateFolder: (name: string, parentId: string | null, isTemplate?: boolean) => void;
    onUpdateFolder: (folderId: string, updates: Partial<iFolder>) => void;
    onDeleteFolder: (folderId: string) => void; // Moves the folder to the trash
    onRestoreFolder: (folderId: string) => void;
    onDeleteFolderPermanently: (folderId: string) => void;
    onOpenSettings: () => void;
    onOpenQuickAccess?: () => void;
    request?: iSidebarRequest | null;
    rememberFolderStates: boolean; // Folders stay open or closed (saved with the folder), otherwise only until a reload
    onCloseSettings: () => void;
    onSetPin: (noteId: string, pin: tPin | undefined) => void;
    onToggleLock: (noteId: string) => void;
    locksOpen: boolean; // Locked notes are readable right now
    onOrderNotes: (folderId: string | null, ids: string[]) => void; // The order the notes were dragged into
}

// What is being dragged from the list, notes and folders can both be dropped on a folder
interface iDragged {
    type: 'note' | 'folder';
    id: string;
}

// The folder dialog creates a folder or edits an existing one
interface iFolderForm {
    id: string | null;
    name: string;
    parentId: string | null;
}

// Notes and the templates new notes are made from are listed apart
type tSpace = 'notes' | 'templates' | 'trash' | 'archive';

// Something the sidebar is told to do from outside (the voice mode), the nonce makes the same request count again
interface iSidebarRequest {
    nonce: number;
    space?: tSpace;
    folderId?: string;
    open?: boolean;
}

// An entry of the right-click menu
interface iMenuItem {
    label: string;
    icon: React.ReactNode;
    danger?: boolean;

    onClick: () => void;
}

const byName = (a: iFolder, b: iFolder) => a.name.localeCompare(b.name);

export const Sidebar = ({
    notes: allNotes,
    trashedNotes,
    trashedFolders,
    archivedNotes,
    archivedFolders,
    folders: allFolders,
    activeNoteId,
    expanded,
    mobile,
    confirmDeletions,
    dirtyNoteIds,
    syncStatus,
    settingsOpen,
    unsavedCount,
    use24HourTime,

    onToggle,
    onSave,
    onNoteSelect,
    onCreateNote,
    onCreateTemplate,
    onCreateFromTemplate,
    onSetTemplate,
    onDuplicateNote,
    onDeleteNote,
    onRestoreNote,
    onArchiveNote,
    onRestoreArchivedNote,
    onArchiveFolder,
    onRestoreArchivedFolder,
    onDeleteNotePermanently,
    onEmptyTrash,
    onMoveNote,
    onCreateFolder,
    onUpdateFolder,
    onDeleteFolder,
    onRestoreFolder,
    onDeleteFolderPermanently,
    onOpenSettings,
    onOpenQuickAccess,
    request,
    rememberFolderStates,
    onCloseSettings,
    onSetPin,
    onToggleLock,
    locksOpen,
    onOrderNotes,
}: iSidebarProps) => {
    const notes = allNotes.filter((note) => !note.isTemplate);
    const now = useNow(allNotes.some((note) => hasRunningTimer(note, Date.now())));
    const templates = arrangeNotes(allNotes.filter((note) => note.isTemplate), 'title');
    const activeNote = allNotes.find((note) => note.id === activeNoteId);
    const [space, setSpace] = useState<tSpace>(activeNote?.isTemplate ? 'templates' : 'notes');
    // Each space has folders of its own, a note folder never holds a template and the other way round
    const folders = space === 'trash' || space === 'archive' ? [] : allFolders.filter((folder) => !!folder.isTemplate === (space === 'templates'));
    const listed = space === 'templates' ? templates : notes;
    // The template a new note is made from is chosen in a dialog, the new note goes in this folder
    const [templateFolder, setTemplateFolder] = useState<{ folderId: string | null } | null>(null);
    // The trashed note that is deleted for good once confirmed, or all of them
    const [deleteNoteId, setDeleteNoteId] = useState<string | null>(null);
    const [emptyTrashOpen, setEmptyTrashOpen] = useState(false);
    const [deleteTrashedFolderId, setDeleteTrashedFolderId] = useState<string | null>(null);
    const [folderForm, setFolderForm] = useState<iFolderForm | null>(null);
    const [moveNoteId, setMoveNoteId] = useState<string | null>(null);
    const [moveTarget, setMoveTarget] = useState('');
    const [query, setQuery] = useState('');
    // The order of the notes at the top level, the one of a folder belongs to the folder
    const [rootSort, setRootSort] = useState<tSortMode>(() => {
        const saved = localStorage.getItem(ROOT_SORT_KEY);
        return SORT_MODES.some((mode) => mode.id === saved) ? (saved as tSortMode) : DEFAULT_SORT;
    });
    // The folder whose order is being chosen, 'root' for the top level
    const [sortTarget, setSortTarget] = useState<string | null>(null);
    const heldModifiers = useHeldModifiers();
    const [dropTarget, setDropTarget] = useState<string | null>(null);
    const [contextMenu, setContextMenu] = useState<{ x: number; y: number; items: iMenuItem[] } | null>(null);
    const dragged = useRef<iDragged | null>(null);

    // Opening a note or a template shows the space it is in, also when it was converted
    const activeIsTemplate = activeNote ? !!activeNote.isTemplate : null;
    useEffect(() => {
        if (activeIsTemplate !== null) setSpace(activeIsTemplate ? 'templates' : 'notes');
    }, [activeNoteId, activeIsTemplate]);

    // The right-click menu closes on any other click, on Escape, and when the list scrolls or the window changes
    useEffect(() => {
        if (!contextMenu) {
            return;
        }
        const close = () => setContextMenu(null);
        // Pointer, not mouse: a touch screen sends mouse events after the touch that opened the menu ended
        const onPointerDown = (event: PointerEvent) => {
            if (!(event.target as HTMLElement).closest('.sidebar-menu')) {
                close();
            }
        };
        const onKeyDown = (event: KeyboardEvent) => event.key === 'Escape' && close();
        document.addEventListener('pointerdown', onPointerDown);
        document.addEventListener('keydown', onKeyDown);
        window.addEventListener('resize', close);
        window.addEventListener('blur', close);
        document.addEventListener('scroll', close, true);
        return () => {
            document.removeEventListener('pointerdown', onPointerDown);
            document.removeEventListener('keydown', onKeyDown);
            window.removeEventListener('resize', close);
            window.removeEventListener('blur', close);
            document.removeEventListener('scroll', close, true);
        };
    }, [contextMenu]);

    const formatDate = (timestamp: number) => {
        const date = new Date(timestamp);
        const now = new Date();
        const diff = now.getTime() - date.getTime();
        const days = Math.floor(diff / (1000 * 60 * 60 * 24));

        if (days === 0) {
            return date.toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
                hourCycle: use24HourTime ? 'h23' : 'h12',
            });
        } else if (days === 1) {
            return 'Yesterday';
        } else if (days < 7) {
            return date.toLocaleDateString([], { weekday: 'short' });
        } else {
            return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
        }
    };

    const getNotePreview = (note: iNote): string => {
        if (isLocked(note) && !locksOpen) return 'Locked';
        const words = note.blocks.flatMap((block) => contentText(block).split(/\s+/)).filter(Boolean);
        return words.slice(0, 10).join(' ') || 'No content';
    };

    // Check if note is empty
    const isNoteEmpty = (note: iNote): boolean => {
        return (
            (!isLocked(note) || locksOpen) &&
            (note.blocks.length === 0 || (note.blocks.length === 1 && !contentText(note.blocks[0]).trim() && !['separator', 'timer'].includes(note.blocks[0].kind ?? '')))
        );
    };

    // Folders and notes by the folder they sit in, a missing or unknown parent counts as the top level
    const folderIds = new Set(folders.map((folder) => folder.id));
    const parentOf = (folder: iFolder) => (folder.parentId && folderIds.has(folder.parentId) ? folder.parentId : null);
    const foldersIn = (parentId: string | null) => folders.filter((f) => parentOf(f) === parentId).sort(byName);
    const folderOfNote = (note: iNote) => (note.folderId && folderIds.has(note.folderId) ? note.folderId : null);
    const sortModeOf = (folderId: string | null): tSortMode =>
        folderId ? (folders.find((f) => f.id === folderId)?.sort ?? DEFAULT_SORT) : rootSort;
    // The pinned ones of a folder come first, the notes that are pinned globally are listed at the top of the sidebar
    const notesIn = (folderId: string | null) =>
        arrangeNotes(listed.filter((n) => n.pinned !== 'global' && folderOfNote(n) === folderId), sortModeOf(folderId));
    const pinnedNotes = arrangeNotes(notes.filter((n) => n.pinned === 'global'), rootSort);
    const countNotes = (folderId: string) => {
        const inside = descendantIds(folders, folderId).add(folderId);
        return listed.filter((n) => n.folderId && inside.has(n.folderId)).length;
    };

    // Folders to choose from, "Work / Projects" instead of indentation, without the ones a folder cannot move into
    const folderOptions = (exclude?: string | null) => {
        const blocked = exclude ? descendantIds(folders, exclude).add(exclude) : new Set<string>();
        return folders
            .filter((folder) => !blocked.has(folder.id))
            .map((folder) => ({ id: folder.id, label: folderPath(folders, folder.id) }))
            .sort((a, b) => a.label.localeCompare(b.label));
    };

    // Whether a folder is open is kept with the folder, so it is synced and every browser shows the same
    // Not remembered, the state of a folder is only kept here and starts closed
    const [sessionCollapsed, setSessionCollapsed] = useState<Record<string, boolean>>({});
    const isCollapsed = (folderId: string) =>
        rememberFolderStates
            ? !!allFolders.find((folder) => folder.id === folderId)?.collapsed
            : sessionCollapsed[folderId] ?? true;
    const setCollapsed = (folderId: string, collapsed: boolean) =>
        rememberFolderStates
            ? onUpdateFolder(folderId, { collapsed })
            : setSessionCollapsed((current) => ({ ...current, [folderId]: collapsed }));
    const toggleCollapsed = (folderId: string) => setCollapsed(folderId, !isCollapsed(folderId));
    const openFolder = (folderId: string) => {
        if (isCollapsed(folderId)) setCollapsed(folderId, false);
    };

    // A request from outside: another list, or a folder opened (with the folders around it) or closed
    useEffect(() => {
        if (!request) return;
        if (request.space) {
            setSpace(request.space);
            if (settingsOpen) onCloseSettings();
            return;
        }
        const folder = allFolders.find((candidate) => candidate.id === request.folderId);
        if (!folder) return;
        setSpace(folder.isTemplate ? 'templates' : 'notes');
        if (settingsOpen) onCloseSettings();
        if (request.open === false) {
            setCollapsed(folder.id, true);
            return;
        }
        for (let parent = allFolders.find((candidate) => candidate.id === folder.parentId); parent; parent = allFolders.find((candidate) => candidate.id === parent?.parentId)) {
            setCollapsed(parent.id, false);
        }
        setCollapsed(folder.id, false);
        setTimeout(() => document.querySelector(`[data-folder-id="${folder.id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 120);
    }, [request?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps

    const submitFolderForm = () => {
        if (!folderForm || !folderForm.name.trim()) {
            return;
        }
        const name = folderForm.name.trim();
        if (folderForm.id) {
            onUpdateFolder(folderForm.id, { name, parentId: folderForm.parentId });
        } else {
            onCreateFolder(name, folderForm.parentId, space === 'templates');
            // Show the new folder, its parent may be closed
            if (folderForm.parentId) openFolder(folderForm.parentId);
        }
        setFolderForm(null);
    };

    const openMenu = (event: React.MouseEvent, items: iMenuItem[]) => {
        event.preventDefault();
        event.stopPropagation();
        setContextMenu({ x: event.clientX, y: event.clientY, items });
    };

    // No right-click on a touch screen: holding a row (or the empty list) opens the same menu
    const longPress = useLongPress(({ x, y }) => {
        const row = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-note-id], [data-folder-id], [data-trash-folder-id]');
        const note = allNotes.find((candidate) => candidate.id === row?.dataset.noteId);
        const trashed = trashedNotes.find((candidate) => candidate.id === row?.dataset.noteId);
        const archived = archivedNotes.find((candidate) => candidate.id === row?.dataset.noteId);
        const archivedFolder = archivedFolders.find((candidate) => candidate.id === row?.dataset.trashFolderId);
        const folder = folders.find((candidate) => candidate.id === row?.dataset.folderId);
        const trashedFolder = trashedFolders.find((candidate) => candidate.id === row?.dataset.trashFolderId);
        setContextMenu({
            x,
            y,
            items: note
                ? noteMenu(note)
                : trashed
                  ? trashMenu(trashed)
                  : archived
                    ? archiveMenu(archived)
                    : archivedFolder
                      ? archiveFolderMenu(archivedFolder)
                      : trashedFolder
                    ? trashFolderMenu(trashedFolder)
                    : folder
                      ? folderMenu(folder)
                      : listMenu(),
        });
    });

    const fromTemplateItem = (folderId: string | null): iMenuItem[] =>
        templates.length > 0
            ? [{ label: 'New note from template…', icon: <TemplateIcon />, onClick: () => setTemplateFolder({ folderId }) }]
            : [];

    const folderMenu = (folder: iFolder): iMenuItem[] => [
        {
            label: space === 'templates' ? 'New template here' : 'New note here',
            icon: <PlusIcon />,
            onClick: () => {
                if (space === 'templates') {
                    onCreateTemplate(folder.id);
                } else {
                    onCreateNote(folder.id);
                }
                openFolder(folder.id);
            },
        },
        ...(space === 'templates' ? [] : fromTemplateItem(folder.id)),
        {
            label: 'New subfolder',
            icon: <FolderIcon />,
            onClick: () => setFolderForm({ id: null, name: '', parentId: folder.id }),
        },
        {
            label: 'Edit folder',
            icon: <PencilIcon />,
            onClick: () =>
                setFolderForm({ id: folder.id, name: folder.name, parentId: parentOf(folder) }),
        },
        { label: space === 'templates' ? 'Sort templates…' : 'Sort notes…', icon: <TransferIcon />, onClick: () => setSortTarget(folder.id) },
        { label: 'Archive folder', icon: <ArchiveIcon />, onClick: () => onArchiveFolder(folder.id) },
        { label: 'Delete folder', icon: <TrashIcon />, danger: true, onClick: () => handleFolderDelete(folder) },
    ];

    const lockItem = (note: iNote): iMenuItem => ({
        label: isLocked(note) ? 'Remove lock' : 'Lock note',
        icon: isLocked(note) ? <UnlockIcon /> : <LockIcon />,
        onClick: () => onToggleLock(note.id),
    });

    const duplicateItem = (note: iNote): iMenuItem => ({
        label: note.isTemplate ? 'Duplicate template' : 'Duplicate note',
        icon: <DuplicateIcon />,
        onClick: () => onDuplicateNote(note.id),
    });

    const moveItem = (note: iNote): iMenuItem[] =>
        folders.length > 0
            ? [
                  {
                      label: 'Move to folder',
                      icon: <FolderIcon />,
                      onClick: () => {
                          setMoveNoteId(note.id);
                          setMoveTarget(note.folderId ?? '');
                      },
                  },
              ]
            : [];

    const orderItems = (note: iNote): iMenuItem[] => {
        const group = orderGroup(note);
        const index = group.findIndex((n) => n.id === note.id);
        return [
            ...(index > 0
                ? [
                      {
                          label: 'Move up',
                          icon: (
                              <span style={{ display: 'inline-flex', transform: 'rotate(-90deg)' }}>
                                  <ChevronIcon />
                              </span>
                          ),
                          onClick: () => moveNoteBy(note, -1),
                      },
                  ]
                : []),
            ...(index >= 0 && index < group.length - 1
                ? [
                      {
                          label: 'Move down',
                          icon: (
                              <span style={{ display: 'inline-flex', transform: 'rotate(90deg)' }}>
                                  <ChevronIcon />
                              </span>
                          ),
                          onClick: () => moveNoteBy(note, 1),
                      },
                  ]
                : []),
        ];
    };

    const noteMenu = (note: iNote): iMenuItem[] =>
        note.isTemplate
            ? [
                  {
                      label: 'New note from template',
                      icon: <PlusIcon />,
                      onClick: () => onCreateFromTemplate(note.id, null),
                  },
                  duplicateItem(note),
                  ...moveItem(note),
                  { label: 'Convert to note', icon: <NoteIcon />, onClick: () => onSetTemplate(note.id, false) },
                  { label: 'Archive template', icon: <ArchiveIcon />, onClick: () => onArchiveNote(note.id) },
                  { label: 'Delete template', icon: <TrashIcon />, danger: true, onClick: () => handleNoteDelete(note) },
              ]
            : [
                  ...orderItems(note),
                  duplicateItem(note),
                  ...moveItem(note),
                  ...(note.pinned === 'folder'
                      ? []
                      : [{ label: 'Pin in folder', icon: <PinIcon />, onClick: () => onSetPin(note.id, 'folder') }]),
                  ...(note.pinned === 'global'
                      ? []
                      : [{ label: 'Pin globally', icon: <PinIcon />, onClick: () => onSetPin(note.id, 'global') }]),
                  ...(note.pinned ? [{ label: 'Unpin', icon: <XIcon />, onClick: () => onSetPin(note.id, undefined) }] : []),
                  lockItem(note),
                  { label: 'Convert to template', icon: <TemplateIcon />, onClick: () => onSetTemplate(note.id, true) },
                  { label: 'Archive note', icon: <ArchiveIcon />, onClick: () => onArchiveNote(note.id) },
                  { label: 'Delete note', icon: <TrashIcon />, danger: true, onClick: () => handleNoteDelete(note) },
              ];

    // The free space of the list
    const listMenu = (): iMenuItem[] =>
        space === 'archive'
            ? []
            : space === 'trash'
            ? trashedNotes.length > 0
                ? [{ label: 'Empty trash', icon: <TrashIcon />, danger: true, onClick: () => handleEmptyTrash() }]
                : []
            : space === 'templates'
            ? [
                  { label: 'New template', icon: <PlusIcon />, onClick: () => onCreateTemplate(null) },
                  { label: 'New folder', icon: <FolderIcon />, onClick: () => setFolderForm({ id: null, name: '', parentId: null }) },
                  { label: 'Sort templates…', icon: <TransferIcon />, onClick: () => setSortTarget('root') },
              ]
            : [
                  { label: 'New note', icon: <PlusIcon />, onClick: () => onCreateNote(null) },
                  ...fromTemplateItem(null),
                  { label: 'New folder', icon: <FolderIcon />, onClick: () => setFolderForm({ id: null, name: '', parentId: null }) },
                  { label: 'Sort notes…', icon: <TransferIcon />, onClick: () => setSortTarget('root') },
              ];

    const chooseSort = (mode: tSortMode) => {
        if (sortTarget === 'root') {
            setRootSort(mode);
            localStorage.setItem(ROOT_SORT_KEY, mode);
        } else if (sortTarget) {
            onUpdateFolder(sortTarget, { sort: mode });
        }
        setSortTarget(null);
    };

    // A deleted folder can be restored too, only what is deleted from the trash asks first
    const handleFolderDelete = (folder: iFolder) => onDeleteFolder(folder.id);

    // A deleted note can be restored, only what is deleted from the trash asks first
    const handleNoteDelete = (note: iNote) => onDeleteNote(note.id);

    const handlePermanentDelete = (note: iNote) => {
        if (confirmDeletions && !isNoteEmpty(note)) {
            setDeleteNoteId(note.id);
        } else {
            onDeleteNotePermanently(note.id);
        }
    };

    const handlePermanentFolderDelete = (folder: iFolder) =>
        confirmDeletions ? setDeleteTrashedFolderId(folder.id) : onDeleteFolderPermanently(folder.id);

    const handleEmptyTrash = () => (confirmDeletions ? setEmptyTrashOpen(true) : onEmptyTrash());

    const trashFolderMenu = (folder: iFolder): iMenuItem[] => [
        { label: 'Restore', icon: <UndoIcon />, onClick: () => onRestoreFolder(folder.id) },
        { label: 'Delete permanently', icon: <TrashIcon />, danger: true, onClick: () => handlePermanentFolderDelete(folder) },
    ];

    // What is deleted from the archive goes to the trash first
    const archiveFolderMenu = (folder: iFolder): iMenuItem[] => [
        { label: 'Restore', icon: <UndoIcon />, onClick: () => onRestoreArchivedFolder(folder.id) },
        { label: 'Delete', icon: <TrashIcon />, danger: true, onClick: () => handleFolderDelete(folder) },
    ];

    const archiveMenu = (note: iNote): iMenuItem[] => [
        { label: 'Restore', icon: <UndoIcon />, onClick: () => onRestoreArchivedNote(note.id) },
        { label: 'Delete', icon: <TrashIcon />, danger: true, onClick: () => handleNoteDelete(note) },
    ];

    const trashMenu = (note: iNote): iMenuItem[] => [
        { label: 'Restore', icon: <UndoIcon />, onClick: () => onRestoreNote(note.id) },
        { label: 'Delete permanently', icon: <TrashIcon />, danger: true, onClick: () => handlePermanentDelete(note) },
    ];

    // Drag and drop: a note or folder dropped on a folder goes into it, dropped on the free space it goes to the top level
    const startDrag = (event: React.DragEvent, item: iDragged) => {
        dragged.current = item;
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', item.id);
        event.stopPropagation();
    };

    const dropOn = (event: React.DragEvent, folderId: string | null) => {
        event.preventDefault();
        event.stopPropagation();
        setDropTarget(null);
        const item = dragged.current;
        dragged.current = null;
        if (!item) {
            return;
        }
        if (item.type === 'note') {
            onMoveNote(item.id, folderId);
        } else if (item.id !== folderId) {
            onUpdateFolder(item.id, { parentId: folderId });
        }
    };

    // The notes that are ordered among each other: the globally pinned ones at the top of the sidebar, and the pinned and the
    // other notes of a folder each. A note can only take a place in its own group, the lists show the pinned ones first
    const orderGroup = (note: iNote): iNote[] => {
        if (note.pinned === 'global') return pinnedNotes;
        return notesIn(folderOfNote(note)).filter((n) => !!n.pinned === !!note.pinned);
    };

    const placeNote = (note: iNote, sequence: string[]) => {
        const containerId = note.pinned === 'global' ? null : folderOfNote(note);
        onOrderNotes(containerId, sequence);
        if (containerId === null) {
            setRootSort('manual');
            localStorage.setItem(ROOT_SORT_KEY, 'manual');
        }
    };

    // A note dropped on another note takes the place before it, the folder then keeps the order that was dragged
    const dropBefore = (event: React.DragEvent, target: iNote) => {
        event.preventDefault();
        event.stopPropagation();
        setDropTarget(null);
        const item = dragged.current;
        dragged.current = null;
        const moving = item?.type === 'note' ? listed.find((note) => note.id === item.id) : undefined;
        if (!moving || moving.id === target.id) {
            return;
        }
        const global = target.pinned === 'global';
        if (global !== (moving.pinned === 'global')) {
            return;
        }
        const containerId = global ? null : folderOfNote(target);
        if (!global && folderOfNote(moving) !== containerId) {
            onMoveNote(moving.id, containerId);
        }
        const sequence = orderGroup(target)
            .filter((note) => note.id !== moving.id)
            .map((note) => note.id);
        sequence.splice(sequence.indexOf(target.id), 0, moving.id);
        placeNote(target, sequence);
    };

    // A note one place up or down in its list, for where it cannot be dragged
    const moveNoteBy = (note: iNote, step: -1 | 1) => {
        const sequence = orderGroup(note).map((n) => n.id);
        const from = sequence.indexOf(note.id);
        const to = from + step;
        if (from < 0 || to < 0 || to >= sequence.length) return;
        sequence.splice(to, 0, sequence.splice(from, 1)[0]);
        placeNote(note, sequence);
    };

    // A note is dropped before another one unless that is in the other list of pinned notes
    const canDropBefore = (target: iNote): boolean => {
        const item = dragged.current;
        if (item?.type !== 'note' || item.id === target.id) return false;
        const moving = listed.find((note) => note.id === item.id);
        return !!moving && (moving.pinned === 'global') === (target.pinned === 'global');
    };

    const dragOver = (event: React.DragEvent, target: string) => {
        if (!dragged.current) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        setDropTarget(target);
    };

    // Search: every word has to be in the title or the text of a note, or in the name of a folder
    const needle = query.trim().toLowerCase();
    const noteMatches = (note: iNote): boolean => {
        if (!needle) return true;
        const body = isLocked(note) && !locksOpen ? '' : note.blocks.map(contentText).join(' ');
        const text = `${note.title} ${body}`.toLowerCase();
        return needle.split(/\s+/).every((term) => text.includes(term));
    };
    const folderNameMatches = (folder: iFolder): boolean => !!needle && folder.name.toLowerCase().includes(needle);
    const folderShown = (folder: iFolder): boolean =>
        !needle ||
        folderNameMatches(folder) ||
        notesIn(folder.id).some(noteMatches) ||
        foldersIn(folder.id).some(folderShown);

    const trashedFolderMatches = (folder: iFolder) => !needle || folderNameMatches(folder);

    const renderTrashedFolder = (folder: iFolder, archived = false) => {
        const left = daysLeft(folder);
        const menu = archived ? archiveFolderMenu : trashFolderMenu;
        const restore = archived ? onRestoreArchivedFolder : onRestoreFolder;
        return (
            <div
                data-trash-folder-id={folder.id}
                className='tea-sidebar-item sidebar-row'
                key={folder.id}
                role='button'
                tabIndex={0}
                onClick={(event) => openMenu(event, menu(folder))}
                onContextMenu={(event) => openMenu(event, menu(folder))}
            >
                <div className='tea-sidebar-item__content'>
                    <div className='tea-sidebar-item__header'>
                        <span className='tea-sidebar-item__title'>{folder.name}</span>
                        <span className='sidebar-row__actions'>
                            <TeaButton
                                variant='borderless'
                                size='xs'
                                disableRipple
                                title='Restore the folder with what was in it'
                                onClick={(event) => {
                                    event.stopPropagation();
                                    restore(folder.id);
                                }}
                            >
                                <UndoIcon />
                            </TeaButton>
                            <TeaButton
                                variant='borderless'
                                theme='danger'
                                size='xs'
                                disableRipple
                                title={archived ? 'Delete' : 'Delete permanently'}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    if (archived) handleFolderDelete(folder);
                                    else handlePermanentFolderDelete(folder);
                                }}
                            >
                                <XIcon width='1em' height='1em' />
                            </TeaButton>
                        </span>
                    </div>
                    <div className='tea-sidebar-item__meta'>
                        {!archived && <span className='tea-sidebar-item__date'>{`${left} day${left === 1 ? '' : 's'} left`}</span>}
                        <span className='tea-sidebar-item__subtitle'>Folder</span>
                    </div>
                </div>
            </div>
        );
    };

    const renderTrashed = (note: iNote, archived = false) => {
        const left = daysLeft(note);
        const menu = archived ? archiveMenu : trashMenu;
        const restore = archived ? onRestoreArchivedNote : onRestoreNote;
        return (
            <div
                data-note-id={note.id}
                className='tea-sidebar-item sidebar-row'
                key={note.id}
                role='button'
                tabIndex={0}
                onClick={(event) => openMenu(event, menu(note))}
                onContextMenu={(event) => openMenu(event, menu(note))}
            >
                <div className='tea-sidebar-item__content'>
                    <div className='tea-sidebar-item__header'>
                        <span className='tea-sidebar-item__title'>{note.title}</span>
                        <span className='sidebar-row__actions'>
                            <TeaButton
                                variant='borderless'
                                size='xs'
                                disableRipple
                                title='Restore'
                                onClick={(event) => {
                                    event.stopPropagation();
                                    restore(note.id);
                                }}
                            >
                                <UndoIcon />
                            </TeaButton>
                            <TeaButton
                                variant='borderless'
                                theme='danger'
                                size='xs'
                                disableRipple
                                title={archived ? 'Delete' : 'Delete permanently'}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    if (archived) handleNoteDelete(note);
                                    else handlePermanentDelete(note);
                                }}
                            >
                                <XIcon width='1em' height='1em' />
                            </TeaButton>
                        </span>
                    </div>
                    <div className='tea-sidebar-item__meta'>
                        <span className='tea-sidebar-item__date'>
                            {archived ? formatDate(note.archivedAt ?? note.updatedAt) : `${left} day${left === 1 ? '' : 's'} left`}
                        </span>
                        <span className='tea-sidebar-item__subtitle'>{getNotePreview(note)}</span>
                    </div>
                </div>
            </div>
        );
    };

    const renderNote = (note: iNote, depth: number) => (
        <div
            draggable={!mobile}
            data-note-id={note.id}
            className={`tea-sidebar-item sidebar-row ${activeNoteId === note.id ? 'tea-sidebar-item--active' : ''} ${
                dropTarget === `before:${note.id}` ? 'sidebar-row--drop-before' : ''
            }`}
            key={note.id}
            role='button'
            style={{ paddingLeft: 12 + depth * 16 }}
            tabIndex={0}
            onClick={() => onNoteSelect(note.id)}
            onDoubleClick={() => !mobile && onArchiveNote(note.id)}
            onContextMenu={(event) => openMenu(event, noteMenu(note))}
            onDragStart={(event) => startDrag(event, { type: 'note', id: note.id })}
            onDragEnd={() => setDropTarget(null)}
            onDragOver={(event) => canDropBefore(note) && dragOver(event, `before:${note.id}`)}
            onDragLeave={() => setDropTarget((current) => (current === `before:${note.id}` ? null : current))}
            onDrop={(event) => dropBefore(event, note)}
            onKeyDown={(event) => event.key === 'Enter' && onNoteSelect(note.id)}
        >
            <div className='tea-sidebar-item__content'>
                <div className='tea-sidebar-item__header'>
                    <span className='tea-sidebar-item__title'>
                        {dirtyNoteIds.has(note.id) && <span className='sync-dot' title={`Not saved yet (${shortcutText('save')})`} />}
                        {hasRunningTimer(note, now) && (
                            <span className='sidebar-row__anchor sidebar-row__anchor--timer' title='A timer is running'>
                                <TimerIcon />
                            </span>
                        )}
                        {note.pinned && (
                            <span
                                className='sidebar-row__anchor'
                                title={note.pinned === 'global' ? 'Pinned globally' : 'Pinned in its folder'}
                            >
                                <PinIcon />
                            </span>
                        )}
                        {isLocked(note) && (
                            <span className='sidebar-row__anchor' title={locksOpen ? 'Locked note, open' : 'Locked'}>
                                {locksOpen ? <UnlockIcon /> : <LockIcon />}
                            </span>
                        )}
                        {note.isAnchor && !note.isTemplate && (
                            <span className='sidebar-row__anchor' title='Anchor note'>
                                <BookmarkIcon size={12} />
                            </span>
                        )}
                        {note.title}
                    </span>

                    <span className='sidebar-row__actions'>
                        {note.isTemplate && (
                            <TeaButton
                                variant='borderless'
                                size='xs'
                                disableRipple
                                title='New note from this template'
                                onClick={(event) => {
                                    event.stopPropagation();
                                    onCreateFromTemplate(note.id, null);
                                }}
                            >
                                <PlusIcon />
                            </TeaButton>
                        )}
                        <TeaButton
                            variant='borderless'
                            theme='danger'
                            size='xs'
                            disableRipple
                            title='Delete'
                            onClick={(event) => {
                                event.stopPropagation();
                                handleNoteDelete(note);
                            }}
                        >
                            <XIcon width='1em' height='1em' />
                        </TeaButton>
                    </span>
                </div>

                <div className='tea-sidebar-item__meta'>
                    <span className='tea-sidebar-item__date'>{formatDate(note.updatedAt)}</span>
                    <span className='tea-sidebar-item__subtitle'>{getNotePreview(note)}</span>
                </div>
            </div>
        </div>
    );

    const renderFolder = (folder: iFolder, depth: number, showAll = false): React.ReactNode => {
        // A search opens every folder it found something in, and shows all of a folder whose name it found
        const open = needle ? true : !isCollapsed(folder.id);
        const everything = showAll || folderNameMatches(folder);

        return (
            <div key={folder.id} className='folder-node'>
                <div
                    draggable={!mobile}
                    data-folder-id={folder.id}
                    className={`tea-sidebar-item sidebar-row folder-row ${
                        dropTarget === folder.id ? 'folder-row--drop' : ''
                    }`}
                    role='button'
                    style={{ paddingLeft: 12 + depth * 16 }}
                    tabIndex={0}
                    title={folder.name}
                    onClick={() => toggleCollapsed(folder.id)}
                    onDoubleClick={() => !mobile && onArchiveFolder(folder.id)}
                    onContextMenu={(event) => openMenu(event, folderMenu(folder))}
                    onDragStart={(event) => startDrag(event, { type: 'folder', id: folder.id })}
                    onDragEnd={() => setDropTarget(null)}
                    onDragOver={(event) => dragOver(event, folder.id)}
                    onDragLeave={() => setDropTarget((current) => (current === folder.id ? null : current))}
                    onDrop={(event) => dropOn(event, folder.id)}
                    onKeyDown={(event) => event.key === 'Enter' && toggleCollapsed(folder.id)}
                >
                    <span className={`folder-row__chevron ${open ? 'folder-row__chevron--open' : ''}`}>
                        <ChevronIcon />
                    </span>

                    <span className='tea-sidebar-item__title folder-row__name'>{folder.name}</span>

                    <span className='folder-row__count'>{countNotes(folder.id)}</span>
                </div>

                {open && (
                    <>
                        {foldersIn(folder.id)
                            .filter((child) => everything || folderShown(child))
                            .map((child) => renderFolder(child, depth + 1, everything))}
                        {notesIn(folder.id)
                            .filter((note) => everything || noteMatches(note))
                            .map((note) => renderNote(note, depth + 1))}
                    </>
                )}
            </div>
        );
    };

    const spaces = (
        <div className='sidebar-spaces'>
            <TeaButton
                variant='borderless'
                size='xs'
                fullWidth
                active={space === 'notes'}
                icon={<NoteIcon />}
                onClick={() => setSpace('notes')}
            >
                Notes
            </TeaButton>
            <TeaButton
                variant='borderless'
                size='xs'
                fullWidth
                active={space === 'templates'}
                icon={<TemplateIcon />}
                onClick={() => setSpace('templates')}
            >
                Templates
            </TeaButton>
        </div>
    );

    const tree = (
        <div
            className={`folder-tree ${dropTarget === 'root' ? 'folder-tree--drop' : ''}`}
            {...longPress.handlers}
            onDragOver={(event) => dragOver(event, 'root')}
            onDragLeave={(event) => event.currentTarget === event.target && setDropTarget(null)}
            onDrop={(event) => dropOn(event, null)}
            onContextMenu={(event) => !(event.target as HTMLElement).closest('.sidebar-row') && openMenu(event, listMenu())}
        >
            {spaces}
            {space === 'archive' ? (
                archivedNotes.length + archivedFolders.length === 0 ? (
                    <div id='sidebar-empty'>
                        The archive is empty.
                        <small className='sidebar-trash-hint'>
                            Double-click a note or a folder to archive it{mobile ? ', or hold it and choose Archive' : ''}.
                        </small>
                    </div>
                ) : (
                    <>
                        {archivedFolders.filter(trashedFolderMatches).map((folder) => renderTrashedFolder(folder, true))}
                        {archivedNotes.filter(noteMatches).map((note) => renderTrashed(note, true))}
                        {needle && !archivedNotes.some(noteMatches) && !archivedFolders.some(trashedFolderMatches) && (
                            <div id='sidebar-empty'>Nothing found.</div>
                        )}
                    </>
                )
            ) : space === 'trash' ? (
                trashedNotes.length + trashedFolders.length === 0 ? (
                    <div id='sidebar-empty'>
                        The trash is empty.
                        <small className='sidebar-trash-hint'>Deleted notes and folders stay here for {TRASH_DAYS} days.</small>
                    </div>
                ) : (
                    <>
                        <div className='sidebar-trash-bar'>
                            <span className='sidebar-trash-hint'>Kept {TRASH_DAYS} days</span>
                            <TeaButton
                                variant='borderless'
                                theme='danger'
                                size='xs'
                                icon={<TrashIcon />}
                                onClick={handleEmptyTrash}
                            >
                                Empty trash
                            </TeaButton>
                        </div>
                        {trashedFolders.filter(trashedFolderMatches).map((folder) => renderTrashedFolder(folder))}
                        {trashedNotes.filter(noteMatches).map((note) => renderTrashed(note))}
                        {needle && !trashedNotes.some(noteMatches) && !trashedFolders.some(trashedFolderMatches) && (
                            <div id='sidebar-empty'>Nothing found.</div>
                        )}
                    </>
                )
            ) : listed.length === 0 && folders.length === 0 ? (
                <div id='sidebar-empty'>
                    {space === 'templates'
                        ? 'No templates yet. Click + to create one, or right-click a note and convert it to a template.'
                        : 'No notes yet. Click + to create one.'}
                </div>
            ) : (
                <>
                    {space === 'notes' && pinnedNotes.some(noteMatches) && (
                        <>
                            <div className='sidebar-section-label'>Pinned</div>
                            {pinnedNotes.filter(noteMatches).map((note) => renderNote(note, 0))}
                            <div className='sidebar-section-label'>Notes</div>
                        </>
                    )}
                    {foldersIn(null)
                        .filter(folderShown)
                        .map((folder) => renderFolder(folder, 0))}
                    {notesIn(null)
                        .filter(noteMatches)
                        .map((note) => renderNote(note, 0))}
                    {needle && !foldersIn(null).some(folderShown) && !notesIn(null).some(noteMatches) && !(space === 'notes' && pinnedNotes.some(noteMatches)) && (
                        <div id='sidebar-empty'>Nothing found.</div>
                    )}
                </>
            )}
        </div>
    );

    // The trash, the archive and the settings are all shown in the main area, so one closes the other
    // Clicking the open trash or archive again goes back to the notes, like the settings
    const backToNotes = () => setSpace(activeNote?.isTemplate ? 'templates' : 'notes');
    const openTrash = () => {
        if (space === 'trash' && !settingsOpen) backToNotes();
        else setSpace('trash');
        if (settingsOpen) onCloseSettings();
    };
    const openArchive = () => {
        if (space === 'archive' && !settingsOpen) backToNotes();
        else setSpace('archive');
        if (settingsOpen) onCloseSettings();
    };
    const openSettings = () => {
        if (!settingsOpen && (space === 'trash' || space === 'archive')) backToNotes();
        onOpenSettings();
    };

    const syncLabel =
        syncStatus === 'syncing'
            ? 'Saving...'
            : unsavedCount > 0
              ? `${unsavedCount} unsaved change${unsavedCount > 1 ? 's' : ''}${syncStatus === 'offline' ? ' (offline)' : ''}`
              : syncStatus === 'offline'
                ? 'Offline, saved locally'
                : 'All changes saved';

    const footer = (
        <>
            <TeaButton
                variant='borderless'
                fullWidth
                align='start'
                disableRipple
                className={`sync-status sync-status--${syncStatus === 'idle' && unsavedCount > 0 ? 'unsaved' : syncStatus}`}
                icon={<span className='sync-status__dot' />}
                onClick={onSave}
                title={`Save to the server (${shortcutText('save')})`}
            >
                {syncLabel}
            </TeaButton>

            <TeaButton
                variant='borderless'
                fullWidth
                align='start'
                active={space === 'archive' && !settingsOpen}
                icon={<ArchiveIcon />}
                onClick={openArchive}
            >
                {archivedNotes.length + archivedFolders.length > 0 ? `Archive (${archivedNotes.length + archivedFolders.length})` : 'Archive'}
            </TeaButton>

            <TeaButton
                variant='borderless'
                fullWidth
                align='start'
                active={space === 'trash' && !settingsOpen}
                icon={<TrashIcon />}
                onClick={openTrash}
            >
                {trashedNotes.length + trashedFolders.length > 0 ? `Trash (${trashedNotes.length + trashedFolders.length})` : 'Trash'}
            </TeaButton>

            {onOpenQuickAccess && (
                <TeaButton
                    variant='borderless'
                    fullWidth
                    align='start'
                    icon={<QuickAccessIcon />}
                    onClick={onOpenQuickAccess}
                    title={`Quick access (${shortcutText('quickAccess')})`}
                >
                    Quick access
                </TeaButton>
            )}

            <TeaButton
                variant='borderless'
                fullWidth
                align='start'
                active={settingsOpen}
                icon={<SettingsIcon />}
                onClick={openSettings}
            >
                Settings
            </TeaButton>
        </>
    );

    // What the collapsed sidebar keeps: saving and the settings
    const rail = (
        <>
            <TeaButton
                variant='borderless'
                iconOnly
                disableRipple
                className={`sync-status sync-status--${syncStatus === 'idle' && unsavedCount > 0 ? 'unsaved' : syncStatus}`}
                onClick={onSave}
                title={`${syncLabel}. Click to save (${shortcutText('save')})`}
            >
                <span className='sync-status__dot' />
            </TeaButton>
            <TeaButton
                variant='borderless'
                active={settingsOpen}
                onClick={openSettings}
                title='Settings'
            >
                <SettingsIcon />
            </TeaButton>
        </>
    );

    const moveNote = listed.find((n) => n.id === moveNoteId);

    return (
        <>
            <TeaSidebar
                expanded={expanded}
                mobile={mobile}
                rail={rail}
                toggleKey={heldModifiers === shortcutBase('toggleSidebar').toLowerCase() ? shortcutKey('toggleSidebar') : undefined}
                footer={footer}
                headerActions={[
                    {
                        id: 'new-folder',
                        label: 'New Folder',
                        icon: (
                            <span className='sidebar-header-icon'>
                                <FolderIcon />
                            </span>
                        ),
                        onClick: () => setFolderForm({ id: null, name: '', parentId: null }),
                        variant: 'secondary',
                    },
                    {
                        id: 'new-note',
                        label: space === 'templates' ? 'New Template' : 'New Note',
                        onClick: () => (space === 'templates' ? onCreateTemplate(null) : onCreateNote(null)),
                        variant: 'primary',
                    },
                ]}
                title={
                    <div className='sidebar-search'>
                        <input
                            type='search'
                            placeholder='Search'
                            value={query}
                            onChange={(event) => setQuery(event.target.value)}
                        />
                    </div>
                }
                onToggle={onToggle}
            >
                {tree}
            </TeaSidebar>

            {/* Right-click menu of folders and notes */}
            {contextMenu && (
                <div
                    className='sidebar-menu'
                    style={{
                        left: Math.min(contextMenu.x, window.innerWidth - 190),
                        top: Math.min(contextMenu.y, window.innerHeight - contextMenu.items.length * 36 - 16),
                    }}
                    onContextMenu={(event) => event.preventDefault()}
                >
                    {contextMenu.items.map((item) => (
                        <TeaButton
                            key={item.label}
                            variant='borderless'
                            theme={item.danger ? 'danger' : 'default'}
                            size='small'
                            fullWidth
                            align='start'
                            icon={item.icon}
                            onClick={() => {
                                setContextMenu(null);
                                item.onClick();
                            }}
                        >
                            {item.label}
                        </TeaButton>
                    ))}
                </div>
            )}

            {/* Create / Edit Folder Modal */}
            <TeaModal
                footer={
                    <>
                        <TeaButton onClick={() => setFolderForm(null)}>
                            Cancel
                        </TeaButton>
                        <TeaButton
                            theme='filled'
                            disabled={!folderForm?.name.trim()}
                            onClick={submitFolderForm}
                        >
                            {folderForm?.id ? 'Save' : 'Create'}
                        </TeaButton>
                    </>
                }
                isOpen={folderForm !== null}
                size='sm'
                title={folderForm?.id ? 'Edit Folder' : 'New Folder'}
                onClose={() => setFolderForm(null)}
            >
                {folderForm && (
                    <div className='folder-form'>
                        <label className='folder-form__label'>
                            Name
                            <input
                                className='folder-form__input'
                                autoFocus
                                value={folderForm.name}
                                onChange={(event) => setFolderForm({ ...folderForm, name: event.target.value })}
                                onKeyDown={(event) => event.key === 'Enter' && submitFolderForm()}
                            />
                        </label>
                        <label className='folder-form__label'>
                            Inside
                            <select
                                className='folder-form__input'
                                value={folderForm.parentId ?? ''}
                                onChange={(event) =>
                                    setFolderForm({ ...folderForm, parentId: event.target.value || null })
                                }
                            >
                                <option value=''>No folder (top level)</option>
                                {folderOptions(folderForm.id).map((option) => (
                                    <option key={option.id} value={option.id}>
                                        {option.label}
                                    </option>
                                ))}
                            </select>
                        </label>
                    </div>
                )}
            </TeaModal>

            {/* Move Note Modal */}
            <TeaModal
                footer={
                    <>
                        <TeaButton onClick={() => setMoveNoteId(null)}>
                            Cancel
                        </TeaButton>
                        <TeaButton
                            theme='filled'
                            onClick={() => {
                                if (moveNoteId) {
                                    onMoveNote(moveNoteId, moveTarget || null);
                                }
                                setMoveNoteId(null);
                            }}
                        >
                            Move
                        </TeaButton>
                    </>
                }
                isOpen={moveNoteId !== null}
                size='sm'
                title='Move Note'
                onClose={() => setMoveNoteId(null)}
            >
                <div className='folder-form'>
                    <label className='folder-form__label'>
                        Move "{moveNote?.title}" to
                        <select
                            className='folder-form__input'
                            value={moveTarget}
                            onChange={(event) => setMoveTarget(event.target.value)}
                        >
                            <option value=''>No folder (top level)</option>
                            {folderOptions().map((option) => (
                                <option key={option.id} value={option.id}>
                                    {option.label}
                                </option>
                            ))}
                        </select>
                    </label>
                </div>
            </TeaModal>

            {/* The template a new note is made from */}
            <TeaModal
                isOpen={templateFolder !== null}
                size='sm'
                title='New note from template'
                onClose={() => setTemplateFolder(null)}
            >
                <div className='template-options'>
                    {templates.map((template) => (
                        <TeaButton
                            key={template.id}
                            fullWidth
                            align='start'
                            className='template-options__option'
                            onClick={() => {
                                onCreateFromTemplate(template.id, templateFolder?.folderId);
                                setTemplateFolder(null);
                            }}
                        >
                            <span>{template.title}</span>
                            <span className='template-options__preview'>{getNotePreview(template)}</span>
                        </TeaButton>
                    ))}
                </div>
            </TeaModal>

            {/* How the notes of a folder are ordered */}
            <TeaModal
                isOpen={sortTarget !== null}
                size='sm'
                title='Sort notes'
                onClose={() => setSortTarget(null)}
            >
                <div className='sort-options'>
                    <p>
                        {sortTarget === 'root'
                            ? 'The notes that are in no folder.'
                            : `The notes in "${folders.find((f) => f.id === sortTarget)?.name ?? ''}".`}
                    </p>
                    {SORT_MODES.map((mode) => (
                        <TeaButton
                            key={mode.id}
                            fullWidth
                            align='start'
                            active={sortModeOf(sortTarget === 'root' ? null : sortTarget) === mode.id}
                            onClick={() => chooseSort(mode.id)}
                        >
                            {mode.label}
                        </TeaButton>
                    ))}
                </div>
            </TeaModal>

            {/* Delete a Trashed Folder for Good */}
            <TeaModal
                footer={
                    <>
                        <TeaButton onClick={() => setDeleteTrashedFolderId(null)}>Cancel</TeaButton>
                        <TeaButton
                            theme='danger'
                            onClick={() => {
                                if (deleteTrashedFolderId) {
                                    onDeleteFolderPermanently(deleteTrashedFolderId);
                                    setDeleteTrashedFolderId(null);
                                }
                            }}
                        >
                            Delete
                        </TeaButton>
                    </>
                }
                isOpen={deleteTrashedFolderId !== null}
                size='sm'
                title='Delete Permanently'
                onClose={() => setDeleteTrashedFolderId(null)}
            >
                <p>
                    Delete "{trashedFolders.find((f) => f.id === deleteTrashedFolderId)?.name || 'this folder'}" with everything in it for good? This
                    cannot be undone.
                </p>
            </TeaModal>

            {/* Delete Note Confirmation Modal */}
            <TeaModal
                footer={
                    <>
                        <TeaButton
                            onClick={() => setDeleteNoteId(null)}
                        >
                            Cancel
                        </TeaButton>
                        <TeaButton
                            theme='danger'
                            onClick={() => {
                                if (deleteNoteId) {
                                    onDeleteNotePermanently(deleteNoteId);
                                    setDeleteNoteId(null);
                                }
                            }}
                        >
                            Delete
                        </TeaButton>
                    </>
                }
                isOpen={deleteNoteId !== null}
                size='sm'
                title='Delete Permanently'
                onClose={() => setDeleteNoteId(null)}
            >
                <p>
                    Delete "{trashedNotes.find((n) => n.id === deleteNoteId)?.title || 'this note'}" for good? This cannot be undone.
                </p>
            </TeaModal>

            <TeaModal
                footer={
                    <>
                        <TeaButton onClick={() => setEmptyTrashOpen(false)}>Cancel</TeaButton>
                        <TeaButton
                            theme='danger'
                            onClick={() => {
                                onEmptyTrash();
                                setEmptyTrashOpen(false);
                            }}
                        >
                            Empty trash
                        </TeaButton>
                    </>
                }
                isOpen={emptyTrashOpen}
                size='sm'
                title='Empty Trash'
                onClose={() => setEmptyTrashOpen(false)}
            >
                <p>Delete the {trashedNotes.length} note(s) and {trashedFolders.length} folder(s) in the trash for good? This cannot be undone.</p>
            </TeaModal>
        </>
    );
};

export type { iSidebarRequest };
