---
name: Al Bahar Perfumes
description: Premium oud, bakhoor, and musk e-commerce storefront
colors:
  ink: "#1C1A18"
  ink-muted: "#605A53"
  ink-dim: "#6b655e"
  bg: "#FFFFFF"
  nav-bg: "#F5F2ED"
  surface: "#E8E3DC"
  surface-raised: "#F5F2ED"
  border: "#CEC8C0"
  primary: "#A67C52"
  primary-hover: "#8E6A44"
  primary-dim: "#D4BFA8"
  accent: "#B8944C"
  star: "#C49A3C"
  whatsapp: "#25D366"
  destructive: "#C44444"
  success: "#4A8C5C"
  dark-bg: "#1A1816"
  dark-surface: "#252220"
  dark-surface-raised: "#2D2A27"
  dark-border: "#3D3935"
  dark-ink: "#EDE8E0"
  dark-ink-muted: "#B8B0A8"
  dark-ink-dim: "#9C958D"
  dark-primary: "#C49A6A"
  dark-primary-hover: "#D4AA7A"
  dark-primary-dim: "#4A3D30"
  dark-accent: "#D4A85C"
  dark-star: "#D4A85C"
  dark-destructive: "#E06060"
  dark-success: "#6AB87A"
typography:
  display:
    fontFamily: "'Playfair Display', 'Noto Naskh Arabic', Georgia, serif"
    weights: [300, 400, 500, 600, 700, 900]
    hero: "font-black (900) clamp(3rem, 8vw, 7rem) tracking-[-0.04em] leading-[0.9]"
    featured: "font-light (300) 4xl md:5xl tracking-[-0.02em]"
    primary: "font-medium (500) text-3xl"
    supporting: "font-semibold (600) text-2xl"
  body:
    fontFamily: "'Noto Naskh Arabic', 'Inter', system-ui, -apple-system, sans-serif"
    fontSize: "1rem (16px)"
    lineHeight: 1.6
    fontWeight: 400
  label:
    fontFamily: "'Inter', system-ui, -apple-system, sans-serif"
    fontSize: "0.75rem (12px)"
    fontWeight: 500
    letterSpacing: "0.02em-0.06em"
    textTransform: "uppercase"
rounded:
  sm: "6px"
  md: "10px"
  lg: "16px"
  full: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "32px"
  2xl: "48px"
  3xl: "64px"
  4xl: "96px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "#fff"
    rounded: "{rounded.md}"
    padding: "14px 32px"
    hover: "bg-primary-hover"
    active: "scale-[0.98]"
  button-outline:
    borderColor: "{colors.primary}"
    textColor: "{colors.primary}"
    rounded: "{rounded.md}"
    padding: "14px 32px"
  button-secondary:
    borderColor: "{colors.border}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "14px 32px"
  button-ghost:
    textColor: "{colors.ink}"
    hover: "text-primary underline"
  card:
    backgroundColor: "{colors.surface}"
    border: "1px solid {colors.border}"
    rounded: "{rounded.md}"
    padding: "24px"
    hover: "shadow-[0_2px_8px_oklch(0_0_0/0.08)] -translate-y-0.5"
  input:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "10px 14px"
    focus: "border-primary outline-none"
animation:
  hero-zoom: "25s ease-out forwards, scale 1→1.05"
  fade-in: "0.6s ease-out, opacity 0→1"
  fade-in-up: "0.6s ease-out, translateY(16px)→0 + opacity"
  scale-in: "0.2s ease-out, scale(0.95)→1 + opacity"
  cart-bounce: "0.3s ease-out, scale(0.96)→1 + opacity"
  badge-pop: "0.25s ease-out, scale(0.85)→1 + opacity"
  view-transitions: "navigation auto, 0.2s old fade-out, 0.3s new fade-in"
  reduced-motion: "global media query kills all animations (0.01ms)"
  mobile-menu: "grid-template-rows 0fr→1fr, 300ms ease-out"
  faq-accordion: "grid-template-rows 0fr→1fr, 300ms ease-out, content opacity delay 75ms"
  card-stagger: "fade-in-up per card, 80ms increments, animation-fill-mode: backwards"
  whyChooseUs-reveal: "IntersectionObserver at 30% threshold, fade-in-up per item at 150ms increments"
  dialog: "backdrop animate-fade-in, panel animate-scale-in"
  theme-switch: "body transition background-color/color/border-color 0.3s ease"
  press-feedback: "active:scale-[0.98] transition-transform duration-150 on all buttons"
