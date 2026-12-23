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

import { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';

// TeaType icons
import { AddAboveIcon, AddBelowIcon, ContrastIcon, DuplicateIcon, MenuIcon, SaveIcon, TextAlignIcon, XIcon } from '@teatype/icons';
import {
    DEFAULT_BORDER_GAP,
    MAX_SEPARATOR_WIDTH,
    MIN_SEPARATOR_WIDTH,
    SEPARATOR_SIZES,
    SEPARATOR_STYLES,
    SEPARATOR_WIDTHS,
} from '@/types';
import type {
    iChecklistData,
    iTimerData,
    iListOptions,
    iSeparatorData,
    iTableData,
    iTextBlock,
    tBlockData,
    tFormatMode,
    iWord,
    iBlockListOptions,
    iBlockStyle,
    tNumbering,
    tTextAlign,
    iPalette,
} from '@/types';
import { enabledOf } from '@/tools/palette';
import { ChecklistBlock, SeparatorBlock, SeparatorLine, TableBlock, TimerBlock } from './BlockComponents';
import { BULLETS, DEFAULT_LIST_OPTIONS, NUMBERINGS, bulletLabel, convertListMarkers, currentListStyle, numberingLabel } from '@/tools/lists';
import useIsMobile from '@teatype/hooks/useIsMobile';
import useLongPress from '@/hooks/useLongPress';
import { RichTextEditor } from './RichTextEditor';
import { TeaButton, TeaPopover } from '@teatype/components';

interface iTextBlockComponentProps {
    block: iTextBlock;
    formatMode: tFormatMode;
    selectedColor: string;
    palette: iPalette;
    selectedSize: string;
    selectedAnchorId?: string | null;
    formatPicks?: number;
    onOpenAnchor?: (noteId: string) => void;
    onWordFormatChange: (blockId: string, wordId: string, format: Partial<iWord['format']>) => void;
    onWordsChange: (blockId: string, words: iWord[]) => void;
    onDataChange?: (blockId: string, data: tBlockData) => void; // Of a checklist, table or code block
    listOptions?: iListOptions;
    onMoveSelection?: (
        blockId: string,
        remaining: iWord[],
        selected: iWord[],
        position: 'above' | 'below',
        focusNew: boolean,
    ) => void;
    onStyleChange: (blockId: string, style: Partial<iTextBlock['style']>) => void;
    onDelete: (blockId: string) => void;
    onDuplicate?: (blockId: string) => void; // A copy right below, with everything of the block
    onCopy?: (blockId: string) => void;
    onPaste?: (afterBlockId: string) => void; // The copied block, below this one
    canPaste?: boolean;
    onAddBlockAfter: (blockId: string) => void;
    onAddBlockBefore: (blockId: string) => void;
    autoFocus?: boolean; // The block was just added, its editor takes the focus
    onAutoFocused?: () => void;
    onEditingChange?: (blockId: string, isEditing: boolean) => void;
    onClearFormatMode?: () => void;
    onSaveAsPreset?: (style: iBlockStyle) => void;
    handle?: React.ReactNode; // The drag handle, kept under the buttons of the block
    onActivate?: () => void; // The button of a phone that brings up the buttons of the block was tapped
    inWorkspace?: boolean; // Only deleting and dragging: no style menu, no width, no buttons to add blocks
}

export const TextBlockComponent = ({
    block,
    formatMode,
    selectedColor,
    palette,
    selectedSize,
    selectedAnchorId,
    formatPicks,
    onOpenAnchor,
    onWordsChange,
    onDataChange,
    onMoveSelection,
    listOptions,
    onStyleChange,
    onDelete,
    onDuplicate,
    onCopy,
    onPaste,
    canPaste = false,
    onAddBlockAfter,
    onAddBlockBefore,
    autoFocus,
    onAutoFocused,
    onClearFormatMode,
    onSaveAsPreset,
    handle,
    onActivate,
    inWorkspace = false,
}: iTextBlockComponentProps & {
}) => {
    const [showStyleMenu, setShowStyleMenu] = useState(false);
    // Where a right-click opened the menu, null when the button did (the middle of the screen on a phone)
    const [menuPoint, setMenuPoint] = useState<{ x: number; y: number } | 'center' | null>(null);
    const [isResizing, setIsResizing] = useState(false);
    const [isNearEdge, setIsNearEdge] = useState(false);
    const [titleInput, setTitleInput] = useState(block.style.title || '');
    const [showCustomColorPicker, setShowCustomColorPicker] = useState(false);
    const [showSeparatorPicker, setShowSeparatorPicker] = useState(false);
    const [separatorColorInput, setSeparatorColorInput] = useState('#ff0000');
    const [separatorColorAlpha, setSeparatorColorAlpha] = useState(100);
    const [showCustomGradientPicker, setShowCustomGradientPicker] = useState(false);
    const [customColorInput, setCustomColorInput] = useState('#ff0000');
    const [customColorAlpha, setCustomColorAlpha] = useState(10);
    const [customGradientFrom, setCustomGradientFrom] = useState('#ff0000');
    const [customGradientTo, setCustomGradientTo] = useState('#0000ff');
    // Where the right-click on selected text happened, and how to take the text out
    const [selectionMenu, setSelectionMenu] = useState<{
        x: number;
        y: number;
        take: () => { selected: iWord[]; remaining: iWord[] };
    } | null>(null);
    const [isLightMode, setIsLightMode] = useState(
        () => document.querySelector('.notes-app')?.classList.contains('light-mode') ?? false,
    );
    const styleMenuRef = useRef<HTMLDivElement>(null);
    const blockRef = useRef<HTMLDivElement>(null);
    const mobile = useIsMobile();
    // Holding the width handle resets the width on a touch screen (a mouse double-clicks it)
    const resetWidth = () => {
        setIsResizing(false);
        onStyleChange(block.id, { widthPercent: undefined });
    };
    const widthPress = useLongPress(resetWidth);

    const cancelWidthPress = widthPress.cancel;
    const blockStyle = block.style;

    // Watch for light mode changes via MutationObserver
    useEffect(() => {
        const appElement = document.querySelector('.notes-app');
        if (!appElement) return;

        const observer = new MutationObserver((mutations) => {
            for (const mutation of mutations) {
                if (mutation.attributeName === 'class') {
                    setIsLightMode(appElement.classList.contains('light-mode'));
                }
            }
        });

        observer.observe(appElement, { attributes: true });
        return () => observer.disconnect();
    }, []);

    // The menu is in the body of the page, so no block or scroll area clips it. At the mouse, the button or in the middle of the screen, kept inside the window
    useLayoutEffect(() => {
        const menu = styleMenuRef.current;
        const block = blockRef.current;
        if (!showStyleMenu || !menu || !block) return;
        const blockRect = block.getBoundingClientRect();
        const place = () => {
            // Not the rect, that is scaled by the opening animation
            const { offsetWidth: width, offsetHeight: height } = menu;
            const at =
                menuPoint === 'center'
                    ? { x: (window.innerWidth - width) / 2, y: (window.innerHeight - height) / 2 }
                    : (menuPoint ?? { x: blockRect.left + 8, y: blockRect.top + 40 });
            // A comfortable distance to the edges: the mouse has to travel there, and nothing may end up under the screen border
            const edge = 16;
            const x = Math.max(edge, Math.min(at.x, window.innerWidth - width - edge));
            const y = Math.max(edge, Math.min(at.y, window.innerHeight - height - edge));
            menu.style.left = `${x}px`;
            menu.style.top = `${y}px`;
        };
        place();
        // Choosing a border or a custom color adds rows, the menu grows and must not grow out of the window
        const observer = new ResizeObserver(place);
        observer.observe(menu);
        window.addEventListener('resize', place);
        return () => {
            observer.disconnect();
            window.removeEventListener('resize', place);
        };
    }, [showStyleMenu, menuPoint]);

    // Close style menu on outside click
    useEffect(() => {
        const handleClickOutside = (e: Event) => {
            if (showStyleMenu && styleMenuRef.current && !styleMenuRef.current.contains(e.target as Node)) {
                setShowStyleMenu(false);
            }
        };

        document.addEventListener('pointerdown', handleClickOutside);
        return () => document.removeEventListener('pointerdown', handleClickOutside);
    }, [showStyleMenu]);

    // Handle width resizing
    useEffect(() => {
        if (!isResizing) return;

        const handleMouseMove = (e: MouseEvent) => {
            if (!blockRef.current) return;
            const container = blockRef.current.parentElement;
            if (!container) return;

            const containerRect = container.getBoundingClientRect();
            const blockRect = blockRef.current.getBoundingClientRect();

            // Calculate new width as percentage of container
            const rawWidth = ((e.clientX - blockRect.left) / containerRect.width) * 100;
            // Snap to 10% increments for snappy feel
            const snappedWidth = Math.round(rawWidth / 10) * 10;
            const clampedWidth = Math.max(10, Math.min(100, snappedWidth));

            // Only update if the snapped value changed
            if (clampedWidth !== block.style.widthPercent) {
                cancelWidthPress(); // Dragged, not held
                onStyleChange(block.id, { widthPercent: clampedWidth });
            }
        };

        const handleMouseUp = () => {
            setIsResizing(false);
        };

        document.addEventListener('mousemove', handleMouseMove);
        document.addEventListener('mouseup', handleMouseUp);

        return () => {
            document.removeEventListener('mousemove', handleMouseMove);
            document.removeEventListener('mouseup', handleMouseUp);
        };
    }, [isResizing, block.id, block.style.widthPercent, onStyleChange, cancelWidthPress]);

    // Detect when mouse is near right edge of block
    const handleMouseMoveOnBlock = (e: React.MouseEvent) => {
        if (!blockRef.current || inWorkspace || mobile) {
            setIsNearEdge(false);
            return;
        }
        const rect = blockRef.current.getBoundingClientRect();
        const nearEdgeThreshold = 15;
        // Only inside the block: the buttons next to it are outside its right edge
        const distanceToEdge = rect.right - e.clientX;
        const isNear = distanceToEdge >= 0 && distanceToEdge < nearEdgeThreshold;
        setIsNearEdge(isNear);
    };

    const handleMouseLeave = () => {
        if (!isResizing) {
            setIsNearEdge(false);
        }
    };

    // Darken a color for borders
    const darkenColor = (colorStr: string | undefined, amount: number = 0.3): string => {
        if (!colorStr || colorStr === 'transparent') return 'rgba(100, 100, 100, 0.4)';
        const rgbaMatch = colorStr.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
        if (rgbaMatch) {
            const r = Math.max(0, parseInt(rgbaMatch[1]) - 50);
            const g = Math.max(0, parseInt(rgbaMatch[2]) - 50);
            const b = Math.max(0, parseInt(rgbaMatch[3]) - 50);
            const a = Math.min(1, parseFloat(rgbaMatch[4] || '1') + amount);
            return `rgba(${r}, ${g}, ${b}, ${a})`;
        }
        return 'rgba(100, 100, 100, 0.4)';
    };

    // Get the effective background for determining border/title color
    const getEffectiveBackground = () => {
        return (
            blockStyle.backgroundGradient ||
            blockStyle.backgroundColor ||
            blockStyle.customGradient ||
            blockStyle.customColor
        );
    };

    // CSS draws these with gaps of its own size, an svg can space them wider
    const patternedBorder =
        blockStyle.borderStyle === 'dashed' || blockStyle.borderStyle === 'dotted' || blockStyle.borderStyle === 'double';
    const borderGap = blockStyle.borderGap ?? DEFAULT_BORDER_GAP;

    const getBlockStyles = (): React.CSSProperties => {
        const styles: React.CSSProperties = {};

        // A phone shows every block at the full width
        if (blockStyle.widthPercent && !mobile) {
            styles.width = `${blockStyle.widthPercent}%`;
        }

        // A separator spans the note, unless it was given a width
        if (block.kind === 'separator' && !blockStyle.widthPercent) styles.width = '100%';

        if (blockStyle.textAlign) {
            styles.textAlign = blockStyle.textAlign;
        }

        const effectiveBg = getEffectiveBackground();

        // Use border radius from style or default to 8
        styles.borderRadius = `${blockStyle.borderRadius ?? 8}px`;

        // Set border style, the dashed, dotted and double ones are drawn by an svg (see the render), the border only
        // keeps the room
        if (blockStyle.borderStyle && blockStyle.borderStyle !== 'none') {
            styles.borderStyle = patternedBorder ? 'solid' : blockStyle.borderStyle;
            styles.borderWidth = '1px';
        }

        // Always calculate border color based on background (for blocks with borders)
        if (blockStyle.borderStyle && blockStyle.borderStyle !== 'none') {
            styles.borderColor = patternedBorder ? 'transparent' : darkenColor(effectiveBg);
        }

        if (blockStyle.backgroundGradient) {
            styles.background = blockStyle.backgroundGradient;
        } else if (blockStyle.backgroundColor) {
            styles.backgroundColor = blockStyle.backgroundColor;
        }

        if (blockStyle.transparent) {
            styles.backgroundColor = 'transparent';
        }

        return styles;
    };

    // Get title color based on block background - ensure good contrast
    const getTitleColor = (): string | undefined => {
        const effectiveBg = getEffectiveBackground();
        if (!effectiveBg || effectiveBg === 'transparent') {
            return undefined; // Will use CSS default
        }

        // Extract RGB values from the background
        const rgbaMatch = effectiveBg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
        if (rgbaMatch) {
            const r = parseInt(rgbaMatch[1]);
            const g = parseInt(rgbaMatch[2]);
            const b = parseInt(rgbaMatch[3]);

            if (isLightMode) {
                // Light mode: darken the color significantly for better contrast
                const darkenAmount = 0.35;
                const darkR = Math.round(r * darkenAmount);
                const darkG = Math.round(g * darkenAmount);
                const darkB = Math.round(b * darkenAmount);
                return `rgb(${darkR}, ${darkG}, ${darkB})`;
            } else {
                // Dark mode: brighten/saturate the color for visibility
                // Keep the hue but make it more vibrant and visible
                const brightenAmount = 1.3;
                const brightR = Math.min(255, Math.round(r * brightenAmount));
                const brightG = Math.min(255, Math.round(g * brightenAmount));
                const brightB = Math.min(255, Math.round(b * brightenAmount));
                return `rgb(${brightR}, ${brightG}, ${brightB})`;
            }
        }

        return undefined; // Will use CSS default
    };

    const borderStyles = ['none', 'solid', 'dashed', 'dotted', 'double'] as const;
    const bgColors = enabledOf('block', palette).map((entry) => entry.value);
    const gradients = enabledOf('gradient', palette).map((entry) => entry.value);

    // A block that was never styled has no values at all, which is the "none" entry ('transparent' is the same as unset)
    const colorActive = (color: string) =>
        !blockStyle.customColor &&
        !blockStyle.customGradient &&
        !blockStyle.backgroundGradient &&
        (blockStyle.backgroundColor || 'transparent') === (color || 'transparent');
    const gradientActive = (grad: string) =>
        !blockStyle.customColor && !blockStyle.customGradient && !!grad && blockStyle.backgroundGradient === grad;

    // The block is kept in the trash of the note, so no question is asked
    const handleDelete = () => onDelete(block.id);

    const handleTitleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const title = e.target.value;
        setTitleInput(title);
        onStyleChange(block.id, { title: title || undefined });
    };

    // Set custom color for this block only (last in row)
    const handleSetCustomColor = () => {
        if (customColorInput) {
            const alpha = customColorAlpha / 100;
            const rgba = hexToRgba(customColorInput, alpha);
            onStyleChange(block.id, {
                customColor: rgba,
                backgroundColor: rgba,
                backgroundGradient: '',
                customGradient: '',
            });
            setShowCustomColorPicker(false);
        }
    };

    // Clear custom color for this block
    const handleClearCustomColor = () => {
        onStyleChange(block.id, { customColor: undefined, backgroundColor: 'transparent', backgroundGradient: '' });
    };

    // Set custom gradient for this block only (last in row)
    const handleSetCustomGradient = () => {
        // Convert hex colors to rgba with 0.15 alpha to match default gradient opacity
        const fromRgba = hexToRgba(customGradientFrom, 0.15);
        const toRgba = hexToRgba(customGradientTo, 0.15);
        const gradient = `linear-gradient(135deg, ${fromRgba} 0%, ${toRgba} 100%)`;
        onStyleChange(block.id, {
            customGradient: gradient,
            backgroundGradient: gradient,
            backgroundColor: '',
            customColor: '',
        });
        setShowCustomGradientPicker(false);
    };

    // Clear custom gradient for this block
    const handleClearCustomGradient = () => {
        onStyleChange(block.id, { customGradient: undefined, backgroundGradient: '', backgroundColor: 'transparent' });
    };

    // Save current block style as a preset
    // Choosing what the settings say follows the settings again. The lists of the block change at once.
    // The lists the block has, the options of a kind are only offered where that kind is in the text
    const listInUse = !block.kind || block.kind === 'text' ? currentListStyle(block.words) : {};
    const hasList = Boolean(listInUse.bullet || listInUse.numbering);

    const handleListChoice = (key: 'bullet' | 'numbering', value: string) => {
        const { [key]: _previous, ...others } = blockStyle.listOptions ?? {};
        const own: iBlockListOptions = value === listOptions?.[key] ? others : { ...others, [key]: value };
        onStyleChange(block.id, { listOptions: own });
        const words = convertListMarkers(block.words, { ...DEFAULT_LIST_OPTIONS, ...listOptions, ...own });
        if (words.some((word, i) => word !== block.words[i])) onWordsChange(block.id, words);
    };

    const handleSaveAsPreset = () => {
        if (onSaveAsPreset) {
            onSaveAsPreset({ ...blockStyle, listOptions: undefined });
            setShowStyleMenu(false);
        }
    };

    // Helper to convert hex to rgba
    const hexToRgba = (hex: string, alpha: number) => {
        const r = parseInt(hex.slice(1, 3), 16);
        const g = parseInt(hex.slice(3, 5), 16);
        const b = parseInt(hex.slice(5, 7), 16);
        return `rgba(${r},${g},${b},${alpha})`;
    };

    const isSeparator = block.kind === 'separator';
    const separator = block.data as iSeparatorData;
    const customSeparatorColor =
        !!separator?.color && separator.color !== 'inherit' && !enabledOf('text', palette).some((entry) => entry.value === separator.color);

    const blockActions = !inWorkspace && onCopy && onPaste && onDuplicate && (
        <div className='style-menu__section'>
            <span className='style-menu__label'>Block</span>
            <div className='style-menu__options'>
                <TeaButton
                    size='xs'
                    disableRipple
                    onClick={() => {
                        onCopy(block.id);
                        setShowStyleMenu(false);
                    }}
                >
                    Copy
                </TeaButton>
                <TeaButton
                    size='xs'
                    disableRipple
                    disabled={!canPaste}
                    onClick={() => {
                        onPaste(block.id);
                        setShowStyleMenu(false);
                    }}
                >
                    Paste
                </TeaButton>
                <TeaButton
                    size='xs'
                    disableRipple
                    onClick={() => {
                        onDuplicate(block.id);
                        setShowStyleMenu(false);
                    }}
                >
                    Duplicate
                </TeaButton>
            </div>
        </div>
    );

    // The fields of a checklist or a table format their text like the editor of a block
    const richProps = {
        formatMode,
        selectedColor,
        selectedSize,
        selectedAnchorId,
        formatPicks,
        onOpenAnchor,
        onClearFormatMode,
        onAddBlockAfter: () => onAddBlockAfter(block.id),
    };

    return (
        <>
            <div
                ref={blockRef}
                className={`text-block ${isNearEdge || isResizing ? 'text-block--resizing' : ''} ${
                    blockStyle.title ? 'text-block--has-title' : ''
                }`}
                style={getBlockStyles()}
                onMouseMove={handleMouseMoveOnBlock}
                onMouseLeave={handleMouseLeave}
                onContextMenu={(e) => {
                    // A phone has the button of the block for it, its own menu for selected text must stay
                    if (mobile || inWorkspace || styleMenuRef.current?.contains(e.target as Node)) return;
                    e.preventDefault();
                    setMenuPoint({ x: e.clientX, y: e.clientY });
                    setShowStyleMenu(true);
                }}
            >
                {/* Block title (legend-style) with color based on background */}
                {blockStyle.title && (
                    <span
                        className='text-block__title'
                        style={{
                            color: getTitleColor(),
                            backgroundColor: darkenColor(getEffectiveBackground(), 0.4),
                        }}
                    >
                        {blockStyle.title}
                    </span>
                )}
                {blockStyle.title && (
                    <span className='text-block__title text-block__title--sizer' aria-hidden='true'>
                        {blockStyle.title}
                    </span>
                )}

                {/* Width resize handle */}
                {!inWorkspace && (isNearEdge || isResizing) && (
                    <div
                        className='text-block__resize-handle'
                        {...widthPress.handlers}
                        onMouseDown={(e) => {
                            e.preventDefault();
                            setIsResizing(true);
                        }}
                        onDoubleClick={resetWidth}
                        title='Double-click (hold on a touch screen) to reset the width'
                    />
                )}

                {patternedBorder && (
                    <svg
                        className={`text-block__border text-block__border--${blockStyle.borderStyle}`}
                        style={
                            {
                                '--border-color': darkenColor(getEffectiveBackground()),
                                '--radius': `${blockStyle.borderRadius ?? 8}px`,
                                '--gap': `${borderGap}px`,
                            } as React.CSSProperties
                        }
                        aria-hidden='true'
                    >
                        <rect />
                        {blockStyle.borderStyle === 'double' && <rect className='text-block__border-inner' />}
                    </svg>
                )}

                <div className='text-block__controls'>
                    {(mobile || isSeparator) && !inWorkspace && (
                        <TeaButton
                            size='small'
                            disableRipple
                            onClick={(event) => {
                                // On a phone in the middle of the screen, the keyboard would hide it. Else right beside the button
                                const button = event.currentTarget.getBoundingClientRect();
                                setMenuPoint(mobile ? 'center' : { x: button.right + 8, y: button.top - 8 });
                                setShowStyleMenu(!showStyleMenu);
                            }}
                            title='Block style'
                        >
                            <ContrastIcon />
                        </TeaButton>
                    )}
                    {!inWorkspace && (
                        <>
                            <TeaButton
                                size='small'
                                disableRipple
                                onClick={() => onAddBlockBefore(block.id)}
                                title='Add block above'
                            >
                                <AddAboveIcon />
                            </TeaButton>
                            <TeaButton
                                size='small'
                                disableRipple
                                onClick={() => onAddBlockAfter(block.id)}
                                title='Add block below'
                            >
                                <AddBelowIcon />
                            </TeaButton>
                            {mobile && onDuplicate && (
                                <TeaButton
                                    size='small'
                                    disableRipple
                                    onClick={() => onDuplicate(block.id)}
                                    title='Duplicate block'
                                >
                                    <DuplicateIcon />
                                </TeaButton>
                            )}
                        </>
                    )}
                    <TeaButton theme='danger' size='small' disableRipple onClick={handleDelete} title='Delete block'>
                        <XIcon width='1em' height='1em' />
                    </TeaButton>
                    {(mobile || inWorkspace) && handle}
                </div>

                {/* A phone has no hover: this brings up the buttons of the block without touching its text */}
                {mobile && (
                    <TeaButton
                        className='text-block__menu-trigger'
                        size='small'
                        disableRipple
                        onClick={() => {
                            (document.activeElement as HTMLElement | null)?.blur();
                            onActivate?.();
                        }}
                        title='Show the buttons of this block'
                    >
                        <MenuIcon />
                    </TeaButton>
                )}

                {/* On a phone the handle is the last button of the column, on a desktop it sits in the middle of the block */}
                {!mobile && !inWorkspace && <div className='text-block__handle'>{handle}</div>}

                {showStyleMenu && isSeparator && createPortal(
                    <div className='text-block__style-menu' ref={styleMenuRef}>
                        {blockActions}
                        <div className='style-menu__section'>
                            <span className='style-menu__label'>Style</span>
                            <div className='style-menu__separators'>
                                {SEPARATOR_STYLES.map(([style, label]) => (
                                    <TeaButton
                                        key={style}
                                        size='xs'
                                        disableRipple
                                        title={label}
                                        active={separator.style === style}
                                        onClick={() => onDataChange?.(block.id, { ...separator, style })}
                                    >
                                        <span className='separator__preview'>
                                            {style === 'blank' ? (
                                                label
                                            ) : (
                                                <SeparatorLine data={{ style, width: separator.width, color: separator.color }} />
                                            )}
                                        </span>
                                    </TeaButton>
                                ))}
                            </div>
                        </div>
                        <div className='style-menu__section'>
                            <span className='style-menu__label'>Text</span>
                            <input
                                type='text'
                                className='style-menu__title-input'
                                placeholder='Text in the middle (optional)'
                                value={separator.text ?? ''}
                                onChange={(e) => onDataChange?.(block.id, { ...separator, text: e.target.value })}
                            />
                        </div>
                        <div className='style-menu__section'>
                            <span className='style-menu__label'>Color</span>
                            <div className='style-menu__colors'>
                                {enabledOf('text', palette).map(({ value, label }) => (
                                    <TeaButton
                                        key={value}
                                        size='xs'
                                        iconOnly
                                        disableRipple
                                        active={(separator.color ?? 'inherit') === value}
                                        className='style-menu__color'
                                        title={label}
                                        style={{ background: value === 'inherit' ? 'var(--text-primary)' : value }}
                                        onClick={() => onDataChange?.(block.id, { ...separator, color: value })}
                                    />
                                ))}
                                {/* The own color of the block, last in the row */}
                                {customSeparatorColor ? (
                                    <TeaButton
                                        size='xs'
                                        iconOnly
                                        disableRipple
                                        active
                                        className='style-menu__color style-menu__color--custom'
                                        style={{ backgroundColor: separator.color }}
                                        onClick={() => {
                                            onDataChange?.(block.id, { ...separator, color: undefined });
                                            setShowSeparatorPicker(false);
                                        }}
                                        title='Click to remove custom color'
                                    />
                                ) : (
                                    <TeaButton
                                        size='xs'
                                        iconOnly
                                        disableRipple
                                        className='style-menu__color'
                                        onClick={() => setShowSeparatorPicker(!showSeparatorPicker)}
                                        title='Add custom color for this block'
                                    >
                                        +
                                    </TeaButton>
                                )}
                            </div>
                            {showSeparatorPicker && (
                                <div className='style-menu__custom-picker'>
                                    <input
                                        type='color'
                                        value={separatorColorInput}
                                        onChange={(e) => setSeparatorColorInput(e.target.value)}
                                    />
                                    <input
                                        type='range'
                                        min='0'
                                        max='100'
                                        value={separatorColorAlpha}
                                        onChange={(e) => setSeparatorColorAlpha(parseInt(e.target.value))}
                                        title='Opacity'
                                    />
                                    <span className='style-menu__alpha-label'>{separatorColorAlpha}%</span>
                                    <TeaButton
                                        theme='filled'
                                        size='xs'
                                        onClick={() => {
                                            onDataChange?.(block.id, {
                                                ...separator,
                                                color: hexToRgba(separatorColorInput, separatorColorAlpha / 100),
                                            });
                                            setShowSeparatorPicker(false);
                                        }}
                                    >
                                        Set
                                    </TeaButton>
                                </div>
                            )}
                        </div>
                        <div className='style-menu__section'>
                            <span className='style-menu__label'>Thickness</span>
                            <div className='style-menu__slider-row'>
                                <input
                                    type='range'
                                    className='style-menu__slider'
                                    min={MIN_SEPARATOR_WIDTH}
                                    max={MAX_SEPARATOR_WIDTH}
                                    step='0.5'
                                    value={separator.width ?? SEPARATOR_WIDTHS[separator.style]}
                                    onChange={(e) =>
                                        onDataChange?.(block.id, { ...separator, width: parseFloat(e.target.value) })
                                    }
                                />
                                <span className='style-menu__slider-value'>
                                    {separator.width ?? SEPARATOR_WIDTHS[separator.style]}px
                                </span>
                            </div>
                        </div>
                        <div className='style-menu__section'>
                            <span className='style-menu__label'>Text size</span>
                            <div className='style-menu__options'>
                                {SEPARATOR_SIZES.map(([size, label]) => (
                                    <TeaButton
                                        key={size}
                                        size='xs'
                                        disableRipple
                                        active={(separator.size ?? 'normal') === size}
                                        onClick={() => onDataChange?.(block.id, { ...separator, size })}
                                    >
                                        {label}
                                    </TeaButton>
                                ))}
                            </div>
                        </div>
                    </div>,
                    document.body,
                )}

                {showStyleMenu && !isSeparator && createPortal(
                    <div className='text-block__style-menu' ref={styleMenuRef}>
                        {blockActions}
                        <div className='style-menu__section'>
                            <span className='style-menu__label'>Title</span>
                            <input
                                type='text'
                                className='style-menu__title-input'
                                placeholder='Block title (optional)'
                                value={titleInput}
                                onChange={handleTitleChange}
                            />
                        </div>
                        <div className='style-menu__section'>
                            <span className='style-menu__label'>Border</span>
                            <div className='style-menu__options'>
                                {borderStyles.map((style) => (
                                    <TeaButton
                                        key={style}
                                        size='xs'
                                        disableRipple
                                        active={(blockStyle.borderStyle ?? 'none') === style}
                                        onClick={() => onStyleChange(block.id, { borderStyle: style })}
                                    >
                                        {style}
                                    </TeaButton>
                                ))}
                            </div>
                        </div>
                        {patternedBorder && (
                            <div className='style-menu__section style-menu__section--slide-in'>
                                <span className='style-menu__label'>Gap in the border</span>
                                <div className='style-menu__slider-row'>
                                    <input
                                        type='range'
                                        className='style-menu__slider'
                                        min='2'
                                        max='20'
                                        step='1'
                                        value={borderGap}
                                        onChange={(e) => onStyleChange(block.id, { borderGap: parseInt(e.target.value) })}
                                    />
                                    <span className='style-menu__slider-value'>{borderGap}px</span>
                                </div>
                            </div>
                        )}
                        <div className='style-menu__section'>
                            <span className='style-menu__label'>Corner Radius</span>
                            <div className='style-menu__slider-row'>
                                <input
                                    type='range'
                                    className='style-menu__slider'
                                    min='0'
                                    max='20'
                                    step='2'
                                    value={blockStyle.borderRadius ?? 8}
                                    onChange={(e) =>
                                        onStyleChange(block.id, { borderRadius: parseInt(e.target.value) })
                                    }
                                />
                                <span className='style-menu__slider-value'>{blockStyle.borderRadius ?? 8}px</span>
                            </div>
                        </div>
                        <div className='style-menu__section'>
                            <span className='style-menu__label'>Background</span>
                            <div className='style-menu__colors'>
                                {bgColors.map((color, i) => (
                                    <TeaButton
                                        key={i}
                                        size='xs'
                                        iconOnly
                                        disableRipple
                                        active={colorActive(color)}
                                        className='style-menu__color'
                                        style={{ background: color || 'transparent' }}
                                        onClick={() =>
                                            onStyleChange(block.id, {
                                                backgroundColor: color,
                                                backgroundGradient: '',
                                                customColor: undefined,
                                                customGradient: undefined,
                                            })
                                        }
                                    />
                                ))}
                                {/* Per-block custom color (last in row) */}
                                {blockStyle.customColor ? (
                                    <TeaButton
                                        size='xs'
                                        iconOnly
                                        disableRipple
                                        active
                                        className='style-menu__color style-menu__color--custom'
                                        style={{ backgroundColor: blockStyle.customColor }}
                                        onClick={handleClearCustomColor}
                                        title='Click to remove custom color'
                                    />
                                ) : (
                                    <TeaButton
                                        size='xs'
                                        iconOnly
                                        disableRipple
                                        className='style-menu__color'
                                        onClick={() => setShowCustomColorPicker(!showCustomColorPicker)}
                                        title='Add custom color for this block'
                                    >
                                        +
                                    </TeaButton>
                                )}
                            </div>
                            {showCustomColorPicker && (
                                <div className='style-menu__custom-picker'>
                                    <input
                                        type='color'
                                        value={customColorInput}
                                        onChange={(e) => setCustomColorInput(e.target.value)}
                                    />
                                    <input
                                        type='range'
                                        min='0'
                                        max='100'
                                        value={customColorAlpha}
                                        onChange={(e) => setCustomColorAlpha(parseInt(e.target.value))}
                                        title='Opacity'
                                    />
                                    <span className='style-menu__alpha-label'>{customColorAlpha}%</span>
                                    <TeaButton theme='filled' size='xs' onClick={handleSetCustomColor}>
                                        Set
                                    </TeaButton>
                                </div>
                            )}
                        </div>
                        <div className='style-menu__section'>
                            <span className='style-menu__label'>Gradient</span>
                            <div className='style-menu__colors'>
                                {gradients.map((grad, i) => (
                                    <TeaButton
                                        key={i}
                                        size='xs'
                                        iconOnly
                                        disableRipple
                                        active={gradientActive(grad)}
                                        className='style-menu__color'
                                        style={{ background: grad || 'transparent' }}
                                        onClick={() =>
                                            onStyleChange(block.id, {
                                                backgroundGradient: grad,
                                                backgroundColor: '',
                                                customColor: undefined,
                                                customGradient: undefined,
                                            })
                                        }
                                    />
                                ))}
                                {/* Per-block custom gradient (last in row) */}
                                {blockStyle.customGradient ? (
                                    <TeaButton
                                        size='xs'
                                        iconOnly
                                        disableRipple
                                        active
                                        className='style-menu__color style-menu__color--custom'
                                        style={{ background: blockStyle.customGradient }}
                                        onClick={handleClearCustomGradient}
                                        title='Click to remove custom gradient'
                                    />
                                ) : (
                                    <TeaButton
                                        size='xs'
                                        iconOnly
                                        disableRipple
                                        className='style-menu__color'
                                        onClick={() => setShowCustomGradientPicker(!showCustomGradientPicker)}
                                        title='Add custom gradient for this block'
                                    >
                                        +
                                    </TeaButton>
                                )}
                            </div>
                            {showCustomGradientPicker && (
                                <div className='style-menu__custom-picker style-menu__custom-picker--gradient'>
                                    <div className='style-menu__gradient-colors'>
                                        <label>
                                            From:
                                            <input
                                                type='color'
                                                value={customGradientFrom}
                                                onChange={(e) => setCustomGradientFrom(e.target.value)}
                                            />
                                        </label>
                                        <label>
                                            To:
                                            <input
                                                type='color'
                                                value={customGradientTo}
                                                onChange={(e) => setCustomGradientTo(e.target.value)}
                                            />
                                        </label>
                                    </div>
                                    <div
                                        className='style-menu__gradient-preview'
                                        style={{
                                            background: `linear-gradient(135deg, ${customGradientFrom}, ${customGradientTo})`,
                                        }}
                                    />
                                    <TeaButton theme='filled' size='xs' onClick={handleSetCustomGradient}>
                                        Set
                                    </TeaButton>
                                </div>
                            )}
                        </div>
                        {(!block.kind || block.kind === 'text' || block.kind === 'code') && (
                            <div className='style-menu__section'>
                                <span className='style-menu__label'>Text Alignment</span>
                                <div className='style-menu__options'>
                                    {(['left', 'center', 'right', 'justify'] as tTextAlign[]).map((align) => (
                                        <TeaButton
                                            key={align}
                                            size='small'
                                            disableRipple
                                            active={(blockStyle.textAlign ?? 'left') === align}
                                            title={align}
                                            onClick={() => onStyleChange(block.id, { textAlign: align })}
                                        >
                                            <TextAlignIcon align={align} />
                                        </TeaButton>
                                    ))}
                                </div>
                            </div>
                        )}
                        {hasList && (
                            <div className='style-menu__section'>
                                <span className='style-menu__label'>Lists</span>
                                {(
                                    [
                                        ['bullet', 'Bullet', BULLETS.map((bullet) => [bullet, bulletLabel(bullet)])],
                                        [
                                            'numbering',
                                            'Numbering',
                                            (Object.keys(NUMBERINGS) as tNumbering[]).map((id) => [id, numberingLabel(id)]),
                                        ],
                                    ] as ['bullet' | 'numbering', string, string[][]][]
                                )
                                    .filter(([key]) => listInUse[key])
                                    .map(([key, label, choices]) => (
                                        <label key={key} className='style-menu__list-row'>
                                            {label}
                                            <select
                                                className='style-menu__select'
                                                value={listInUse[key]}
                                                onChange={(e) => handleListChoice(key, e.target.value)}
                                            >
                                                {choices.map(([value, text]) => (
                                                    <option key={value} value={value}>
                                                        {text}
                                                    </option>
                                                ))}
                                            </select>
                                        </label>
                                    ))}
                            </div>
                        )}
                        {onSaveAsPreset && (
                            <div className='style-menu__section'>
                                <TeaButton fullWidth icon={<SaveIcon />} onClick={handleSaveAsPreset}>
                                    Save as Preset
                                </TeaButton>
                            </div>
                        )}
                    </div>,
                    document.body,
                )}

                {block.kind === 'checklist' && (
                    <ChecklistBlock
                        data={block.data as iChecklistData}
                        rich={richProps}
                        autoFocus={autoFocus}
                        onAutoFocused={onAutoFocused}
                        onChange={(data) => onDataChange?.(block.id, data)}
                    />
                )}
                {block.kind === 'timer' && (
                    <TimerBlock
                        data={block.data as iTimerData}
                        rich={richProps}
                        autoFocus={autoFocus}
                        onAutoFocused={onAutoFocused}
                        onChange={(data) => onDataChange?.(block.id, data)}
                    />
                )}
                {block.kind === 'table' && (
                    <TableBlock
                        data={block.data as iTableData}
                        rich={richProps}
                        autoFocus={autoFocus}
                        onAutoFocused={onAutoFocused}
                        onChange={(data) => onDataChange?.(block.id, data)}
                    />
                )}
                {block.kind === 'separator' && (
                    <SeparatorBlock
                        data={block.data as iSeparatorData}
                        autoFocus={autoFocus}
                        onAutoFocused={onAutoFocused}
                    />
                )}
                {(!block.kind || block.kind === 'text' || block.kind === 'code') && (
                    <RichTextEditor
                        words={block.words}
                        formatMode={formatMode}
                        selectedColor={selectedColor}
                        selectedSize={selectedSize}
                        selectedAnchorId={selectedAnchorId}
                        formatPicks={formatPicks}
                        onOpenAnchor={onOpenAnchor}
                        onWordsChange={(newWords) => onWordsChange(block.id, newWords)}
                        onAddBlockAfter={() => onAddBlockAfter(block.id)}
                        autoFocus={autoFocus}
                        onAutoFocused={onAutoFocused}
                        onClearFormatMode={onClearFormatMode}
                        listOptions={{ ...listOptions, ...blockStyle.listOptions } as iListOptions}
                        variant={block.kind === 'code' ? 'code' : undefined}
                        onSelectionMenu={onMoveSelection ? setSelectionMenu : undefined}
                        placeholder='Click to edit...'
                    />
                )}
            </div>

            {/* What to do with the selected text: move it into a new block */}
            {selectionMenu && (
                <TeaPopover x={selectionMenu.x} y={selectionMenu.y} onClose={() => setSelectionMenu(null)}>
                    {(
                        [
                            ['Create new block above', 'above'],
                            ['Create new block below', 'below'],
                        ] as [string, 'above' | 'below'][]
                    ).map(([label, position]) => (
                        <TeaButton
                            key={label}
                            variant='borderless'
                            size='small'
                            fullWidth
                            align='start'
                            onClick={() => {
                                const { selected, remaining } = selectionMenu.take();
                                onMoveSelection?.(block.id, remaining, selected, position, false);
                                setSelectionMenu(null);
                            }}
                        >
                            {label}
                        </TeaButton>
                    ))}
                </TeaPopover>
            )}
        </>
    );
};
