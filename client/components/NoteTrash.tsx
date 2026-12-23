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

import { useState } from 'react';

// TeaType icons
import { TrashIcon, UndoIcon, XIcon } from '@teatype/icons';

// Types
import type { iTextBlock, tBlockKind } from '@/types';
import { blockText } from '@/types';
import { TRASH_DAYS, blockDaysLeft } from '@/tools/trash';
import { TeaButton, TeaModal } from '@teatype/components';

const PREVIEW_LENGTH = 160;

const KIND_LABELS: Record<tBlockKind, string> = {
    text: 'Text block',
    checklist: 'Checklist',
    table: 'Table',
    code: 'Code block',
    separator: 'Separator',
    timer: 'Timers',
};

interface iNoteTrashProps {
    blocks: iTextBlock[];
    confirmDeletions: boolean;
    onRestore: (blockId: string) => void;
    onDelete: (blockId: string) => void;
    onEmpty: () => void;
    onClose: () => void;
}

// Beside the note, in place of the workspace: the blocks that were deleted from the note
const NoteTrash: React.FC<iNoteTrashProps> = ({ blocks, confirmDeletions, onRestore, onDelete, onEmpty, onClose }) => {
    // What waits for the confirmation: one block, or all of them
    const [pending, setPending] = useState<{ blockId?: string } | null>(null);

    const ask = (blockId?: string) => {
        if (confirmDeletions) setPending({ blockId });
        else if (blockId) onDelete(blockId);
        else onEmpty();
    };

    const confirm = () => {
        if (pending?.blockId) onDelete(pending.blockId);
        else if (pending) onEmpty();
        setPending(null);
    };

    const previewOf = (block: iTextBlock) => {
        const text = blockText(block).trim();
        return text.length > PREVIEW_LENGTH ? `${text.slice(0, PREVIEW_LENGTH)}…` : text;
    };

    return (
        <aside className='workspace workspace--trash' aria-label='Trash of the note'>
            <div className='workspace__header'>
                <h2 className='workspace__title'>Trash</h2>
                {blocks.length > 0 && (
                    <TeaButton variant='borderless' theme='danger' size='small' onClick={() => ask()} title='Delete everything in the trash for good'>
                        <TrashIcon />
                    </TeaButton>
                )}
                <TeaButton variant='borderless' size='small' onClick={onClose} title='Close the trash'>
                    <XIcon />
                </TeaButton>
            </div>
            <div className='workspace__list'>
                {blocks.length === 0 && (
                    <p className='workspace__empty'>Blocks and components that you delete from this note are kept here for {TRASH_DAYS} days, or until you delete them for good.</p>
                )}
                {blocks.map((block) => (
                    <div key={block.id} className='note-trash__item'>
                        <div className='note-trash__body'>
                            <span className='note-trash__kind'>
                                {KIND_LABELS[block.kind ?? 'text']}
                                {block.deletedAt ? `, ${blockDaysLeft(block)} day${blockDaysLeft(block) === 1 ? '' : 's'} left` : ''}
                            </span>
                            <span className='note-trash__text'>{previewOf(block)}</span>
                        </div>
                        <TeaButton variant='borderless' size='xs' disableRipple title='Put it back into the note' onClick={() => onRestore(block.id)}>
                            <UndoIcon />
                        </TeaButton>
                        <TeaButton variant='borderless' theme='danger' size='xs' disableRipple title='Delete for good' onClick={() => ask(block.id)}>
                            <XIcon width='1em' height='1em' />
                        </TeaButton>
                    </div>
                ))}
            </div>

            <TeaModal
                isOpen={pending !== null}
                size='sm'
                title={pending?.blockId ? 'Delete Permanently' : 'Empty Trash'}
                onClose={() => setPending(null)}
                footer={
                    <>
                        <TeaButton onClick={() => setPending(null)}>Cancel</TeaButton>
                        <TeaButton theme='danger' onClick={confirm}>
                            Delete
                        </TeaButton>
                    </>
                }
            >
                <p>
                    {pending?.blockId
                        ? 'Delete this block for good? This cannot be undone.'
                        : `Delete the ${blocks.length} block(s) in the trash for good? This cannot be undone.`}
                </p>
            </TeaModal>
        </aside>
    );
};

export default NoteTrash;
