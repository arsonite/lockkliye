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
type tVoiceRegion = 'note' | 'sidebar' | 'hints' | 'settings' | 'picker';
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
    | { type: 'pick'; kind: 'note' | 'folder'; query: string } // A numbered list to choose from, narrowed by what was said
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
    [/^(close|exit|back from) settings$|^(close|cancel|never mind|nevermind)( this)?$/, { type: 'close' }],
    [/^(insert|add|put in) (the |today s |todays )?(current )?date$|^today s date$|^date$/, { type: 'insert-date' }],
    [/^(insert|add|put in) (the |current )?(current )?time$|^time$/, { type: 'insert-time' }],
    [/^(stop|exit|end|quit|cancel) (listening|voice|voice mode|voice control)$|^stop$|^voice off$/, { type: 'stop' }],
    [/^(?:open|pick|choose|list|select) (?:a |the )?note$/, { type: 'pick', kind: 'note', query: '' }],
    [/^(?:(?:open|pick|choose|list|select|show) (?:a |the )?)?folders?$/, { type: 'pick', kind: 'folder', query: '' }],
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
];

const REGIONS: Record<string, tVoiceRegion> = {
    sidebar: 'sidebar', 'side bar': 'sidebar', hints: 'hints', note: 'note', editor: 'note', page: 'note', settings: 'settings',
};
const DIRECTIONS: Record<string, tVoiceScroll> = {
    down: 'down', up: 'up', top: 'top', bottom: 'bottom', 'to top': 'top', 'to the top': 'top', 'to bottom': 'bottom', 'to the bottom': 'bottom',
};
const SCROLL = /^(?:scroll|scrawl|scrolled|stroll|troll|skroll|page)(?: (sidebar|side bar|hints|note|editor|page|settings))? (down|up|top|bottom|to top|to the top|to bottom|to the bottom)(?: (?:the )?(sidebar|side bar|hints|note|editor|page|settings))?$/;

// How alike two words sound, 0 to 1: by letters, and by their consonants, since a recognizer gets vowels wrong most often
const distance = (a: string, b: string): number => {
    let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
    for (let i = 1; i <= a.length; i++) {
        const row = [i];
        for (let j = 1; j <= b.length; j++) {
            row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        }
        previous = row;
    }
    return previous[b.length];
};

const skeleton = (word: string): string => word.charAt(0) + word.slice(1).replace(/[aeiouyhw]/g, '').replace(/(.)\1+/g, '$1');

const similarity = (a: string, b: string): number => {
    if (a === b) return 1;
    const letters = 1 - distance(a, b) / Math.max(a.length, b.length);
    const [sa, sb] = [skeleton(a), skeleton(b)];
    const sounds = sa.length >= 2 && sb.length >= 2 ? 1 - distance(sa, sb) / Math.max(sa.length, sb.length) : 0;
    return Math.max(letters, sounds * 0.9);
};

// Words and phrases are compared as wholes, and word by word when they have as many words
const phraseSimilarity = (a: string, b: string): number => {
    const whole = similarity(a, b);
    const [wa, wb] = [a.split(' '), b.split(' ')];
    if (wa.length !== wb.length || wa.length === 1) return whole;
    return Math.max(whole, wa.reduce((sum, word, index) => sum + similarity(word, wb[index]), 0) / wa.length);
};

