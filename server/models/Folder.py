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

# A folder of notes
class Folder(HSDBModel):
    user_id = HSDBAttribute(str, required=True, description='The user the entry belongs to, set by the server (homepie user id)')
    collapsed = HSDBAttribute(bool, description='The folder is closed in the sidebar')
    color     = HSDBAttribute(str, required=True)
    icon      = HSDBAttribute(str, required=True)
    name      = HSDBAttribute(str, required=True)
    sort_mode = HSDBAttribute(str, description='How the notes of the folder are ordered: edited, title, title-desc, created or manual')
    is_template = HSDBAttribute(bool, description='A folder of the templates, the folders of the notes and of the templates are listed apart')
    trashed_ms = HSDBAttribute(int, description='When the folder went to the trash (ms), 0 once restored. Trashed folders are deleted after 30 days')
    archived_ms = HSDBAttribute(int, description='When the folder was archived (ms), 0 once restored')
    rev       = HSDBAttribute(int, required=True, description='Save timestamp (ms), changes whenever the row is written by a client')

# A folder can sit in another folder, assigned here because the class cannot name itself in its own body
Folder.parent = HSDBRelation.ManyToOne(Folder)