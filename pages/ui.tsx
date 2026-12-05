import { useState } from "react";
import {
  Alert,
  AppShell,
  Button,
  Card,
  ClashTag,
  Circled,
  CountChip,
  EmptyState,
  ErrorState,
  EventItem,
  Greeting,
  HeroCard,
  Icon,
  IconButton,
  KindTag,
  Mascot,
  Loading,
  PageHeader,
  Section,
  Segmented,
  Select,
  Skeleton,
  StatCard,
  StatRow,
  StatusPill,
  TextArea,
  TextInput,
  Tile,
  TileRow,
  ui,
  type HeroTone,
  type IconName,
} from "@/components/ui";

// Living style guide: every shared component, so teammates can copy from here.
// Open http://localhost:3000/ui

const ICONS: IconName[] = [
  "home", "calendar", "upload", "send", "inbox", "bell", "book", "briefcase", "alert", "clock",
  "check", "x", "chevronRight", "chevronLeft", "plus", "download", "sparkle", "whatsapp", "pin",
  "user", "logout", "trash", "file", "message", "refresh",
];

function Code({ children }: { children: string }) {
  return (
    <pre
      style={{
        margin: "0 0 14px",
        padding: "10px 12px",
        borderRadius: 10,
        background: "var(--surface-2)",
        color: "var(--text-2)",
        fontSize: "0.75rem",
        overflowX: "auto",
      }}
    >
      {children}
    </pre>
  );
}

