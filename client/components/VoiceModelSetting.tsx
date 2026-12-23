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

import { MODELS, isModelDownloaded, loadModel, removeModel, type tSpeechQuality } from '@/tools/speech';

interface iModelRowProps {
    quality: tSpeechQuality;
    onMessage: (text: string, ok: boolean) => void;
}

const ModelRow: React.FC<iModelRowProps> = ({ quality, onMessage }) => {
    const [downloaded, setDownloaded] = useState<boolean | null>(null);
    const [progress, setProgress] = useState<number | null>(null);
    const model = MODELS[quality];

    const refresh = useCallback(() => void isModelDownloaded(quality).then(setDownloaded), [quality]);
    useEffect(refresh, [refresh]);

    const download = async () => {
        setProgress(0);
        try {
            await loadModel(quality, setProgress);
            onMessage(`${model.label} speech model downloaded`, true);
        } catch {
            onMessage(`The ${model.label.toLowerCase()} speech model could not be downloaded`, false);
        }
        setProgress(null);
        refresh();
    };

    const remove = async () => {
        await removeModel(quality);
        onMessage(`${model.label} speech model removed`, true);
        refresh();
    };

    return (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, justifyContent: 'flex-end' }}>
            <span>{model.label}</span>
            {progress !== null ? (
                <span>{progress > 0 ? `Downloading ${progress}%` : 'Starting'}</span>
            ) : downloaded === null ? null : downloaded ? (
                <TeaButton onClick={() => void remove()}>Remove</TeaButton>
            ) : (
                <TeaButton onClick={() => void download()}>Download ({model.size})</TeaButton>
            )}
        </div>
    );
};

/**
 * The speech models of the voice mode in the settings: whether each is on this device, with the buttons to download it ahead
 * of the first use and to remove it again. Which one is used is switched in the bar of the voice mode.
 */
const VoiceModelSetting: React.FC<{ onMessage: (text: string, ok: boolean) => void }> = ({ onMessage }) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <ModelRow quality='quality' onMessage={onMessage} />
        <ModelRow quality='fast' onMessage={onMessage} />
    </div>
);

export default VoiceModelSetting;
