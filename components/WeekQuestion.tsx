import { weekOptions } from "@/lib/event-gaps";
import { Card, Select } from "@/components/ui";

/** Shown when a roster says "Mon, Tue…" without dates. Value is the week's Monday, "" until picked. */
export function WeekQuestion({ value, onPick }: { value: string; onPick: (monday: string) => void }) {
  return (
    <Card title="Which week is this for?">
      <Select
        label="This roster has no dates"
        value={value}
        onChange={(e) => onPick(e.target.value)}
        options={[...(value ? [] : [{ value: "", label: "Choose a week" }]), ...weekOptions()]}
      />
    </Card>
  );
}
