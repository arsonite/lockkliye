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

import { useEffect, useState } from 'react';

import {
    CalendarIcon,
    ChecklistIcon,
    ContrastIcon,
    MicIcon,
    NoteIcon,
    PlusIcon,
    QuickAccessIcon,
    SaveIcon,
    SettingsIcon,
    TableIcon,
    TemplateIcon,
    TimerIcon,
} from '@teatype/icons';

import type { tBlockKind } from '@/types';

interface iQuickAccessProps {
    open: boolean;
    templates: { id: string; title: string }[];
    lightMode: boolean;
    voiceOn: boolean;
    hasNote: boolean; // The actions of the note need one that is open
    onClose: () => void;
    onNewNote: () => void;
    onNewFromTemplate: (templateId: string) => void;
    onSave: () => void;
    onOpenSettings: () => void;
    onToggleLightMode: () => void;
    onToggleVoice: () => void;
    onInsertDate: () => void;
    onInsertTime: () => void;
    onNewBlock: () => void;
    onAddComponent: (kind: tBlockKind) => void;
}

interface iAction {
    id: string;
    label: string;
    icon: React.ReactNode;
    run: () => void;
    off?: boolean;
    active?: boolean;
}

/**
 * The quick access menu: what is needed most, one tap away. It comes down from the top edge by a swipe on a phone, the
 * shortcut and the sidebar open it everywhere. Its buttons do not take the focus, so the inserts land where the caret was.
 */
const QuickAccess: React.FC<iQuickAccessProps> = (props) => {
    const { open, templates, lightMode, voiceOn, hasNote, onClose } = props;
    const [choosing, setChoosing] = useState(false);

    useEffect(() => {
        if (!open) setChoosing(false);
    }, [open]);

    useEffect(() => {
        if (!open) return;
        const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open, onClose]);

    if (!open) return null;

    const done = (run: () => void) => () => {
        onClose();
        run();
    };

    const groups: { title: string; actions: iAction[] }[] = [
        {
            title: 'Create',
            actions: [
                { id: 'new-note', label: 'New note', icon: <PlusIcon />, run: done(props.onNewNote) },
                {
                    id: 'from-template',
                    label: 'From template',
                    icon: <TemplateIcon />,
                    run: () => setChoosing((value) => !value),
                    active: choosing,
                    off: templates.length === 0,
                },
            ],
        },
        {
            title: 'App',
            actions: [
                { id: 'save', label: 'Save', icon: <SaveIcon />, run: done(props.onSave) },
                { id: 'voice', label: voiceOn ? 'Stop voice mode' : 'Voice mode', icon: <MicIcon />, run: done(props.onToggleVoice), active: voiceOn },
                { id: 'theme', label: lightMode ? 'Dark mode' : 'Light mode', icon: <ContrastIcon />, run: done(props.onToggleLightMode) },
                { id: 'settings', label: 'Settings', icon: <SettingsIcon />, run: done(props.onOpenSettings) },
            ],
        },
        {
            title: 'This note',
            actions: [
                { id: 'date', label: 'Insert date', icon: <CalendarIcon />, run: done(props.onInsertDate), off: !hasNote },
                { id: 'time', label: 'Insert time', icon: <TimerIcon />, run: done(props.onInsertTime), off: !hasNote },
                { id: 'block', label: 'New block', icon: <NoteIcon />, run: done(props.onNewBlock), off: !hasNote },
                { id: 'checklist', label: 'Checklist', icon: <ChecklistIcon />, run: done(() => props.onAddComponent('checklist')), off: !hasNote },
                { id: 'table', label: 'Table', icon: <TableIcon />, run: done(() => props.onAddComponent('table')), off: !hasNote },
                { id: 'timer', label: 'Timers', icon: <TimerIcon />, run: done(() => props.onAddComponent('timer')), off: !hasNote },
            ],
        },
    ];

    return (
        <div className='quick-access' role='dialog' aria-label='Quick access' onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
            <div className='quick-access__panel'>
                <div className='quick-access__header'>
                    <QuickAccessIcon />
                    <span>Quick access</span>
                    <button type='button' className='quick-access__close' onClick={onClose} aria-label='Close'>
                        Close
                    </button>
                </div>
                {groups.map((group) => (
                    <section key={group.title} className='quick-access__group'>
                        <h4>{group.title}</h4>
                        <div className='quick-access__grid'>
                            {group.actions.map((action) => (
                                <button
                                    key={action.id}
                                    type='button'
                                    className={`quick-access__action ${action.active ? 'quick-access__action--active' : ''}`}
                                    disabled={action.off}
                                    onPointerDown={(event) => event.preventDefault()}
                                    onClick={action.run}
                                >
                                    {action.icon}
                                    <span>{action.label}</span>
                                </button>
                            ))}
                        </div>
                        {group.title === 'Create' && choosing && (
                            <div className='quick-access__templates'>
                                {templates.map((template) => (
                                    <button
                                        key={template.id}
                                        type='button'
                                        onPointerDown={(event) => event.preventDefault()}
                                        onClick={done(() => props.onNewFromTemplate(template.id))}
                                    >
                                        {template.title.trim() || 'Untitled template'}
                                    </button>
                                ))}
                            </div>
                        )}
                    </section>
                ))}
            </div>
        </div>
    );
};

export { QuickAccess };
