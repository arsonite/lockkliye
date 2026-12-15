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

# Third-party imports
from teatype.db.hsdb.core import HSDBAttribute, HSDBModel, HSDBRelation

# Local imports
from .Folder import Folder

# The text itself lives in Block entries that point back to the note
class Note(HSDBModel):
    user_id = HSDBAttribute(str, required=True, description='The user the entry belongs to, set by the server (homepie user id)')
    created_ms  = HSDBAttribute(int,  required=True)
    folder      = HSDBRelation.ManyToOne(Folder) # Optional, left out for a note without folder
    is_anchor   = HSDBAttribute(bool, description='Words of other notes can point to an anchor note')
    is_template = HSDBAttribute(bool, description='A template note is listed apart from the notes, new notes are made from it')
    locked      = HSDBAttribute(bool, description='The app hides the text of the note until the password is entered, nothing is encrypted')
    archived_ms = HSDBAttribute(int,  description='When the note was archived (ms), 0 once restored')
    pin_scope   = HSDBAttribute(str,  description='folder or global, where a pinned note is kept on top')
    pinned      = HSDBAttribute(bool, required=True)
    rev         = HSDBAttribute(int,  required=True, description='Save timestamp (ms), changes whenever the row is written by a client')
    sort_order  = HSDBAttribute(int,  description='Position of the note in a manually sorted folder')
    title       = HSDBAttribute(str,  required=True)
    trashed_ms  = HSDBAttribute(int,  description='When the note went to the trash (ms), 0 once restored. Trashed notes are deleted after 30 days')
    updated_ms  = HSDBAttribute(int,  required=True)