export default function UiGallery() {
  const [lang, setLang] = useState<"en" | "bm" | "manglish">("manglish");
  const [tone, setTone] = useState<HeroTone>("green");

  return (
    <AppShell>
      <PageHeader
        title={<>UI <em>kit</em></>}
        subtitle={<>Import from <code>@/components/ui</code>. Colours live in <code>styles/globals.css</code>.</>}
      />

      <Section title="Greeting">
        <Greeting
          name="Aina"
          actions={
            <>
              <CountChip icon="inbox" count={2} label="pending requests" />
              <IconButton icon="bell" label="Notifications" plain />
            </>
          }
        />
        <Code>{`<Greeting name="Aina" actions={<CountChip icon="inbox" count={2} label="pending" />} />`}</Code>
      </Section>

      <Section title="HeroCard">
        <Segmented<HeroTone>
          label="Hero mood"
          value={tone}
          onChange={setTone}
          options={[
            { value: "green", label: "Green" },
            { value: "plum", label: "Plum" },
            { value: "blue", label: "Blue" },
          ]}
        />
        <HeroCard
          tone={tone}
          contentKey={tone}
          art={<Mascot mood={tone === "plum" ? "worried" : "happy"} />}
          title={
            tone === "plum" ? (
              <>
                <Circled>
                  <em>2 clashes</em>
                </Circled>{" "}
                this week
              </>
            ) : (
              <>Not sure <em>what</em> to tell your <em>boss</em>?</>
            )
          }
          body="Tell us what clashes, ILMU drafts a polite message in BM, English or Manglish."
          action={<Button>Draft my message</Button>}
        />
        <Code>{`<HeroCard tone="plum" contentKey={key} title={<><Circled><em>2 clashes</em></Circled> this week</>} … />`}</Code>
        <p className={ui.muted} style={{ fontSize: "0.8rem", margin: "-6px 0 0" }}>
          Switch the mood: the colour fades, the headline replays word by word, the mascot swaps in.
          Wrap any text in <code>{"<RevealText>"}</code> for the word-by-word effect.
        </p>
      </Section>

      <Section title="Tiles" href="/ui" linkLabel="See all (Section link)">
        <TileRow label="Example tiles">
          <Tile icon="upload" label="Import" href="/import" />
          <Tile icon="calendar" label="Calendar" href="/calendar" />
          <Tile icon="send" label="Ask boss" href="/requests/new" />
          <Tile icon="inbox" label="Requests" href="/requests" badge={2} />
          <Tile icon="download" label="Export" />
        </TileRow>
        <Code>{`<TileRow><Tile icon="upload" label="Import" href="/import" /></TileRow>`}</Code>
      </Section>

      <Section title="Stats">
        <StatRow>
          <StatCard icon="book" value={6} unit="classes" label="3 done" progress={0.5} color="var(--class)" />
          <StatCard icon="briefcase" value={18.5} unit="h" label="of shifts" progress={0.3} color="var(--shift)" />
          <StatCard icon="alert" value={1} unit="clash" label="needs sorting" progress={1} color="var(--danger)" />
        </StatRow>
        <Code>{`<StatCard icon="book" value={6} unit="classes" progress={0.5} color="var(--class)" />`}</Code>
      </Section>

      <Section title="Buttons">
        <div className={ui.stack}>
          <Button>Light (main action)</Button>
          <Button variant="brand" icon="whatsapp">Brand</Button>
          <Button variant="accent" icon="send">Accent</Button>
          <Button variant="ghost" icon="download">Ghost</Button>
          <Button variant="danger" icon="x">Danger</Button>
          <Button loading>Loading</Button>
          <div className={ui.row}>
            <Button size="sm" icon="plus">Small</Button>
            <Button size="sm" variant="ghost">Small ghost</Button>
            <Button size="sm" variant="link">Link</Button>
            <IconButton icon="trash" label="Delete" />
            <IconButton icon="logout" label="Sign out" plain />
          </div>
        </div>
        <Code>{`<Button variant="brand" icon="whatsapp" loading={busy} href="/optional">Send</Button>`}</Code>
      </Section>

      <Section title="Tags">
        <div className={ui.row} style={{ flexWrap: "wrap" }}>
          <KindTag kind="class" />
          <KindTag kind="shift" />
          <ClashTag />
          <StatusPill status="pending" />
          <StatusPill status="approved" />
          <StatusPill status="rejected" />
        </div>
        <Code>{`<KindTag kind="shift" />  <StatusPill status="approved" />`}</Code>
      </Section>

      <Section title="EventItem">
        <Card tight>
          <EventItem kind="class" title="TXL2063 Data Structures" start="08:00" end="10:00" location="BK5 Block C" />
          <EventItem kind="class" title="Replacement class" start="14:00" end="16:00" location="DK1" clash />
          <EventItem
            kind="shift"
            title="Shift @ Mid Valley"
            start="15:00"
            end="22:00"
            clash
            trailing={<IconButton icon="trash" label="Delete" plain />}
          />
        </Card>
        <Code>{`<EventItem kind={e.kind} title={e.title} start={e.start_time} end={e.end_time} location={e.location} clash />`}</Code>
      </Section>

      <Section title="Forms">
        <Card>
          <TextInput label="Boss's name" placeholder="e.g. Mr Lim" />
          <TextInput label="WhatsApp number" placeholder="012-345 6789" error="Enter a Malaysian phone number" />
          <TextArea label="Reason" hint="Keep it short" rows={3} />
          <Select
            label="Kind"
            options={[
              { value: "off_day", label: "Day off" },
              { value: "swap", label: "Swap shift" },
            ]}
          />
          <Segmented
            label="Language"
            value={lang}
            onChange={setLang}
            options={[
              { value: "en", label: "English" },
              { value: "bm", label: "BM" },
              { value: "manglish", label: "Manglish" },
            ]}
          />
        </Card>
        <Code>{`<TextInput label="…" error={err} />  <Segmented label="…" value={v} onChange={setV} options={[…]} />`}</Code>
      </Section>

      <Section title="Feedback states">
        <Alert tone="error" title="Clash on Thursday">Your class overlaps your shift.</Alert>
        <Alert tone="warning">No answer for a few days.</Alert>
        <Alert tone="success">Boss approved your day off.</Alert>
        <Alert tone="info">Check your email to confirm your account.</Alert>
        <ErrorState message="Failed to load events" onRetry={() => {}} />
        <EmptyState
          icon="inbox"
          title="No requests yet"
          body="Ask your boss for time off and track the answer here."
          action={<Button size="sm" icon="send">Ask for time off</Button>}
        />
        <Loading />
        <Skeleton height={60} count={2} />
      </Section>

      <Section title="Icons">
        <Card>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(84px, 1fr))", gap: 14 }}>
            {ICONS.map((n) => (
              <div key={n} className={ui.stack} style={{ alignItems: "center", gap: 4 }}>
                <Icon name={n} size={22} />
                <span style={{ fontSize: "0.68rem", color: "var(--text-3)" }}>{n}</span>
              </div>
            ))}
          </div>
        </Card>
      </Section>
    </AppShell>
  );
}
