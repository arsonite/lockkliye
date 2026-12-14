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
import { BookmarkIcon, LockIcon, TrashIcon, UnlockIcon, WarningIcon, WorkspaceIcon } from '@teatype/icons';

// Hooks
import useHeldModifiers from '@/hooks/useHeldModifiers';

// Types
// Utility
import { shortcutBase, shortcutKey, shortcutText } from '@/tools/shortcuts';

interface iMiscToolbarProps {
    locked?: boolean; // The note has a lock, only then there is a button for it
    unlocked: boolean; // Locked notes are readable right now
    onLockAll: () => void;
    onLockNote?: () => void; // A note without a lock gets a padlock that puts one on it
    // The button that makes the note an anchor, templates have none
    isAnchor?: boolean;
    onToggleAnchor?: () => void;
    workspaceOpen?: boolean;
    workspaceCount?: number; // The blocks in the workspace, shown on its button
    onWorkspaceToggle?: () => void; // No button for the workspace where there is none to open
    trashOpen?: boolean;
    trashCount?: number; // The blocks deleted from the note, shown on the button of its trash
    onTrashToggle?: () => void;
    // Another version of the note lost against a newer one: the button opens both so that the user can choose
    conflictPreview?: string;
    onConflictOpen?: () => void;
}

// The second bar, next to the one for formatting: things that are not about the text, like locking the notes or the workspace
const MiscToolbar: React.FC<iMiscToolbarProps> = ({
    locked = true,
    unlocked,
    onLockAll,
    onLockNote,
    isAnchor,
    onToggleAnchor,
    workspaceOpen, workspaceCount = 0,
    onWorkspaceToggle,
    trashOpen, trashCount = 0,
    onTrashToggle,
    conflictPreview,
    onConflictOpen,
}) => {
    const heldModifiers = useHeldModifiers();
    const hinted = heldModifiers === shortcutBase('lockAll').toLowerCase();
    const workspaceHinted = heldModifiers === shortcutBase('toggleWorkspace').toLowerCase();
    const trashHinted = heldModifiers === shortcutBase('toggleTrash').toLowerCase();

    return (
        <div className='floating-toolbar floating-toolbar--misc'>
            <div className='floating-toolbar__inner'>
                {onConflictOpen && (
                    <TeaButton
                        variant='borderless'
                        size='xs'
                        iconOnly
                        disableRipple
                        className='floating-toolbar__conflict'
                        onClick={onConflictOpen}
                        onMouseDown={(e) => e.preventDefault()}
                        title={`Another version of this note exists. Click to choose.${conflictPreview ? `\n\n${conflictPreview}` : ''}`}
                    >
                        <WarningIcon />
                    </TeaButton>
                )}
                {!locked && onLockNote && (
                    <TeaButton
                        variant='borderless'
                        size='xs'
                        iconOnly
                        disableRipple
                        onClick={onLockNote}
                        onMouseDown={(e) => e.preventDefault()}
                        title='Lock this note with the password'
                    >
                        <LockIcon />
                    </TeaButton>
                )}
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
                {onToggleAnchor && (
                    <TeaButton
                        variant='borderless'
                        size='xs'
                        iconOnly
                        disableRipple
                        active={isAnchor}
                        onClick={onToggleAnchor}
                        onMouseDown={(e) => e.preventDefault()}
                        title={
                            isAnchor
                                ? 'This note is an anchor. Click to stop it being one.'
                                : 'Make this note an anchor, so words in other notes can open it'
                        }
                    >
                        <BookmarkIcon />
                    </TeaButton>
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
                {onTrashToggle && (
                    <TeaButton
                        variant='borderless'
                        size='xs'
                        iconOnly
                        disableRipple
                        active={trashOpen}
                        className={trashHinted ? 'floating-toolbar__btn--hint' : undefined}
                        onClick={onTrashToggle}
                        onMouseDown={(e) => e.preventDefault()}
                        title={`${trashOpen ? 'Close' : 'Open'} the trash of this note, with the blocks and components deleted from it (${shortcutText('toggleTrash')})${trashCount > 0 ? `, ${trashCount} in it` : ''}`}
                    >
                        <TrashIcon />
                        {trashCount > 0 && (
                            <span className='floating-toolbar__badge'>{trashCount > 9 ? '9+' : trashCount}</span>
                        )}
                        {trashHinted && <span className='floating-toolbar__key'>{shortcutKey('toggleTrash')}</span>}
                    </TeaButton>
                )}
            </div>
        </div>
    );
};

export default MiscToolbar;
