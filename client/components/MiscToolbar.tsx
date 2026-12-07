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

// TeaType
import { TeaButton } from '@teatype/components';
import { AnchorPlusIcon, LockIcon, UnlockIcon, WorkspaceIcon } from '@teatype/icons';

// React imports
import { useState } from 'react';

// Hooks
import useHeldModifiers from '@/hooks/useHeldModifiers';

// Types
import type { iNote, tFormatMode } from '@/types';

// Utility
import { shortcutBase, shortcutKey, shortcutText } from '@/tools/shortcuts';

interface iMiscToolbarProps {
    locked?: boolean; // The note has a lock, only then there is a button for it
    unlocked: boolean; // Locked notes are readable right now
    onLockAll: () => void;
    // Without these there is no anchor button, a locked note has no words to anchor
    formatMode?: tFormatMode;
    anchorNotes?: iNote[];
    selectedAnchorId?: string | null;
    onAnchorChange?: (noteId: string) => void;
    onFormatModeChange?: (mode: tFormatMode) => void;
    workspaceOpen?: boolean;
    workspaceCount?: number; // The blocks in the workspace, shown on its button
    onWorkspaceToggle?: () => void; // No button for the workspace where there is none to open
}

// The second bar, next to the one for formatting: things that are not about the text, like locking the notes or the workspace
const MiscToolbar: React.FC<iMiscToolbarProps> = ({
    locked = true,
    unlocked,
    onLockAll,
    formatMode,
    anchorNotes = [],
    selectedAnchorId,
    onAnchorChange,
    onFormatModeChange,
    workspaceOpen, workspaceCount = 0,
    onWorkspaceToggle,
}) => {
    const heldModifiers = useHeldModifiers();
    const hinted = heldModifiers === shortcutBase('lockAll').toLowerCase();
    const anchorHinted = heldModifiers === shortcutBase('anchor').toLowerCase();
    const [anchorQuery, setAnchorQuery] = useState('');
    const matchingAnchors = anchorNotes.filter((note) =>
        note.title.toLowerCase().includes(anchorQuery.trim().toLowerCase()),
    );
    const workspaceHinted = heldModifiers === shortcutBase('toggleWorkspace').toLowerCase();

    // Anchor mode applies the chosen anchor note to the words that are clicked
    const toggleAnchorMode = () => {
        setAnchorQuery('');
        onFormatModeChange?.(formatMode === 'anchor' ? null : 'anchor');
    };

    return (
        <div className='floating-toolbar floating-toolbar--misc'>
            <div className='floating-toolbar__inner'>
                {locked && (
                    <TeaButton
                        variant='borderless'
                        size='xs'
                        iconOnly
                        disableRipple
                        className={`floating-toolbar__lock ${unlocked ? 'floating-toolbar__lock--open' : ''} ${hinted ? 'floating-toolbar__btn--hint' : ''}`}
                        onClick={onLockAll}
                        onMouseDown={(e) => e.preventDefault()}
                        disabled={!unlocked}
                        title={
                            unlocked
                                ? `Lock all notes (${shortcutText('lockAll')}), they also lock after 10 minutes without input`
                                : 'All notes are locked'
                        }
                    >
                        {unlocked ? <UnlockIcon /> : <LockIcon />}
                        {hinted && <span className='floating-toolbar__key'>{shortcutKey('lockAll')}</span>}
                    </TeaButton>
                )}
                {onAnchorChange && (
                    <div className='floating-toolbar__size-wrapper'>
                        <TeaButton
                            variant='borderless'
                            size='xs'
                            iconOnly
                            disableRipple
                            active={formatMode === 'anchor'}
                            className={anchorHinted ? 'floating-toolbar__btn--hint' : undefined}
                            onClick={toggleAnchorMode}
                            onMouseDown={(e) => e.preventDefault()}
                            title={`Anchor (${shortcutText('anchor')}): click words to link them to an anchor note, Ctrl+click opens it`}
                        >
                            <span className='floating-toolbar__icon'>
                                <AnchorPlusIcon />
                            </span>
                            {anchorHinted && <span className='floating-toolbar__key'>{shortcutKey('anchor')}</span>}
                        </TeaButton>

                        {formatMode === 'anchor' && (
                            <div className='floating-toolbar__size-menu floating-toolbar__anchor-menu'>
                                {anchorNotes.length === 0 ? (
                                    <div className='floating-toolbar__anchor-empty'>
                                        No anchor notes yet. Use the bookmark button next to a note title.
                                    </div>
                                ) : (
                                    <>
                                        <input
                                            className='floating-toolbar__anchor-search'
                                            type='search'
                                            placeholder='Search anchors...'
                                            value={anchorQuery}
                                            onChange={(e) => setAnchorQuery(e.target.value)}
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter' && matchingAnchors.length > 0) {
                                                    onAnchorChange(matchingAnchors[0].id);
                                                }
                                            }}
                                        />
                                        <div className='floating-toolbar__anchor-list'>
                                            {matchingAnchors.length === 0 ? (
                                                <div className='floating-toolbar__anchor-empty'>No match</div>
                                            ) : (
                                                matchingAnchors.map((note) => (
                                                    <TeaButton
                                                        key={note.id}
                                                        variant='borderless'
                                                        size='small'
                                                        fullWidth
                                                        align='start'
                                                        active={note.id === selectedAnchorId}
                                                        onClick={() => onAnchorChange(note.id)}
                                                        onMouseDown={(e) => e.preventDefault()}
                                                    >
                                                        {note.title}
                                                    </TeaButton>
                                                ))
                                            )}
                                        </div>
                                    </>
                                )}
                            </div>
                        )}
                    </div>
                )}
                {onWorkspaceToggle && (
                    <TeaButton
                        variant='borderless'
                        size='xs'
                        iconOnly
                        disableRipple
                        active={workspaceOpen}
                        className={workspaceHinted ? 'floating-toolbar__btn--hint' : undefined}
                        onClick={onWorkspaceToggle}
                        onMouseDown={(e) => e.preventDefault()}
                        title={`${workspaceOpen ? 'Close' : 'Open'} the workspace for comments, drafts and unfinished text (${shortcutText('toggleWorkspace')})${workspaceCount > 0 ? `, ${workspaceCount} in it` : ''}`}
                    >
                        <WorkspaceIcon />
                        {workspaceCount > 0 && (
                            <span className='floating-toolbar__badge'>{workspaceCount > 9 ? '9+' : workspaceCount}</span>
                        )}
                        {workspaceHinted && <span className='floating-toolbar__key'>{shortcutKey('toggleWorkspace')}</span>}
                    </TeaButton>
                )}
            </div>
        </div>
    );
};

export default MiscToolbar;
