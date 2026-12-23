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

// What is said while the voice mode is on, as what the app does with it

// The parts of the screen that "scroll down" can move
type tVoiceRegion = 'note' | 'sidebar' | 'hints' | 'settings';
type tVoiceScroll = 'up' | 'down' | 'top' | 'bottom';
type tVoiceSpace = 'notes' | 'templates' | 'trash' | 'archive';

type tVoiceCommand =
    | { type: 'new-note' }
    | { type: 'new-block' }
    | { type: 'from-template' }
    | { type: 'select-block'; index: number } // 1 based, like the numbers that are shown
    | { type: 'type' }
    | { type: 'save' }
    | { type: 'settings' }
    | { type: 'close' }
    | { type: 'insert-date' }
    | { type: 'insert-time' }
    | { type: 'open-note'; noteId: string }
    | { type: 'open-folder'; folderId: string; open: boolean }
    | { type: 'space'; space: tVoiceSpace }
    | { type: 'sidebar'; open: boolean }
    | { type: 'hints'; open?: boolean } // Not set: the other way round than now
    | { type: 'scroll'; direction: tVoiceScroll; region?: tVoiceRegion }
    | { type: 'region'; region: tVoiceRegion }
    | { type: 'relative-block'; delta: 1 | -1 }
    | { type: 'add-component'; kind: 'checklist' | 'table' | 'timer' | 'code' }
    | { type: 'undo' }
    | { type: 'redo' }
    | { type: 'theme'; light?: boolean }
    | { type: 'quick-access' }
    | { type: 'stop' }
    | { type: 'unknown'; heard: string };

interface iVoiceNote {
    id: string;
    title: string;
}

const NUMBER_WORDS: Record<string, number> = {
    zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
    eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
    nineteen: 19, twenty: 20,
    // What a recognizer writes for a number that is said alone
    won: 1, to: 2, too: 2, for: 4, ate: 8,
};

// Lower case, no punctuation, one space between words
const normalize = (text: string): string =>
    text
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

const numberOf = (words: string): number | null => {
    if (/^\d{1,3}$/.test(words)) return Number(words);
    return words in NUMBER_WORDS ? NUMBER_WORDS[words] : null;
};

// What a recognizer makes of silence and noise
const NOISE = /^(you|thank you|thanks for watching|blank audio|silence|music|applause|noise|bye|uh|um|hmm|mhm|ah|oh)?$/;

const isNoise = (heard: string): boolean => {
    const bare = normalize(heard.replace(/[[(][^\])]*[\])]/g, ' '));
    return NOISE.test(bare);
};

