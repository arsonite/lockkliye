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
];

/**
 * The command of an utterance said while no text is being dictated. A number selects the block with it, what is the name of
 * a note (or that after "open") opens that note, anything else is unknown.
 */
const parseCommand = (heard: string, notes: iVoiceNote[]): tVoiceCommand => {
    const words = normalize(heard);
    if (!words) return { type: 'unknown', heard };

    for (const [pattern, command] of COMMANDS) {
        if (pattern.test(words)) return command;
    }

    const block = /^(?:(?:go to|select|open|focus|jump to)\s+)?(?:(?:block|number|no|text)\s+)?(\S+)$/.exec(words);
    const index = block ? numberOf(block[1]) : null;
    if (index) return { type: 'select-block', index };

    const name = words.replace(/^(open|go to|show|select|note|focus)( note)? /, '');
    const titles = notes.map((note) => ({ note, title: normalize(note.title) })).filter(({ title }) => title);
    const exact = titles.find(({ title }) => title === name);
    if (exact) return { type: 'open-note', noteId: exact.note.id };
    // Said in part: only if one note fits, a spoken title is rarely the whole of a long one
    if (name.length >= 3) {
        const partial = titles.filter(({ title }) => title.includes(name) || (title.length >= 4 && name.includes(title)));
        if (partial.length === 1) return { type: 'open-note', noteId: partial[0].note.id };
    }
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
const COMMAND_HINTS: { say: string; does: string }[] = [
    { say: '"New note"', does: 'Creates a note' },
    { say: 'A note\'s name', does: 'Opens that note' },
    { say: '"New block"', does: 'Adds a block' },
    { say: 'A number', does: 'Selects the block with that number' },
    { say: '"Type"', does: 'Dictates into the selected block' },
    { say: '"Send it"', does: 'Ends dictating and saves' },
    { say: '"Insert date"', does: 'Writes the date' },
    { say: '"Settings"', does: 'Opens the settings' },
    { say: '"Stop listening"', does: 'Leaves the voice mode' },
];

export type { iDictation, iVoiceNote, tVoiceCommand };
export { COMMAND_HINTS, isNoise, normalize, parseCommand, parseDictation };
