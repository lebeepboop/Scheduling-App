import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { ScheduleReader } from "@/components/ScheduleReader";
import { AppShell, Button, PageHeader } from "@/components/ui";

const SAMPLE = `BAHAGIAN PENGURUSAN AKADEMIK — JADUAL WAKTU SEMESTER
Nama: THAM
TXL2063 DATA STRUCTURES | SEL | 08:00-10:00 | BK5 BLOCK C
TXL2063 DATA STRUCTURES (LAB) | KHA | 14:00-16:00 | MAKMAL 2
MPU3213 SANSKRIT CIVILISATION | ISN | 11:00-13:00 | DK1`;

const SIGN_IN = `/calendar?next=${encodeURIComponent("/import")}`;

export default function UploadPage() {
  const router = useRouter();
  const [authChecked, setAuthChecked] = useState(false);

  // AI import needs an account: signed-out users are sent to sign in before
  // they type anything.
  useEffect(() => {
    supabaseBrowser().auth.getSession().then(({ data }) => {
      if (!data.session) {
        router.replace(SIGN_IN);
        return;
      }
      setAuthChecked(true);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <AppShell>
      <PageHeader
        title={<>Add your <em>schedule</em></>}
        subtitle="Timetable, work roster or a lecturer's message. ILMU reads it into one calendar."
      />
      <ScheduleReader
        disabled={!authChecked}
        sample={SAMPLE}
        textLabel="Message or timetable text"
        textPlaceholder="e.g. Replacement class Thu 2–4pm at DK1…"
        fileLabel="Tap to choose a timetable PDF or roster photo"
        onSignedOut={() => router.replace(SIGN_IN)}
        onRead={(events, source) => {
          // Hand the raw AI output to the Review page via sessionStorage —
          // the student checks and fixes it there before saving.
          sessionStorage.setItem("pendingEvents", JSON.stringify({ events, source }));
          router.push("/review");
        }}
        fallback={
          <Button variant="ghost" icon="calendar" href="/calendar">
            Add by hand
          </Button>
        }
      />
    </AppShell>
  );
}
