import { useEffect, useState } from 'react';

/**
 * Keeps fixed headers/top cards glued to the real visual viewport when a mobile
 * virtual keyboard opens (iOS Safari visualViewport offsetTop + Android Chrome resizes-content).
 * Optionally locks document scrolling so only an inner container scrolls while typing.
 */
export function useVisualViewportLock(lockDocumentScroll: boolean): { isKeyboardOpen: boolean } {
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    const body = document.body;

    // Track document's baseline height (before soft keyboard opens) for keyboard detection
    let baselineHeight = Math.max(
      window.innerHeight,
      window.visualViewport?.height ?? window.innerHeight,
    );
    let rafId: number | null = null;

    const applyViewportVars = () => {
      rafId = null;
      const vv = window.visualViewport;
      if (vv) {
        const nextOffsetTop = Math.max(0, Math.round(vv.offsetTop));
        const nextHeight = Math.max(200, Math.round(vv.height));
        root.style.setProperty('--vv-offset-top', `${nextOffsetTop}px`);
        root.style.setProperty('--vv-height', `${nextHeight}px`);

        if (vv.height > baselineHeight - 20) {
          baselineHeight = Math.max(baselineHeight, vv.height);
        }
        const keyboardVisible = window.innerWidth < 640 && baselineHeight - vv.height > 150;
        setIsKeyboardOpen((prev) => (prev === keyboardVisible ? prev : keyboardVisible));
      } else {
        root.style.setProperty('--vv-offset-top', '0px');
        root.style.setProperty('--vv-height', `${window.innerHeight}px`);
        setIsKeyboardOpen(false);
      }
    };

    const scheduleUpdate = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(applyViewportVars);
    };

    const handleOrientationChange = () => {
      baselineHeight = Math.max(
        window.innerHeight,
        window.visualViewport?.height ?? window.innerHeight,
      );
      applyViewportVars();
    };

    const handleWindowScroll = () => {
      if (lockDocumentScroll && window.scrollY !== 0) {
        window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      }
      applyViewportVars();
    };

    const prevHtmlOverflow = root.style.overflow;
    const prevBodyOverflow = body.style.overflow;
    const prevHtmlOverscroll = root.style.overscrollBehavior;
    const prevBodyOverscroll = body.style.overscrollBehavior;
    const prevBodyPosition = body.style.position;
    const prevBodyTop = body.style.top;
    const prevBodyLeft = body.style.left;
    const prevBodyRight = body.style.right;
    const prevBodyWidth = body.style.width;
    const prevBodyHeight = body.style.height;

    if (lockDocumentScroll) {
      // Ensure window starts at top before locking outer scroll so iOS Safari never freezes offset
      if (window.scrollY > 0) {
        window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      }
      root.style.overflow = 'hidden';
      root.style.overscrollBehavior = 'none';
      body.style.overflow = 'hidden';
      body.style.overscrollBehavior = 'none';
      body.style.position = 'fixed';
      body.style.top = '0px';
      body.style.left = '0px';
      body.style.right = '0px';
      body.style.width = '100%';
      body.style.height = '100%';
    }

    applyViewportVars();

    const vv = window.visualViewport;
    vv?.addEventListener('resize', applyViewportVars);
    vv?.addEventListener('scroll', scheduleUpdate);
    window.addEventListener('resize', applyViewportVars);
    window.addEventListener('orientationchange', handleOrientationChange);
    window.addEventListener('scroll', handleWindowScroll, { passive: true });

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      vv?.removeEventListener('resize', applyViewportVars);
      vv?.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('resize', applyViewportVars);
      window.removeEventListener('orientationchange', handleOrientationChange);
      window.removeEventListener('scroll', handleWindowScroll);

      root.style.removeProperty('--vv-offset-top');
      root.style.removeProperty('--vv-height');

      if (lockDocumentScroll) {
        root.style.overflow = prevHtmlOverflow;
        root.style.overscrollBehavior = prevHtmlOverscroll;
        body.style.overflow = prevBodyOverflow;
        body.style.overscrollBehavior = prevBodyOverscroll;
        body.style.position = prevBodyPosition;
        body.style.top = prevBodyTop;
        body.style.left = prevBodyLeft;
        body.style.right = prevBodyRight;
        body.style.width = prevBodyWidth;
        body.style.height = prevBodyHeight;
      }
    };
  }, [lockDocumentScroll]);

  return { isKeyboardOpen };
}
