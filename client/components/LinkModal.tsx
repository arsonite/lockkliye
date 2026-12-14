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
import { useState, useEffect, useRef } from 'react';

// TeaType icons
import { TrashIcon } from '@teatype/icons';
import { TeaButton } from '@teatype/components';

interface iLinkModalProps {
    isOpen: boolean;
    currentLink?: string;
    wordText: string;
    position: { x: number; y: number };
    onSave: (url: string) => void;
    onDelete: () => void;
    onOpen?: (url: string) => void;
    onClose: () => void;
}

export const LinkModal: React.FC<iLinkModalProps> = ({
    isOpen,
    currentLink,
    wordText,
    position,
    onSave,
    onDelete,
    onOpen,
    onClose,
}) => {
    const [url, setUrl] = useState(currentLink || '');
    const inputRef = useRef<HTMLInputElement>(null);
    const modalRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        setUrl(currentLink || '');
    }, [currentLink, isOpen]);

    useEffect(() => {
        if (isOpen && inputRef.current) {
            inputRef.current.focus();
            inputRef.current.select();
        }
    }, [isOpen]);

    // Handle click outside
    useEffect(() => {
        if (!isOpen) return;

        const handleClickOutside = (e: MouseEvent) => {
            if (modalRef.current && !modalRef.current.contains(e.target as Node)) {
                onClose();
            }
        };

        // Delay adding the listener to prevent immediate close
        const timer = setTimeout(() => {
            document.addEventListener('mousedown', handleClickOutside);
        }, 100);

        return () => {
            clearTimeout(timer);
            document.removeEventListener('mousedown', handleClickOutside);
        };
    }, [isOpen, onClose]);

    // Handle escape key
    useEffect(() => {
        if (!isOpen) return;

        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                onClose();
            } else if (e.key === 'Enter') {
                handleSave();
            }
        };

        document.addEventListener('keydown', handleKeyDown);
        return () => document.removeEventListener('keydown', handleKeyDown);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen, url, onClose]);

    const handleSave = () => {
        if (url.trim()) {
            // Add https:// if no protocol specified
            let finalUrl = url.trim();
            if (!/^https?:\/\//i.test(finalUrl)) {
                finalUrl = 'https://' + finalUrl;
            }
            onSave(finalUrl);
        }
        onClose();
    };

    if (!isOpen) return null;

    // The dialog is about 300px wide, near the top of the screen it goes under the word
    const below = position.y < 160;
    const modalStyle: React.CSSProperties = {
        position: 'fixed',
        left: Math.min(Math.max(position.x, 160), Math.max(160, window.innerWidth - 160)),
        top: below ? position.y + 40 : position.y - 10,
        transform: below ? 'translate(-50%, 0)' : 'translate(-50%, -100%)',
        zIndex: 10000,
    };

    return (
        <div ref={modalRef} className='link-modal' style={modalStyle}>
            <div className='link-modal__header'>
                <span className='link-modal__word'>"{wordText}"</span>
                {currentLink && onOpen && (
                    <TeaButton variant='borderless' size='xs' onClick={() => onOpen(currentLink)} title='Open the link in a new tab'>
                        Open
                    </TeaButton>
                )}
                {currentLink && (
                    <TeaButton
                        variant='borderless'
                        theme='danger'
                        size='xs'
                        onClick={() => {
                            onDelete();
                            onClose();
                        }}
                        title='Remove link'
                    >
                        <TrashIcon />
                    </TeaButton>
                )}
            </div>
            <div className='link-modal__body'>
                <input
                    ref={inputRef}
                    type='url'
                    className='link-modal__input'
                    placeholder='Enter URL (e.g., https://example.com)'
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                />
            </div>
            <div className='link-modal__footer'>
                <TeaButton size='xs' onClick={onClose}>
                    Cancel
                </TeaButton>
                <TeaButton
                    theme='filled'
                    size='xs'
                    onClick={handleSave}
                    disabled={!url.trim()}
                >
                    {currentLink ? 'Update' : 'Add Link'}
                </TeaButton>
            </div>
        </div>
    );
};

export default LinkModal;