const COMMANDS: [RegExp, tVoiceCommand][] = [
    [/^(?:(?:create|add|make) (?:a )?(?:new )?|new )note$/, { type: 'new-note' }],
    [/^(?:(?:create|add|make) (?:a )?(?:new )?|new )(?:text )?block$/, { type: 'new-block' }],
    [/^(new )?(note )?from (a )?template$/, { type: 'from-template' }],
    [/^(start )?(typing|dictation|dictate|type)( mode)?$/, { type: 'type' }],
    [/^(send it|send|save it|save|save note)$/, { type: 'save' }],
    [/^(open )?settings$/, { type: 'settings' }],
    [/^(close|exit|back from) settings$|^close( this)?$/, { type: 'close' }],
    [/^(insert|add|put in) (the |today s |todays )?(current )?date$|^today s date$|^date$/, { type: 'insert-date' }],
    [/^(insert|add|put in) (the |current )?(current )?time$|^time$/, { type: 'insert-time' }],
    [/^(stop|exit|end|quit|cancel) (listening|voice|voice mode|voice control)$|^stop$|^voice off$/, { type: 'stop' }],
    [/^(open |show |go to )?(the )?side ?bar$/, { type: 'sidebar', open: true }],
    [/^(close|hide) (the )?side ?bar$/, { type: 'sidebar', open: false }],
    [/^(show|open|expand) (the )?hints$/, { type: 'hints', open: true }],
    [/^(hide|close|collapse) (the )?hints$/, { type: 'hints', open: false }],
    [/^(toggle )?(the )?hints$/, { type: 'hints' }],
    [/^(open |show |go to )?(the )?(trash|bin)$/, { type: 'space', space: 'trash' }],
    [/^(open |show |go to )?(the )?archive$/, { type: 'space', space: 'archive' }],
    [/^(open |show |go to )?(the )?templates$/, { type: 'space', space: 'templates' }],
    [/^(show|open|go to) (the )?notes$/, { type: 'space', space: 'notes' }],
    [/^(focus |go to |show )?(the )?(note|editor)$/, { type: 'region', region: 'note' }],
    [/^(next|down) block$/, { type: 'relative-block', delta: 1 }],
    [/^(previous|last|up) block$/, { type: 'relative-block', delta: -1 }],
    [/^(new|add|insert) (a )?check ?list$/, { type: 'add-component', kind: 'checklist' }],
    [/^(new|add|insert) (a )?table$/, { type: 'add-component', kind: 'table' }],
    [/^(new|add|insert) (a )?timers?$/, { type: 'add-component', kind: 'timer' }],
    [/^(new|add|insert) (a )?code( block)?$/, { type: 'add-component', kind: 'code' }],
    [/^undo( that)?$/, { type: 'undo' }],
    [/^redo( that)?$/, { type: 'redo' }],
    [/^(switch to )?light mode$/, { type: 'theme', light: true }],
    [/^(switch to )?dark mode$/, { type: 'theme', light: false }],
    [/^(toggle )?(the )?(dark|light|theme)( mode)?( toggle)?$/, { type: 'theme' }],
    [/^(open |show )?quick (access|actions|menu)$/, { type: 'quick-access' }],
];

const REGIONS: Record<string, tVoiceRegion> = {
    sidebar: 'sidebar', 'side bar': 'sidebar', hints: 'hints', note: 'note', editor: 'note', page: 'note', settings: 'settings',
};
const DIRECTIONS: Record<string, tVoiceScroll> = {
    down: 'down', up: 'up', top: 'top', bottom: 'bottom', 'to top': 'top', 'to the top': 'top', 'to bottom': 'bottom', 'to the bottom': 'bottom',
};
const SCROLL = /^(?:scroll|scrawl|scrolled|stroll|troll|skroll|page)(?: (sidebar|side bar|hints|note|editor|page|settings))? (down|up|top|bottom|to top|to the top|to bottom|to the bottom)(?: (?:the )?(sidebar|side bar|hints|note|editor|page|settings))?$/;

// What is meant by a name: a note or a folder, exact first, in part only if one of them fits
const matchName = (
    name: string,
    notes: iVoiceNote[],
    folders: iVoiceNote[],
): { kind: 'note' | 'folder'; id: string } | null => {
    const all = [
        ...notes.map((item) => ({ kind: 'note' as const, id: item.id, title: normalize(item.title) })),
        ...folders.map((item) => ({ kind: 'folder' as const, id: item.id, title: normalize(item.title) })),
    ].filter(({ title }) => title);
    const exact = all.filter(({ title }) => title === name);
    if (exact.length) return exact[0];
    // A spoken title is rarely the whole of a long one
    if (name.length < 3) return null;
    const partial = all.filter(({ title }) => title.includes(name) || (title.length >= 4 && name.includes(title)));
    return partial.length === 1 ? partial[0] : null;
};

/**
 * The command of an utterance said while no text is being dictated. A number selects the block with it, what is the name of
 * a note (or that after "open") opens that note, anything else is unknown.
 */
