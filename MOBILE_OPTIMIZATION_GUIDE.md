# Mobile Optimization Guide

## Overview

This guide documents the comprehensive mobile UX optimization applied to the Mowakil legal platform. The focus is on creating an intuitive, performant, and accessible mobile experience while maintaining the professional desktop interface.

## Key Improvements

### 1. Viewport & Safe Area Management

**Changes:**

- Enhanced viewport meta tag with `viewport-fit=cover` for notch support
- Added `minimum-scale=1` to prevent unwanted zoom
- Integrated CSS safe area utilities for iPhone notch/island handling

**Files:**

- `apps/web/src/routes/__root.tsx` - Updated viewport configuration
- `apps/web/src/styles-mobile.css` - CSS safe area variables

**Usage:**

```html
<meta
  name="viewport"
  content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=yes, minimum-scale=1"
/>
```

### 2. Touch-Friendly Components

**Standards:**

- Minimum touch target size: 44x44px (iOS) / 48x48px (Android)
- All interactive elements meet this requirement
- Active states provide visual feedback

**Affected Components:**

- Button sizes: Added `touch` size variant (44px on mobile, 36px on desktop)
- Icons: All icon buttons are 44x44px minimum
- List items: Full-width clickable areas with padding

**Files:**

- `apps/web/src/components/ui/button.tsx` - Added touch size and active states
- `apps/web/src/components/app-layout.tsx` - Optimized header buttons (44px)

### 3. Responsive Typography

**Strategy:**

- Base font size scales with breakpoints
- Heading sizes: 3xl (mobile) → 4xl (sm) → 5xl (md)
- Form labels and body text: 12px (mobile) → 14px (sm)
- Maintains readability on small screens

**Files:**

- `apps/web/src/routes/index.tsx` - Dashboard typography scaling
- `apps/web/src/components/app-layout.tsx` - Header text sizing

**Implementation:**

```jsx
<h1 className="text-3xl sm:text-4xl md:text-5xl">Title</h1>
<p className="text-xs sm:text-sm md:text-base">Body</p>
```

### 4. Mobile Navigation Optimization

**Drawer Improvements:**

- Width: 64px (xs), 72px (sm) on mobile - optimized for landscape
- Overflow scrolling: `overflow-y-auto` for tall navigation
- Swipe-friendly sheet component with improved gestures
- Close button integrated into drawer for one-handed use

**Files:**

- `apps/web/src/components/app-layout.tsx` - Mobile drawer with better sizing
- `apps/web/src/components/ui/mobile-sheet.tsx` - New mobile-optimized sheet

### 5. Spacing & Padding Adjustments

**Mobile-First Scaling:**

- Content padding: 12px (mobile) → 16px (sm) → 32px (md)
- Section gaps: 24px (mobile) → 32px (md)
- List item padding: 12px (mobile) → 16px (sm)

**Files:**

- `apps/web/src/components/app-layout.tsx` - Main content area spacing
- `apps/web/src/routes/index.tsx` - Dashboard sections

### 6. Form Input Optimization

**Mobile-Specific Features:**

- Minimum font size: 16px (prevents iOS zoom on focus)
- Proper input types for mobile keyboards (email, tel, number, etc.)
- Enhanced focus states with ring-2 ring-primary
- Larger hit targets for checkboxes and radio buttons

**New Component:**

- `apps/web/src/components/mobile-form.tsx` - Mobile-optimized form utilities

**Usage:**

```jsx
<MobileInput type="email" placeholder="البريد الإلكتروني" required />
```

### 7. Bottom Sheet Actions Menu

**New Component:**

- `apps/web/src/components/mobile-actions-menu.tsx`
- Replaces dropdowns on mobile with full-screen sheet
- Better for one-handed interaction
- Native iOS/Android feel

**Benefits:**

- Larger touch targets
- More screen real estate
- Natural swipe-to-close gesture

### 8. Performance Optimizations

**CSS Mobile Utilities:**

- Safe area padding using `env(safe-area-inset-*)`
- Touch scrolling: `-webkit-overflow-scrolling: touch`
- Reduced motion support via `prefers-reduced-motion`
- Font smoothing for better rendering

**File:**

- `apps/web/src/styles-mobile.css`

### 9. Keyboard & Focus Management

**Features:**

- Prevent zoom on input focus (iOS 16+)
- Better keyboard avoidance
- Smart focus management for modals
- Keyboard shortcuts properly documented

**Implementation:**

```css
@supports (-webkit-touch-callout: none) {
  input,
  select,
  textarea {
    font-size: 16px;
  }
}
```

### 10. Dark Mode & Color Scheme

**Support:**

