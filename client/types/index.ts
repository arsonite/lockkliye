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

/**
 * Shared types, constants and helpers of the client.
 *
 * Data model overview:
 * - A note (iNote) holds an ordered list of text blocks (iTextBlock).
 * - A block holds an ordered list of words (iWord) and a style (iBlockStyle).
 * - A word holds its text and its formatting (iWordFormat).
 * - Notes can be organized in folders (iFolder), which can be nested.
 *
 * Naming convention: `i` prefix for interfaces, `t` prefix for type aliases.
 */

/**
 * Formatting modes that can be activated via shortcuts or the toolbar.
 * `null` means no mode is active.
 */
type tFormatMode =
    | 'bold'
    | 'italic'
    | 'underline'
    | 'strikethrough'
    | 'color'
    | 'highlight'
    | 'huge'
    | 'larger'
    | 'large'
    | 'normal'
    | 'smaller'
    | 'tiny'
    | 'link'
    | 'anchor'
    | null;

// Word-level formatting attributes
interface iWordFormat {
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
    strikethrough?: boolean;
    color?: string;
    highlight?: string;
    fontSize?: 'tiny' | 'smaller' | 'normal' | 'large' | 'larger' | 'huge';
    link?: string; // URL for hyperlinks
    anchor?: string; // Id of the anchor note that Ctrl+click opens
}

// Each word is its own component with formatting
interface iWord {
    id: string;
    text: string;
    format: iWordFormat;
}

// Block styles for text containers
// How the lines of a block are aligned
type tTextAlign = 'left' | 'center' | 'right' | 'justify';

interface iBlockStyle {
    title?: string; // Optional title displayed as legend on block
    borderStyle?: 'solid' | 'dashed' | 'dotted' | 'double' | 'none';
    borderColor?: string;
    borderRadius?: number;
    backgroundColor?: string;
    backgroundGradient?: string;
    customColor?: string; // Per-block custom color (last in row)
    customGradient?: string; // Per-block custom gradient (last in row)
    transparent?: boolean;
    textAlign?: tTextAlign; // Left if not set
    borderGap?: number; // Space between the dashes, dots or lines of a dashed, dotted or double border, in px
    widthPercent?: number; // User-adjustable width as percentage (0-100)
    listOptions?: iBlockListOptions; // The list rules of this block, the settings apply to what it leaves out
}

// What a block holds: text (words), or one of the components with data of their own
type tBlockKind = 'text' | 'checklist' | 'table' | 'code' | 'separator' | 'timer';

// text is always the plain text of words, the words hold the formatting (items from before it have none)
interface iChecklistItem {
    id: string;
    text: string;
    done: boolean;
    words?: iWord[];
}

interface iChecklistData {
    items: iChecklistItem[];
}

// A timer counts down from durationMs once it was started, endsAt is a point in time so that it runs on while the app is
// closed and on every device that has the note. It is over when that point has passed.
interface iTimerEntry {
    id: string;
    text: string;
    words?: iWord[];
    durationMs: number;
    endsAt?: number; // Not set while it has not been started
}

interface iTimerData {
    items: iTimerEntry[];
}

// rows are the plain text of the cells, words (by "row:column") the formatted words of the cells that have some
interface iTableData {
    rows: string[][];
    words?: Record<string, iWord[]>;
}

// How the line of a separator looks
type tSeparatorStyle = 'solid' | 'dashed' | 'dotted' | 'double' | 'fade' | 'dots' | 'stars' | 'wave' | 'blank';

const SEPARATOR_STYLES: [tSeparatorStyle, string][] = [
    ['solid', 'Line'],
    ['dashed', 'Dashed'],
    ['dotted', 'Dotted'],
    ['double', 'Double'],
    ['fade', 'Fade'],
    ['wave', 'Wave'],
    ['dots', 'Dots'],
    ['stars', 'Stars'],
    ['blank', 'Empty'],
];

// The thickness of the line in px (the size of the signs of dots and stars follows it), and what it is without a choice
const MIN_SEPARATOR_WIDTH = 1;
const MAX_SEPARATOR_WIDTH = 8;
const SEPARATOR_WIDTHS: Record<tSeparatorStyle, number> = {
    solid: 1,
    dashed: 2,
    dotted: 3,
    double: 1,
    fade: 2,
    wave: 1.5,
    dots: 3,
    stars: 3,
    blank: 1,
};

