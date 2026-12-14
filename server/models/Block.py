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
from teatype.db.hsdb.core import HSDBAttribute, HSDBRelation

# Local imports
from .BlockStyleFields import BlockStyleFields
from .Note import Note

# One block of a note, the words point to it
class Block(BlockStyleFields):
    content      = HSDBAttribute(str, description='JSON of what a checklist, table or code block holds, left out for text blocks')
    list_options = HSDBAttribute(str, description='JSON of the list rules this block sets differently from the settings, left out if none')
    deleted_ms   = HSDBAttribute(int, description='When the block went to the trash of its note (ms), 0 once restored. Deleted for good after 30 days')
    kind         = HSDBAttribute(str, description='checklist, table or code, left out for text blocks')
    note         = HSDBRelation.ManyToOne(Note, required=True)
    position     = HSDBAttribute(int, required=True, description='Index of the block within its note')
    rev          = HSDBAttribute(int, required=True, description='Save timestamp (ms), changes whenever the row is written by a client')