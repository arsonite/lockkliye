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

import { useCallback, useEffect, useState } from 'react';

import { TeaButton } from '@teatype/components';

import { MODEL_SIZE_TEXT, isModelDownloaded, loadModel, removeModel } from '@/tools/speech';

/**
 * The speech model of the voice mode in the settings: whether it is on this device, with the buttons to download it ahead
 * of the first use and to remove it again.
 */
const VoiceModelSetting: React.FC<{ onMessage: (text: string, ok: boolean) => void }> = ({ onMessage }) => {
    const [downloaded, setDownloaded] = useState<boolean | null>(null);
    const [progress, setProgress] = useState<number | null>(null);

    const refresh = useCallback(() => void isModelDownloaded().then(setDownloaded), []);
    useEffect(refresh, [refresh]);

    const download = async () => {
        setProgress(0);
        try {
            await loadModel(setProgress);
            onMessage('Speech model downloaded', true);
        } catch {
            onMessage('The speech model could not be downloaded', false);
        }
        setProgress(null);
        refresh();
    };

    const remove = async () => {
        await removeModel();
        onMessage('Speech model removed', true);
        refresh();
    };

    if (progress !== null) return <span>{progress > 0 ? `Downloading ${progress}%` : 'Starting'}</span>;
    if (downloaded === null) return null;
    return downloaded ? (
        <TeaButton onClick={() => void remove()}>Remove</TeaButton>
    ) : (
        <TeaButton onClick={() => void download()}>Download ({MODEL_SIZE_TEXT})</TeaButton>
    );
};

export default VoiceModelSetting;