const parseCommand = (heard: string, notes: iVoiceNote[], folders: iVoiceNote[] = []): tVoiceCommand => {
    const words = normalize(heard);
    if (!words) return { type: 'unknown', heard };

    for (const [pattern, command] of COMMANDS) {
        if (pattern.test(words)) return command;
    }

    const scroll = SCROLL.exec(words);
    if (scroll) {
        const region = scroll[1] ?? scroll[3];
        return { type: 'scroll', direction: DIRECTIONS[scroll[2]], region: region ? REGIONS[region] : undefined };
    }

    const block = /^(?:(?:go to|select|open|focus|jump to)\s+)?(?:(?:block|number|no|text)\s+)?(\S+)$/.exec(words);
    const index = block ? numberOf(block[1]) : null;
    if (index) return { type: 'select-block', index };

    const folder = /^(close|collapse|open|show|expand)? ?folder (.+)$/.exec(words);
    if (folder) {
        const match = matchName(folder[2], [], folders);
        if (match) return { type: 'open-folder', folderId: match.id, open: !/^(close|collapse)$/.test(folder[1] ?? '') };
        return { type: 'unknown', heard };
    }

    const name = words.replace(/^(open|go to|show|select|note|focus)( note)? /, '');
    const match = matchName(name, notes, folders);
    if (match?.kind === 'note') return { type: 'open-note', noteId: match.id };
    if (match) return { type: 'open-folder', folderId: match.id, open: true };
    return { type: 'unknown', heard };
};

interface iDictation {
    text: string; // What is typed, may be empty
    action?: 'send' | 'stop' | 'newline';
}

const TRAILING = /(?:^|\s)(send it|send|stop typing|stop dictation|new line|newline)[\s.!?]*$/i;

/**
 * What an utterance does while text is being dictated: it is typed, except "send it" (ends the dictation and saves), "stop
 * typing" (ends it) and "new line" at the end of it.
 */
const parseDictation = (heard: string): iDictation => {
    const text = heard.trim();
    const match = TRAILING.exec(text);
    if (!match) return { text };
    const said = match[1].toLowerCase();
    const action = said.startsWith('send') ? 'send' : said.startsWith('stop') ? 'stop' : 'newline';
    return { text: text.slice(0, match.index).trim(), action };
};

// What can be said and what it does, shown as hints while the mode is on
const COMMAND_HINTS: { title: string; hints: { say: string; does: string }[] }[] = [
    {
        title: 'Notes',
        hints: [
            { say: '"New note"', does: 'Creates a note' },
            { say: 'A note\'s name', does: 'Opens that note' },
            { say: 'A folder\'s name', does: 'Opens that folder in the sidebar' },
            { say: '"Close folder" and a name', does: 'Closes that folder' },
            { say: '"Trash", "Archive", "Templates", "Show notes"', does: 'Switches the list of the sidebar' },
            { say: '"From template"', does: 'Opens the templates of the quick access' },
        ],
    },
    {
        title: 'Blocks',
        hints: [
            { say: 'A number', does: 'Selects the block with that number' },
            { say: '"Next block", "Previous block"', does: 'Moves the selection' },
            { say: '"New block"', does: 'Adds a block' },
            { say: '"New checklist", "New table", "New timer", "New code"', does: 'Adds that component' },
            { say: '"Type"', does: 'Dictates into the selected block' },
            { say: '"Send it"', does: 'Ends dictating and saves' },
            { say: '"New line", "Stop typing"', does: 'At the end of a sentence while typing' },
            { say: '"Insert date", "Insert time"', does: 'Writes it at the caret' },
        ],
    },
    {
        title: 'App',
        hints: [
            { say: '"Sidebar", "Close sidebar"', does: 'Shows or hides the sidebar' },
            { say: '"Scroll down", "Scroll up"', does: 'Scrolls what you spoke to last: note, sidebar or hints' },
            { say: '"Scroll to top", "Scroll to bottom"', does: 'The same, all the way' },
            { say: '"Scroll sidebar down"', does: 'Names the part to scroll (sidebar, note, hints, settings)' },
            { say: '"Note"', does: 'Scrolling goes to the note again' },
            { say: '"Save"', does: 'Saves' },
            { say: '"Undo", "Redo"', does: 'Takes back or repeats a change' },
            { say: '"Light mode", "Dark mode"', does: 'Switches the colors' },
            { say: '"Quick access"', does: 'Opens the quick access menu' },
            { say: '"Settings", "Close"', does: 'Opens or leaves the settings' },
            { say: '"Hints"', does: 'Opens or closes this list' },
            { say: '"Stop listening"', does: 'Leaves the voice mode' },
        ],
    },
];

export type { iDictation, iVoiceNote, tVoiceCommand, tVoiceRegion, tVoiceScroll, tVoiceSpace };
export { COMMAND_HINTS, isNoise, normalize, parseCommand, parseDictation };