- `color-scheme: light dark` for OS integration
- Apple mobile web app styling
- Status bar color matching

**Files:**

- `apps/web/src/routes/__root.tsx` - Meta tags for PWA

## Breakpoints

```
xs: 0px - 639px   (mobile phones)
sm: 640px - 767px (large phones, landscape)
md: 768px - 1023px (tablets)
lg: 1024px - 1279px (desktop)
xl: 1280px+       (large desktop)
```

## Responsive Component Patterns

### Mobile-First Grid

```jsx
<div className="grid grid-cols-1 gap-4 sm:gap-6 md:grid-cols-2">
  {/* Single column on mobile, two on tablet+ */}
</div>
```

### Conditional Rendering

```jsx
import { useIsMobile } from "@/hooks/use-mobile";

export function Component() {
  const isMobile = useIsMobile();

  if (isMobile) {
    return <MobileView />;
  }
  return <DesktopView />;
}
```

### Utility Hooks

```tsx
import { useIsMobile, useIsSmallerThan, MOBILE_BREAKPOINT } from "@/hooks/use-mobile-utils";

// Check specific breakpoints
const isTablet = useIsSmallerThan(TABLET_BREAKPOINT);
```

## Testing Mobile Experience

### Recommended Devices to Test

- iPhone SE (375px width) - smallest screen
- iPhone 12 (390px) - common size
- iPhone 13 Pro Max (430px) - largest iPhone
- iPad Mini (768px) - tablet
- Landscape orientation on all devices

### Testing Checklist

- [ ] Touch targets are 44x44px minimum
- [ ] Text is readable without zooming
- [ ] Forms don't require horizontal scroll
- [ ] Navigation drawer works smoothly
- [ ] Modals close on back gesture
- [ ] Images load and scale properly
- [ ] No double-tap delays on buttons
- [ ] Keyboard doesn't obscure critical content
- [ ] Colors have sufficient contrast
- [ ] Performance is acceptable (<3s load time)

### Browser DevTools

1. Open Chrome DevTools
2. Ctrl+Shift+M (or Cmd+Shift+M on Mac)
3. Select device preset (iPhone, Pixel, etc.)
4. Test at various orientations

## Performance Considerations

### Lazy Loading

- Images: Use `loading="lazy"` for below-fold content
- Routes: TanStack Router handles code splitting
- Components: Consider `React.lazy()` for heavy dialogs

### Bundle Size

- Tree-shake unused components
- Use dynamic imports for rarely-used features
- Monitor build size with `vite build --analyze`

### Network

- Mobile users on 3G/4G: optimize images
- Reduce request waterfalls
- Cache API responses with React Query

## Accessibility for Mobile

### Voice Control

- Proper `aria-label` on all buttons
- Semantic HTML structure
- Focus management in modals

### Gesture Navigation

- Support back gesture on iOS/Android
- Swipe-to-close for modals
- Don't override system gestures

### Text

- Minimum font size: 12px
- Line height: 1.5-1.7 for readability
- Proper color contrast (WCAG AA)

## RTL Considerations

Since the app is Arabic-first (RTL):

```jsx
// Always use conditional RTL
className={dir === "rtl" ? "me-2" : "ms-2"}

// Or use RTL-aware utilities
className="me-2"  // margin-end (rtl-aware)
className="ps-4"  // padding-start (rtl-aware)

// For transforms
className="rtl-flip"  // Handles scaleX(-1)
```

## Future Enhancements

### Short-Term

- [ ] Progressive Web App (PWA) manifest
- [ ] Offline support with service workers
- [ ] Native-like app shell
- [ ] Bottom navigation for quick access

### Medium-Term

- [ ] Gesture navigation (swipe back)
- [ ] Haptic feedback on interactions
- [ ] Voice input for Arabic
- [ ] Quick action shortcuts

### Long-Term

- [ ] Native iOS/Android apps
- [ ] Wearable device support
- [ ] AR document scanning
- [ ] On-device ML for document classification

## Resources & References

- [iOS Human Interface Guidelines - Buttons](https://developer.apple.com/design/human-interface-guidelines/ios/controls/buttons/)
- [Material Design 3 - Touch targets](https://m3.material.io/)
- [Web.dev - Mobile-friendly guide](https://web.dev/mobile-friendly-test/)
- [MDN - Mobile Web Development](https://developer.mozilla.org/en-US/docs/Web/Guide/Mobile)
- [WCAG 2.1 - Mobile Accessibility](https://www.w3.org/WAI/WCAG21/Understanding/understanding.html)

## Support

For questions or issues with mobile UX:

1. Check this guide first
2. Review component examples in `src/components`
3. Test on actual devices, not just DevTools
4. Use performance profiling to identify bottlenecks