// The sizes of the text, the same ones as for the words
const SEPARATOR_SIZES: [NonNullable<iWordFormat['fontSize']>, string, string][] = [
    ['huge', 'Title', '1.5em'],
    ['larger', 'Heading', '1.25em'],
    ['large', 'Subheading', '1.1em'],
    ['normal', 'Body', '1em'],
    ['smaller', 'Small', '0.85em'],
    ['tiny', 'Caption', '0.75em'],
];

interface iSeparatorData {
    style: tSeparatorStyle;
    text?: string; // In the middle of the line
    color?: string; // Of the line and the text, a color of the palette. None: the usual gray
    size?: NonNullable<iWordFormat['fontSize']>; // Of the text, normal if not set
    width?: number; // Thickness of the line, the one of the style if not set
}

type tBlockData = iChecklistData | iTableData | iSeparatorData | iTimerData;

// Text block containing words, or a component (the words of those stay one empty word). A code block is text too:
// shifted to the right, with a gray line on its left and a monospaced font.
interface iTextBlock {
    id: string;
    words: iWord[];
    style: iBlockStyle;
    kind?: tBlockKind; // Text if not set
    data?: tBlockData;
    deletedAt?: number; // When it went to the trash of the note, it is deleted for good after the same time as in the global trash. 0: restored
}

// A note is pinned to the top of its folder or to the top of the whole list
type tPin = 'folder' | 'global';

// How the notes of a folder are ordered, manual keeps the order the user dragged them into
type tSortMode = 'edited' | 'title' | 'title-desc' | 'created' | 'manual';

// How the numbers of a list look
type tNumbering = '1.' | '1.)' | '1)' | '(1)';

// Lists that are typed are converted to lists with these decorators
interface iListOptions {
    bullet: string;
    numbering: tNumbering;
}

// The line under an anchored word, and whether the word is bold
type tAnchorLine = 'dashed' | 'solid';

interface iAnchorStyle {
    line: tAnchorLine;
    bold: boolean;
}

// What a block sets differently from the default of the settings
type iBlockListOptions = Partial<iListOptions>;

// Note document
interface iNote {
    id: string;
    title: string;
    blocks: iTextBlock[];
    folderId: string | null;
    createdAt: number;
    updatedAt: number;
    pinned?: tPin;
    order?: number; // Position among the notes of a manually sorted folder
    isAnchor?: boolean; // Words of other notes can be anchored to this note
    isTemplate?: boolean; // Listed in the templates, apart from the notes. False: it was one and is a note again (see locked)
    workspace?: iTextBlock[]; // Blocks set aside in the workspace beside the note: comments, drafts, unfinished text
    trash?: iTextBlock[]; // Blocks that were deleted from the note, until they are restored or deleted for good
    trashedAt?: number; // When it went to the trash. 0: it was restored (the server only changes what it is sent)
    archivedAt?: number; // When it was archived: out of the way like in the trash, but kept for good. 0: it was restored
    locked?: boolean; // Needs the password to be read. False: the lock was taken off (the server only changes what it is sent)
}

// The salted hash of the password of the locked notes
interface iLockSetup {
    salt: string;
    hash: string;
}

// Folder for organizing notes
interface iFolder {
    id: string;
    name: string;
    icon?: string;
    color?: string;
    parentId?: string | null; // The folder this one sits in, none for a top-level folder
    sort?: tSortMode; // Edited if not set
    isTemplate?: boolean; // A folder of the templates, note folders and template folders are listed apart
    collapsed?: boolean; // Closed in the sidebar, open if not set
    trashedAt?: number; // When it went to the trash, with the folders below and the notes in it (the same time). 0: restored
    archivedAt?: number; // When it was archived, with the folders below and the notes in it (the same time). 0: restored
}

// History entry for undo/redo functionality
interface iHistoryEntry {
    noteId: string;
    note: iNote;
    timestamp: number;
    description: string;
}

// The colors of the toolbar ('text'), the backgrounds of a block ('block') and the gradients of a block
type tPaletteKind = 'text' | 'block' | 'gradient';

// What is offered of one kind: the values that are switched on (in this order, 8 at most) and the ones made by the user
interface iPaletteSlot {
    enabled: string[];
    custom: string[];
}

type iPalette = Record<tPaletteKind, iPaletteSlot>;

// App settings
interface iAppSettings {
    lightMode: boolean;
}

