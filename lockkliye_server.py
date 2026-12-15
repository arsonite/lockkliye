# Copyright (C) 2024-2026 Burak Günaydin
#
# Permission is hereby granted, free of charge, to any person obtaining a copy
# of this software and associated documentation files (the "Software"), to deal
# in the Software without restriction, including without limitation the rights
# to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
# copies of the Software, and to permit persons to whom the Software is
# furnished to do so, subject to the following conditions:
#
# The above copyright notice and this permission notice shall be included in
# all copies or substantial portions of the Software.

# Standard imports
import threading
import zipfile
from datetime import datetime
from pathlib import Path

# Third-party imports
from teatype.io import env, path
from teatype.logging import log
from teatype.db.hsdb.tenancy import signed_header_owner
from teatype.modulo.hsdb import hsdb

# Local imports
from server.models import Block, BlockPreset, Folder, Note, NoteHistory, Settings, Word

# Settings of .env next to this file, variables that are already set win over it
env.load(path.join(path.caller_parent(), '.env'))

DB_NAME = 'lockkliye'
MODELS = [
    Block,
    BlockPreset,
    Folder,
    Note,
    NoteHistory,
    Settings,
    Word]
PORT = int(env.get('LOCKKLIYE_PORT', 8765)) # The vite dev server proxies /hsdb to this port (vite.config.ts)
# Browser origins that may call the server directly, the browser normally goes through the vite proxy (same origin)
# Who is asking: every request carries an identity assertion that homepie's auth server signed and nginx forwarded. Without a
# valid one the server answers 401, and a user only ever reaches the entries of their own id (see teatype.db.hsdb.tenancy)
ASSERTION_KEY_FILE = env.get('HOMEPIE_ASSERTION_KEY_FILE', '/var/lib/homepie/secrets/assertion.key')
CORS_ORIGINS = env.get('LOCKKLIYE_CORS_ORIGINS', r'https?://(localhost|127\.0\.0\.1)(:\d+)?')

# Zipped copies of the data (the JSON files of hsdb), so a bad sync of a client can be undone. The server keeps no history
# of its own. Nothing is deleted here, old copies are left to be cleaned up by hand
DATA_DIR = Path(env.get('LOCKKLIYE_DATA_DIR', f'/var/lib/hsdb/{DB_NAME}'))
BACKUP_INTERVAL_SECONDS = int(env.get('LOCKKLIYE_BACKUP_INTERVAL', 6 * 60 * 60)) # Four a day, at least two are wanted

def _backup():
    source = DATA_DIR / 'indexdb'
    target = DATA_DIR / 'backups'
    target.mkdir(parents=True, exist_ok=True)
    name = f'{DB_NAME}_{datetime.now():%Y-%m-%d_%H-%M-%S}.zip'
    partial = target / f'{name}.tmp'
    with zipfile.ZipFile(partial, 'w', zipfile.ZIP_DEFLATED) as archive:
        for file in sorted(source.rglob('*')):
            if file.is_file():
                archive.write(file, file.relative_to(source))
    partial.rename(target / name)
    log(f'Backup written: {target / name}')

def _backup_loop():
    while True:
        try:
            _backup()
        except Exception as error: # A failing backup must never take the server down
            log(f'Backup failed: {error}')
        threading.Event().wait(BACKUP_INTERVAL_SECONDS)

if __name__ == '__main__':
    db = hsdb.init(DB_NAME, models=MODELS, port=PORT, cors_origins=CORS_ORIGINS, tenancy=signed_header_owner(ASSERTION_KEY_FILE))
    if not db.server:
        raise SystemExit(f'"{DB_NAME}" is already hosted by another process')

    log(f'Counts: { db.server.counts() }')
    threading.Thread(target=_backup_loop, name='backup', daemon=True).start()
    db.server.join() # Blocks until Ctrl+C, the server lives in this process