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
import React from 'react';
import ReactDOM from 'react-dom/client';

// Components
import NotesApp from './client/NotesApp';

// Utility
import { loadIdentity } from '@teatype/sync';
import { lockGestures, pinViewport } from '@teatype/toolkit/gestures';

// Style
import '@teatype/style/globstyle.scss';
import '@teatype/style/globvars.scss';
import '@/style/index.scss';

// A phone page is an app: no zoom, no swipe back
lockGestures();
pinViewport();
// With the page under the status bar, the body is as high as the screen

// The local copy of the data belongs to the logged in user, so who that is must be known before anything reads it
void loadIdentity().then(() => {
    ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
        <React.StrictMode>
            <NotesApp />
        </React.StrictMode>,
    );
});

// Lets the browser start the app without a connection, only in a build: a dev server is not meant to be cached
if ('serviceWorker' in navigator && import.meta.env.PROD) {
    window.addEventListener('load', () => void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`));
}
