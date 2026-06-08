---
name: Al Bahar Perfumes
description: Premium oud, bakhoor, and musk e-commerce storefront
colors:
  ink: "oklch(0.12 0.008 60)"
  ink-muted: "oklch(0.45 0.012 65)"
  ink-dim: "oklch(0.6 0.01 65)"
  bg: "oklch(0.97 0.006 70)"
  surface: "oklch(0.94 0.008 68)"
  surface-raised: "oklch(0.97 0.006 70)"
  border: "oklch(0.88 0.01 65)"
  primary: "oklch(0.52 0.08 58)"
  primary-hover: "oklch(0.45 0.09 56)"
  primary-dim: "oklch(0.75 0.06 60)"
  accent: "oklch(0.68 0.1 72)"
  star: "oklch(0.7 0.12 75)"
  whatsapp: "oklch(0.55 0.15 145)"
  destructive: "oklch(0.55 0.18 30)"
  dark-bg: "oklch(0.14 0.006 60)"
  dark-surface: "oklch(0.19 0.008 58)"
  dark-surface-raised: "oklch(0.23 0.01 55)"
  dark-border: "oklch(0.28 0.01 55)"
  dark-ink: "oklch(0.92 0.006 65)"
  dark-ink-dim: "oklch(0.7 0.008 60)"
  dark-primary: "oklch(0.65 0.08 58)"
  dark-accent: "oklch(0.75 0.1 72)"
typography:
  display:
    fontFamily: "'Playfair Display', 'Noto Naskh Arabic', Georgia, serif"
    fontWeight: 400
    lineHeight: 1.15
    letterSpacing: "-0.02em"
  heading:
    fontFamily: "'Playfair Display', 'Noto Naskh Arabic', Georgia, serif"
    fontWeight: 500
    lineHeight: 1.25
    letterSpacing: "normal"
  body:
    fontFamily: "'Inter', system-ui, -apple-system, sans-serif"
    fontWeight: 400
    lineHeight: 1.6
    letterSpacing: "normal"
  label:
    fontFamily: "'Inter', system-ui, -apple-system, sans-serif"
    fontWeight: 500
    lineHeight: 1.2
    letterSpacing: "0.02em"
    textTransform: "uppercase"
    fontSize: "0.75rem"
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
    textColor: "#ffffff"
    rounded: "{rounded.md}"
    padding: "14px 32px"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
    textColor: "#ffffff"
  button-secondary:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "14px 32px"
  button-ghost:
    textColor: "{colors.primary}"
    padding: "4px 8px"
  card:
    backgroundColor: "{colors.surface-raised}"
    rounded: "{rounded.md}"
    padding: "{spacing.lg}"
  input:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "10px 14px"
---

# Design System: Al Bahar Perfumes

## 1. Overview

**Creative North Star: "The Oud Atelier"**

A master perfumer's workshop translated to screen: raw materials displayed with reverence, clean workbench surfaces, focused lighting on the product, precision in every detail. Not a cluttered souk. Not a sterile lab. Craftsmanship made visible.

The interface is warm but restrained — sand-warm backgrounds, deep amber ink for importance, soft-focused product imagery as the hero. Generous whitespace gives each element room to breathe, like objects arranged on a workbench. Motion is subtle and purposeful: a gentle fade, a quiet reveal — never bouncy or gratuitous.

This system explicitly rejects overcrowded card layouts, decorative gradients, glassmorphism, and the "AI-generated Shopify template" look. Every element earns its place.

**Key Characteristics:**
- Warm but not heavy — sand/amber neutrals, not dark or pastel
- Typography-led hierarchy — scale and weight do the work
- Product as hero — photography leads, UI recedes
- Air before elements — nothing feels cramped
- Subtle motion — fade and reveal, never bounce

## 2. Colors

A warm, restrained palette rooted in natural materials — sand, wood, amber, parchment. Chroma is kept low for everyday surfaces (0.006–0.015) and reserved for the primary amber accent (0.08). This is not a colorful system; color is a targeted tool for importance, not decoration.

### Primary

The brand anchor — a warm, aged amber (`oklch(0.52 0.08 58)`). Used for CTAs, prices, active states, and key interactive elements. On dark surfaces it lifts to `oklch(0.65 0.08 58)` for legibility.

### Background

A warm off-white (`oklch(0.97 0.006 70)`) — not pure white, not beige. It reads as clean but inhabited, like a well-lit workshop wall. In dark mode, a deep warm charcoal (`oklch(0.14 0.006 60)`).

### Surface

