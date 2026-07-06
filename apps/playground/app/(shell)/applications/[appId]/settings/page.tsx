import { redirect } from "next/navigation";

type PageProps = {
  readonly params: Promise<{
    readonly appId: string;
  }>;
};

export default async function ApplicationSettingsPage({ params }: PageProps) {
  const { appId } = await params;
  redirect(`/applications/${appId}/settings/variables`);
}
