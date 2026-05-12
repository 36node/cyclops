import { PlaceholderPage } from "../../components/placeholder-page";

type ApplicationPageProps = {
  readonly params: Promise<{
    readonly appId: string;
  }>;
};

export default async function ApplicationPage({
  params,
}: ApplicationPageProps) {
  const { appId: site } = await params;

  return (
    <PlaceholderPage
      description={`应用 ${site} 页面占位，后续展示应用详情、部署状态和运行配置。`}
      title="应用详情"
    />
  );
}