// What is meant by a name: a note or a folder, exact first, in part only if one of them fits
const matchName = (
    name: string,
    notes: iVoiceNote[],
    folders: iVoiceNote[],
    fuzzy = false,
): { kind: 'note' | 'folder'; id: string } | null => {
    const all = [
        ...notes.map((item) => ({ kind: 'note' as const, id: item.id, title: normalize(item.title) })),
        ...folders.map((item) => ({ kind: 'folder' as const, id: item.id, title: normalize(item.title) })),
    ].filter(({ title }) => title);
    if (fuzzy) {
        // The start of a title as long as what was said counts too, a spoken title is rarely the whole of a long one
        const count = name.split(' ').length;
        const scored = all
            .map((item) => ({ item, score: Math.max(phraseSimilarity(name, item.title), phraseSimilarity(name, item.title.split(' ').slice(0, count).join(' '))) }))
            .sort((x, y) => y.score - x.score);
        if (scored[0] && scored[0].score >= NAME_SIMILARITY && (!scored[1] || scored[0].score - scored[1].score >= 0.08)) return scored[0].item;
        return null;
    }
    const exact = all.filter(({ title }) => title === name);
    if (exact.length) return exact[0];
    if (name.length < 3) return null;
    const partial = all.filter(({ title }) => title.includes(name) || (title.length >= 4 && name.includes(title)));
    return partial.length === 1 ? partial[0] : null;
};

const NAME_SIMILARITY = 0.78;
const COMMAND_SIMILARITY = 0.75;

// The phrases that stand for the commands, what is heard is matched against them by likeness when it is no command as such
const PHRASES = [
    'new note', 'new block', 'from template', 'type', 'typing', 'send it', 'save', 'settings', 'close settings',
    'insert date', 'insert time', 'stop listening', 'sidebar', 'close sidebar', 'show hints', 'hide hints', 'hints',
    'trash', 'archive', 'templates', 'show notes', 'next block', 'previous block', 'new checklist', 'new table',
    'new timer', 'new code', 'undo', 'redo', 'light mode', 'dark mode', 'scroll down', 'scroll up', 'scroll to top',
    'scroll to bottom', 'note', 'open note', 'open folder',
];

// What a recognizer writes for the words of the commands
const HOMOPHONES: Record<string, string> = {
    blog: 'block', black: 'block', blocks: 'block', plock: 'block', lock: 'block', hint: 'hints', hence: 'hints', hands: 'hints',
    tight: 'type', tape: 'type', pipe: 'type', hype: 'type', troll: 'scroll', stroll: 'scroll', scrawl: 'scroll', scrolled: 'scroll',
    skroll: 'scroll', you: 'new', knew: 'new', nu: 'new', setting: 'settings', template: 'templates', checklists: 'checklist', timers: 'timer',
};
const VOCABULARY = Array.from(
    new Set([...PHRASES.flatMap((phrase) => phrase.split(' ')), 'block', 'folder', 'scroll', 'open', 'close', 'show', 'down', 'up', 'top', 'bottom']),
).filter((word) => word.length >= 3);

// Every word that is not one of the commands as the one it sounds like
const correctWords = (words: string): string =>
    words
        .split(' ')
        .map((word) => {
            if (VOCABULARY.includes(word) || numberOf(word) !== null || word.length < 3) return word;
            if (HOMOPHONES[word]) return HOMOPHONES[word];
            const best = VOCABULARY.map((candidate) => ({ candidate, score: similarity(word, candidate) })).sort((x, y) => y.score - x.score)[0];
            return best && best.score >= 0.8 ? best.candidate : word;
        })
        .join(' ');

// "open note X" and "open folder X" name what the name is of, so only those are searched; by likeness too. A name that is not found
// gives a numbered list of the likeliest ones to choose from (a pick). For a note the general match goes first, since its title
// may start with "note".
const PREFIXED = /^(?:(close|collapse|open|show|expand|go to|select|focus) )?(note|folder) (.+)$/;

const parsePrefixed = (words: string, notes: iVoiceNote[], folders: iVoiceNote[]): tVoiceCommand | undefined => {
    const found = PREFIXED.exec(words);
    if (!found) return undefined;
    const [, verb = '', kind, name] = found;
    if (kind === 'note') {
        if (/^(close|collapse)$/.test(verb)) return undefined;
        const match = matchName(name, notes, []) ?? matchName(name, notes, [], true);
        return match ? { type: 'open-note', noteId: match.id } : { type: 'pick', kind: 'note', query: name };
    }
    const match = matchName(name, [], folders) ?? matchName(name, [], folders, true);
    if (!match) return /^(close|collapse)$/.test(verb) ? { type: 'unknown', heard: words } : { type: 'pick', kind: 'folder', query: name };
    return { type: 'open-folder', folderId: match.id, open: !/^(close|collapse)$/.test(verb) };
};

