# ShiftKelas UI kit

Shared components for every module. **Live gallery: run the app and open `/ui`.**

```tsx
import { AppShell, PageHeader, Card, Button, Alert } from "@/components/ui";

export default function MyPage() {
  return (
    <AppShell>                       {/* page wrapper + bottom nav (nav={false} to hide) */}
      <PageHeader title={<>Roster <em>summary</em></>} subtitle="Approved off days" back="/" />
      <Card>…</Card>
      <Button icon="send" loading={busy} onClick={go}>Send</Button>
    </AppShell>
  );
}
```

## Rules
- **Colours, radii, fonts** live as CSS variables in `styles/globals.css` (`--surface`, `--brand`, `--accent`, `--class`, `--shift`, `--danger`…). Use `var(--…)`, never hex.
- **Every page** needs loading, empty and error states: `Skeleton` / `Loading`, `EmptyState`, `ErrorState` (with `onRetry`).
- **Class vs shift** is never colour alone: use `KindTag` / `EventItem`, which add an icon and a word.
- Headings use the serif automatically. Wrap a word in `<em>` for the italic accent.
- Page-specific styles go in a CSS module next to the page (e.g. `pages/requests/requests.module.css`).
- Adding a page to the bottom bar: add it to `NAV_ITEMS` in `Layout.tsx` (max 5).
- Need an icon? Add a 24×24 stroke path to `PATHS` in `Icon.tsx`.

## Motion (automatic, nothing to call)
- **Page load**: everything inside `AppShell` rises in one after another; tiles and stat cards pop in; rings fill.
- **Titles**: `PageHeader` and `HeroCard` headlines fade in word by word. Use `<RevealText>` for other text.
- **Hero moods**: `tone="green" | "plum" | "blue"` fades the card colour. Change `contentKey` to replay the words and swap the mascot in (keep the same card mounted, don't remount it).
- **Circled**: `<Circled><em>2 clashes</em></Circled>` draws a hand-drawn ring around a word.
- **Bottom bar / Segmented**: the active pill slides between options.
- Speeds live in `styles/globals.css` (`--ease-out`, `--ease-spring`, `--stagger`). "Reduce motion" in the phone's settings turns it all off.

## Components
| Component | Use for |
|---|---|
| `AppShell` | Wraps every page. `nav={false}` for boss page / sign-in |
| `Greeting`, `CountChip` | "Welcome back" header with avatar |
| `PageHeader` | Title + subtitle, optional `back` link and `action` |
| `Section` | Titled block with optional "See all ›" link |
| `HeroCard`, `Mascot` | Big green call-to-action card |
| `Card` | Dark surface. `tight` for lists |
| `TileRow`, `Tile` | Swipeable shortcut tiles (with `badge` count) |
| `StatRow`, `StatCard`, `StatRing` | Number + progress ring |
| `Button`, `IconButton` | Variants: `light` (main), `brand`, `accent`, `ghost`, `danger`, `link`. `href` makes it a link |
| `TextInput`, `TextArea`, `Select` | Labelled fields with `hint` / `error` |
| `Segmented` | Tabs, filters, language picker |
| `KindTag`, `StatusPill`, `ClashTag` | Labels for class/shift and request status |
| `EventItem` | One class/shift row (time, title, tags, location, trailing slot) |
| `Alert`, `ErrorState`, `EmptyState`, `Loading`, `Skeleton` | Feedback states |