---

# Design System: Al Bahar Perfumes

## 1. Overview

**Creative North Star: "The Oud Atelier"**

A master perfumer's workshop translated to screen. Raw materials displayed with reverence, clean surfaces, focused lighting on the product. Not a cluttered souk, not a sterile lab. Craftsmanship made visible.

The system uses a **Restrained** color strategy for everyday surfaces and **Committed** for the signature WhyChooseUs section (full-bleed amber drench). Motion is deliberate: hero breathes slowly (25s zoom), buttons press with feedback, cards stagger into view, mobile menu slides smoothly. Content is instant — no scroll-watching wrappers delay the page.

**Key characteristics:**
- 3-tier typography hierarchy (hero font-black → featured light → primary medium → supporting semibold)
- Amber-drenched signature section breaks the restrained default
- Hero grain texture adds atmospheric depth (4% opacity SVG noise)
- All colors flow through design tokens — zero hardcoded Tailwind defaults
- 0 `transition-all` — every transition targets specific properties
- View Transitions API for smooth SPA page navigation (Chrome/Edge, progressive enhancement)
- Mobile menu and FAQ use grid-template-rows animation (no layout property hacks)

## 2. Colors

A warm palette rooted in natural materials — sand, wood, amber, parchment. Chroma is low for everyday surfaces and reserved for the primary amber accent and the Committed WhyChooseUs section.

### Primary

Warm aged amber (`#A67C52`) — the brand anchor. Used for CTAs, prices, active nav states, focus rings. Dark mode lifts to `#C49A6A`.

### Background

Pure white (`#FFFFFF`) for the page body. A distinct nav background (`#F5F2ED`) creates a subtle header zone. Dark mode: deep warm charcoal (`#1A1816`).

### Surface

Warm sand (`#E8E3DC`) for cards, sidebars, raised elements. Combined with `border` (`#CEC8C0`) for clean card edges. Dark mode: `#252220`.

### Ink

Near-black with warm cast (`#1C1A18`). Muted at `#605A53`, dim at `#6b655e`. Dark mode: `#EDE8E0` / `#B8B0A8` / `#9C958D`.

### Semantic

- **Success** (`#4A8C5C` / dark `#6AB87A`) — coupon applied, message sent, payment confirmed
- **Destructive** (`#C44444` / dark `#E06060`) — errors, logout, delete
- **Accent** (`#B8944C`) — payment cancelled, decorative highlights
- **WhatsApp** (`#25D366`) — floating chat button

## 3. Typography

### Display & Headings

Playfair Display (Latin) + Noto Naskh Arabic (Arabic), serif family stack.

**4-tier heading hierarchy:**

| Tier | Role | Treatment | Sections |
|------|------|-----------|----------|
| Hero | Brand name | `font-black (900) clamp(3rem,8vw,7rem) tracking-[-0.04em] leading-[0.9]` | HomePage h1 |
| Featured | Signature section | `font-light (300) text-3xl sm:text-4xl md:text-5xl tracking-[-0.02em]` | WhyChooseUs |
| Primary | Product grids | `font-medium (500) text-3xl` | ProductSection |
| Supporting | Secondary content | `font-semibold (600) text-2xl` | CustomerReviews, FAQ, InstagramFeed, ServicesSection |

### Body

Noto Naskh Arabic leads the stack for Arabic-first rendering, followed by Inter for Latin fallback. `1rem (16px)` with `line-height: 1.6`. All body prose uses `leading-relaxed` and `break-words` for safety on narrow viewports.

### Label

Inter at `0.75rem (12px)` with uppercase tracking. Hero tagline uses `0.06em` tracking at `text-base md:text-lg` with 85% white opacity for atmospheric contrast.

## 4. Animation & Motion

### Principles
- Never bounce or elastic ease
- Exit animations at ~75% of enter duration
- `prefers-reduced-motion: reduce` kills everything globally
- Targeted properties only — no `transition-all`