// The first words (where the verb and the "note" or "folder" are said) corrected, the name after them as it was
const correctHead = (words: string): string => {
    const parts = words.split(' ');
    return [correctWords(parts.slice(0, 3).join(' ')), ...parts.slice(3)].join(' ');
};

// The commands that are said in a fixed way, undefined for anything else
const parseFixed = (words: string): tVoiceCommand | undefined => {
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

    return undefined;
};

/**
 * The command of an utterance said while no text is being dictated. A number selects the block with it, what is the name of
 * a note or a folder (or that after "open") opens it. What is not exactly that is tried again by what it sounds like: the
 * words of the commands corrected, then the whole matched to the commands and the names by likeness. Anything else is unknown.
 */
const parseCommand = (heard: string, notes: iVoiceNote[], folders: iVoiceNote[] = []): tVoiceCommand => {
    const words = normalize(heard);
    if (!words) return { type: 'unknown', heard };

    const fixed = parseFixed(words);
    if (fixed) return fixed;

    const prefixed = parsePrefixed(words, notes, folders);
    if (prefixed && (prefixed.type !== 'pick' || prefixed.kind === 'folder')) return prefixed;

    // Said with "note" it is a note, a folder is not looked for; the title may start with "note" itself
    const noteOnly = /^(?:(?:open|go to|show|select|focus) )?note /.test(words);
    const pool = noteOnly ? [] : folders;
    const name = words.replace(/^(open|go to|show|select|focus) /, '');
    if (name === 'note') return { type: 'unknown', heard };
    const match = matchName(name, notes, pool);
    if (match?.kind === 'note') return { type: 'open-note', noteId: match.id };
    if (match) return { type: 'open-folder', folderId: match.id, open: true };
    if (prefixed) return prefixed;

    // The same with the words of the commands corrected, "blog two" is block two
    const corrected = correctWords(words);
    if (corrected !== words) {
        const again = parseFixed(corrected);
        if (again) return again;
        const prefixedAgain = parsePrefixed(correctHead(words), notes, folders);
        if (prefixedAgain) return prefixedAgain;
    }

    // A command by likeness, unless a name is more like it. Close seconds that do something else are too risky to guess.
    const ranked = PHRASES.map((phrase) => ({ phrase, score: phraseSimilarity(corrected, phrase) })).sort((x, y) => y.score - x.score);
    const best = ranked[0];
    const bestCommand = best && best.score >= COMMAND_SIMILARITY ? parseFixed(best.phrase) : undefined;
    const rival = bestCommand
        ? ranked.slice(1).find((other) => other.score > best.score - 0.06 && JSON.stringify(parseFixed(other.phrase)) !== JSON.stringify(bestCommand))
        : undefined;
    const like = matchName(name, notes, pool, true);
    const likeScore = like
        ? Math.max(
              ...[...notes, ...folders].filter((item) => item.id === like.id).map((item) => phraseSimilarity(name, normalize(item.title))),
          )
        : 0;
    if (like && (!bestCommand || likeScore > best.score)) {
        return like.kind === 'note' ? { type: 'open-note', noteId: like.id } : { type: 'open-folder', folderId: like.id, open: true };
    }
    if (bestCommand && !rival) return bestCommand;
    return { type: 'unknown', heard };
};