// App state
interface iNotesState {
    notes: iNote[];
    folders: iFolder[];
    activeNoteId: string | null;
    activeFolderId: string | null;
    sidebarExpanded: boolean; // Only of this browser (localStorage), not saved in the data, the export or on the server
    formatMode: tFormatMode;
    selectedColor: string;
    selectedSize: string;
    selectedAnchorId?: string | null; // The anchor note that anchor mode applies to
    lightMode: boolean;
    editorWidth: number; // percentage 50-100
    confirmDeletions: boolean; // Show confirmation dialogs for deletions
    showBlockBorders: boolean; // Outline the block under the mouse
    blockGap?: number; // Space between two blocks in px, DEFAULT_BLOCK_GAP when not set
    hideSidebar?: boolean; // On a phone the sidebar only comes in by a swipe from the left edge
    rememberFolderStates?: boolean; // Whether folders stay open or closed (saved and synced), off by default
    blockWhenOutOfSync?: boolean; // The app is blurred while the server has changes of another device, on unless a developer turned it off
    use24HourTime: boolean; // Times are shown as 14:30 instead of 2:30 PM
    accentColor: string; // Hex color of the accents, orange by default
    listOptions: iListOptions;
    anchorStyle: iAnchorStyle; // How an anchored word looks
    blockPresets: iBlockStyle[]; // Saved block presets
    palette: iPalette; // Which colors and gradients the toolbar and the block style menu offer
    lockSetup: iLockSetup | null; // Set once the user has made a password for locked notes
}

// The text colors that are on by default, the full list is in util/palette.ts
// 'inherit' is a special value that uses the default text color (white in dark mode, black in light mode)
const FORMAT_COLORS = [
    'inherit', // default text color (adapts to theme)
    '#ff6b6b', // red
    '#ffa94d', // orange
    '#ffd43b', // yellow
    '#69db7c', // green
    '#74c0fc', // blue
    '#b197fc', // purple
    '#adb5bd', // gray
];

// Hyperlinks: a toolbar button and Ctrl+K, Ctrl+click opens a link. Off, the stored links are kept and no longer shown
const HYPERLINKS_ENABLED = true;

// Space between the dashes of a block border that has no gap of its own
const DEFAULT_BORDER_GAP = 4;

// Space between two blocks in px, and what the setting can make of it
const DEFAULT_BLOCK_GAP = 7;

// The pages of the settings view that have settings of their own
type tSettingsPage = 'appearance' | 'editor' | 'colors' | 'developer';
const MIN_BLOCK_GAP = 0;
const MAX_BLOCK_GAP = 40;

/**
 * Creates a new word with a fresh unique id.
 * @param text - The text of the word
 * @param format - Optional formatting, defaults to none
 */
const createWord = (text: string, format: iWordFormat = {}): iWord => ({
    id: crypto.randomUUID(),
    text,
    format,
});

/**
 * Creates a new text block with a fresh unique id.
 * @param words - The words of the block, defaults to empty
 * @param style - Optional block style, defaults to none
 */
const createBlock = (words: iWord[] = [], style: iBlockStyle = {}): iTextBlock => ({
    id: crypto.randomUUID(),
    words,
    style,
});

const DEFAULT_TIMER_MS = 10 * 60 * 1000;

// A copy of a block that shares no id with it: the ids of blocks and words are keys of the saved data
const cloneBlock = (block: iTextBlock): iTextBlock => {
    const copy: iTextBlock = structuredClone(block);
    copy.id = crypto.randomUUID();
    copy.words.forEach((word) => (word.id = crypto.randomUUID()));
    if (copy.data && 'items' in copy.data) {
        // A copy of a timer has not been started
        copy.data.items.forEach((item) => {
            item.id = crypto.randomUUID();
            if ('endsAt' in item) delete item.endsAt;
        });
    }
    return copy;
};

// The block of a component, with its first content
const createBlockOfKind = (kind: tBlockKind, style: iBlockStyle = {}): iTextBlock => {
    const block = createBlock([createWord('')], style);
    if (kind === 'checklist') {
        return { ...block, kind, data: { items: [{ id: crypto.randomUUID(), text: '', done: false }] } };
    }
    if (kind === 'timer') {
        return { ...block, kind, data: { items: [{ id: crypto.randomUUID(), text: '', durationMs: DEFAULT_TIMER_MS }] } };
    }
    if (kind === 'table') {
        return { ...block, kind, data: { rows: [['', ''], ['', '']] } };
    }
    if (kind === 'code') {
        return { ...block, kind };
    }
    if (kind === 'separator') {
        return { ...block, kind, data: { style: 'solid' } };
    }
    return block;
};

