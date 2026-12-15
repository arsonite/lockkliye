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
from teatype.db.hsdb.core import HSDBAttribute, HSDBModel

# There is only one row. The saved block styles are BlockPreset entries pointing to it.
class Settings(HSDBModel):
    user_id = HSDBAttribute(str, required=True, description='The user the entry belongs to, set by the server (homepie user id)')
    accent_color       = HSDBAttribute(str,  description='Hex color of the accents, orange when empty')
    anchor_style       = HSDBAttribute(str,  description='JSON of the look of an anchored word: line (dashed, solid) and bold')
    block_gap          = HSDBAttribute(int,  description='Space between two blocks in px, 7 when left out')
    block_when_out_of_sync = HSDBAttribute(bool, description='Blur the app while the server has changes of another device, on when left out (developer setting)')
    confirm_deletions  = HSDBAttribute(bool, required=True)
    editor_width       = HSDBAttribute(int,  required=True)
    hide_sidebar       = HSDBAttribute(bool, description='Keep the sidebar of a phone out of the way, it is opened from the menu button')
    light_mode         = HSDBAttribute(bool, required=True)
    list_options       = HSDBAttribute(str,  description='JSON of the list decorators: automatic lists, bullet, numbering style')
    lock_setup         = HSDBAttribute(str,  description='JSON of the password of locked notes: its salt and a salted PBKDF2 hash to check the password. The password itself is never saved')
    remember_folder_states = HSDBAttribute(bool, description='Keep folders open or closed between sessions and devices, off when left out')
    palette            = HSDBAttribute(str,  description='JSON of the colors and gradients that are switched on and the ones the user made')
    rev                = HSDBAttribute(int,  required=True, description='Save timestamp (ms), changes whenever the row is written by a client')
    show_block_borders = HSDBAttribute(bool, description='Outline the block under the mouse')
    show_style_button  = HSDBAttribute(bool, description='Show the block style button next to a block')
    theme              = HSDBAttribute(str,  description='Name of the color theme, light_mode is kept for older clients')
    use_24_hour_time   = HSDBAttribute(bool, description='Show times as 14:30 instead of 2:30 PM')