// The command as it is shown next to what was heard, '' for what is no command
const describeCommand = (command: tVoiceCommand, notes: iVoiceNote[], folders: iVoiceNote[]): string => {
    const title = (items: iVoiceNote[], id: string) => items.find((item) => item.id === id)?.title ?? '';
    switch (command.type) {
        case 'new-note':
            return 'New note';
        case 'new-block':
            return 'New block';
        case 'from-template':
            return 'From template';
        case 'select-block':
            return `Block ${command.index}`;
        case 'type':
            return 'Type';
        case 'save':
            return 'Save';
        case 'settings':
            return 'Settings';
        case 'close':
            return 'Close';
        case 'insert-date':
            return 'Insert date';
        case 'insert-time':
            return 'Insert time';
        case 'open-note':
            return `Open note "${title(notes, command.noteId)}"`;
        case 'open-folder':
            return `${command.open ? 'Open' : 'Close'} folder "${title(folders, command.folderId)}"`;
        case 'pick':
            return command.query ? `Choose a ${command.kind} like "${command.query}"` : `Choose a ${command.kind}`;
        case 'space':
            return `Show ${command.space}`;
        case 'sidebar':
            return command.open ? 'Sidebar' : 'Close sidebar';
        case 'hints':
            return command.open === undefined ? 'Hints' : command.open ? 'Show hints' : 'Hide hints';
        case 'scroll':
            return `Scroll ${command.direction === 'top' ? 'to top' : command.direction === 'bottom' ? 'to bottom' : command.direction}${command.region ? ` (${command.region})` : ''}`;
        case 'region':
            return 'Note';
        case 'relative-block':
            return command.delta === 1 ? 'Next block' : 'Previous block';
        case 'add-component':
            return `New ${command.kind}`;
        case 'undo':
            return 'Undo';
        case 'redo':
            return 'Redo';
        case 'theme':
            return command.light === undefined ? 'Switch colors' : command.light ? 'Light mode' : 'Dark mode';
        case 'stop':
            return 'Stop listening';
        default:
            return '';
    }
};

// The notes or folders to choose from for what was said: the ones it is like, best first; all of them if none is
const PICK_LIMIT = 20;
const rankItems = (items: iVoiceNote[], query: string, limit = PICK_LIMIT): iVoiceNote[] => {
    const wanted = normalize(query);
    if (!wanted) return items.slice(0, limit);
    const queryWords = wanted.split(' ');
    const scored = items
        .map((item) => {
            const title = normalize(item.title);
            if (!title) return { item, score: 0 };
            if (title.includes(wanted) || (title.length >= 4 && wanted.includes(title))) return { item, score: 1 };
            const words = title.split(' ');
            const wordScore = Math.max(...queryWords.flatMap((word) => words.map((other) => similarity(word, other)))) * 0.85;
            return { item, score: Math.max(phraseSimilarity(wanted, title), wordScore) };
        })
        .filter(({ score }) => score >= 0.55)
        .sort((x, y) => y.score - x.score);
    return (scored.length ? scored.map(({ item }) => item) : items).slice(0, limit);
};

interface iDictation {
    text: string; // What is typed, may be empty
    action?: 'send' | 'stop' | 'newline';
}

const TRAILING = /(?:^|\s)(send it|sent it|send|stop typing|stop dictation|stop dictating|new line|newline)[\s.!?]*$/i;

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
            { say: '"Open note" and a name', does: 'Opens that note, or lists the likeliest to choose from' },
            { say: '"Open note" alone', does: 'Lists the notes with numbers, say a number to open one' },
            { say: '"Open folder" and a name, or alone', does: 'The same for the folders of the sidebar' },
            { say: '"Close folder" and a name', does: 'Closes that folder' },
            { say: 'Just a name', does: 'Opens the note or folder with it' },
            { say: '"Trash", "Archive", "Templates", "Show notes"', does: 'Switches the list of the sidebar' },
            { say: '"From template"', does: 'Opens the templates' },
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
            { say: '"Settings", "Close"', does: 'Opens or leaves the settings' },
            { say: '"Hints"', does: 'Opens or closes this list' },
            { say: '"Stop listening"', does: 'Leaves the voice mode' },
        ],
    },
];

export type { iDictation, iVoiceNote, tVoiceCommand, tVoiceRegion, tVoiceScroll, tVoiceSpace };
export { COMMAND_HINTS, describeCommand, isNoise, normalize, parseCommand, parseDictation, rankItems };