// The text of a block without formatting, for the search and the text export
const blockText = (block: iTextBlock): string => {
    if (block.kind === 'checklist') {
        return (block.data as iChecklistData).items.map((item) => `[${item.done ? 'x' : ' '}] ${item.text}`).join('\n');
    }
    if (block.kind === 'timer') return (block.data as iTimerData).items.map((item) => item.text).join('\n');
    if (block.kind === 'table') {
        return (block.data as iTableData).rows.map((row) => row.join(' | ')).join('\n');
    }
    if (block.kind === 'separator') return '---';
    return block.words.map((word) => word.text).join(' ');
};

// The plain text of words: a space between words, none around a line break
const wordsText = (words: iWord[]): string =>
    words.reduce((text, word, index) => {
        const glue = index === 0 || word.text === '\n' || words[index - 1].text === '\n' ? '' : ' ';
        return text + glue + word.text;
    }, '');

// The words of a plain text, with ids that stay the same for the same place so an editor does not redraw for nothing
const textWords = (text: string, idPrefix: string): iWord[] => {
    const words: iWord[] = [];
    text.split('\n').forEach((line, row) => {
        if (row > 0) words.push({ ...createWord('\n'), id: `${idPrefix}:n${row}` });
        line
            .split(/\s+/)
            .filter(Boolean)
            .forEach((word, index) => words.push({ ...createWord(word), id: `${idPrefix}:${row}.${index}` }));
    });
    return words;
};

// Everything a block shows as text (also of the components), for the preview and the search of a note
const contentText = (block: iTextBlock): string => {
    if (block.kind === 'checklist') return (block.data as iChecklistData).items.map((item) => item.text).join(' ');
    if (block.kind === 'timer') return (block.data as iTimerData).items.map((item) => item.text).join(' ');
    if (block.kind === 'table') return (block.data as iTableData).rows.map((row) => row.join(' ')).join(' ');
    if (block.kind === 'separator') return '';
    return wordsText(block.words);
};

// A block without anything in it, deleting it needs no trash. A separator has no text but is a choice, it is never blank
const isBlockBlank = (block: iTextBlock): boolean => {
    if (block.kind === 'separator') return false;
    if (block.kind === 'checklist') return (block.data as iChecklistData).items.every((item) => !item.text.trim());
    if (block.kind === 'timer') return (block.data as iTimerData).items.every((item) => !item.text.trim() && !item.endsAt);
    if (block.kind === 'table') return (block.data as iTableData).rows.every((row) => row.every((cell) => !cell.trim()));
    return block.words.every((word) => !word.text.trim());
};

/**
 * Creates a new note containing a single block with one empty word.
 * Both timestamps are set to the current time (ms).
 * @param title - The note title, defaults to 'Untitled'
 * @param folderId - The folder of the note, null for none
 */
const createNote = (title: string = 'Untitled', folderId: string | null = null): iNote => ({
    id: crypto.randomUUID(),
    title,
    blocks: [createBlock([createWord('')])],
    folderId,
    createdAt: Date.now(),
    updatedAt: Date.now(),
});

/**
 * Creates a new folder with a fresh unique id.
 * @param name - The folder name
 * @param parentId - The parent folder, null for a top-level folder
 */
const createFolder = (name: string, parentId: string | null = null): iFolder => ({
    id: crypto.randomUUID(),
    name,
    parentId,
});

// Serialize note for storage/reconstruction
const serializeNote = (note: iNote): string => JSON.stringify(note);

// Deserialize note from storage
const deserializeNote = (data: string): iNote => JSON.parse(data);

/**
 * Exports notes as plain text (formatting is dropped).
 * Each note starts with `# title`, blocks are separated by a blank line,
 * words by a space, block titles are written as `[title]`,
 * and notes are separated by `---`.
 */
const exportNotesAsText = (notes: iNote[]): string => {
    return notes.map(note => {
        const title = `# ${note.title}\n`;
        const content = note.blocks.map(block => {
            const blockTitle = block.style.title ? `[${block.style.title}]\n` : '';
            return blockTitle + blockText(block);
        }).join('\n\n');
        return title + content;
    }).join('\n\n---\n\n');
};

// Export data types for separate JSON exports
interface iNotesExportData {
    version: number;
    type: 'notes';
    exportedAt: number;
    notes: iNote[];
    folders: iFolder[];
}

