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
import { TeaButton, TeaModal } from '@teatype/components';

// Types
import type { iNote } from '@/types';

// Util
import { noteText, type iConflict } from '@/tools/conflicts';

interface iConflictModalProps {
    conflict: iConflict | null;
    current: iNote;
    onResolve: (keepOther: boolean) => void;
    onClose: () => void;
}

const formatTime = (time: number): string =>
    new Date(time).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

// Two devices changed the same note: the newer one was kept, this shows the one that lost so that it can still be chosen
const ConflictModal: React.FC<iConflictModalProps> = ({ conflict, current, onResolve, onClose }) => (
    <TeaModal
        isOpen={conflict !== null}
        size='lg'
        title='Two versions of this note'
        onClose={onClose}
        footer={
            <>
                <TeaButton onClick={onClose}>Decide later</TeaButton>
                <TeaButton onClick={() => onResolve(false)}>Keep current</TeaButton>
                <TeaButton theme='filled' onClick={() => onResolve(true)}>
                    Keep this version
                </TeaButton>
            </>
        }
    >
        {conflict && (
            <div className='conflict'>
                <section className='conflict__side'>
                    <h3 className='conflict__title'>
                        This version <span className='conflict__time'>{formatTime(conflict.note.updatedAt)}</span>
                    </h3>
                    <pre className='conflict__text'>{noteText(conflict.note) || '(empty)'}</pre>
                </section>
                <section className='conflict__side'>
                    <h3 className='conflict__title'>
                        Current <span className='conflict__time'>{formatTime(current.updatedAt)}</span>
                    </h3>
                    <pre className='conflict__text'>{noteText(current) || '(empty)'}</pre>
                </section>
            </div>
        )}
    </TeaModal>
);

export default ConflictModal;
