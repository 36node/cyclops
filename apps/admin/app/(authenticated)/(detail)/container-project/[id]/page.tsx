type ImagePageProps = {
  readonly params: Promise<{
    readonly id: string;
  }>;
};

export default async function ImagePage({ params }: ImagePageProps) {
  const { id } = await params;

  return (
    <div>
      <p>projectId: {id}</p>
    </div>
  );
}
