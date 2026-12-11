"use client";

import { useEffect, type RefObject } from "react";

let scrollLockDepth = 0;
let previousBodyOverflow = "";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el.offsetParent !== null || el === document.activeElement
  );
}

/**
 * Shared accessible dialog behavior:
 * - Ref-counted body scroll lock
 * - Initial focus & strict Tab / Shift+Tab trapping inside the dialog
 * - Escape key dismissal
 * - Restores focus back to the trigger element on close
 */
export function useModalFocusTrap(
  isOpen: boolean,
  containerRef: RefObject<HTMLElement | null>,
  onClose: () => void,
  initialFocusRef?: RefObject<HTMLElement | null>
): void {
  useEffect(() => {
    if (!isOpen || typeof document === "undefined") return;

    const previouslyFocused = document.activeElement as HTMLElement | null;

    if (scrollLockDepth === 0) {
      previousBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }
    scrollLockDepth += 1;

    const focusInitial = () => {
      const target = initialFocusRef?.current;
      if (target && typeof target.focus === "function") {
        target.focus();
        return;
      }
      const container = containerRef.current;
      if (!container) return;
      const items = getFocusableElements(container);
      if (items.length > 0) {
        items[0].focus();
      } else {
        container.focus();
      }
    };

    const rafId = window.requestAnimationFrame(focusInitial);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== "Tab") return;

      const container = containerRef.current;
      if (!container) return;
      const items = getFocusableElements(container);
      if (items.length === 0) {
        e.preventDefault();
        return;
      }

      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement as HTMLElement | null;

      if (!active || !container.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
        return;
      }

      if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener("keydown", onKeyDown, true);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("keydown", onKeyDown, true);
      scrollLockDepth = Math.max(0, scrollLockDepth - 1);
      if (scrollLockDepth === 0) {
        document.body.style.overflow = previousBodyOverflow;
      }
      if (previouslyFocused && typeof previouslyFocused.focus === "function") {
        window.requestAnimationFrame(() => previouslyFocused.focus());
      }
    };
  }, [containerRef, initialFocusRef, isOpen, onClose]);
}
