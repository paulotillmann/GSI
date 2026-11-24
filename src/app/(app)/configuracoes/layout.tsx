import { requireActiveSessionPage } from "@/lib/auth/server-context";
import { SettingsTabs } from "@/components/settings/SettingsTabs";

export default async function SettingsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const ctx = await requireActiveSessionPage();

  return (
    <>
      {ctx.role === "administrador" ? <SettingsTabs /> : null}
      {children}
    </>
  );
}