### Entrance
- **Hero**: 25s Ken Burns zoom (`scale 1→1.05`), `ease-out forwards`
- **WhyChooseUs**: IntersectionObserver at 30% threshold, 3 items stagger at 150ms intervals with `fade-in-up`
- **Product cards**: Stagger at 80ms increments, `animation-fill-mode: backwards`
- **Dialog**: Backdrop `animate-fade-in`, panel `animate-scale-in`

### Interaction
- **Button press**: `active:scale-[0.98]` with `transition-transform duration-150`
- **Card hover**: `hover:-translate-y-0.5` + `hover:shadow-[...]`
- **Feature hover** (WhyChooseUs): `hover:-translate-y-1`
- **Nav active**: `text-primary font-medium` + `aria-current="page"`
- **Locale toggle**: `transition-colors duration-200` on color shift

### Layout Transitions
- **Mobile menu**: `grid-template-rows 0fr↔1fr`, 300ms ease-out
- **FAQ accordion**: `grid-template-rows 0fr↔1fr`, 300ms ease-out, content `opacity` with 75ms delay
- **Search tray**: `transition-[max-width,opacity]`, 300ms ease-in-out
- **Theme switch**: body `transition background-color/color/border-color 0.3s ease`

### Page Navigation
- CSS `@view-transition { navigation: auto }` with custom fade-in/fade-out
- Chrome/Edge get smooth crossfades; other browsers get instant transitions (progressive enhancement)

## 5. Components

### Button (4 variants)
All variants use `rounded-md`, `transition-colors`, and `active:scale-[0.98]`. The `outline` variant was added to the original 3.

### Product Card
`bg-surface` + `border border-border` for clean definition against the page background. Image container is transparent (no bg-surface rectangle around photos). Hover lift + shadow. Wrapped in `React.memo` for grid performance.

### Header
Brand text on the left, hidden search tray (icon → slide), nav links in the middle, user/cart/locale/theme on the right via `ltr:ml-auto`. Mobile: hamburger with smooth slide-down menu. Active nav link shows `text-primary font-medium` with `aria-current="page"`.

### Input
Clean with `focus:border-primary` (no outline). `autoComplete` attributes on login fields. `aria-label` on search inputs. RTL padding symmetry (`ltr:pl-10 rtl:pr-10 ltr:pr-3 rtl:pl-3`).

## 6. Patterns

### Bilingual Content
DB-sourced content (product names, descriptions, FAQs, WhyChooseUs items) uses `locale === 'ar' ? item.name_ar : item.name_en`. UI strings use `i18n.t()` with full LinguiJS pipeline.

### Loading States
- **ProductSection**: 4 skeleton cards (`animate-pulse`) matching the grid layout
- **InstagramFeed**: 4 skeleton squares matching the 2/3-col grid
- **PageState**: `animate-fade-in` with `role="status"` / `role="alert"` and `aria-live`
- **HomePage**: Retry banner only when all 4 product fetches fail

### Error Handling
- All API calls use AbortController cleanup on unmount
- Aborted requests throw `DOMException('AbortError')` for silent component catch
- `ErrorBoundary` wraps route content with localized message + refresh button
- Outer `Sentry.ErrorBoundary` uses `i18n.t()` for fallback text

### Accessibility
- `*:focus-visible` ring globally
- `aria-label` on all icon buttons and search inputs
- `aria-expanded` + `aria-controls` on hamburger and FAQ
- `aria-current="page"` on active nav links
- `role="dialog" aria-modal="true"` on ConfirmDialog with focus trap
- `role="img" aria-label="{count} out of 5 stars"` on star ratings
- `color-scheme: light/dark` on html element
- `skip-to-content` link as first focusable element

## 7. Do's and Don'ts

- **Do** let whitespace carry hierarchy — generous padding between sections, tight within
- **Do** use the amber accent for CTAs, prices, and active states — sparingly
- **Do** commit to color in one signature section (WhyChooseUs amber drench)
- **Do** use skeletons, not spinners, for loading states
- **Don't** use `transition-all` — target specific properties
- **Don't** use hardcoded Tailwind defaults (`text-red-500`, `text-gray-500`, etc.)
- **Don't** use bounce, elastic, or spring easing
- **Don't** wrap sections in scroll-watching fade-in wrappers
- **Don't** nest cards inside cards
- **Don't** use uppercase for body copy
- **Don't** use decorative elements without purpose (gradient text, glassmorphism, side-stripes)
