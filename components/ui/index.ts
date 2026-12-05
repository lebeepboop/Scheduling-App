// ShiftKelas UI kit. Import everything from here:
//   import { AppShell, PageHeader, Card, Button } from "@/components/ui";
// See components/ui/README.md, or open /ui in the browser for a live gallery.

export { Icon, type IconName } from "./Icon";
export { Button, IconButton, type ButtonVariant } from "./Button";
export { AppShell, BottomNav, NAV_ITEMS, Greeting, CountChip, PageHeader, Section } from "./Layout";
export { Card, HeroCard, Mascot, type HeroTone } from "./Card";
export { RevealText, Circled } from "./Motion";
export { TileRow, Tile } from "./Tiles";
export { StatRing, StatCard, StatRow } from "./Stats";
export { TextInput, TextArea, Select, Segmented } from "./Form";
export { KindTag, StatusPill, ClashTag, type RequestStatus } from "./Tags";
export { Alert, ErrorState, EmptyState, Skeleton, Loading } from "./Feedback";
export { EventItem } from "./EventItem";

import s from "./ui.module.css";
/** Small layout helpers: <div className={ui.stack}> / {ui.row} / {ui.muted}. */
export const ui = { stack: s.stack, row: s.row, muted: s.muted };