One step darker than background (`oklch(0.94 0.008 68)`) for cards, sidebar, and raised elements. In dark mode, `oklch(0.19 0.008 58)`. Borders are a soft `oklch(0.88 0.01 65)` / dark `oklch(0.28 0.01 55)`.

### Ink

Near-black with a warm cast (`oklch(0.12 0.008 60)`) — never pure `#000`. Muted text sits at `oklch(0.45 0.012 65)`. Placeholder text meets 4.5:1 contrast at `oklch(0.6 0.01 65)`.

### Accent

A subtle gold-bronze (`oklch(0.68 0.1 72)`) for limited highlights — decorative dividers, icon flourishes, the WhatsApp button.

## 3. Typography

Two families, one job: clarity with warmth.

**Display & Headings:** Playfair Display for Latin text, Noto Naskh Arabic for Arabic text — both serif, both elegant, both legible at scale. For hero use, `clamp(2.5rem, 6vw, 4.5rem)` with tight letter-spacing (`-0.02em`) and `font-weight: 400`. Section headings use the same stack at `font-weight: 500` with normal tracking.

**Body:** Inter — clean, humanist, highly readable across sizes and weights. Body text at `1rem` with `1.6` line-height for comfortable long-form reading. Captions and metadata at `0.875rem`. Labels in uppercase at `0.75rem` with `0.02em` tracking.

**Scale ratio: 1.25 (Major Third).** Steps: `0.75rem` → `0.875rem` → `1rem` → `1.25rem` → `1.5rem` → `2rem` → `2.5rem` → `3rem`.

**Line length:** Body text capped at 70ch. Hero headings use `text-wrap: balance`.

## 4. Elevation

The system is predominantly **flat** with **subtle depth through tonal layering**, not shadows. Cards sit one step darker than the background surface, creating distinction without drop shadows. The only exception:

- **Hover state:** Product cards and interactive tiles get a gentle `box-shadow: 0 2px 8px oklch(0 0 0 / 0.08)` on hover — not aggressive, just enough to signal affordance.
- **Modal/overlay:** `box-shadow: 0 8px 32px oklch(0 0 0 / 0.15)` — real depth when a layer separates from the page.
- **Sticky header:** A thin `1px` bottom border, not a shadow. Signals the header is a distinct zone without floating it.

Dark mode shadows are attenuated: `oklch(0 0 0 / 0.04)` for hover, `oklch(0 0 0 / 0.08)` for modals.

## 5. Components

### Button

Three variants, all with `rounded: "10px"` and `transition: "all 0.2s ease-out"`:

- **Primary:** Filled amber (`{colors.primary}`), white text, `14px 32px` padding. Hover deepens to `{colors.primary-hover}`.
- **Secondary:** Bordered (`1px solid {colors.border}`), ink text. Hover fills with `{colors.primary-dim}` at 20% opacity.
- **Ghost:** No border, ink text with amber underline on hover. Reserved for tertiary actions.

### Card

Minimal treatment: warm surface background, `rounded: "10px"`, `padding: "24px"`, no border, no shadow at rest. Hover adds a soft shadow and a `1px` primary-border top accent. Cards are used sparingly — only when a content unit genuinely needs grouping.

### Input

Simple and clean: warm off-white background (`{colors.bg}`), `1px solid {colors.border}`, `rounded: "6px"`, `10px 14px` padding. Focus state: `2px solid {colors.primary}` with `outline: none`. The label sits above the input, never inside it as placeholder.

### Navigation (Header)

Clean horizontal bar with the logo on the left (or right in RTL), links in the center, cart/locale/theme toggles on the far side. Active link gets a subtle `2px` amber underline. No mega-menu, no dropdown — the catalog is flat.

### Product Card

Image fills the top at a consistent `aspect-square` with `object-fit: cover`. Below: product name (semibold, `1rem`), price (amber, `1rem` bold), and an optional variant indicator. No badges, no discount flags, no clutter. The image is the hero.

## 6. Do's and Don'ts

- **Do** let whitespace do the work — generous padding between sections
- **Do** make product photography the primary visual element on every page
- **Do** use the amber accent sparingly — it loses power when everywhere
- **Don't** wrap everything in cards or nest cards inside cards
- **Don't** use gray text on colored backgrounds — deepen the foreground or lighten the background until contrast hits 4.5:1
- **Don't** use uppercase for body copy — reserve it for labels and badges only
- **Don't** animate layout properties — stick to opacity and transform
- **Don't** use decorative elements (gradients, glassmorphism, side-stripes, numbered section markers) — let the content be the decoration
