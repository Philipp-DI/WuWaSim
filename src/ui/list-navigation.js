/**
 * Keyboard navigation for a popover's option list: Arrow Up/Down move the
 * highlight, Enter clicks the highlighted option, Escape calls `onEscape`.
 *
 * Browser focus stays on one element, the "focus owner" (a search field, or
 * the menu itself), so typing keeps working while the highlight moves; the
 * owner's `aria-activedescendant` tells screen readers which option is lit.
 */

const HIGHLIGHT_CLASS = 'is-highlighted';

function wrappedIndex(currentIndex, optionCount, direction) {
    if (currentIndex === -1) return direction === 1 ? 0 : optionCount - 1;
    return (currentIndex + direction + optionCount) % optionCount;
}

/**
 * Start navigating an open popover. Call `stop()` when it closes.
 *
 * @param {object} opts
 * @param {Element} opts.container — the popover
 * @param {string} opts.optionSelector — its options, each reacting to a click
 * @param {() => Element|null} opts.getFocusOwner — looked up on every use, because a repaint may replace it
 * @param {() => void} opts.onEscape
 * @returns {{ clearHighlight: () => void, stop: () => void }}
 *   `clearHighlight` is for a caller that rebuilt the options while open.
 */
export function startListNavigation({ container, optionSelector, getFocusOwner, onEscape }) {
    const focusBeforeOpen = document.activeElement;
    let highlighted = null;

    function clearHighlight() {
        if (!highlighted) return;
        highlighted.classList.remove(HIGHLIGHT_CLASS);
        highlighted.removeAttribute('id');
        getFocusOwner()?.removeAttribute('aria-activedescendant');
        highlighted = null;
    }

    function moveHighlight(event, direction) {
        const focused = document.activeElement;
        if (focused !== document.body && !container.contains(focused)) return;
        const options = [...container.querySelectorAll(optionSelector)];
        if (options.length === 0) return;
        event.preventDefault();

        const index = wrappedIndex(options.indexOf(highlighted), options.length, direction);
        const focusOwner = getFocusOwner();
        clearHighlight();
        highlighted = options[index];
        highlighted.id = `popover-option-${index}`;
        highlighted.classList.add(HIGHLIGHT_CLASS);
        highlighted.scrollIntoView({ block: 'nearest' });
        focusOwner?.setAttribute('aria-activedescendant', highlighted.id);
        if (focused !== focusOwner) focusOwner?.focus({ preventScroll: true });
    }

    function pickHighlighted(event) {
        // A button reached with Tab keeps its own Enter.
        const focused = document.activeElement;
        if (focused !== document.body && focused !== getFocusOwner()) return;
        if (!highlighted || !container.contains(highlighted)) return;
        event.preventDefault();
        highlighted.click();
    }

    function onKeydown(event) {
        // Page navigation removes open menus from the document without closing them.
        if (!container.isConnected) { stop(); return; }
        if (event.key === 'Escape') { onEscape(); return; }
        if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return;
        if (event.key === 'ArrowDown') moveHighlight(event, 1);
        else if (event.key === 'ArrowUp') moveHighlight(event, -1);
        else if (event.key === 'Enter') pickHighlighted(event);
    }

    function stop() {
        document.removeEventListener('keydown', onKeydown, true);
        clearHighlight();
        if (container.contains(document.activeElement) && focusBeforeOpen?.isConnected) {
            focusBeforeOpen.focus({ preventScroll: true });
        }
    }

    document.addEventListener('keydown', onKeydown, true);
    getFocusOwner()?.focus({ preventScroll: true });
    return { clearHighlight, stop };
}
