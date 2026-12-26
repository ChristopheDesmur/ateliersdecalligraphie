# Design direction — ateliersdecalligraphie.com

## Positioning

**Goal:** make the site feel like the website of a calligrapher and teacher, not a generic activity catalogue.

The current site already has strong content: Chinese calligraphy in Lyon, collective workshops, individual lessons, interventions, original works, and Christophe Desmur's profile. The redesign should make those offers easier to scan while giving the visual identity more space to breathe.

## Design concept

### "Paper, ink, seal"

White paper, black ink, and vermilion (朱色, *shu-iro*): the red of the seal stamped on a finished calligraphy. A restrained editorial design inspired by:

- contemporary art publications and Swiss graphic design
- white space and deliberate rhythm
- traditional craft without looking folkloric
- photography of the actual practice, rather than stock imagery

Avoid:
- generic red/gold Chinese visual codes
- excessive zen imagery
- decorative kanji used as ornaments
- gradients
- card-heavy SaaS aesthetics
- rounded corners and shadows
- visual noise

## Colour system

The public site uses one set of tokens, defined in the `@theme` block of `src/styles/global.css`. Templates use the tokens only (`bg-paper`, `text-ink`, `border-warm-grey`…), never raw colours or `dark:` variants.

| Token | Light | Dark theme and black band | Role |
|---|---|---|---|
| `paper` | `#FFFFFF` | `#111111` | Main background |
| `paper-deep` | `#F5F5F5` | `#1C1C1C` | Quiet background: notes, image placeholders |
| `ink` | `#111111` | `#FFFFFF` | Text, strong rules, buttons |
| `soft-ink` | `#555555` | `#BDBDBD` | Secondary text |
| `warm-grey` | `#D6D6D6` | `#3D3D3D` | Hairlines |
| `vermilion` | `#B83232` | `#F0705C` | Red for text: section labels, numbers, links, focus and active states |
| `seal` | `#B83232` | `#B83232` | Solid red fill, under white text |
| `seal-hover` | `#852D2D` | `#C74732` | The same fill on hover |
| `shu` | `#C74732` | `#C74732` | Brighter vermilion for rules and marks. Never for text: too little contrast on `wash` |
| `wash` | `#F8EEEB` | `#231716` | Pale red background: one section per page, notes, hovered menu items |

Red is the second voice of the site, after ink. It is used for:

- section labels (`.eyebrow`), step numbers (`.numeral`), and the words “calligraphie chinoise” in the homepage title. All other headings, and the column labels of the footer and related links, stay in ink;
- links, and hover, open, selected and active states;
- the main action (`.btn-accent`): header, top of the page and closing band. Actions repeated further down the page stay in ink (`.btn-ink`);
- rules: a short stroke at the start of each section rule (`.section-rule`), the top of cards, the footer;
- one full-width pale red section per page at most (`.wash`).

It must never become the dominant colour: no large solid red areas and no gradients.

### Light and dark themes

- White is the default. The dark theme applies only if the visitor chose it with the header button (saved in `localStorage` under `theme`) or, with no saved choice, if their system asks for dark. A saved choice always wins. Without JavaScript the site is white.
- The dark theme only redefines the tokens, in `.dark .site`. The closing band (`.band`) and hovered clickable cards (`.card-interactive`) use the same inversion.
- On a dark page, those two surfaces move to `#1C1C1C` (and `#2A2A2A` for `paper-deep`) so that they stay distinct from the background.
- Both themes must meet WCAG AA contrast.

### The seal

The solid red square is the only graphic motif. It appears in the logo, on the corner of the homepage photograph, beside some section labels (`.eyebrow-mark`) and notes (`.seal-mark`). It is always square, flat and `#B83232`. The only other mark is the short vermilion stroke of `.section-rule`. Do not add other ornaments.

## Typography

- **Headings, introductions and quotations:** Newsreader, weight 400 only, roman and italic. Hierarchy comes from size, not from bold.
- **Text, navigation, labels and buttons:** Inter, 400 to 600.