interface iSettingsExportData {
    version: number;
    type: 'settings';
    exportedAt: number;
    settings: {
        lightMode: boolean;
        editorWidth: number;
        confirmDeletions: boolean;
        showBlockBorders?: boolean;
        use24HourTime?: boolean;
        accentColor?: string;
        listOptions?: iListOptions;
        anchorStyle?: iAnchorStyle;
        palette?: iPalette;
    };
    blockPresets: iBlockStyle[];
}

// Export notes as JSON (notes and folders only)
const exportNotesAsJson = (notes: iNote[], folders: iFolder[]): string => {
    const exportData: iNotesExportData = {
        version: 1,
        type: 'notes',
        exportedAt: Date.now(),
        notes,
        folders,
    };
    return JSON.stringify(exportData, null, 2);
};

// Export settings as JSON (settings and presets)
const exportSettingsAsJson = (
    settings: {
        lightMode: boolean;
        editorWidth: number;
        confirmDeletions: boolean;
        showBlockBorders?: boolean;
        use24HourTime?: boolean;
        accentColor?: string;
        listOptions?: iListOptions;
        anchorStyle?: iAnchorStyle;
        palette?: iPalette;
    },
    blockPresets: iBlockStyle[]
): string => {
    const exportData: iSettingsExportData = {
        version: 1,
        type: 'settings',
        exportedAt: Date.now(),
        settings,
        blockPresets,
    };
    return JSON.stringify(exportData, null, 2);
};

/**
 * Parses an exported JSON string.
 * Handles the 'notes' and 'settings' exports and the legacy combined format
 * (no `type` field, but a `notes` array, with presets inside `settings`).
 * The `type` of the result tells the caller how to merge the data.
 * @returns The parsed data, or null if the input is invalid or unrecognized
 */
const importFromJson = (jsonString: string): {
    type: 'notes' | 'settings' | 'legacy';
    notes?: iNote[];
    folders?: iFolder[];
    settings?: {
        lightMode?: boolean;
        editorWidth?: number;
        confirmDeletions?: boolean;
        showBlockBorders?: boolean;
        use24HourTime?: boolean;
        accentColor?: string;
        listOptions?: iListOptions;
        anchorStyle?: iAnchorStyle;
        palette?: iPalette;
    };
    blockPresets?: iBlockStyle[];
} | null => {
    try {
        const data = JSON.parse(jsonString);
        if (!data.version) return null;

        // New format with type field
        if (data.type === 'notes') {
            return {
                type: 'notes',
                notes: data.notes || [],
                folders: data.folders || [],
            };
        }

        if (data.type === 'settings') {
            return {
                type: 'settings',
                settings: data.settings,
                blockPresets: data.blockPresets || [],
            };
        }

        // Legacy format (v1/v2 without type field) - treat as combined
        if (data.notes) {
            return {
                type: 'legacy',
                notes: data.notes,
                folders: data.folders || [],
                settings: data.settings,
                blockPresets: data.settings?.blockPresets,
            };
        }

        return null;
    } catch {
        return null;
    }
};

export type {
    iAppSettings,
    iBlockStyle,
    iChecklistData,
    iChecklistItem,
    iBlockListOptions,
    iAnchorStyle,
    tAnchorLine,
    iListOptions,
    tNumbering,
    tTextAlign,
    iSeparatorData,
    iTimerData,
    iTimerEntry,
    iTableData,
    tBlockData,
    tBlockKind,
    tSeparatorStyle,
    tPin,
    tSortMode,
    iFolder,
    tFormatMode,
    iHistoryEntry,
    iNote,
    iLockSetup,
    iNotesState,
    tSettingsPage,
    iPalette,
    iPaletteSlot,
    iTextBlock,
    tPaletteKind,
    iWord,
    iWordFormat,
};

export {
    FORMAT_COLORS,
    DEFAULT_BORDER_GAP,
    DEFAULT_BLOCK_GAP,
    MAX_BLOCK_GAP,
    SEPARATOR_STYLES,
    SEPARATOR_SIZES,
    SEPARATOR_WIDTHS,
    MIN_SEPARATOR_WIDTH,
    MAX_SEPARATOR_WIDTH,
    MIN_BLOCK_GAP,
    HYPERLINKS_ENABLED,

    blockText,
    contentText,
    DEFAULT_TIMER_MS,
    textWords,
    wordsText,
    isBlockBlank,
    createBlock,
    cloneBlock,
    createBlockOfKind,
    createFolder,
    createNote,
    createWord,
    deserializeNote,
    exportNotesAsJson,
    exportNotesAsText,
    exportSettingsAsJson,
    importFromJson,
    serializeNote,
};