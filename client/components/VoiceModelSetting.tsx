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

import { TeaModelRow } from '@teatype/components';
import useModelDownload from '@teatype/hooks/useModelDownload';

import { MODELS, engine, type tSpeechModel } from '@/tools/speech';

interface iModelRowProps {
    model: tSpeechModel;
    onMessage: (text: string, ok: boolean) => void;
}

const ModelRow: React.FC<iModelRowProps> = ({ model, onMessage }) => {
    const { label, size } = MODELS[model];
    const state = useModelDownload(engine, model);

    const download = async () => {
        const ok = await state.download();
        onMessage(ok ? `${label} speech model downloaded` : `The ${label.toLowerCase()} speech model could not be downloaded`, ok);
    };

    const remove = async () => {
        await state.remove();
        onMessage(`${label} speech model removed`, true);
    };

    return (
        <TeaModelRow
            label={label}
            size={size}
            downloaded={state.downloaded}
            progress={state.progress}
            onDownload={() => void download()}
            onRemove={() => void remove()}
        />
    );
};

/**
 * The speech models of the voice mode in the settings: whether each is on this device, with the buttons to download it ahead
 * of the first use and to remove it again. Which mode is used is switched in the bar of the voice mode (hybrid needs both).
 */
const VoiceModelSetting: React.FC<{ onMessage: (text: string, ok: boolean) => void }> = ({ onMessage }) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <ModelRow model='base' onMessage={onMessage} />
        <ModelRow model='tiny' onMessage={onMessage} />
    </div>
);

export default VoiceModelSetting;