| Class | Size | Use |
|---|---|---|
| `.display` | 2.9–7.25rem | Homepage title |
| `h1.h-section` | 2.5–5rem | Page titles |
| `.h-section` | 2.1–3.5rem | Section titles |
| `.h-item`, `.card-title` | 1.5–1.9rem | Entries and cards |
| `.lede` | 1.25–1.5rem | Introductions |
| `.body-copy` | 1.0625rem | Running text |
| `.meta` | 0.9375rem | Secondary information |
| `.eyebrow` | 0.875rem | Section labels, in lower case |

Do not use Newsreader below 1rem. Do not use decorative Asian fonts. Chinese characters are displayed large where they are meaningful, in the system's Chinese serif (Songti, Noto Serif CJK, Yu Mincho).

### Font files

The fonts are served from `src/assets/fonts`, with no request to Google Fonts. Each has a latin and a latin-ext file (the latter for pinyin), loaded only when a page needs it. Both families are under the SIL Open Font License 1.1; the licences are in the same folder and must stay with the files.

`Newsreader Fallback` and `Inter Fallback` are Times New Roman and Arial adjusted to the same proportions, so that the text barely moves when the fonts arrive. Recalculate them if a font changes.

## Geometry and spacing

- **Square corners everywhere:** cards, buttons, images, notes, menus and dialogs. No shadows.
- **Rules carry the structure:** 1px hairlines between entries, 2px vermilion above a numbered or listed entry (`.card`), a closed 1px ink frame with a vermilion top for a clickable card (`.card-interactive`).
- **Width:** `.wrap` centres content at 1240px, with side margins (`--gutter`) of 16 to 56px.
- **Rhythm:** `.section` adds 4 to 7.5rem above and below. Running text stays under 36 to 38rem wide.
- **Touch targets:** buttons are at least 48px high; text links with an arrow and filters, 44px.

## Homepage structure

### 1. Hero

Full-width editorial hero.

Left:
- small eyebrow with the seal: `Calligraphie chinoise · Lyon`
- H1: `Découvrez l’art de la calligraphie chinoise`
- short introduction
- primary CTA: `Découvrir les cours`
- secondary CTA: `Voir les œuvres`

Right:
- large authentic photograph of Christophe writing with brush and ink, running to the right edge of the screen, with the red seal on its lower left corner

Below the hero image/text, show a quiet metadata line:

`Débutants bienvenus · Enfants & adultes · Lyon`

The hero should immediately communicate:
**what / where / with whom / how to start.**

### 2. Four paths

Each entry:

`ATELIERS COLLECTIFS`
`Lyon 4e`
short description
`Voir les ateliers →`

Then:

`COURS INDIVIDUELS`
`À domicile`
short description
`Découvrir →`

`INTERVENTIONS`
`Écoles · entreprises · institutions`
short description
`Organiser une intervention →`

`ŒUVRES ORIGINALES`
`Pièces uniques`
short description
`Voir les œuvres →`

Implemented as four square, framed cards in two columns, without numbers. A vermilion rule tops each one, and each turns black on hover.

### 3. The practice

Create a strong visual/editorial section around:

`Plus qu’une écriture, une pratique`

Use the three existing ideas:

- Le geste
- La concentration
- L’expression

Present them horizontally on desktop and vertically on mobile.

Each item has a 2px vermilion rule and one concise sentence.

Add a large brush/calligraphy detail photograph or artwork crop beside the text.

### 4. Accessibility

Keep this section extremely concise.

Heading:

`Une pratique accessible à tous`

Then:

`Pas besoin de parler chinois pour commencer.`

Four compact benefits:

- Débutants bienvenus
- Geste & attention
- Créativité & expression
- Découverte de la culture chinoise

Avoid turning these into large feature cards.

### 5. Christophe

Make Christophe's portrait and identity a major trust section.

Layout:

Large portrait / practice photograph on one side.

On the other:

`Avec Christophe Desmur`

A concise biography focused on:
- practice
- teaching
- transmission
- individual accompaniment

CTA:

`Découvrir Christophe →`

This section should feel personal and credible rather than corporate.

### 6. Original works

Treat the calligraphies as a small gallery/editorial catalogue.

Do not present them primarily as ecommerce cards.

Use large artwork images with:

- Chinese character
- French meaning
- availability
- `Découvrir →`

Important:

The site does **not** need to imply an instant online purchase.

The acquisition path should remain:

`Voir une œuvre → demander les disponibilités → échanger avec Christophe`

Use a clear explanatory line:

`Chaque œuvre est une pièce unique. Les disponibilités et modalités d'acquisition sont communiquées directement par Christophe.`

CTA:

`Contacter Christophe`

### 7. Practical information

Use a compact two-column section.

Left:
`Questions fréquentes`

Show 3–4 key questions with expandable answers.

Right:
`Ateliers à Lyon`

Show the two current locations as simple editorial entries:

**Dojo Zen de Lyon**
11 rue Dumenge · Lyon 4e
Lundi · 18h30–20h30

**Miroirs du Ciel**
9 rue de Belfort · Lyon 4e
Mercredi · 10h–12h

CTA:
`Voir les horaires et modalités →`

### 8. Final CTA

A full-width black band (`.band`).

Heading:

`Envie d’essayer la calligraphie chinoise ?`

Text:

`Écrivez à Christophe pour poser une question, réserver un premier atelier ou discuter d’une œuvre.`

Primary CTA:
`Contacter Christophe`

Secondary:
`Voir les cours`

## Navigation

Simplify the main navigation around user intent:

**Calligraphie**
- Ateliers
- Cours individuels
- Interventions
- Œuvres

**Découvrir**
- La pratique
- Guide pour débuter
- Christophe Desmur
- FAQ

**Contact**

Keep `Essayer un cours` as the persistent primary navigation CTA.

Avoid exposing every specialist audience and secondary content page in the primary navigation.

## Components

Prefer a small number of reusable visual patterns:

- editorial section
- numbered list
- image + text split
- artwork feature
- accordion FAQ
- practical-location block
- CTA

Avoid:
- nested cards
- excessive badges
- repeated "premium" labels
- decorative icon libraries

## Responsive behaviour

### Mobile

The mobile design should feel intentionally composed, not like a collapsed desktop layout.

- Single-column flow
- Hero image immediately visible
- Large readable headings
- No horizontal scrolling
- Four paths stack in one column
- Artwork images remain large enough to appreciate
- CTAs remain easy to tap
- Location information remains scannable

### Tablet

Use the same editorial system with more generous side margins.

### Desktop

Use a centred content grid with generous margins.

Maximum content width:

`1240px`

Use asymmetry selectively: large image + narrower text column, rather than centred blocks everywhere.

## Motion

Keep animation subtle.

Recommended:
- slight opacity/translation for section entrances
- understated hover movement on links
- no parallax
- no automatic carousels
- respect `prefers-reduced-motion`

The brush gesture itself should provide the feeling of movement; the interface should remain calm.

## Image direction

Prioritize authentic photographs:

1. Christophe writing
2. close-up of brush, ink and paper
3. finished calligraphies
4. workshop context
5. portrait of Christophe

Use generous crops and natural light.

### Treatment

- **Photographs** are shown in black and white by CSS (`.ink-frame`, `.photo-mono`). The image files stay in colour.
- **Artworks are the exception:** they are never desaturated or cropped, because the red of the seal belongs to the work. They sit in `.art-frame`, on a white mount that stays white in the dark theme.
- Use `.art-frame` for a work presented as a work; use `.ink-frame` for a photograph of the practice or a decorative detail.

Avoid:
- stock photos
- stereotypical Chinese decorations
- artificial HDR
- heavy contrast
- over-saturated images

## UX principles

1. **One clear purpose per section.**
2. **Courses before secondary cultural content.**
3. **Christophe is the trust anchor.**
4. **Works are presented as original pieces, not an ecommerce catalogue.**
5. **Contact is the conversion mechanism.**
6. **The visual identity comes from ink, paper, gesture and whitespace.**
7. **Do not repeat the same proposition in multiple sections.**
8. **Prefer editorial hierarchy over cards and badges.**
9. **Keep paragraphs short and scannable.**
10. **Do not make "zen" the primary positioning of the site.**

## Overall visual impression

The finished site should feel:

**quiet · artisanal · precise · contemporary · human · cultured**

rather than:

**commercial · generic · decorative · "Asian-themed" · SaaS-like**

The key visual idea is simple:

> **A contemporary editorial gallery for the practice, teaching and original work of a Chinese calligrapher in Lyon.**

## Administration

The administration (`/admin`) has its own interface and palette, scoped by `.admin-shell`. This document does not apply to it.
